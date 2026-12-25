/**
 * 离线音频引擎 v6：
 * 4 种精选耐听背景音乐风格（轻柔温暖钢琴 / 轻快棋牌小调 / 温润江南笛韵 / 舒缓轻雨声）
 * + 纸牌音效 + 温柔中文语音播报
 */

const STORAGE_KEY = 'mom_cards_audio_prefs_v2';

export const MUSIC_STYLES = [
  { id: 'piano',  label: '🎹 轻柔钢琴' },
  { id: 'lounge', label: '🎷 棋牌轻爵士' },
  { id: 'flute',  label: '🎋 江南笛韵' },
  { id: 'rain',   label: '🌧️ 舒缓雨声' }
];

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicTimer = null;
    this.rainNode = null;
    this.rainGain = null;
    this.stepIdx = 0;
    this.zhVoice = null;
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
    this.ensureContext();
    if (this.prefs.music && !this.musicTimer && !this.rainNode) {
      this.startMusic();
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
      this.playFeltPianoNote(chord[0] / 2, 0.042, 2.8);
    }
    this.playFeltPianoNote(freq, pos === 4 ? 0.045 : 0.032, 2.1);
    return pos === 7 ? 900 : 620;
  }

  playFeltPianoNote(freq, vol = 0.036, dur = 2.0) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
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
      // 轻柔行走贝斯
      this.playFeltPianoNote(beat === 0 ? bar.bass : bar.bass * 1.25, 0.04, 0.85);
    }
    if (beat === 0) {
      // 柔和电钢琴和弦垫底
      bar.chord.forEach((f, i) => {
        setTimeout(() => this.playFeltPianoNote(f, 0.017, 1.5), i * 28);
      });
    }
    const melFreq = bar.mel[beat];
    if (melFreq > 0) {
      this.playFeltPianoNote(melFreq, 0.028, 0.95);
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
    gain.gain.linearRampToValueAtTime(0.028, now + 0.18);
    gain.gain.setValueAtTime(0.024, now + Math.max(0.22, durSec - 0.2));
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
    gain.gain.linearRampToValueAtTime(0.06, ctx.currentTime + 1.0);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();

    this.rainNode = src;
    this.rainGain = gain;
  }

  /* ================== 纸牌音效 ================== */
  playCardTap() {
    if (!this.prefs.sfx) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.06);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.08);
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

  /* ================== 温柔中文语音播报 ================== */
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

  speak(text) {
    if (!this.prefs.voice) return;
    // 在原生安卓 App 里直接调用系统中文语音播报（更清晰稳定！）
    if (typeof window !== 'undefined' && window.AndroidVoice && typeof window.AndroidVoice.speak === 'function') {
      try {
        window.AndroidVoice.speak(text);
        return;
      } catch (_) {}
    }
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'zh-CN';
      utter.rate = 0.94;
      utter.pitch = 1.04;
      utter.volume = 0.95;
      if (this.zhVoice) utter.voice = this.zhVoice;
      window.speechSynthesis.speak(utter);
    } catch (_) {}
  }
}

export const audio = new AudioEngine();
