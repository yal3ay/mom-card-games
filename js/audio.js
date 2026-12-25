/**
 * 离线音频引擎：古筝五声音阶背景音乐 + 纸牌音效 + 温柔中文语音播报
 * 完全不依赖外部音频链接，iPad / 安卓离线即开即响
 */

const STORAGE_KEY = 'mom_cards_audio_prefs';

class AudioEngine {
  constructor() {
    this.ctx = null;
    this.musicTimer = null;
    this.noteIndex = 0;
    this.zhVoice = null;
    this.prefs = {
      music: true,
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

  ensureContext() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlockAndStartMusic() {
    this.ensureContext();
    if (this.prefs.music && !this.musicTimer) {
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

  /* ---------- 轻柔古筝五声音阶循环背景音乐 ---------- */
  startMusic() {
    if (this.musicTimer || !this.prefs.music) return;
    // 经典舒缓中国五声音阶旋律（C大调宫商角徵羽，温润典雅）
    const melody = [
      { f: 523.25, d: 1.0 }, // C5
      { f: 587.33, d: 0.75 }, // D5
      { f: 659.25, d: 1.25 }, // E5
      { f: 783.99, d: 1.0 }, // G5
      { f: 659.25, d: 0.75 }, // E5
      { f: 587.33, d: 1.25 }, // D5
      { f: 523.25, d: 1.0 }, // C5
      { f: 440.00, d: 1.25 }, // A4
      { f: 392.00, d: 1.5 }, // G4
      { f: 440.00, d: 0.75 }, // A4
      { f: 523.25, d: 1.0 }, // C5
      { f: 659.25, d: 1.0 }, // E5
      { f: 587.33, d: 1.5 }, // D5
      { f: 0, d: 0.75 },      // 留白呼吸
      { f: 659.25, d: 0.75 }, // E5
      { f: 783.99, d: 1.0 }, // G5
      { f: 880.00, d: 1.25 }, // A5
      { f: 783.99, d: 1.0 }, // G5
      { f: 659.25, d: 1.0 }, // E5
      { f: 587.33, d: 0.75 }, // D5
      { f: 523.25, d: 1.75 }, // C5
      { f: 0, d: 1.0 }
    ];

    const playNext = () => {
      if (!this.prefs.music) {
        this.musicTimer = null;
        return;
      }
      const step = melody[this.noteIndex % melody.length];
      this.noteIndex++;
      if (step.f > 0) {
        this.playGuzhengPluck(step.f, 0.045);
        // 偶尔加低八度柔和和声
        if (this.noteIndex % 4 === 1) {
          this.playGuzhengPluck(step.f / 2, 0.025);
        }
      }
      this.musicTimer = setTimeout(playNext, step.d * 780);
    };

    playNext();
  }

  stopMusic() {
    if (this.musicTimer) {
      clearTimeout(this.musicTimer);
      this.musicTimer = null;
    }
  }

  playGuzhengPluck(freq, volume = 0.05) {
    const ctx = this.ensureContext();
    if (!ctx || ctx.state !== 'running') return;
    const now = ctx.currentTime;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    osc1.type = 'triangle';
    osc2.type = 'sine';
    osc1.frequency.setValueAtTime(freq, now);
    osc2.frequency.setValueAtTime(freq * 2, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(freq * 4, now);
    filter.frequency.exponentialRampToValueAtTime(freq * 1.2, now + 1.4);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.2);

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 2.3);
    osc2.stop(now + 2.3);
  }

  /* ---------- 纸牌音效 ---------- */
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
    // 轻柔刷牌声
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
      setTimeout(() => this.playGuzhengPluck(f, 0.09), idx * 95);
    });
  }

  playWin() {
    if (!this.prefs.sfx) return;
    const notes = [523.25, 659.25, 783.99, 880, 1046.5, 1318.5];
    notes.forEach((f, idx) => {
      setTimeout(() => this.playGuzhengPluck(f, 0.11), idx * 120);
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

  /* ---------- 温柔中文语音播报 ---------- */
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
