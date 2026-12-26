/**
 * 高帧率 60fps 打击感与爆炸粒子特效引擎（Canvas + 震屏 + 手机触觉微震）
 */

class ImpactFX {
  constructor() {
    this.canvas = null;
    this.ctx = null;
    this.particles = [];
    this.rings = [];
    this.slashes = [];
    this.running = false;
  }

  ensureCanvas() {
    if (!this.canvas) {
      this.canvas = document.getElementById('confetti-canvas');
    }
    if (!this.canvas) return null;
    const appEl = document.getElementById('app');
    const w = appEl?.clientWidth || window.innerWidth;
    const h = appEl?.clientHeight || window.innerHeight;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.canvas.classList.remove('hidden');
    if (!this.ctx) this.ctx = this.canvas.getContext('2d');
    return { w, h };
  }

  ensureIosHaptic() {
    if (this._iosHapticLabel || typeof document === 'undefined') return this._iosHapticLabel;
    try {
      const label = document.createElement('label');
      label.setAttribute('aria-hidden', 'true');
      label.style.position = 'fixed';
      label.style.top = '-999px';
      label.style.left = '-999px';
      label.style.opacity = '0';
      label.style.pointerEvents = 'none';
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.setAttribute('switch', '');
      label.appendChild(input);
      document.body.appendChild(label);
      this._iosHapticLabel = label;
    } catch (_) {}
    return this._iosHapticLabel;
  }

