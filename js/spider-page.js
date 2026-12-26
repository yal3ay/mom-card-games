/**
 * 独立《蜘蛛纸牌》旗舰动效智力专页主控
 */
import { audio } from './audio.js?v=26';
import { SpiderGame } from './spider.js?v=30';
import { ICONS } from './icons.js?v=12';
import { fx } from './fx.js?v=19';

const FOUR_COLOR_KEY = 'mom_spider_four_color_v1';

class SpiderStandaloneApp {
  constructor() {
    if (window.navigator.standalone || window.matchMedia?.('(display-mode: standalone)').matches || window.matchMedia?.('(display-mode: fullscreen)').matches) {
      document.documentElement.classList.add('ios-standalone');
    }

    // 锁死顶栏/底栏等外框防整页晃动，同时保留牌桌区域（长列叠牌时）与弹窗内部丝滑纵向滚动
    document.addEventListener(
      'touchmove',
      (e) => {
        if (!e.target?.closest?.('.spider-tableau, .modal-body')) {
          e.preventDefault();
        }
      },
      { passive: false }
    );
    this.toastTimer = null;
    this.modalDismissible = true;
    this.forceLandscape = false;
    this.fourColor = localStorage.getItem(FOUR_COLOR_KEY) === '1';
    document.body.classList.toggle('four-color-mode', this.fourColor);

    this.spider = new SpiderGame(this);

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    this.initModals();
    this.initControls();
    this.spider.enter();
    this.spider.startTimer();

    // iPhone Safari 音频解锁：监听 touchstart / touchend / click，确保第一次碰屏幕立刻唤醒音乐与音效！
    const unlockAudio = () => {
      this.enterFullscreenSilent();
      audio.unlockAndStartMusic();
      if (audio.ctx && audio.ctx.state === 'running') {
        window.removeEventListener('touchend', unlockAudio);
        window.removeEventListener('click', unlockAudio);
        window.removeEventListener('pointerdown', unlockAudio);
      }
    };
    window.addEventListener('pointerdown', unlockAudio);
    window.addEventListener('touchend', unlockAudio);
    window.addEventListener('click', unlockAudio);

    const onResize = () => {
      if (window.innerWidth > window.innerHeight && this.forceLandscape) {
        this.applyForceLandscape(false);
      } else if (this.forceLandscape) {
        this.applyForceLandscape(true);
      }
      this.spider.render();
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', () => setTimeout(onResize, 120));
  }

  applyForceLandscape(on) {
    this.forceLandscape = on;
    const app = document.getElementById('app');
    document.body.classList.toggle('force-landscape', on);
    if (app) {
      if (on) {
        app.style.width = `${window.innerHeight}px`;
        app.style.height = `${window.innerWidth}px`;
      } else {
        app.style.width = '';
        app.style.height = '';
      }
    }
    this.syncLandscapeBtn();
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
    if (btn) btn.textContent = this.forceLandscape ? '退回竖屏' : '横屏';
  }

  initControls() {
    document.getElementById('spider-btn-landscape')?.addEventListener('click', async () => {
      if (this.forceLandscape) {
        this.applyForceLandscape(false);
        this.showToast('已切回竖屏模式');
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
      this.applyForceLandscape(true);
      this.showToast('已铺满横屏大牌，点“退回竖屏”随时可切回');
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

      makeBtn(ICONS.cards, () => `四色区分花色：${this.fourColor ? '已开启（绿梅花·蓝方块）' : '经典红黑'}`, () => {
        this.fourColor = !this.fourColor;
        document.body.classList.toggle('four-color-mode', this.fourColor);
        localStorage.setItem(FOUR_COLOR_KEY, this.fourColor ? '1' : '0');
        this.showToast(this.fourColor ? '已开启四色花色，四花色更好认' : '已切回经典红黑双色');
      });
      makeBtn(ICONS.music, () => `音乐风格：${audio.getStyleLabel()}（点击切换）`, () => {
        const next = audio.cycleMusicStyle();
        this.showToast(`已切换音乐：${next.label}`);
      });
      makeBtn(ICONS.music, () => `背景音乐：${audio.prefs.music ? '已开启' : '已关闭'}`, () => audio.toggle('music'));
      makeBtn(ICONS.voice, () => `中文语音：${audio.prefs.voice ? '已开启' : '已关闭'}`, () => audio.toggle('voice'));
      makeBtn(ICONS.sfx, () => `打击音效：${audio.prefs.sfx ? '已开启' : '已关闭'}`, () => audio.toggle('sfx'));
      makeBtn(ICONS.fullscreen, () => '安装到手机桌面（全屏独立 App）', () => {
        this.showModal({
          title: '安装《蜘蛛纸牌》为全屏独立 App',
          html: `
            <p style="margin-top:0;">添加到桌面后点开就是<strong>100% 整屏无浏览器栏</strong>，而且<strong>竖屏横屏随手机旋转自动铺满</strong>：</p>
            <ul style="padding-left:20px;line-height:1.8;">
              <li><strong>iPhone / iPad（Safari）</strong>：点底部<strong>“分享”按钮</strong>（方框向上箭头）→ 往下滑点<strong>“添加到主屏幕”</strong> → 点<strong>“添加”</strong>。</li>
              <li><strong>安卓手机（Chrome）</strong>：点右上角<strong>“⋮”</strong> → <strong>“添加到主屏幕”</strong>。</li>
            </ul>
          `,
          buttons: [{ label: '我知道了', primary: true }]
        });
      });

      const rec = this.spider.records;
      const statsDiv = document.createElement('div');
      statsDiv.className = 'reward-box win';
      statsDiv.innerHTML = `累计通关 <strong>${rec.wins}</strong> 局 · 最高分 <strong>${rec.bestScore}</strong> · 最快 <strong>${rec.bestSec ? this.spider.formatTime(rec.bestSec) : '--:--'}</strong>`;
      wrap.appendChild(statsDiv);

      this.showModal({
        title: '设置与个人战绩',
        node: wrap,
        buttons: [
          { label: '重玩本局', primary: false, onClick: () => this.spider.replaySameDeal() },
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
    fx.fireworksShow();
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__spiderApp = new SpiderStandaloneApp();
});
