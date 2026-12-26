/**
 * 《妈妈的拖拉机》主控（极简大字、一进就玩、荣誉激励、多风格音乐）
 */

import { audio } from './audio.js?v=26';
import { TractorGame } from './tractor.js?v=26';
import { careerStats, MEDALS } from './stats.js?v=15';
import { ICONS } from './icons.js?v=12';
import { fx } from './fx.js?v=19';

const GREETING_KEY = 'mom_cards_greeting_v1';
const DEFAULT_GREETING = '祝亲爱的妈妈天天开心，笑口常开，越玩越年轻！';

class AppController {
  constructor() {
    this.screens = {
      home: document.getElementById('screen-home'),
      tractor: document.getElementById('screen-tractor')
    };

    this.toastTimer = null;
    this.modalDismissible = true;
    this.tractor = new TractorGame(this);

    this.initGreeting();
    this.updateCareerUI();
    this.initRewardsAndCheckIn();
    this.initAudioControls();
    this.initNavigation();
    this.initModals();
    this.registerPWA();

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

    window.addEventListener('resize', () => this.refreshActiveGame());
    window.addEventListener('orientationchange', () => setTimeout(() => this.refreshActiveGame(), 120));
  }

  refreshActiveGame() {
    if (this.screens.tractor.classList.contains('active') && this.tractor.started) {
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

    if (careerStats.canCheckInToday()) {
      setTimeout(() => {
        if (!this.screens.home.classList.contains('active')) return;
        this.showModal({
          title: '妈妈每日开心签到',
          dismissible: false,
          html: `
            <p style="font-size:20px;text-align:center;margin:6px 0;">
              欢迎妈妈今天来打拖拉机！<br/>
              点下面大按钮领取今日专属好礼：
            </p>
            <div class="reward-box win">
              <strong>+${50 + Math.min(50, careerStats.data.checkInDays * 10)} 荣誉积分</strong> · ${ICONS.flower} <strong>+2 朵小红花</strong><br/>
              已累计开心打卡 <strong>${careerStats.data.checkInDays + 1}</strong> 天
            </div>
          `,
          buttons: [
            {
              label: '开心领取奖励',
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
                  this.showToast(`签到成功！获得 +${res.bonusPts} 积分和 ${res.bonusFlowers} 朵小红花`);
                }
              }
            }
          ]
        });
      }, 450);
    }
  }

  announceRewardExtras(res) {
    if (!res) return;
    if (res.questRewards?.length) {
      this.showToast(`完成今日任务：${res.questRewards[0]}`);
      try { audio.playChime(); } catch (_) {}
    }
    if (res.newMedals?.length) {
      const m = res.newMedals[0];
      setTimeout(() => {
        this.showToast(`恭喜解锁新勋章：${m.name}（+2朵小红花）`);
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
          <div class="quest-title">${q.done ? ICONS.check : ICONS.target} <span>${q.title}</span></div>
          <div class="quest-reward">${q.done ? '已领取' : `+${q.pts}分 · 红花×${q.flowers} (${q.current}/${q.target})`}</div>
        </div>`
      )
      .join('');

    const medalsHtml = MEDALS.map((m) => {
      const unlocked = careerStats.data.unlockedMedals.includes(m.id);
      const svg = ICONS[m.iconKey] || ICONS.medal;
      return `
        <div class="medal-card ${unlocked ? 'unlocked' : 'locked'}">
          <div class="medal-emblem">${svg}</div>
          <div class="medal-name">${m.name}</div>
          <div class="medal-desc">${unlocked ? '已点亮' : m.desc}</div>
        </div>`;
    }).join('');

    this.showModal({
      title: '妈妈的荣誉奖章与今日任务',
      html: `
        <div class="reward-box win" style="margin-top:0;">
          <div style="font-size:21px;font-weight:900;color:#fff2b3;">${ICONS.crown} ${careerStats.getTitle()}</div>
          <div style="margin-top:4px;">总积分 <strong>${careerStats.data.totalPoints}</strong> · 小红花 <strong>${careerStats.data.flowers}</strong> 朵 · 最高连胜 <strong>${careerStats.data.bestStreak}</strong> 局</div>
          ${
            next.nextName
              ? `<div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
                 <div style="font-size:14px;margin-top:4px;">再攒 <strong>${next.need}</strong> 分即可晋升「${next.nextName}」</div>`
              : `<div style="font-size:15px;margin-top:4px;">已达到最高荣誉称号，妈妈太棒了！</div>`
          }
        </div>
        <h4 class="modal-sec-title">${ICONS.target} 今日小目标（完成自动发奖）</h4>
        <div class="quest-list">${questsHtml}</div>
        <h4 class="modal-sec-title">${ICONS.medal} 荣誉勋章墙（${careerStats.data.unlockedMedals.length}/${MEDALS.length}）</h4>
        <div class="medal-grid">${medalsHtml}</div>
      `,
      buttons: [{ label: '继续赢大奖 ▸', primary: true }]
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
        <p style="margin-top:0;">写一句送给妈妈的专属祝福语：</p>
        <input type="text" class="greeting-input" id="greeting-input-field" maxlength="40" value="${current.replace(/"/g, '&quot;')}" />
      `;
      this.showModal({
        title: '修改给妈妈的祝福语',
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

  initAudioControls() {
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
      const styleBtn = document.getElementById('home-cycle-music-style');
      if (styleBtn) {
        const txt = styleBtn.querySelector('.style-txt');
        if (txt) txt.textContent = `${audio.getStyleLabel()} · 换曲`;
        else styleBtn.textContent = `${audio.getStyleLabel()} · 换曲`;
      }
    };

    map.forEach(({ id, key }) => {
      const btn = document.getElementById(id);
      if (!btn) return;
      btn.addEventListener('click', () => {
        const on = audio.toggle(key);
        syncButtons();
        if (key === 'voice' && on) audio.speak('语音播报已打开');
      });
    });

    document.getElementById('home-cycle-music-style')?.addEventListener('click', () => {
      const next = audio.cycleMusicStyle();
      syncButtons();
      this.showToast(`已切换音乐：${next.label}`);
    });

    syncButtons();

    document.getElementById('tractor-btn-audio').addEventListener('click', () => {
      const wrap = document.createElement('div');
      wrap.style.display = 'flex';
      wrap.style.flexDirection = 'column';
      wrap.style.gap = '10px';

      const makeBtn = (iconSvg, getLabel, onClick) => {
        const btn = document.createElement('button');
        btn.className = 'pill-toggle settings-row-btn';
        const refresh = () => { btn.innerHTML = `${iconSvg}<span>${getLabel()}</span>`; };
        refresh();
        btn.addEventListener('click', () => {
          onClick();
          refresh();
          syncButtons();
        });
        wrap.appendChild(btn);
      };

      makeBtn(
        ICONS.music,
        () => `音乐风格：${audio.getStyleLabel()}（点击切换）`,
        () => {
          const next = audio.cycleMusicStyle();
          this.showToast(`已切换音乐：${next.label}`);
        }
      );
      makeBtn(
        ICONS.music,
        () => `背景音乐：${audio.prefs.music ? '已开启' : '已关闭'}`,
        () => audio.toggle('music')
      );
      makeBtn(
        ICONS.voice,
        () => `中文语音播报：${audio.prefs.voice ? '已开启' : '已关闭'}`,
        () => audio.toggle('voice')
      );
      makeBtn(
        ICONS.sfx,
        () => `出牌音效：${audio.prefs.sfx ? '已开启' : '已关闭'}`,
        () => audio.toggle('sfx')
      );

      this.showModal({
        title: '音乐与牌局设置',
        node: wrap,
        buttons: [
          { label: '奖章任务', primary: false, onClick: () => this.showRewardsModal() },
          { label: '看上轮', primary: false, onClick: () => this.tractor.showLastTrickModal() },
          { label: '看底牌', primary: false, onClick: () => this.tractor.showBottomModal() },
          { label: '重新开局', primary: false, onClick: () => document.getElementById('tractor-btn-new').click() },
          { label: '完成', primary: true }
        ]
      });
    });
  }

  enterFullscreenSilent() {
    if (window.AndroidVoice) return;
    const doc = document;
    const el = doc.documentElement;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (req) {
      Promise.resolve(req.call(el))
        .then(() => setTimeout(() => this.refreshActiveGame(), 150))
        .catch(() => {});
    }
  }

  initNavigation() {
    document.getElementById('btn-enter-tractor').addEventListener('click', () => {
      this.enterFullscreenSilent();
      audio.unlockAndStartMusic();
      audio.playCardTap();
      this.switchScreen('tractor');
      setTimeout(() => this.tractor.enter(), 60);
    });

    document.getElementById('tractor-btn-home').addEventListener('click', () => {
      this.tractor.leave();
      this.goHome();
    });

    const fsBtn = document.getElementById('tractor-btn-fullscreen');
    const homeFsBtn = document.getElementById('home-btn-fullscreen');
    const homeInstallBtn = document.getElementById('home-btn-install');

    if (window.AndroidVoice) {
      fsBtn?.classList.add('hidden');
      homeFsBtn?.classList.add('hidden');
      homeInstallBtn?.classList.add('hidden');
    } else {
      fsBtn?.addEventListener('click', () => this.toggleFullscreen());
      homeFsBtn?.addEventListener('click', () => this.toggleFullscreen());
      homeInstallBtn?.addEventListener('click', () => this.openInstallAppModal());

      const syncFsState = () => {
        const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        if (homeFsBtn) {
          homeFsBtn.dataset.active = String(isFs);
          const sp = homeFsBtn.querySelector('.fs-txt');
          if (sp) sp.textContent = isFs ? '开' : '关';
        }
      };
      document.addEventListener('fullscreenchange', syncFsState);
      document.addEventListener('webkitfullscreenchange', syncFsState);
      syncFsState();
    }
  }

  openInstallAppModal() {
    const isAndroid = /Android/i.test(navigator.userAgent || '');
    const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    if (isAndroid) {
      this.showModal({
        title: '安装《妈妈拖拉机》独立全屏 App',
        html: `
          <p style="font-size:18px;margin-top:0;">安卓手机推荐直接下载安装原生 App，装好后桌面有大图标、<strong>永久真全屏无地址栏、没网也能玩</strong>：</p>
          <p style="font-size:15px;opacity:0.9;">点下方金色大按钮下载 <code>mom-tractor.apk</code>，下载完成后点击“安装”即可。</p>
        `,
        buttons: [
          { label: '稍后再说', primary: false },
          {
            label: '直接下载安卓安装包 (1.3MB)',
            primary: true,
            onClick: () => {
              const a = document.createElement('a');
              a.href = './mom-tractor.apk';
              a.download = '妈妈的拖拉机.apk';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              this.showToast('正在下载安卓安装包，下载完成后点击安装即可');
            }
          }
        ]
      });
    } else if (isIOS) {
      this.showModal({
        title: '安装到 iPad / iPhone 桌面',
        html: `
          <p style="font-size:18px;margin-top:0;">只需两步，把《妈妈拖拉机》装到桌面像真正的 App 一样全屏运行：</p>
          <ol style="font-size:17px;line-height:1.8;padding-left:20px;">
            <li>点击 Safari 浏览器的 <strong>“分享”按钮</strong>（方框带向上箭头）</li>
            <li>往下滑动选择 <strong>“添加到主屏幕”</strong> → 点右上角 <strong>“添加”</strong> 即可！</li>
          </ol>
        `,
        buttons: [{ label: '我知道了', primary: true }]
      });
    } else {
      this.showModal({
        title: '安装《妈妈拖拉机》成独立 App',
        html: `
          <ul style="font-size:17px;line-height:1.75;padding-left:20px;">
            <li><strong>安卓手机</strong>：点下方按钮直接下载独立原生全屏安装包（<code>mom-tractor.apk</code>）安装即可。</li>
            <li><strong>iPad / iPhone</strong>：用 Safari 打开本页，点“分享” → “添加到主屏幕”。</li>
          </ul>
        `,
        buttons: [
          { label: '关闭', primary: false },
          {
            label: '下载安卓安装包 (.apk)',
            primary: true,
            onClick: () => {
              const a = document.createElement('a');
              a.href = './mom-tractor.apk';
              a.download = '妈妈的拖拉机.apk';
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
            }
          }
        ]
      });
    }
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
          .catch(() => this.showToast('当前内置浏览器不支持全屏，请用系统 Chrome 打开或安装安卓版 App'));
      } else {
        this.showToast('请用 Safari 添加到主屏幕即可全屏');
      }
    } else {
      const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
      if (exit) Promise.resolve(exit.call(doc)).catch(() => {});
    }
  }

  switchScreen(name) {
    Object.entries(this.screens).forEach(([k, el]) => {
      el.classList.toggle('active', k === name);
    });
  }

  goHome() {
    audio.playCardTap();
    this.updateCareerUI();
    this.switchScreen('home');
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
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), 2800);
  }

  launchConfetti() {
    fx.fireworksShow();
  }

  registerPWA() {
    if ('serviceWorker' in navigator && !window.AndroidVoice) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__momApp = new AppController();
});
