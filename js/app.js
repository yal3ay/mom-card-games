/**
 * 应用主控：首页导航、一键横屏大字模式、四色区分、祝福语编辑、设置面板与离线 PWA
 */

import { audio } from './audio.js?v=6';
import { SpiderGame } from './spider.js?v=8';
import { TractorGame } from './tractor.js?v=8';
import { careerStats, MEDALS } from './stats.js?v=8';

const GREETING_KEY = 'mom_cards_greeting_v1';
const DISPLAY_KEY = 'mom_cards_display_v2';
const DEFAULT_GREETING = '祝亲爱的妈妈天天开心，笑口常开，越玩越年轻！';

class AppController {
  constructor() {
    this.screens = {
      home: document.getElementById('screen-home'),
      spider: document.getElementById('screen-spider'),
      tractor: document.getElementById('screen-tractor')
    };

    this.displayPrefs = {
      fourColor: false,
      forceLandscape: false
    };
    this.loadDisplayPrefs();

    this.toastTimer = null;
    this.deferredInstallPrompt = null;
    this.spider = new SpiderGame(this);
    this.tractor = new TractorGame(this);

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredInstallPrompt = e;
      const btn = document.getElementById('btn-show-install');
      if (btn) btn.textContent = '📲 一键安装到桌面App';
    });

    this.initGreeting();
    this.updateCareerUI();
    this.initRewardsAndCheckIn();
    this.initDisplayAndAudioToggles();
    this.initNavigation();
    this.initModals();
    this.registerPWA();

    const unlockOnce = () => {
      audio.unlockAndStartMusic();
      window.removeEventListener('pointerdown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce);

    // 设备真实旋转横屏时立即取消 CSS 强制旋转，绝不发生双重旋转！
    const handleViewportChange = () => {
      if (window.innerWidth > window.innerHeight && this.displayPrefs.forceLandscape) {
        this.displayPrefs.forceLandscape = false;
        document.body.classList.remove('force-landscape');
        this.syncLandscapeButtons();
      }
      this.refreshActiveGame();
    };
    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', () => setTimeout(handleViewportChange, 120));
  }

  loadDisplayPrefs() {
    try {
      const saved = JSON.parse(localStorage.getItem(DISPLAY_KEY) || 'null');
      if (saved) {
        this.displayPrefs.fourColor = Boolean(saved.fourColor);
      }
    } catch (_) {}
    document.body.classList.toggle('four-color-mode', this.displayPrefs.fourColor);
  }

  saveDisplayPrefs() {
    try {
      localStorage.setItem(DISPLAY_KEY, JSON.stringify({ fourColor: this.displayPrefs.fourColor }));
    } catch (_) {}
  }

  setForceLandscape(on, silent = false) {
    // 已经是真实横屏时，绝不叠加 CSS 旋转
    if (on && window.innerWidth > window.innerHeight) {
      on = false;
    }
    this.displayPrefs.forceLandscape = on;
    document.body.classList.toggle('force-landscape', on);
    this.syncLandscapeButtons();

    if (!silent) {
      this.showToast(on ? '已切换横屏大字模式，请把手机横过来拿！' : '已切回竖屏模式');
    }
    setTimeout(() => this.refreshActiveGame(), 80);
  }

  toggleFullscreen() {
    const doc = document;
    const el = doc.documentElement;
    const isFs = doc.fullscreenElement || doc.webkitFullscreenElement;
    if (!isFs) {
      const req = el.requestFullscreen || el.webkitRequestFullscreen;
      if (req) {
        Promise.resolve(req.call(el))
          .then(() => setTimeout(() => this.refreshActiveGame(), 120))
          .catch(() => this.showToast('当前内置浏览器不支持直接全屏，请用系统 Chrome/Safari 打开或安装到桌面'));
      } else {
        this.showToast('请用 Safari/Chrome 添加到主屏幕即可全屏运行');
      }
    } else {
      const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (exit) Promise.resolve(exit.call(doc)).catch(() => {});
    }
  }

  async toggleForceLandscape() {
    // 如果当前开启了 CSS 强制横屏 -> 切回竖屏
    if (this.displayPrefs.forceLandscape) {
      this.setForceLandscape(false);
      return;
    }

    // 如果当前已经是原生横屏 -> 解锁方向或提示
    if (window.innerWidth > window.innerHeight) {
      if (screen.orientation?.unlock) {
        try { screen.orientation.unlock(); } catch (_) {}
      }
      this.showToast('当前已经是系统真横屏啦！把手机竖着拿就会自动变竖屏');
      return;
    }

    // 竖屏状态下点击“横屏”：优先尝试系统原生真横屏（支持左右横拿），不支持再降级为 CSS 旋转
    if (screen.orientation?.lock) {
      try {
        await screen.orientation.lock('landscape');
        this.displayPrefs.forceLandscape = false;
        document.body.classList.remove('force-landscape');
        this.syncLandscapeButtons();
        this.showToast('已切换系统真横屏！');
        setTimeout(() => this.refreshActiveGame(), 120);
        return;
      } catch (_) {}
    }

    this.setForceLandscape(true);
  }

  syncLandscapeButtons() {
    const on = this.displayPrefs.forceLandscape;
    const html = on ? '🔄<span class="hide-xs"> 竖屏</span>' : '🔄<span class="hide-xs"> 横屏</span>';
    const homeBtn = document.getElementById('home-toggle-landscape');
    if (homeBtn) homeBtn.textContent = on ? '🔄 切回竖屏模式' : '🔄 切换横屏大字模式';
    const spBtn = document.getElementById('spider-btn-landscape');
    if (spBtn) spBtn.innerHTML = html;
    const trBtn = document.getElementById('tractor-btn-landscape');
    if (trBtn) trBtn.innerHTML = html;
  }

  toggleFourColor() {
    this.displayPrefs.fourColor = !this.displayPrefs.fourColor;
    document.body.classList.toggle('four-color-mode', this.displayPrefs.fourColor);
    this.saveDisplayPrefs();
    const homeBtn = document.getElementById('home-toggle-fourcolor');
    if (homeBtn) {
      homeBtn.dataset.active = String(this.displayPrefs.fourColor);
      const sp = homeBtn.querySelector('.state-txt');
      if (sp) sp.textContent = this.displayPrefs.fourColor ? '开' : '关';
    }
    this.showToast(this.displayPrefs.fourColor ? '已开启四色花色（黑桃黑·红桃红·梅花绿·方块蓝）' : '已切回经典红黑双色');
    return this.displayPrefs.fourColor;
  }

  refreshActiveGame() {
    if (this.screens.spider.classList.contains('active') && this.spider.columns.length) {
      this.spider.render();
    } else if (this.screens.tractor.classList.contains('active') && this.tractor.started) {
      this.tractor.renderAll();
    }
  }

  updateCareerUI() {
    const titleEl = document.getElementById('career-title');
    const ptsEl = document.getElementById('career-points');
    const flEl = document.getElementById('career-flowers');
    const winsEl = document.getElementById('career-wins');
    const lossesEl = document.getElementById('career-losses');
    const streakEl = document.getElementById('career-streak');
    if (titleEl) titleEl.textContent = careerStats.getTitle();
    if (ptsEl) ptsEl.textContent = String(careerStats.data.totalPoints);
    if (flEl) flEl.textContent = String(careerStats.data.flowers);
    if (winsEl) winsEl.textContent = String(careerStats.data.totalWins);
    if (lossesEl) lossesEl.textContent = String(careerStats.data.totalLosses);
    if (streakEl) streakEl.textContent = String(careerStats.data.winStreak);
  }

  initRewardsAndCheckIn() {
    document.getElementById('home-career-strip')?.addEventListener('click', () => this.showRewardsModal());

    // 每天第一次打开弹出暖心签到奖励
    if (careerStats.canCheckInToday()) {
      setTimeout(() => {
        if (!this.screens.home.classList.contains('active')) return;
        this.showModal({
          title: '🌸 妈妈每日开心签到！',
          html: `
            <p style="font-size:20px;text-align:center;margin:6px 0;">
              欢迎妈妈今天来玩纸牌！<br/>
              点下面按钮领取今日专属好礼：
            </p>
            <div class="reward-box win">
              🎁 <strong>+${50 + Math.min(50, careerStats.data.checkInDays * 10)} 荣誉积分</strong> · 🌺 <strong>+2 朵小红花</strong><br/>
              已累计开心打卡 <strong>${careerStats.data.checkInDays + 1}</strong> 天！
            </div>
          `,
          buttons: [
            {
              label: '🎉 开心领取奖励！',
              primary: true,
              onClick: () => {
                const res = careerStats.doDailyCheckIn();
                this.updateCareerUI();
                try {
                  audio.unlockAndStartMusic();
                  audio.playChime();
                  audio.speak('签到成功！送给妈妈小红花和积分，祝妈妈天天开心！');
                  this.launchConfetti();
                } catch (_) {}
                if (res) {
                  this.showToast(`🎉 签到成功！获得 +${res.bonusPts} 积分和 ${res.bonusFlowers} 朵小红花！`);
                }
              }
            }
          ]
        });
      }, 500);
    }
  }

  announceRewardExtras(res) {
    if (!res) return;
    if (res.questRewards?.length) {
      this.showToast(`🎯 完成今日任务：${res.questRewards[0]}`);
      try { audio.playChime(); } catch (_) {}
    }
    if (res.newMedals?.length) {
      const m = res.newMedals[0];
      setTimeout(() => {
        this.showToast(`🏅 恭喜解锁新勋章：${m.icon} ${m.name}（+2朵小红花）！`);
        try { audio.speak(`恭喜妈妈解锁新勋章，${m.name}！`); } catch (_) {}
      }, 1500);
    }
    this.updateCareerUI();
  }

  showRewardsModal() {
    const next = careerStats.getNextTitleInfo();
    const quests = careerStats.getDailyQuests();
    const pct = next.nextName ? Math.min(100, Math.round((careerStats.data.totalPoints / next.target) * 100)) : 100;

    const questsHtml = quests
      .map(
        (q) => `
        <div class="quest-row ${q.done ? 'done' : ''}">
          <div class="quest-title">${q.done ? '✅' : '🎯'} ${q.title}</div>
          <div class="quest-reward">${q.done ? '已领取' : `+${q.pts}分 · 🌺×${q.flowers} (${q.current}/${q.target})`}</div>
        </div>`
      )
      .join('');

    const medalsHtml = MEDALS.map((m) => {
      const unlocked = careerStats.data.unlockedMedals.includes(m.id);
      return `
        <div class="medal-card ${unlocked ? 'unlocked' : 'locked'}">
          <div class="medal-icon">${m.icon}</div>
          <div class="medal-name">${m.name}</div>
          <div class="medal-desc">${unlocked ? '已点亮 ✨' : m.desc}</div>
        </div>`;
    }).join('');

    this.showModal({
      title: '🏅 妈妈的荣誉奖章与今日任务',
      html: `
        <div class="reward-box win" style="margin-top:0;">
          <div style="font-size:21px;font-weight:900;">${careerStats.getTitle()}</div>
          <div>总积分 <strong>${careerStats.data.totalPoints}</strong> · 🌺 小红花 <strong>${careerStats.data.flowers}</strong> 朵 · 最高连胜 <strong>${careerStats.data.bestStreak}</strong> 局</div>
          ${
            next.nextName
              ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                 <div style="font-size:14px;margin-top:4px;">再攒 <strong>${next.need}</strong> 分即可晋升「${next.nextName}」！</div>`
              : `<div style="font-size:15px;margin-top:4px;">👑 已达到最高荣誉称号，妈妈太牛啦！</div>`
          }
        </div>
        <h4 style="margin:12px 0 6px;color:#f6d36b;">📋 今日小目标（完成自动发奖）</h4>
        <div class="quest-list">${questsHtml}</div>
        <h4 style="margin:12px 0 6px;color:#f6d36b;">🎖️ 荣誉勋章墙（${careerStats.data.unlockedMedals.length}/${MEDALS.length}）</h4>
        <div class="medal-grid">${medalsHtml}</div>
      `,
      buttons: [{ label: '继续赢大奖 ▶', primary: true }]
    });
  }

  initGreeting() {
    const el = document.getElementById('mom-greeting-text');
    const saved = localStorage.getItem(GREETING_KEY);
    el.textContent = saved || DEFAULT_GREETING;

    document.getElementById('btn-edit-greeting').addEventListener('click', () => {
      const current = el.textContent;
      const wrap = document.createElement('div');
      wrap.innerHTML = `
        <p style="margin-top:0;">写一句送给妈妈的专属祝福语，每次打开游戏都会看到：</p>
        <input type="text" class="greeting-input" id="greeting-input-field" maxlength="40" value="${current.replace(/"/g, '&quot;')}" />
      `;
      this.showModal({
        title: '🌸 修改给妈妈的祝福语',
        node: wrap,
        buttons: [
          { label: '取消', primary: false },
          {
            label: '保存祝福',
            primary: true,
            onClick: () => {
              const val = document.getElementById('greeting-input-field')?.value.trim();
              const finalTxt = val || DEFAULT_GREETING;
              el.textContent = finalTxt;
              localStorage.setItem(GREETING_KEY, finalTxt);
              this.showToast('专属祝福语已保存！');
            }
          }
        ]
      });
    });
  }

  initDisplayAndAudioToggles() {
    const map = [
      { id: 'home-toggle-music', key: 'music' },
      { id: 'home-toggle-voice', key: 'voice' }
    ];

    const syncButtons = () => {
      map.forEach(({ id, key }) => {
        const btn = document.getElementById(id);
        if (!btn) return;
        const on = audio.prefs[key];
        btn.dataset.active = String(on);
        const span = btn.querySelector('.state-txt');
        if (span) span.textContent = on ? '开' : '关';
      });
      const fcBtn = document.getElementById('home-toggle-fourcolor');
      if (fcBtn) {
        fcBtn.dataset.active = String(this.displayPrefs.fourColor);
        const sp = fcBtn.querySelector('.state-txt');
        if (sp) sp.textContent = this.displayPrefs.fourColor ? '开' : '关';
      }
      const styleBtn = document.getElementById('home-cycle-music-style');
      if (styleBtn) {
        styleBtn.textContent = `${audio.getStyleLabel()}（点换曲风）`;
      }
      this.syncLandscapeButtons();
    };

    document.getElementById('home-cycle-music-style')?.addEventListener('click', () => {
      const next = audio.cycleMusicStyle();
      syncButtons();
      this.showToast(`已切换背景音乐：${next.label}`);
    });

    map.forEach(({ id, key }) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        const on = audio.toggle(key);
        syncButtons();
        if (key === 'voice' && on) audio.speak('语音播报已打开');
      });
    });

    document.getElementById('home-toggle-fourcolor')?.addEventListener('click', () => {
      this.toggleFourColor();
      syncButtons();
    });

    document.getElementById('home-toggle-landscape')?.addEventListener('click', () => this.toggleForceLandscape());
    document.getElementById('spider-btn-landscape')?.addEventListener('click', () => this.toggleForceLandscape());
    document.getElementById('tractor-btn-landscape')?.addEventListener('click', () => this.toggleForceLandscape());
    document.getElementById('home-toggle-fullscreen')?.addEventListener('click', () => this.toggleFullscreen());
    document.getElementById('spider-btn-fullscreen')?.addEventListener('click', () => this.toggleFullscreen());
    document.getElementById('tractor-btn-fullscreen')?.addEventListener('click', () => this.toggleFullscreen());

    syncButtons();

    const openSettingsModal = (gameType) => {
      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';
      wrap.style.gap = '10px';

      const makeBtn = (getLabel, onClick) => {
        const btn = document.createElement('button');
        btn.className = 'pill-toggle';
        btn.style.width = '100%';
        btn.style.fontSize = '17px';
        const refresh = () => { btn.textContent = getLabel(); };
        refresh();
        btn.addEventListener('click', () => {
          onClick();
          refresh();
          syncButtons();
        });
        wrap.appendChild(btn);
      };

      makeBtn(
        () => `🔄 横屏大字模式：${this.displayPrefs.forceLandscape ? '已开启 ✅' : '点击横屏放大'}`,
        () => this.toggleForceLandscape()
      );
      makeBtn(
        () => `🎨 四色花色区分：${this.displayPrefs.fourColor ? '已开启 ✅（绿梅花·蓝方块）' : '经典红黑'}`,
        () => this.toggleFourColor()
      );
      makeBtn(
        () => `🎵 背景音乐开关：${audio.prefs.music ? '已开启 ✅' : '已关闭 🔇'}`,
        () => audio.toggle('music')
      );
      makeBtn(
        () => `🎶 切换音乐风格：${audio.getStyleLabel()}（点换下一首）`,
        () => {
          const next = audio.cycleMusicStyle();
          this.showToast(`已切换：${next.label}`);
        }
      );
      makeBtn(
        () => `🗣️ 温柔中文语音播报：${audio.prefs.voice ? '已开启 ✅' : '已关闭 🔇'}`,
        () => audio.toggle('voice')
      );
      makeBtn(
        () => `🔔 发牌与出牌音效：${audio.prefs.sfx ? '已开启 ✅' : '已关闭 🔇'}`,
        () => audio.toggle('sfx')
      );

      const extraButtons = [{ label: '完成', primary: true }];
      if (gameType === 'spider') {
        extraButtons.unshift({ label: '❓ 玩法说明', primary: false, onClick: () => this.spider.showHelp() });
      } else if (gameType === 'tractor') {
        extraButtons.unshift({ label: '👁️ 上轮', primary: false, onClick: () => this.tractor.showLastTrickModal() });
        extraButtons.unshift({ label: '📦 底牌', primary: false, onClick: () => this.tractor.showBottomModal() });
        extraButtons.unshift({ label: '🔄 新局', primary: false, onClick: () => document.getElementById('tractor-btn-new').click() });
      }

      this.showModal({
        title: '⚙️ 显示与声音设置',
        node: wrap,
        buttons: extraButtons
      });
    };

    document.getElementById('spider-btn-audio').addEventListener('click', () => openSettingsModal('spider'));
    document.getElementById('tractor-btn-audio').addEventListener('click', () => openSettingsModal('tractor'));
  }

  initNavigation() {
    document.getElementById('btn-enter-spider').addEventListener('click', () => {
      audio.unlockAndStartMusic();
      audio.playCardTap();
      this.switchScreen('spider');
      // 手机竖屏进蜘蛛纸牌时，如果还没横屏，提示一句一键横屏
      setTimeout(() => {
        this.spider.enter();
        if (window.innerWidth < 520 && !this.displayPrefs.forceLandscape) {
          this.showToast('💡 手机点右上角绿色“🔄 横屏”按钮，牌面立刻放大一倍！');
        }
      }, 30);
    });

    document.getElementById('btn-enter-tractor').addEventListener('click', () => {
      audio.unlockAndStartMusic();
      audio.playCardTap();
      this.switchScreen('tractor');
      setTimeout(() => {
        this.tractor.enter();
        if (window.innerWidth < 520 && !this.displayPrefs.forceLandscape) {
          this.showToast('💡 手机点右上角绿色“🔄 横屏”按钮，手牌更大更清楚！');
        }
      }, 30);
    });

    document.getElementById('spider-btn-home').addEventListener('click', () => this.goHome());
    document.getElementById('tractor-btn-home').addEventListener('click', () => {
      this.tractor.leave();
      this.goHome();
    });

    document.getElementById('btn-show-install').addEventListener('click', async () => {
      if (this.deferredInstallPrompt) {
        this.deferredInstallPrompt.prompt();
        const choice = await this.deferredInstallPrompt.userChoice;
        if (choice?.outcome === 'accepted') {
          this.showToast('🎉 正在安装到桌面，装好后点图标就是真全屏 App！');
        }
        this.deferredInstallPrompt = null;
        return;
      }
      this.showModal({
        title: '📱 如何装到 iPad / 安卓手机桌面',
        html: `
          <p>装到桌面后就是<strong>真全屏独立 App</strong>（没有浏览器地址栏，没网也能玩）：</p>
          <ul>
            <li><strong>安卓手机（Chrome）</strong>：需用 <strong>HTTPS 网址</strong>在系统 Chrome 中打开 → 点右上角<strong>“⋮”</strong> → 点<strong>“安装应用”</strong>。</li>
            <li><strong>iPad / iPhone（Safari）</strong>：点<strong>“分享”图标</strong> → <strong>“添加到主屏幕”</strong> → <strong>“添加”</strong>。</li>
          </ul>
        `,
        buttons: [{ label: '学会了', primary: true }]
      });
    });
  }

  switchScreen(name) {
    Object.entries(this.screens).forEach(([k, el]) => {
      el.classList.toggle('active', k === name);
    });
  }

  goHome() {
    audio.playCardTap();
    this.switchScreen('home');
  }

  initModals() {
    this.modalDismissible = true;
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
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 3000);
  }

  launchConfetti() {
    const canvas = document.getElementById('confetti-canvas');
    if (!canvas) return;
    const appEl = document.getElementById('app');
    canvas.classList.remove('hidden');
    canvas.width = appEl?.clientWidth || window.innerWidth;
    canvas.height = appEl?.clientHeight || window.innerHeight;
    const ctx = canvas.getContext('2d');
    const colors = ['#f6d36b', '#e63946', '#ff9f1c', '#2ec4b6', '#ffffff', '#ff6b9d'];

    const pieces = Array.from({ length: 110 }, () => ({
      x: Math.random() * canvas.width,
      y: -20 - Math.random() * 180,
      w: 8 + Math.random() * 8,
      h: 6 + Math.random() * 6,
      vx: (Math.random() - 0.5) * 4,
      vy: 3 + Math.random() * 5,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.2,
      color: colors[Math.floor(Math.random() * colors.length)]
    }));

    let frame = 0;
    const tick = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      pieces.forEach((p) => {
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      });
      frame++;
      if (frame < 160) {
        requestAnimationFrame(tick);
      } else {
        canvas.classList.add('hidden');
      }
    };
    tick();
  }

  registerPWA() {
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__momApp = new AppController();
});
