/**
 * 离线音频引擎 v6：
 * 4 种精选耐听背景音乐风格（轻柔温暖钢琴 / 轻快棋牌小调 / 温润江南笛韵 / 舒缓轻雨声）
 * + 纸牌音效 + 温柔中文语音播报
 */

const STORAGE_KEY = 'mom_cards_audio_prefs_v2';

export const MUSIC_STYLES = [
  { id: 'piano',  label: '轻柔钢琴' },
  { id: 'lounge', label: '棋牌轻爵士' },
  { id: 'flute',  label: '江南笛韵' },
  { id: 'rain',   label: '舒缓雨声' }
];

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicTimer = null;
    this.rainNode = null;
    this.rainGain = null;
    this.stepIdx = 0;
    this.zhVoice = null;
    this.voiceBuffers = new Map();
    this.voiceLoading = new Map();
    this.activeVoiceSource = null;
    this.activeHtmlAudio = null;
    this.prefs = {
      music: true,
      musicStyle: 'piano',
      sfx: true,
      voice: true
    };
    this.loadPrefs();
    this.initSpeechVoice();
  }

  loadPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (saved) this.prefs = { ...this.prefs, ...saved };
    } catch (_) {}
  }

  savePrefs() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.prefs));
    } catch (_) {}
  }

  getStyleLabel() {
    const found = MUSIC_STYLES.find((s) => s.id === this.prefs.musicStyle);
    return found ? found.label : MUSIC_STYLES[0].label;
  }

  ensureContext() {
    // 让 iPhone Safari 即使侧边拨了静音，也像音乐/游戏 App 一样走媒体通道发声
    try {
      if (typeof navigator !== 'undefined' && navigator.audioSession) {
        navigator.audioSession.type = 'playback';
      }
    } catch (_) {}

    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) this.ctx = new AudioCtx();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlockAndStartMusic() {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const afterUnlock = () => {
      if (this.prefs.music && !this.musicTimer && !this.rainNode) {
        this.startMusic();
      }
      // 解锁后静默预热常用真人语音，后续零延迟发声
      this.preloadVoices(['sp_deal', 'sp_hint_move', 'sp_suit_1', 'tr_trump_cut', 'tr_tractor']);
    };

    try {
      // iOS Safari 必须播一段 1 采样静默缓冲来彻底唤醒 AudioContext
      const buf = ctx.createBuffer(1, 1, 22050);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch (_) {}

    if (ctx.state === 'suspended') {
      ctx.resume().then(afterUnlock).catch(() => {});
    } else {
      afterUnlock();
    }
  }

  toggle(key) {
    this.prefs[key] = !this.prefs[key];
    this.savePrefs();
    if (key === 'music') {
      if (this.prefs.music) {
        this.ensureContext();
        this.startMusic();
      } else {
        this.stopMusic();
      }
    }
    return this.prefs[key];
  }

  setMusicStyle(styleId) {
    this.prefs.musicStyle = styleId;
    this.prefs.music = true;
    this.savePrefs();
    this.stopMusic();
    this.ensureContext();
    this.startMusic();
  }

  cycleMusicStyle() {
    const idx = MUSIC_STYLES.findIndex((s) => s.id === this.prefs.musicStyle);
    const next = MUSIC_STYLES[(idx + 1) % MUSIC_STYLES.length];
    this.setMusicStyle(next.id);
    return next;
  }

  /* ================== 背景音乐调度 ================== */
  startMusic() {
    if (!this.prefs.music) return;
    this.stopMusic();
    this.stepIdx = 0;

    if (this.prefs.musicStyle === 'rain') {
      this.startRainAmbience();
      return;
    }

    const tick = () => {
      if (!this.prefs.music) return;
      const style = this.prefs.musicStyle;
      let delayMs = 750;
      if (style === 'piano') delayMs = this.stepWarmPiano();
      else if (style === 'lounge') delayMs = this.stepCardLounge();
      else if (style === 'flute') delayMs = this.stepSoftFlute();
      this.musicTimer = setTimeout(tick, delayMs);
    };

    tick();
  }

  stopMusic() {
    if (this.musicTimer) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
    if (this.rainNode) {
      try {
        this.rainGain?.gain.exponentialRampToValueAtTime(0.0001, (this.ctx?.currentTime || 0) + 0.2);
        this.rainNode.stop((this.ctx?.currentTime || 0) + 0.25);
      } catch (_) {}
      this.rainNode = null;
      this.rainGain = null;
    }
  }

  /* 风格 1：🎹 轻柔温暖钢琴（温润毛毡钢琴和弦分解） */
  stepWarmPiano() {
    // 经典温暖抒情和弦进行：Cmaj7 -> Am7 -> Fmaj7 -> G6
    const chords = [
      [261.63, 329.63, 392.00, 493.88, 523.25], // Cmaj7
      [220.00, 261.63, 329.63, 392.00, 440.00], // Am7
      [174.61, 220.00, 261.63, 329.63, 349.23], // Fmaj7
      [196.00, 246.94, 293.66, 329.63, 392.00]  // G6
    ];
    const pattern = [0, 1, 2, 3, 4, 2, 3, 1];
    const chord = chords[Math.floor(this.stepIdx / 8) % chords.length];
    const pos = this.stepIdx % 8;
    const freq = chord[pattern[pos]];
    this.stepIdx++;

    // 每小节第一拍轻加柔和低音根音
    if (pos === 0) {
      this.playFeltPianoNote(chord[0] / 2, 0.11, 2.8);
    }
    this.playFeltPianoNote(freq, pos === 4 ? 0.12 : 0.088, 2.1);
    return pos === 7 ? 900 : 620;
  }

  playFeltPianoNote(freq, vol = 0.09, dur = 2.0) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
      return;
    }
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 2, now);

    // 温暖毛毡低通滤波，完全去掉刺耳高频
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(Math.min(1400, freq * 2.8), now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(260, freq * 1.1), now + dur);

    const g2 = ctx.createGain();
    g2.gain.setValueAtTime(0.18, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.04); // 柔和起音
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc1.connect(filter);
    osc2.connect(g2);
    g2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + dur + 0.08);
    osc2.stop(now + dur + 0.08);
  }

  /* 风格 2：🎷 轻快棋牌轻爵士（温馨牌桌风电钢琴+轻贝斯） */
  stepCardLounge() {
    const bars = [
      { bass: 130.81, chord: [261.63, 329.63, 392.00, 493.88], mel: [523.25, 0, 587.33, 659.25] }, // Cmaj7
      { bass: 110.00, chord: [220.00, 261.63, 329.63, 392.00], mel: [523.25, 493.88, 440.00, 0] }, // Am7
      { bass: 146.83, chord: [293.66, 349.23, 440.00, 523.25], mel: [587.33, 0, 523.25, 440.00] }, // Dm7
      { bass: 196.00, chord: [246.94, 293.66, 349.23, 440.00], mel: [493.88, 440.00, 392.00, 0] }  // G9
    ];
    const bar = bars[Math.floor(this.stepIdx / 4) % bars.length];
    const beat = this.stepIdx % 4;
    this.stepIdx++;

    if (beat === 0 || beat === 2) {
      this.playFeltPianoNote(beat === 0 ? bar.bass : bar.bass * 1.25, 0.10, 0.85);
    }
    if (beat === 0) {
      bar.chord.forEach((f, i) => {
        setTimeout(() => this.playFeltPianoNote(f, 0.048, 1.5), i * 28);
      });
    }
    const melFreq = bar.mel[beat];
    if (melFreq > 0) {
      this.playFeltPianoNote(melFreq, 0.08, 0.95);
    }
    return beat % 2 === 0 ? 520 : 440; // 轻微摇摆律动
  }

  /* 风格 3：🎋 温润江南笛韵（柔和连贯长音笛声） */
  stepSoftFlute() {
    const phrase = [
      { f: 523.25, d: 950 }, { f: 587.33, d: 650 }, { f: 659.25, d: 1150 },
      { f: 587.33, d: 650 }, { f: 523.25, d: 850 }, { f: 440.00, d: 1200 },
      { f: 0, d: 550 },
      { f: 392.00, d: 850 }, { f: 440.00, d: 700 }, { f: 523.25, d: 1100 },
      { f: 659.25, d: 900 }, { f: 587.33, d: 1400 }, { f: 0, d: 700 }
    ];
    const note = phrase[this.stepIdx % phrase.length];
    this.stepIdx++;
    if (note.f > 0) {
      this.playFluteTone(note.f, note.d / 1000);
    }
    return note.d;
  }

  playFluteTone(freq, durSec) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    // 极细腻的气息颤音
    lfo.frequency.setValueAtTime(4.8, now);
    lfoGain.gain.setValueAtTime(3.2, now);
    lfo.connect(lfoGain);
    lfoGain.connect(osc.frequency);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(1600, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075, now + 0.18);
    gain.gain.setValueAtTime(0.065, now + Math.max(0.22, durSec - 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durSec + 0.15);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    lfo.start(now);
    osc.stop(now + durSec + 0.2);
    lfo.stop(now + durSec + 0.2);
  }

  /* 风格 4：🌧️ 舒缓护耳轻雨声 */
  startRainAmbience() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const bufLen = ctx.sampleRate * 3;
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    // 粉红噪声滤波器，温暖柔和不刺耳
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufLen; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.950 * b2 + white * 0.048;
      data[i] = (b0 + b1 + b2 + white * 0.015) * 0.45;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(950, ctx.currentTime);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.linearRampToValueAtTime(0.14, ctx.currentTime + 1.0);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.rainNode = src;
    this.rainGain = gain;
  }

  /* ================== 纸牌打击感音效 ================== */
  playCardTap() {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(360, now);
    osc.frequency.exponentialRampToValueAtTime(145, now + 0.055);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  /* 实木拍桌干脆打击音（出牌落桌瞬间） */
  playCardSlam() {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 实木桌面低频“咚”
    const thud = ctx.createOscillator();
    const thudGain = ctx.createGain();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(165, now);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    thudGain.gain.setValueAtTime(0.26, now);
    thudGain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    thud.connect(thudGain);
    thudGain.connect(ctx.destination);
    thud.start(now);
    thud.stop(now + 0.14);

    // 纸牌拍击脆响“啪”
    const bufLen = Math.floor(ctx.sampleRate * 0.045);
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.25));
    }
    const snap = ctx.createBufferSource();
    snap.buffer = buffer;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1850, now);
    const snapGain = ctx.createGain();
    snapGain.gain.setValueAtTime(0.22, now);
    snap.connect(bp);
    bp.connect(snapGain);
    snapGain.connect(ctx.destination);
    snap.start(now);
  }

  /* 重磅爆炸轰鸣（拖拉机 / 主牌杀 / 甩牌） */
  playImpactBoom(heavy = false) {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 重低音冲击波
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'triangle';
    sub.frequency.setValueAtTime(heavy ? 150 : 190, now);
    sub.frequency.exponentialRampToValueAtTime(36, now + (heavy ? 0.34 : 0.24));
    subGain.gain.setValueAtTime(heavy ? 0.38 : 0.28, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + (heavy ? 0.38 : 0.26));
    sub.connect(subGain);
    subGain.connect(ctx.destination);
    sub.start(now);
    sub.stop(now + 0.4);

    // 爆裂冲击噪声
    const dur = heavy ? 0.22 : 0.14;
    const bufLen = Math.floor(ctx.sampleRate * dur);
    const buffer = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufLen * 0.32));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(heavy ? 1100 : 1600, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(heavy ? 0.24 : 0.18, now);
    noise.connect(lp);
    lp.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);

    // 鎏金和弦亮音
    const notes = heavy ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 987.77];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playFeltPianoNote(f, 0.08, 0.9), idx * 45);
    });
  }

  /* 金币连响（单轮抓大把分） */
  playCoinBurst() {
    if (!this.prefs.sfx) return;
    const notes = [880, 1046.5, 1318.5, 1567.98];
    notes.forEach((f, i) => {
      setTimeout(() => this.playFeltPianoNote(f, 0.075, 0.65), i * 55);
    });
  }

  playDeal() {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const bufferSize = ctx.sampleRate * 0.08;
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1400, now);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.12, now);
    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
  }

  /* 发牌 10 张逐列落牌“啪啪啪啪”木桌清脆敲击声 */
  playDealSnap(colIdx = 0) {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. 清脆牌面拍桌瞬态“啪！”
    const len = Math.floor(ctx.sampleRate * 0.032);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.22));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1650 + colIdx * 75, now);
    filter.Q.setValueAtTime(1.1, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.32, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);

    // 2. 紧实木桌低频共振“嗒”
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155 + colIdx * 6, now);
    osc.frequency.exponentialRampToValueAtTime(62, now + 0.045);
    oGain.gain.setValueAtTime(0.22, now);
    oGain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.052);
  }

  /* 收齐 13 张同花色 K->A 逐张飞入收牌架“啪啪啪啪…”升调连击音效（idx: 0..12） */
  playSuitCollectTick(idx = 0) {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const step = Math.max(0, Math.min(12, idx));
    const scale = [
      523.25, 587.33, 659.25, 783.99, 880.0,
      1046.5, 1174.66, 1318.51, 1567.98, 1760.0,
      2093.0, 2349.32, 2637.02
    ];

    // 1. 干脆利落的甩牌收牌“啪！”
    const len = Math.floor(ctx.sampleRate * 0.028);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len * 0.2));
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1800 + step * 110, now);
    filter.Q.setValueAtTime(1.3, now);
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.28 + step * 0.014, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(ctx.destination);
    noise.start(now);

    // 2. 节节攀升的清亮金铃音阶
    const osc = ctx.createOscillator();
    const oGain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(scale[step], now);
    const peak = step === 12 ? 0.22 : 0.12 + step * 0.006;
    const dur = step === 12 ? 0.36 : 0.14;
    oGain.gain.setValueAtTime(0.001, now);
    oGain.gain.linearRampToValueAtTime(peak, now + 0.008);
    oGain.gain.exponentialRampToValueAtTime(0.0008, now + dur);
    osc.connect(oGain);
    oGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // 3. 最后一张 K 落位时补一记饱满低音叩击
    if (step === 12) {
      const thump = ctx.createOscillator();
      const tGain = ctx.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(190, now);
      thump.frequency.exponentialRampToValueAtTime(48, now + 0.16);
      tGain.gain.setValueAtTime(0.35, now);
      tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
      thump.connect(tGain);
      tGain.connect(ctx.destination);
      thump.start(now);
      thump.stop(now + 0.2);
    }
  }

  playChime() {
    if (!this.prefs.sfx) return;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playFeltPianoNote(f, 0.065, 1.1), idx * 90);
    });
  }

  playWin() {
    if (!this.prefs.sfx) return;
    const notes = [523.25, 659.25, 783.99, 880, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playFeltPianoNote(f, 0.08, 1.6), idx * 115);
    });
  }

  playSoftError() {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.linearRampToValueAtTime(185, now + 0.15);
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  }

  /* ================== 真人神经网络配音引擎（优先播真人录音 MP3） ================== */
  stopVoice() {
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch (_) {}
      this.activeVoiceSource = null;
    }
    if (this.activeHtmlAudio) {
      try {
        this.activeHtmlAudio.pause();
        this.activeHtmlAudio.currentTime = 0;
      } catch (_) {}
      this.activeHtmlAudio = null;
    }
  }

  _loadVoiceBuffer(clipId) {
    if (this.voiceBuffers.has(clipId)) return Promise.resolve(this.voiceBuffers.get(clipId));
    if (this.voiceLoading.has(clipId)) return this.voiceLoading.get(clipId);
    const ctx = this.ensureContext();
    if (!ctx || typeof fetch !== 'function') return Promise.resolve(null);

    const url = `./assets/voices/${clipId}.mp3`;
    const p = fetch(url)
      .then((res) => (res.ok ? res.arrayBuffer() : null))
      .then((buf) => {
        if (!buf) return null;
        return new Promise((resolve) => {
          const done = (decoded) => {
            if (decoded) this.voiceBuffers.set(clipId, decoded);
            resolve(decoded || null);
          };
          try {
            const ret = ctx.decodeAudioData(buf, done, () => resolve(null));
            if (ret && typeof ret.then === 'function') ret.then(done).catch(() => resolve(null));
          } catch (_) {
            resolve(null);
          }
        });
      })
      .catch(() => null)
      .finally(() => this.voiceLoading.delete(clipId));

    this.voiceLoading.set(clipId, p);
    return p;
  }

  preloadVoices(clipIds = []) {
    if (!this.prefs.voice || typeof fetch !== 'function') return;
    clipIds.forEach((id) => {
      if (!this.voiceBuffers.has(id)) this._loadVoiceBuffer(id);
    });
  }

  playVoice(clipId) {
    if (!this.prefs.voice || !clipId) return false;
    this.stopVoice();
    const ctx = this.ensureContext();
    const playBuf = (buffer) => {
      if (!buffer || !this.prefs.voice) return;
      this.stopVoice();
      const c = this.ensureContext();
      if (!c) return;
      try {
        const src = c.createBufferSource();
        src.buffer = buffer;
        const gain = c.createGain();
        gain.gain.value = 1.25;
        src.connect(gain);
        gain.connect(c.destination);
        this.activeVoiceSource = src;
        src.onended = () => {
          if (this.activeVoiceSource === src) this.activeVoiceSource = null;
        };
        src.start(0);
      } catch (_) {}
    };

    if (ctx && this.voiceBuffers.has(clipId)) {
      playBuf(this.voiceBuffers.get(clipId));
      return true;
    }

    if (ctx && typeof fetch === 'function') {
      this._loadVoiceBuffer(clipId).then((buf) => {
        if (buf) {
          playBuf(buf);
        } else {
          this._playVoiceHtmlFallback(clipId);
        }
      });
      return true;
    }

    this._playVoiceHtmlFallback(clipId);
    return true;
  }

  _playVoiceHtmlFallback(clipId) {
    if (typeof Audio === 'undefined') return;
    try {
      this.stopVoice();
      const el = new Audio(`./assets/voices/${clipId}.mp3`);
      el.volume = 1.0;
      this.activeHtmlAudio = el;
      el.play().catch(() => {});
    } catch (_) {}
  }

  matchHumanClip(text) {
    if (!text) return null;
    if (/四花色开局/.test(text)) return 'sp_start_4';
    if (/双花色开局/.test(text)) return 'sp_start_2';
    if (/单花色开局/.test(text)) return 'sp_start_1';
    if (/发牌啦/.test(text)) return 'sp_deal';
    if (/8副牌全部收齐|大获全胜/.test(text)) return 'sp_win';
    const mSuit = text.match(/收齐第([1-7])副/);
    if (mSuit) return `sp_suit_${mSuit[1]}`;
    if (/建议把第\d+列/.test(text)) return 'sp_hint_move';
    if (/没有可移的牌|发牌吧/.test(text)) return 'sp_hint_deal';
    if (/死胡同|悔牌退回/.test(text)) return 'sp_deadend';

    // 拖拉机真人配音映射
    if (/新一局开始/.test(text)) return 'tr_new_round';
    if (/妈妈坐庄.*扣底/.test(text)) return 'tr_bury_start';
    if (/扣底完成.*妈妈先出/.test(text)) return 'tr_bury_done';
    if (/出拖拉机/.test(text)) return 'tr_tractor';
    if (/主牌杀/.test(text)) return 'tr_trump_cut';
    if (/大王管上|出大王/.test(text)) return 'tr_big_joker';
    if (/甩牌被压/.test(text)) return 'tr_throw_fail';
    if (/甩牌/.test(text)) return 'tr_throw';
    if (/出对子/.test(text)) return 'tr_pair';
    if (/帮妈妈选好|点出牌就行/.test(text)) return 'tr_hint';
    if (/恭喜妈妈赢/.test(text)) return 'tr_win';
    if (/没关系.*继续加油/.test(text)) return 'tr_lose';
    return null;
  }

  /* ================== 温柔中文语音播报（优先真人配音） ================== */
  initSpeechVoice() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const pick = () => {
      const voices = window.speechSynthesis.getVoices() || [];
      this.zhVoice =
        voices.find((v) => v.lang.startsWith('zh') && /Tingting|Mei-Jia|Xiaoxiao|female|女/i.test(v.name)) ||
        voices.find((v) => v.lang === 'zh-CN') ||
        voices.find((v) => v.lang.startsWith('zh')) ||
        null;
    };
    pick();
    window.speechSynthesis.onvoiceschanged = pick;
  }

  speak(text, explicitClipId = null) {
    if (!this.prefs.voice) return;
    const clipId = explicitClipId || this.matchHumanClip(text);
    if (clipId) {
      this.playVoice(clipId);
      return;
    }
    if (!text) return;
    // 在原生安卓 App 里直接调用系统中文语音播报（仅兜底极少数动态提示）
    if (typeof window !== 'undefined' && window.AndroidVoice && typeof window.AndroidVoice.speak === 'function') {
      try {
        window.AndroidVoice.speak(text);
        return;
      } catch (_) {}
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      const synth = window.speechSynthesis;
      if (synth.speaking || synth.pending) {
        synth.cancel();
      }
      if (synth.paused) {
        synth.resume();
      }
      clearTimeout(this._speakTimer);
      this._speakTimer = setTimeout(() => {
        try {
          const utter = new SpeechSynthesisUtterance(text);
          utter.lang = 'zh-CN';
          utter.rate = 0.94;
          utter.pitch = 1.04;
          utter.volume = 1.0;
          if (this.zhVoice) utter.voice = this.zhVoice;
          synth.resume();
          synth.speak(utter);
        } catch (_) {}
      }, 60);
    } catch (_) {}
  }
}

export const audio = new AudioEngine();
