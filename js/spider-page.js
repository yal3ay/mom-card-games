/**
 * 独立《妈妈的蜘蛛纸牌》专页主控
 */
import { audio } from './audio.js?v=12';
import { SpiderGame } from './spider.js?v=15';
import { ICONS } from './icons.js?v=12';

class SpiderStandaloneApp {
  constructor() {
    this.toastTimer = null;
    this.modalDismissible = true;
    this.forceLandscape = false;
    this.spider = new SpiderGame(this);

    this.initModals();
    this.initControls();
    this.spider.enter();

    const unlockOnce = () => {
      this.enterFullscreenSilent();
      audio.unlockAndStartMusic();
      window.removeEventListener('pointerdown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce);

    const onResize = () => {
      if (window.innerWidth > window.innerHeight && this.forceLandscape) {
        this.forceLandscape = false;
        document.body.classList.remove('force-landscape');
        this.syncLandscapeBtn();
      }
      this.spider.render();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
  }

  enterFullscreenSilent() {
    const doc = document;
    const el = doc.documentElement;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) Promise.resolve(req.call(el)).then(() => setTimeout(() => this.spider.render(), 140)).catch(() => {});
  }

  syncLandscapeBtn() {
    const btn = document.getElementById('spider-btn-landscape');
    if (btn) btn.textContent = this.forceLandscape ? '竖屏' : '横屏大牌';
  }

  initControls() {
    document.getElementById('spider-btn-landscape')?.addEventListener('click', async () => {
      if (this.forceLandscape) {
        this.forceLandscape = false;
        document.body.classList.remove('force-landscape');
        this.syncLandscapeBtn();
        setTimeout(() => this.spider.render(), 80);
        return;
      }
      if (window.innerWidth > window.innerHeight) {
        this.showToast('当前已经是横屏大牌模式啦');
        return;
      }
      if (screen.orientation?.lock) {
        try {
          await screen.orientation.lock('landscape');
          setTimeout(() => this.spider.render(), 120);
          return;
        } catch (_) {}
      }
      this.forceLandscape = true;
      document.body.classList.add('force-landscape');
      this.syncLandscapeBtn();
      this.showToast('已切换横屏大牌模式，请把手机横过来拿');
      setTimeout(() => this.spider.render(), 80);
    });

    document.getElementById('spider-btn-audio')?.addEventListener('click', () => {
      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';
      wrap.style.gap = '10px';

      const makeBtn = (iconSvg, getLabel, onClick) => {
        const btn = document.createElement('button');
        btn.className = 'pill-toggle settings-row-btn';
        const refresh = () => { btn.innerHTML = `${iconSvg}<span>${getLabel()}</span>`; };
        refresh();
        btn.addEventListener('click', () => { onClick(); refresh(); });
        wrap.appendChild(btn);
      };

      makeBtn(ICONS.music, () => `音乐风格：${audio.getStyleLabel()}（点击切换）`, () => {
        const next = audio.cycleMusicStyle();
        this.showToast(`已切换音乐：${next.label}`);
      });
      makeBtn(ICONS.music, () => `背景音乐：${audio.prefs.music ? '已开启' : '已关闭'}`, () => audio.toggle('music'));
      makeBtn(ICONS.voice, () => `中文语音：${audio.prefs.voice ? '已开启' : '已关闭'}`, () => audio.toggle('voice'));
      makeBtn(ICONS.sfx, () => `出牌音效：${audio.prefs.sfx ? '已开启' : '已关闭'}`, () => audio.toggle('sfx'));

      this.showModal({
        title: '音乐与声音设置',
        node: wrap,
        buttons: [
          { label: '玩法说明', primary: false, onClick: () => this.spider.showHelp() },
          { label: '完成', primary: true }
        ]
      });
    });
  }

  goHome() {
    this.spider.newGame(this.spider.suitsCount);
  }

  initModals() {
    const backdrop = document.getElementById('modal-backdrop');
    document.getElementById('modal-close-btn').addEventListener('click', () => {
      if (this.modalDismissible) this.closeModal();
    });
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop && this.modalDismissible) this.closeModal();
    });
  }

  showModal({ title, html, node, buttons = [], dismissible = true }) {
    this.modalDismissible = dismissible;
    const backdrop = document.getElementById('modal-backdrop');
    const closeBtn = document.getElementById('modal-close-btn');
    if (closeBtn) closeBtn.classList.toggle('hidden', !dismissible);
    document.getElementById('modal-title').textContent = title || '提示';
    const body = document.getElementById('modal-body');
    body.innerHTML = '';
    if (node) body.appendChild(node);
    else body.innerHTML = html || '';

    const footer = document.getElementById('modal-footer');
    footer.innerHTML = '';
    footer.classList.toggle('modal-footer-big', !dismissible);
    buttons.forEach((b) => {
      const btn = document.createElement('button');
      btn.className = b.primary ? 'btn-play-primary' : 'btn-play-secondary';
      btn.style.height = '42px';
      btn.style.fontSize = '17px';
      btn.style.minWidth = '100px';
      btn.textContent = b.label;
      btn.addEventListener('click', () => {
        this.closeModal();
        if (b.onClick) b.onClick();
      });
      footer.appendChild(btn);
    });
    backdrop.classList.remove('hidden');
  }

  closeModal() {
    document.getElementById('modal-backdrop').classList.add('hidden');
  }

  showToast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
  }

  launchConfetti() {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    canvas.classList.remove('hidden');
    canvas.width = window.innerWidth;
    canvas.height = window.innerHeight;
    const ctx = canvas.getContext('2d');
    const colors = ['#f6d36b', '#e63946', '#ff9f1c', '#2ec4b6', '#ffffff'];
    const pieces = Array.from({ length: 100 }, () => ({
      x: Math.random() * canvas.width, y: -20 - Math.random() * 160,
      w: 8 + Math.random() * 8, h: 6 + Math.random() * 6,
      vx: (Math.random() - 0.5) * 4, vy: 3 + Math.random() * 5,
      rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));
    let frame = 0;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.color; ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); ctx.restore();
      });
      if (++frame < 150) requestAnimationFrame(tick);
      else canvas.classList.add('hidden');
    };
    tick();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__spiderApp = new SpiderStandaloneApp();
});