  /* 统一触觉马达：安卓走 navigator.vibrate，iPhone Safari 17.4+ 走原生 Taptic Engine switch 触发！ */
  vibrate(pattern) {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(pattern);
        return;
      }
      // iPhone Taptic Engine 触觉反馈
      const label = this.ensureIosHaptic();
      if (!label) return;
      const pulses = Array.isArray(pattern) ? Math.min(3, Math.ceil(pattern.length / 2)) : 1;
      for (let i = 0; i < pulses; i++) {
        setTimeout(() => {
          try { label.click(); } catch (_) {}
        }, i * 75);
      }
    } catch (_) {}
  }

  hapticTick() {
    this.vibrate(10);
  }

  shakeScreen(heavy = false) {
    const app = document.getElementById('app');
    if (!app) return;
    app.classList.remove('fx-shake-sm', 'fx-shake-lg');
    void app.offsetWidth;
    app.classList.add(heavy ? 'fx-shake-lg' : 'fx-shake-sm');
    clearTimeout(this._shakeTimer);
    this._shakeTimer = setTimeout(() => {
      app.classList.remove('fx-shake-sm', 'fx-shake-lg');
    }, heavy ? 460 : 280);
  }

  flashScreen(color = 'rgba(255, 224, 118, 0.28)') {
    const flash = document.getElementById('fx-screen-flash');
    if (!flash) return;
    flash.style.background = `radial-gradient(circle, ${color} 0%, transparent 72%)`;
    flash.classList.remove('hidden', 'flash-run');
    void flash.offsetWidth;
    flash.classList.add('flash-run');
    clearTimeout(this._flashTimer);
    this._flashTimer = setTimeout(() => flash.classList.add('hidden'), 360);
  }

  /* 1. 普通出牌微光环 + 木屑金点 */
  cardSlam(normX = 0.5, normY = 0.48) {
    const dim = this.ensureCanvas();
    if (!dim) return;
    const x = dim.w * normX;
    const y = dim.h * normY;
    this.rings.push({ x, y, r: 10, maxR: 54, alpha: 0.65, width: 3, color: '#ffe588' });
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * 3.2;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        size: 2.2 + Math.random() * 2.4, color: '#ffea9c',
        alpha: 1, decay: 0.045, gravity: 0.06, shape: 'dot'
      });
    }
    this.vibrate(14);
    this.startLoop();
  }

  /* 1b. 收牌槽位精准金光火花（13张牌逐张归位时在收牌架处炸开！） */
  suitSlotBurst(normX = 0.5, normY = 0.14, big = false) {
    const dim = this.ensureCanvas();
    if (!dim) return;
    const x = dim.w * normX;
    const y = dim.h * normY;
    this.rings.push({
      x,
      y,
      r: 6,
      maxR: big ? 84 : 30,
      alpha: big ? 0.92 : 0.55,
      width: big ? 4 : 2,
      color: big ? '#ffe066' : '#fff0a8'
    });
    const count = big ? 26 : 6;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = (big ? 2.4 : 1.1) + Math.random() * (big ? 5.2 : 2.3);
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        size: (big ? 3.2 : 1.8) + Math.random() * 2.2,
        color: i % 3 === 0 ? '#ffffff' : i % 2 === 0 ? '#ffe066' : '#ff9f43',
        alpha: 1,
        decay: big ? 0.026 : 0.055,
        gravity: 0.07,
        shape: big && i % 2 === 0 ? 'star' : 'dot'
      });
    }
    this.startLoop();
  }

  /* 2. 主牌杀 / 大王压制：金红斩击 + 双冲击波 + 火星四溅 + 震屏 */
  trumpCutExplosion() {
    const dim = this.ensureCanvas();
    if (!dim) return;
    const x = dim.w * 0.5;
    const y = dim.h * 0.43;

    this.shakeScreen(false);
    this.flashScreen('rgba(255, 86, 64, 0.32)');
    this.vibrate([45, 25, 65]);

    this.rings.push({ x, y, r: 12, maxR: 135, alpha: 0.95, width: 6, color: '#ffd966' });
    this.rings.push({ x, y, r: 6, maxR: 98, alpha: 0.85, width: 4, color: '#ff4d4f' });
    this.slashes.push({ x, y, len: 165, angle: -0.58, alpha: 1, color: '#fff2b0' });
    this.slashes.push({ x, y, len: 140, angle: 0.52, alpha: 0.9, color: '#ff6b57' });

    const palette = ['#fff2a8', '#ffd24c', '#ff6d3b', '#ff3b30', '#ffffff'];
    for (let i = 0; i < 44; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 2.8 + Math.random() * 7.5;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.2,
        size: 3 + Math.random() * 4.5,
        color: palette[Math.floor(Math.random() * palette.length)],
        alpha: 1, decay: 0.022 + Math.random() * 0.015, gravity: 0.14,
        shape: i % 3 === 0 ? 'star' : 'spark'
      });
    }
    this.startLoop();
  }

  /* 3. 拖拉机 / 甩牌：重磅三层金红爆裂 + 火焰星爆 + 强震屏 */
  tractorExplosion() {
    const dim = this.ensureCanvas();
    if (!dim) return;
    const x = dim.w * 0.5;
    const y = dim.h * 0.42;

    this.shakeScreen(true);
    this.flashScreen('rgba(255, 206, 72, 0.42)');
    this.vibrate([50, 30, 90, 25, 60]);

    this.rings.push({ x, y, r: 14, maxR: 180, alpha: 1, width: 8, color: '#ffe066' });
    this.rings.push({ x, y, r: 8, maxR: 135, alpha: 0.95, width: 5, color: '#ff7a29' });
    this.rings.push({ x, y, r: 4, maxR: 92, alpha: 0.9, width: 4, color: '#ffffff' });

    const palette = ['#fff6bd', '#ffd84d', '#ff9f1c', '#ff4d4f', '#ffffff'];
    for (let i = 0; i < 68; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3.2 + Math.random() * 9.5;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 1.5,
        size: 3.5 + Math.random() * 5.2,
        color: palette[Math.floor(Math.random() * palette.length)],
        alpha: 1, decay: 0.018 + Math.random() * 0.014, gravity: 0.13,
        shape: i % 2 === 0 ? 'star' : 'spark'
      });
    }
    this.startLoop();
  }

  /* 4. 单轮大把抓分（>=15分）：金色星币飞溅爆发 */
  pointsBurst() {
    const dim = this.ensureCanvas();
    if (!dim) return;
    const x = dim.w * 0.5;
    const y = dim.h * 0.45;
    this.flashScreen('rgba(255, 215, 80, 0.25)');
    this.vibrate([30, 20, 45]);

    this.rings.push({ x, y, r: 10, maxR: 120, alpha: 0.9, width: 5, color: '#ffd85d' });
    const palette = ['#fff3a6', '#ffd644', '#ffb703', '#ffe999'];
    for (let i = 0; i < 42; i++) {
      const a = -Math.PI + Math.random() * Math.PI * 2;
      const sp = 2.4 + Math.random() * 6.5;
      this.particles.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 2.6,
        size: 4 + Math.random() * 4.5,
        color: palette[Math.floor(Math.random() * palette.length)],
        alpha: 1, decay: 0.018 + Math.random() * 0.012, gravity: 0.16,
        shape: 'coin'
      });
    }
    this.startLoop();
  }

  /* 5. 胜利 / 升级 / 签到：多波次全屏绚丽烟花大绽放 */
  fireworksShow() {
    const dim = this.ensureCanvas();
    if (!dim) return;
    this.vibrate([40, 30, 60, 30, 100]);

    const bursts = [
      { rx: 0.28, ry: 0.28, delay: 0 },
      { rx: 0.72, ry: 0.26, delay: 220 },
      { rx: 0.50, ry: 0.22, delay: 460 },
      { rx: 0.30, ry: 0.42, delay: 740 },
      { rx: 0.70, ry: 0.40, delay: 980 }
    ];
    const palettes = [
      ['#ffe57f', '#ff9f1c', '#ffffff'],
      ['#ff6b8b', '#ffd166', '#ffffff'],
      ['#5ce1e6', '#ffe066', '#ffffff']
    ];

    bursts.forEach((b, idx) => {
      setTimeout(() => {
        const d = this.ensureCanvas();
        if (!d) return;
        const x = d.w * b.rx;
        const y = d.h * b.ry;
        const pal = palettes[idx % palettes.length];
        this.rings.push({ x, y, r: 8, maxR: 110, alpha: 0.9, width: 4, color: pal[0] });
        for (let i = 0; i < 42; i++) {
          const a = (Math.PI * 2 * i) / 42 + (Math.random() - 0.5) * 0.14;
          const sp = 2.2 + Math.random() * 6.2;
          this.particles.push({
            x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
            size: 3 + Math.random() * 4,
            color: pal[i % pal.length],
            alpha: 1, decay: 0.016 + Math.random() * 0.01, gravity: 0.09,
            shape: i % 3 === 0 ? 'star' : 'dot'
          });
        }
        this.startLoop();
      }, b.delay);
    });
  }

  startLoop() {
    if (this.running) return;
    this.running = true;

    const frame = () => {
      if (!this.ctx || !this.canvas) {
        this.running = false;
        return;
      }
      const ctx = this.ctx;
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);

      // 绘制冲击波圆环
      for (let i = this.rings.length - 1; i >= 0; i--) {
        const rg = this.rings[i];
        rg.r += (rg.maxR - rg.r) * 0.18 + 2.5;
        rg.alpha -= 0.045;
        if (rg.alpha <= 0 || rg.r >= rg.maxR) {
          this.rings.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, rg.alpha);
        ctx.strokeStyle = rg.color;
        ctx.lineWidth = Math.max(1, rg.width * rg.alpha);
        ctx.beginPath();
        ctx.arc(rg.x, rg.y, rg.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // 绘制金红斩击光束
      for (let i = this.slashes.length - 1; i >= 0; i--) {
        const sl = this.slashes[i];
        sl.alpha -= 0.075;
        if (sl.alpha <= 0) {
          this.slashes.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.translate(sl.x, sl.y);
        ctx.rotate(sl.angle);
        ctx.globalAlpha = Math.max(0, sl.alpha);
        ctx.fillStyle = sl.color;
        ctx.beginPath();
        ctx.ellipse(0, 0, sl.len * (1.2 - sl.alpha * 0.3), 7 * sl.alpha, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 绘制爆炸粒子
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.vx *= 0.965;
        p.vy = p.vy * 0.965 + p.gravity;
        p.alpha -= p.decay;
        if (p.alpha <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.max(0, p.alpha);
        ctx.fillStyle = p.color;
        if (p.shape === 'spark') {
          ctx.strokeStyle = p.color;
          ctx.lineWidth = Math.max(1.5, p.size * 0.55);
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(p.x - p.vx * 2.2, p.y - p.vy * 2.2);
          ctx.stroke();
        } else if (p.shape === 'coin') {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#b87609';
          ctx.lineWidth = 1.2;
          ctx.stroke();
        } else if (p.shape === 'star') {
          ctx.translate(p.x, p.y);
          ctx.beginPath();
          for (let s = 0; s < 5; s++) {
            const ang = (s * 4 * Math.PI) / 5 - Math.PI / 2;
            const px = Math.cos(ang) * p.size * 1.25;
            const py = Math.sin(ang) * p.size * 1.25;
            if (s === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      }

      if (this.particles.length > 0 || this.rings.length > 0 || this.slashes.length > 0) {
        requestAnimationFrame(frame);
      } else {
        this.running = false;
        this.canvas.classList.add('hidden');
      }
    };

    requestAnimationFrame(frame);
  }
}

export const fx = new ImpactFX();
