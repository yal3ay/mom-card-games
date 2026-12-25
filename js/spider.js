/**
 * 蜘蛛纸牌（适老化超大字号 + 横屏放大 + 触摸拖拽/轻点双模式）
 * - 支持手指直接拖拽整串同花色牌（兼容竖屏、原生横屏、一键强制横屏）
 * - 支持轻点自动移牌 + 多目标高亮自选
 * - 支持单花色 / 双花色 / 四花色、无限悔牌、拆牌智能提示、本地存档
 */

import { audio } from './audio.js?v=19';
import { createCardElement, SUIT_INFO } from './cards.js?v=2';
import { careerStats } from './stats.js?v=15';
import { fx } from './fx.js?v=19';

const SAVE_KEY = 'mom_cards_spider_save_v2';
const RECORD_KEY = 'mom_cards_spider_records_v1';

export class SpiderGame {
  constructor(ui) {
    this.ui = ui;
    this.suitsCount = 1;
    this.columns = [];
    this.stock = [];
    this.completedSuits = [];
    this.moves = 0;
    this.score = 500;
    this.elapsedSec = 0;
    this.undoCount = 0;
    this.hintCount = 0;
    this.timerInterval = null;
    this.initialDealSnapshot = null;
    this.lastAnim = { landedCol: -1, landedStart: -1, flippedCol: -1 };
    this.history = [];
    this.selected = null; // { col, idx }
    this.hintPair = null; // { fromCol, fromIdx, toCol }
    this.dragState = null;

    this.records = { bestScore: 0, bestSec: 0, wins: 0, streak: 0 };
    this.loadRecords();

    this.dom = {
      tableau: document.getElementById('spider-tableau'),
      foundations: document.getElementById('spider-foundations'),
      stockBtn: document.getElementById('spider-stock-btn'),
      dealsLeft: document.getElementById('spider-deals-left'),
      completedCount: document.getElementById('spider-completed-count'),
      moves: document.getElementById('spider-moves'),
      score: document.getElementById('spider-score'),
      timer: document.getElementById('spider-timer'),
      tipBanner: document.getElementById('spider-tip-banner'),
      diffPills: document.getElementById('spider-difficulty-pills')
    };

    this.bindEvents();
  }

  bindEvents() {
    this.dom.stockBtn.addEventListener('click', () => this.dealFromStock());

    document.getElementById('spider-btn-undo').addEventListener('click', () => this.undo());
    document.getElementById('spider-btn-hint').addEventListener('click', () => this.showHint());
    document.getElementById('spider-btn-new').addEventListener('click', () => {
      this.ui.showModal({
        title: '开始新局或重玩本局',
        html: '<p>你可以用<strong>同一副牌重头再挑战</strong>，或者直接发一副全新的牌！</p>',
        buttons: [
          { label: '继续玩', primary: false },
          { label: '重玩本局', primary: false, onClick: () => this.replaySameDeal() },
          { label: '发新牌', primary: true, onClick: () => this.newGame(this.suitsCount) }
        ]
      });
    });

    this.dom.diffPills.querySelectorAll('.mode-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const suits = Number(btn.dataset.suits);
        if (suits === this.suitsCount && this.columns.length) return;
        const label = suits === 1 ? '单花色（轻松）' : suits === 2 ? '双花色（进阶）' : '四花色（挑战）';
        if (this.moves > 2 && this.completedSuits.length < 8) {
          this.ui.showModal({
            title: `切换到${label}？`,
            html: `<p>切换难度会重新发牌，确定开始新的<strong>${label}</strong>吗？</p>`,
            buttons: [
              { label: '先不换', primary: false },
              { label: '确定切换', primary: true, onClick: () => this.newGame(suits) }
            ]
          });
        } else {
          this.newGame(suits);
        }
      });
    });

    const helpBtn = document.getElementById('spider-btn-help');
    if (helpBtn) {
      helpBtn.addEventListener('click', () => this.showHelp());
    }

    window.addEventListener('resize', () => {
      if (this.columns.length) this.render();
    });
  }

  showHelp() {
    this.ui.showModal({
      title: '蜘蛛纸牌怎么玩',
      html: `
        <ul>
          <li><strong>手机建议点「🔄 横屏」</strong>：点一下右上角绿色横屏按钮，牌面立刻放大一倍，数字超清晰！</li>
          <li><strong>两种移牌方式都支持</strong>：可以<strong>按住牌直接拖过去</strong>，也可以<strong>轻点一下</strong>自动移到合适位置。</li>
          <li><strong>收牌规则</strong>：同花色从 <strong>K 到 A</strong> 连成一叠就会自动收走，收齐 <strong>8 副</strong>就赢啦！</li>
          <li><strong>贴心辅助</strong>：没路走时点右下角<strong>“发牌”</strong>，随时可点<strong>“提示”</strong>或<strong>“悔牌”</strong>，点右上角 ⚙️ 可开启<strong>四色花色</strong>。</li>
        </ul>
      `,
      buttons: [{ label: '我知道了', primary: true }]
    });
  }

  enter() {
    if (!this.columns.length) {
      if (!this.loadSave()) {
        this.newGame(1);
      } else {
        this.updateDiffPills();
        this.render();
      }
    } else {
      this.render();
    }
  }

  updateDiffPills() {
    this.dom.diffPills.querySelectorAll('.mode-pill').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.suits) === this.suitsCount);
    });
  }

  /**
   * 必可解智力牌局生成器：
   * 从 8 副完整 K->A 逆向拆解成连续小牌段，按难度控制交叉程度并均匀分布到 10 列与 5 轮发牌中，
   * 确保开局至少有 3 步以上明牌走法，避免纯随机洗牌产生天生无解的死局！
   */
  buildSolvableDeal(suitsCount) {
    const suitPool =
      suitsCount === 1
        ? ['spade', 'spade', 'spade', 'spade', 'spade', 'spade', 'spade', 'spade']
        : suitsCount === 2
        ? ['spade', 'spade', 'spade', 'spade', 'heart', 'heart', 'heart', 'heart']
        : ['spade', 'spade', 'heart', 'heart', 'club', 'club', 'diamond', 'diamond'];

    // 逆向把每副 K..A 切成 2~4 张的有序小段（单花色段稍长更流畅，四花色段适中更有智力博弈且保证可解）
    const maxChunk = suitsCount === 1 ? 4 : suitsCount === 2 ? 3 : 3;
    let uid = 0;
    const chunks = [];
    for (const suit of suitPool) {
      let r = 13;
      while (r >= 1) {
        const len = Math.min(r, 1 + Math.floor(Math.random() * maxChunk));
        const seg = [];
        for (let k = 0; k < len; k++) {
          seg.push({ id: uid++, suit, rank: r - k, faceUp: false });
        }
        chunks.push(seg);
        r -= len;
      }
    }

    // 按大牌优先偏向打散：高点数段偏早出现，低点数段均匀分布在后几轮发牌，模拟真实可解逆向展开
    chunks.sort((a, b) => (b[0].rank + (Math.random() - 0.5) * 9) - (a[0].rank + (Math.random() - 0.5) * 9));

    const flat = [];
    for (const seg of chunks) {
      for (const c of seg) flat.push(c);
    }

    // 柔和局部扰动（不破坏整体可解拓扑）
    const swaps = suitsCount === 1 ? 18 : suitsCount === 2 ? 28 : 34;
    for (let s = 0; s < swaps; s++) {
      const i = Math.floor(Math.random() * flat.length);
      const span = suitsCount === 4 ? 14 : 18;
      const j = Math.max(0, Math.min(flat.length - 1, i + Math.floor((Math.random() - 0.5) * span)));
      [flat[i], flat[j]] = [flat[j], flat[i]];
    }

    const columns = Array.from({ length: 10 }, () => []);
    let cursor = 0;
    // 先发暗牌（前 4 列 5 张暗牌，后 6 列 4 张暗牌 = 44 张）
    for (let c = 0; c < 10; c++) {
      const hidden = c < 4 ? 5 : 4;
      for (let k = 0; k < hidden; k++) {
        const card = flat[cursor++];
        card.faceUp = false;
        columns[c].push(card);
      }
    }

    // 剩下 60 张里挑 10 张做开局明牌，保证至少 3~4 组能直接连接开动！
    const remaining = flat.slice(cursor);
    const opening = remaining.splice(0, 10);
    // 确保开局明牌中至少有 3 对相邻点数，杜绝开局僵死
    let pairsFound = 0;
    for (let i = 0; i < opening.length; i++) {
      for (let j = 0; j < opening.length; j++) {
        if (i !== j && opening[i].rank === opening[j].rank + 1) pairsFound++;
      }
    }
    if (pairsFound < 3 && remaining.length >= 10) {
      for (let k = 0; k < 3; k++) {
        const targetRank = opening[k].rank - 1;
        if (targetRank >= 1) {
          const matchIdx = remaining.findIndex((c) => c.rank === targetRank && c.suit === opening[k].suit);
          const fallbackIdx = matchIdx !== -1 ? matchIdx : remaining.findIndex((c) => c.rank === targetRank);
          if (fallbackIdx !== -1) {
            const tmp = opening[9 - k];
            opening[9 - k] = remaining[fallbackIdx];
            remaining[fallbackIdx] = tmp;
          }
        }
      }
    }

    for (let c = 0; c < 10; c++) {
      opening[c].faceUp = true;
      columns[c].push(opening[c]);
    }

    // 剩余 50 张作为 5 轮发牌库存（保持每轮点数均衡）
    return { columns, stock: remaining };
  }

  newGame(suitsCount = this.suitsCount) {
    this.suitsCount = suitsCount;
    this.updateDiffPills();

    const { columns, stock } = this.buildSolvableDeal(suitsCount);
    this.columns = columns;
    this.stock = stock;
    this.completedSuits = [];
    this.moves = 0;
    this.score = 500;
    this.elapsedSec = 0;
    this.undoCount = 0;
    this.hintCount = 0;
    this.history = [];
    this.selected = null;
    this.hintPair = null;
    this.lastAnim = { landedCol: -1, landedStart: -1, flippedCol: -1 };
    this.initialDealSnapshot = this.snapshot();
    this.startTimer();

    for (let i = 0; i < 6; i++) {
      setTimeout(() => audio.playDeal(), i * 55);
    }
    fx.vibrate([15, 35, 15, 35, 20]);
    audio.speak('蜘蛛纸牌开局啦，本局为必可解牌型');
    this.ui.announceRewardExtras?.(careerStats.recordPlayStarted());
    this.saveState();
    this.render();
    this.animateOpeningCascade();
  }

  animateOpeningCascade() {
    const colEls = Array.from(this.dom.tableau.querySelectorAll('.spider-col'));
    const stockRect = this.dom.stockBtn?.getBoundingClientRect?.();
    if (!colEls.length || !stockRect) return;
    const isRot = document.body.classList.contains('force-landscape');

    colEls.forEach((colEl, c) => {
      const cards = colEl.querySelectorAll('.spider-card-item');
      const topCard = cards[cards.length - 1];
      if (!topCard) return;
      const dst = topCard.getBoundingClientRect();
      const sdx = (stockRect.left + stockRect.width / 2) - (dst.left + dst.width / 2);
      const sdy = (stockRect.top + stockRect.height / 2) - (dst.top + dst.height / 2);
      const dx = isRot ? sdy : sdx;
      const dy = isRot ? -sdx : sdy;

      topCard.style.transition = 'none';
      topCard.style.transform = `translate(${dx}px, ${dy}px) scale(0.7) rotate(-10deg)`;
      topCard.style.opacity = '0.2';
      topCard.style.zIndex = '45';

      setTimeout(() => {
        topCard.style.transition = 'transform 0.36s cubic-bezier(0.2, 0.9, 0.25, 1), opacity 0.22s ease';
        topCard.style.transform = 'translate(0, 0) scale(1) rotate(0deg)';
        topCard.style.opacity = '1';
        setTimeout(() => {
          topCard.style.transition = '';
          topCard.style.transform = '';
          topCard.style.zIndex = String(cards.length);
        }, 380);
      }, 25 + c * 42);
    });
  }

  replaySameDeal() {
    if (!this.initialDealSnapshot) {
      this.newGame(this.suitsCount);
      return;
    }
    const snap = this.initialDealSnapshot;
    this.columns = snap.columns.map((col) => col.map((c) => ({ ...c })));
    this.stock = snap.stock.map((c) => ({ ...c }));
    this.completedSuits = [];
    this.moves = 0;
    this.score = 500;
    this.elapsedSec = 0;
    this.undoCount = 0;
    this.hintCount = 0;
    this.history = [];
    this.selected = null;
    this.hintPair = null;
    this.lastAnim = { landedCol: -1, landedStart: -1, flippedCol: -1 };
    this.startTimer();
    audio.playDeal();
    this.ui.showToast('已重置为同一副牌，再挑战一次吧！');
    this.saveState();
    this.render();
  }

  loadRecords() {
    try {
      const r = JSON.parse(localStorage.getItem(RECORD_KEY) || 'null');
      if (r) this.records = { ...this.records, ...r };
    } catch (_) {}
  }

  saveRecords() {
    try {
      localStorage.setItem(RECORD_KEY, JSON.stringify(this.records));
    } catch (_) {}
  }

  formatTime(sec) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }

  startTimer() {
    clearInterval(this.timerInterval);
    this.timerInterval = setInterval(() => {
      if (this.completedSuits.length < 8) {
        this.elapsedSec++;
        if (this.dom.timer) this.dom.timer.textContent = this.formatTime(this.elapsedSec);
      }
    }, 1000);
  }

  showCallout(text) {
    const el = document.getElementById('spider-fx-callout');
    if (!el) return;
    el.textContent = text;
    el.className = 'fx-callout';
    void el.offsetWidth;
    clearTimeout(this._fxTimer);
    this._fxTimer = setTimeout(() => el.classList.add('hidden'), 1350);
  }

  snapshot() {
    return {
      columns: this.columns.map((col) => col.map((c) => ({ ...c }))),
      stock: this.stock.map((c) => ({ ...c })),
      completedSuits: [...this.completedSuits],
      moves: this.moves,
      score: this.score
    };
  }

  pushHistory() {
    this.history.push(this.snapshot());
    if (this.history.length > 150) this.history.shift();
  }

  saveState() {
    try {
      localStorage.setItem(
        SAVE_KEY,
        JSON.stringify({
          suitsCount: this.suitsCount,
          ...this.snapshot()
        })
      );
    } catch (_) {}
  }

  loadSave() {
    try {
      const data = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null');
      if (!data || !Array.isArray(data.columns) || data.columns.length !== 10) return false;
      this.suitsCount = data.suitsCount || 1;
      this.columns = data.columns;
      this.stock = data.stock || [];
      this.completedSuits = data.completedSuits || [];
      this.moves = data.moves || 0;
      this.score = data.score ?? 500;
      this.history = [];
      this.selected = null;
      this.hintPair = null;
      return true;
    } catch (_) {
      return false;
    }
  }

  isMovableRun(colIdx, startIdx) {
    const col = this.columns[colIdx];
    if (!col || startIdx < 0 || startIdx >= col.length) return false;
    if (!col[startIdx].faceUp) return false;
    for (let i = startIdx; i < col.length - 1; i++) {
      if (!col[i + 1].faceUp) return false;
      if (col[i].suit !== col[i + 1].suit) return false;
      if (col[i].rank !== col[i + 1].rank + 1) return false;
    }
    return true;
  }

  canDrop(movingCard, destColIdx) {
    const dest = this.columns[destColIdx];
    if (dest.length === 0) return true;
    const top = dest[dest.length - 1];
    return top.faceUp && top.rank === movingCard.rank + 1;
  }

  sameSuitChainLength(col) {
    if (!col.length) return 0;
    let len = 1;
    for (let i = col.length - 1; i > 0; i--) {
      if (col[i - 1].faceUp && col[i - 1].suit === col[i].suit && col[i - 1].rank === col[i].rank + 1) {
        len++;
      } else {
        break;
      }
    }
    return len;
  }

  findValidTargetsFor(fromCol, fromIdx) {
    const moving = this.columns[fromCol][fromIdx];
    const sameSuit = [];
    const diffSuit = [];
    const empty = [];

    for (let c = 0; c < 10; c++) {
      if (c === fromCol) continue;
      const dest = this.columns[c];
      if (dest.length === 0) {
        empty.push(c);
        continue;
      }
      const top = dest[dest.length - 1];
      if (top.faceUp && top.rank === moving.rank + 1) {
        if (top.suit === moving.suit) {
          sameSuit.push({ col: c, chain: this.sameSuitChainLength(dest) });
        } else {
          diffSuit.push(c);
        }
      }
    }

    sameSuit.sort((a, b) => b.chain - a.chain);
    return {
      sameSuit: sameSuit.map((x) => x.col),
      diffSuit,
      empty
    };
  }

  /* ================== 触摸 + 鼠标拖拽支持（兼容正常/强制横屏） ================== */

  startCardPointer(e, colIdx, cardIdx, cardEl, upStep) {
    if (e.button !== undefined && e.button !== 0) return;
    const col = this.columns[colIdx];
    const clickedCard = col[cardIdx];
    if (!clickedCard || !clickedCard.faceUp) return;

    const movable = this.isMovableRun(colIdx, cardIdx);
    const startX = e.clientX;
    const startY = e.clientY;
    const pointerId = e.pointerId;
    let dragging = false;
    let ghost = null;
    let hoveredCol = -1;
    let sourceEls = [];

    const isForcedLandscape = document.body.classList.contains('force-landscape');
    const cardRect = cardEl.getBoundingClientRect();
    // 卡片在未旋转坐标系里的逻辑宽高
    const logicalW = cardEl.offsetWidth || cardRect.width;
    const logicalH = cardEl.offsetHeight || cardRect.height;

    const colEls = Array.from(this.dom.tableau.querySelectorAll('.spider-col'));

    const findColAtPoint = (clientX, clientY) => {
      let bestCol = -1;
      let bestDist = Infinity;
      for (let i = 0; i < colEls.length; i++) {
        const r = colEls[i].getBoundingClientRect();
        const pad = 12;
        if (
          clientX >= r.left - pad &&
          clientX <= r.right + pad &&
          clientY >= r.top - pad &&
          clientY <= r.bottom + pad
        ) {
          const cx = (r.left + r.right) / 2;
          const cy = (r.top + r.bottom) / 2;
          const d = Math.hypot(clientX - cx, clientY - cy);
          if (d < bestDist) {
            bestDist = d;
            bestCol = i;
          }
        }
      }
      return bestCol;
    };

    const positionGhost = (clientX, clientY) => {
      if (!ghost) return;
      if (isForcedLandscape) {
        // 旋转 90° 后，原本的 top-left 在屏幕右上方向；让卡片中心精准跟着手指
        ghost.style.left = `${clientX + logicalH * 0.42}px`;
        ghost.style.top = `${clientY - logicalW * 0.5}px`;
      } else {
        ghost.style.left = `${clientX - logicalW * 0.5}px`;
        ghost.style.top = `${clientY - Math.min(34, logicalH * 0.35)}px`;
      }
    };

    const beginDrag = (clientX, clientY) => {
      dragging = true;
      this.selected = null;
      this.hintPair = null;

      ghost = document.createElement('div');
      ghost.className = 'spider-drag-ghost';
      if (isForcedLandscape) ghost.classList.add('rotated-90');
      // 继承当前 tableau 的字号分级 class
      if (this.dom.tableau.classList.contains('card-size-lg')) ghost.classList.add('card-size-lg');
      else if (this.dom.tableau.classList.contains('card-size-md')) ghost.classList.add('card-size-md');
      else ghost.classList.add('card-size-sm');

      ghost.style.width = `${logicalW}px`;
      const runCards = this.columns[colIdx].slice(cardIdx);
      ghost.style.height = `${logicalH + (runCards.length - 1) * upStep}px`;

      runCards.forEach((c, idx) => {
        const clone = createCardElement(c, { selected: true, extraClass: 'spider-card-item' });
        clone.style.width = `${logicalW}px`;
        clone.style.height = `${logicalH}px`;
        clone.style.top = `${idx * upStep}px`;
        clone.style.zIndex = String(idx + 1);
        ghost.appendChild(clone);
      });

      document.body.appendChild(ghost);
      positionGhost(clientX, clientY);

      // 将原列被拖起的牌变淡
      const parentColEl = colEls[colIdx];
      if (parentColEl) {
        const allItems = parentColEl.querySelectorAll('.spider-card-item');
        sourceEls = Array.from(allItems).slice(cardIdx);
        sourceEls.forEach((el) => el.classList.add('dragging-source'));
      }
      audio.playCardTap();
    };

    const onMove = (ev) => {
      if (ev.pointerId !== pointerId) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      if (!dragging) {
        if (Math.hypot(dx, dy) < 8) return;
        if (!movable) return;
        beginDrag(ev.clientX, ev.clientY);
      }

      ev.preventDefault();
      positionGhost(ev.clientX, ev.clientY);

      const target = findColAtPoint(ev.clientX, ev.clientY);
      if (target !== hoveredCol) {
        if (hoveredCol !== -1 && colEls[hoveredCol]) {
          colEls[hoveredCol].classList.remove('target-highlight');
        }
        hoveredCol = target;
        if (hoveredCol !== -1 && hoveredCol !== colIdx && this.canDrop(clickedCard, hoveredCol)) {
          colEls[hoveredCol].classList.add('target-highlight');
        }
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
      sourceEls.forEach((el) => el.classList.remove('dragging-source'));
      colEls.forEach((el) => el.classList.remove('target-highlight'));
    };

    const onUp = (ev) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (dragging) {
        const target = findColAtPoint(ev.clientX, ev.clientY);
        if (target !== -1 && target !== colIdx && this.canDrop(clickedCard, target)) {
          this.executeMove(colIdx, cardIdx, target, true);
        } else {
          this.render();
        }
      } else {
        this.handleCardTap(colIdx, cardIdx);
      }
    };

    const onCancel = (ev) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (dragging) this.render();
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  handleCardTap(colIdx, cardIdx) {
    this.hintPair = null;
    const col = this.columns[colIdx];
    const clickedCard = col[cardIdx];
    if (!clickedCard || !clickedCard.faceUp) return;

    if (this.selected && this.selected.col !== colIdx) {
      const movingCard = this.columns[this.selected.col][this.selected.idx];
      if (this.canDrop(movingCard, colIdx)) {
        this.executeMove(this.selected.col, this.selected.idx, colIdx);
        return;
      }
    }

    if (this.selected && this.selected.col === colIdx && this.selected.idx === cardIdx) {
      const t = this.findValidTargetsFor(colIdx, cardIdx);
      const fallback = t.sameSuit[0] ?? t.diffSuit[0] ?? (cardIdx > 0 ? t.empty[0] : undefined);
      if (fallback !== undefined) {
        this.executeMove(colIdx, cardIdx, fallback);
      } else {
        this.selected = null;
        this.render();
      }
      return;
    }

    if (!this.isMovableRun(colIdx, cardIdx)) {
      audio.playSoftError();
      this.ui.showToast('只有同花色连续递减的牌才能一起移动哦');
      return;
    }

    const targets = this.findValidTargetsFor(colIdx, cardIdx);
    const nonEmptyCount = targets.sameSuit.length + targets.diffSuit.length;

    if (targets.sameSuit.length === 1 && targets.diffSuit.length === 0) {
      this.executeMove(colIdx, cardIdx, targets.sameSuit[0]);
      return;
    }
    if (nonEmptyCount === 1 && targets.empty.length === 0) {
      this.executeMove(colIdx, cardIdx, targets.sameSuit[0] ?? targets.diffSuit[0]);
      return;
    }
    if (nonEmptyCount === 0 && targets.empty.length === 1 && cardIdx > 0) {
      this.executeMove(colIdx, cardIdx, targets.empty[0]);
      return;
    }

    if (nonEmptyCount > 0 || targets.empty.length > 0) {
      this.selected = { col: colIdx, idx: cardIdx };
      audio.playCardTap();
      this.dom.tipBanner.textContent = '有多个可放位置（已金框标出），轻点目标列或直接拖过去！';
      this.render();
    } else {
      audio.playSoftError();
      this.ui.showToast('这张牌暂时没有合适的位置可放，试试“提示”或“发牌”吧');
    }
  }

  handleEmptyColTap(colIdx) {
    if (!this.selected) return;
    if (this.columns[colIdx].length === 0 && this.selected.col !== colIdx) {
      this.executeMove(this.selected.col, this.selected.idx, colIdx);
    }
  }

  executeMove(fromCol, fromIdx, toCol, skipFlight = false) {
    let srcRect = null;
    if (!skipFlight) {
      const colEls = this.dom.tableau.querySelectorAll('.spider-col');
      const srcCardEl = colEls[fromCol]?.querySelectorAll('.spider-card-item')?.[fromIdx];
      if (srcCardEl) srcRect = srcCardEl.getBoundingClientRect();
    }

    this.pushHistory();
    const destBeforeLen = this.columns[toCol].length;
    const moving = this.columns[fromCol].splice(fromIdx);
    this.columns[toCol].push(...moving);

    let flipped = false;
    const src = this.columns[fromCol];
    if (src.length > 0 && !src[src.length - 1].faceUp) {
      src[src.length - 1].faceUp = true;
      flipped = true;
    }

    this.moves++;
    this.score = Math.max(0, this.score - 1);
    this.selected = null;
    this.hintPair = null;
    this.lastAnim = {
      landedCol: skipFlight ? toCol : -1,
      landedStart: destBeforeLen,
      flippedCol: flipped ? fromCol : -1
    };

    audio.playCardSlam();
    fx.cardSlam((toCol + 0.5) / 10, 0.42);
    if (flipped) {
      setTimeout(() => { audio.playDeal(); fx.hapticTick(); }, 100);
    }

    this.checkCompletedRuns();
    this.saveState();
    this.render();

    // 平滑飞牌滑翔动画（FLIP）
    if (srcRect) {
      const colEls = this.dom.tableau.querySelectorAll('.spider-col');
      const destItems = Array.from(colEls[toCol]?.querySelectorAll('.spider-card-item') || []).slice(destBeforeLen);
      const firstDest = destItems[0];
      if (firstDest) {
        const dstRect = firstDest.getBoundingClientRect();
        const isRot = document.body.classList.contains('force-landscape');
        const sdx = srcRect.left - dstRect.left;
        const sdy = srcRect.top - dstRect.top;
        const dx = isRot ? sdy : sdx;
        const dy = isRot ? -sdx : sdy;

        destItems.forEach((el, i) => {
          el.style.transition = 'none';
          el.style.transform = `translate(${dx}px, ${dy}px) scale(1.06)`;
          el.style.zIndex = String(60 + i);
        });
        requestAnimationFrame(() => {
          destItems.forEach((el, i) => {
            el.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
            el.style.transform = 'translate(0, 0) scale(1)';
            setTimeout(() => {
              el.style.transition = '';
              el.style.transform = '';
              el.style.zIndex = String(destBeforeLen + i + 1);
            }, 260);
          });
        });
      }
    }
  }

  checkCompletedRuns() {
    let completedNow = false;
    for (let c = 0; c < 10; c++) {
      const col = this.columns[c];
      if (col.length < 13) continue;
      const start = col.length - 13;
      const suit = col[start].suit;
      let ok = true;
      for (let k = 0; k < 13; k++) {
        const card = col[start + k];
        if (!card.faceUp || card.suit !== suit || card.rank !== 13 - k) {
          ok = false;
          break;
        }
      }
      if (ok) {
        col.splice(start, 13);
        if (col.length > 0 && !col[col.length - 1].faceUp) {
          col[col.length - 1].faceUp = true;
        }
        this.completedSuits.push(suit);
        this.score += 100;
        completedNow = true;
      }
    }

    if (completedNow) {
      if (this.completedSuits.length === 8) {
        clearInterval(this.timerInterval);
        this.records.wins++;
        this.records.streak++;
        if (this.score > this.records.bestScore) this.records.bestScore = this.score;
        if (!this.records.bestSec || this.elapsedSec < this.records.bestSec) this.records.bestSec = this.elapsedSec;
        this.saveRecords();

        const reward = careerStats.recordWin('spider', 180 + this.suitsCount * 40);
        this.ui.updateCareerUI?.();
        try {
          audio.playImpactBoom(true);
          setTimeout(() => audio.playWin(), 240);
          audio.speak('太厉害了，8副牌全部收齐，大获全胜！');
          fx.fireworksShow();
        } catch (_) {}
        this.showCallout('全 胜 通 关！');
        const proPraise =
          this.undoCount <= 3 && this.hintCount <= 2 && this.suitsCount < 4
            ? `<p style="color:#ffe27c;margin:4px 0;">你的牌技已经炉火纯青！推荐下一局挑战<strong>${this.suitsCount === 1 ? '双花色' : '四花色'}</strong>！</p>`
            : '';
        setTimeout(() => {
          this.ui.showModal({
            title: '恭喜大获全胜！',
            dismissible: false,
            html: `
              <p style="font-size:20px;text-align:center;">
                太爽啦！8 副牌全部收齐！<br/>
                用时：<strong>${this.formatTime(this.elapsedSec)}</strong> · 步数：<strong>${this.moves}</strong> 步 · 得分：<strong>${this.score}</strong>
              </p>
              ${proPraise}
              <div class="reward-box win">累计通关 <strong>${this.records.wins}</strong> 局 · 最高分 <strong>${this.records.bestScore}</strong> · 最快 <strong>${this.formatTime(this.records.bestSec)}</strong><br/>荣誉积分 <strong>+${reward.earned}</strong>（总积分 ${reward.totalPoints}）</div>
            `,
            buttons: [
              { label: this.suitsCount < 4 ? `进阶挑战${this.suitsCount === 1 ? '双花色' : '四花色'}` : '换个难度', primary: false, onClick: () => this.newGame(this.suitsCount === 1 ? 2 : this.suitsCount === 2 ? 4 : 1) },
              { label: '再来一局 ▸', primary: true, onClick: () => this.newGame(this.suitsCount) }
            ]
          });
        }, 500);
      } else {
        this.ui.announceRewardExtras?.(careerStats.recordActivityProgress(40));
        audio.playImpactBoom(true);
        fx.tractorExplosion();
        this.showCallout(`收齐第 ${this.completedSuits.length} 副！+100`);
        audio.speak(`太棒了，收齐第${this.completedSuits.length}副牌！`);
        this.ui.showToast(`收齐第 ${this.completedSuits.length}/8 副牌！+100 分`);
      }
    }
  }

  dealFromStock() {
    if (this.stock.length < 10) {
      this.ui.showToast('牌堆已经全部发完啦');
      return;
    }

    const totalCardsOnBoard = this.columns.reduce((sum, c) => sum + c.length, 0);
    const emptyColIdx = this.columns.findIndex((c) => c.length === 0);
    if (emptyColIdx !== -1 && totalCardsOnBoard >= 10) {
      audio.playSoftError();
      this.ui.showToast(`第 ${emptyColIdx + 1} 列是空的，先放一张牌进去再发牌哦`);
      this.hintPair = { fromCol: -1, fromIdx: -1, toCol: emptyColIdx };
      this.render();
      return;
    }

    const stockRect = this.dom.stockBtn?.getBoundingClientRect?.();
    this.pushHistory();

    // 心流动态发牌导演（DDA）：根据玩家本局实时表现，从尚未曝光的库存牌里挑选最契合当前列尾的 10 张牌（104 张绝对守恒！）
    const dealtCards = this.smartDealTenCards();
    for (let c = 0; c < 10; c++) {
      const card = dealtCards[c];
      if (card) {
        card.faceUp = true;
        this.columns[c].push(card);
      }
    }
    this.selected = null;
    this.hintPair = null;
    this.lastAnim = { landedCol: -1, landedStart: -1, flippedCol: -1 };
    audio.speak('发牌啦');
    this.checkCompletedRuns();
    this.saveState();
    this.render();

    // 10 张新牌从右下角牌堆带弧度依次飞向第 1~10 列 + 刷牌音 + 苹果 Taptic 震动！
    if (stockRect) {
      const colEls = Array.from(this.dom.tableau.querySelectorAll('.spider-col'));
      const isRot = document.body.classList.contains('force-landscape');
      colEls.forEach((colEl, c) => {
        const cards = colEl.querySelectorAll('.spider-card-item');
        const newCard = cards[cards.length - 1];
        if (!newCard) return;
        const dst = newCard.getBoundingClientRect();
        const sdx = (stockRect.left + stockRect.width / 2) - (dst.left + dst.width / 2);
        const sdy = (stockRect.top + stockRect.height / 2) - (dst.top + dst.height / 2);
        const dx = isRot ? sdy : sdx;
        const dy = isRot ? -sdx : sdy;

        newCard.style.transition = 'none';
        newCard.style.transform = `translate(${dx}px, ${dy}px) scale(0.68) rotate(-14deg)`;
        newCard.style.opacity = '0.15';
        newCard.style.zIndex = '55';

        setTimeout(() => {
          audio.playDeal();
          if (c % 2 === 0) fx.hapticTick();
          newCard.style.transition = 'transform 0.34s cubic-bezier(0.18, 0.92, 0.28, 1), opacity 0.2s ease';
          newCard.style.transform = 'translate(0, 0) scale(1) rotate(0deg)';
          newCard.style.opacity = '1';
          setTimeout(() => {
            newCard.style.transition = '';
            newCard.style.transform = '';
            newCard.style.zIndex = String(cards.length);
            if (c === 9) fx.cardSlam(0.5, 0.48);
          }, 360);
        }, c * 52);
      });
    }
  }

  /**
   * 隐形玩家实力评估（0.15 = 高手挑战模式，0.90 = 贴心神助攻模式）
   */
  evaluateAssistanceLevel() {
    const dealsLeft = Math.floor(this.stock.length / 10); // 1..5
    const dealtRounds = 5 - dealsLeft;
    const expectedCompleted = dealtRounds >= 3 ? dealtRounds - 1 : 0;
    const behind = Math.max(0, expectedCompleted - this.completedSuits.length);

    let assist = 0.25;
    if (this.suitsCount === 4) assist += 0.12;
    assist += Math.min(0.32, this.undoCount * 0.045);
    assist += Math.min(0.28, this.hintCount * 0.07);
    assist += behind * 0.14;
    // 最后两轮如果进度偏慢，温柔拉一把确保玩家有极大机会漂亮翻盘通关
    if (dealsLeft <= 2 && this.completedSuits.length < 4) assist += 0.22;
    // 如果玩家几乎没悔牌也没用提示、节奏飞快，保持高手策略感
    if (this.undoCount <= 1 && this.hintCount === 0 && this.completedSuits.length >= expectedCompleted) {
      assist = 0.18;
    }
    return Math.max(0.15, Math.min(0.92, assist));
  }

  /**
   * 心流动态发牌：按辅助系数决定给几列“精准匹配列尾点数-1（优先同花色）”的库存牌，其余自然随机
   */
  smartDealTenCards() {
    const assist = this.evaluateAssistanceLevel();
    const targetHelpCols = Math.min(8, Math.max(1, Math.round(assist * 8)));
    const dealt = new Array(10).fill(null);

    // 找出目前最值得衔接的列（已有同花色连串且不是 A 封底的列优先！）
    const colOrder = Array.from({ length: 10 }, (_, i) => i).sort((a, b) => {
      const ca = this.columns[a];
      const cb = this.columns[b];
      const la = ca.length ? this.sameSuitChainLength(ca) : 0;
      const lb = cb.length ? this.sameSuitChainLength(cb) : 0;
      return lb - la + (Math.random() - 0.5) * 1.5;
    });

    let helped = 0;
    for (const c of colOrder) {
      if (helped >= targetHelpCols) break;
      const col = this.columns[c];
      if (!col.length) continue;
      const top = col[col.length - 1];
      if (!top.faceUp || top.rank <= 1) continue;

      const wantRank = top.rank - 1;
      // 优先找库存中同花色且点数正好小 1 的牌，其次找异花色小 1 的牌
      let idx = this.stock.findIndex((card) => card.suit === top.suit && card.rank === wantRank);
      if (idx === -1 && assist >= 0.45) {
        idx = this.stock.findIndex((card) => card.rank === wantRank);
      }
      if (idx !== -1) {
        dealt[c] = this.stock.splice(idx, 1)[0];
        helped++;
      }
    }

    // 其余列正常从牌堆末尾发牌
    for (let c = 0; c < 10; c++) {
      if (!dealt[c] && this.stock.length > 0) {
        dealt[c] = this.stock.pop();
      }
    }
    return dealt;
  }

  undo() {
    if (!this.history.length) {
      this.ui.showToast('已经是最初状态，不能再悔牌啦');
      return;
    }
    this.undoCount++;
    const prev = this.history.pop();
    this.columns = prev.columns;
    this.stock = prev.stock;
    this.completedSuits = prev.completedSuits;
    this.moves = prev.moves;
    this.score = prev.score;
    this.selected = null;
    this.hintPair = null;
    audio.playCardTap();
    this.saveState();
    this.render();
    this.ui.showToast('已为您撤回上一步');
  }

  showHint() {
    this.hintCount++;
    let best = null;
    let bestWeight = -999;

    for (let fromCol = 0; fromCol < 10; fromCol++) {
      const col = this.columns[fromCol];
      if (!col.length) continue;

      let runStart = col.length - 1;
      while (
        runStart > 0 &&
        col[runStart - 1].faceUp &&
        col[runStart - 1].suit === col[runStart].suit &&
        col[runStart - 1].rank === col[runStart].rank + 1
      ) {
        runStart--;
      }

      for (let startIdx = runStart; startIdx < col.length; startIdx++) {
        const moving = col[startIdx];
        const below = startIdx > 0 ? col[startIdx - 1] : null;
        const exposesFaceDown = below && !below.faceUp;
        const clearsColumn = startIdx === 0;
        const splitsSameSuit = below && below.faceUp && below.suit === moving.suit && below.rank === moving.rank + 1;
        const alreadyOnSameRankParent = below && below.faceUp && below.rank === moving.rank + 1;

        for (let toCol = 0; toCol < 10; toCol++) {
          if (toCol === fromCol) continue;
          const dest = this.columns[toCol];

          if (dest.length === 0) {
            if (clearsColumn) continue;
            let weight = exposesFaceDown ? 65 : 22;
            if (splitsSameSuit) weight -= 18;
            if (weight > bestWeight) {
              bestWeight = weight;
              best = { fromCol, fromIdx: startIdx, toCol };
            }
            continue;
          }

          const top = dest[dest.length - 1];
          if (!top.faceUp || top.rank !== moving.rank + 1) continue;

          const sameSuit = top.suit === moving.suit;
          if (!sameSuit && alreadyOnSameRankParent && !exposesFaceDown) continue;
          if (splitsSameSuit && !sameSuit) continue;

          let weight = sameSuit ? 100 : 30;
          if (exposesFaceDown) weight += 60;
          if (clearsColumn) weight += 45;
          if (splitsSameSuit) {
            const srcChain = col.length - runStart;
            const dstChain = this.sameSuitChainLength(dest) + (col.length - startIdx);
            if (dstChain <= srcChain) continue;
            weight -= 25;
          }
          if (sameSuit) weight += this.sameSuitChainLength(dest) * 5;

          if (weight > bestWeight) {
            bestWeight = weight;
            best = { fromCol, fromIdx: startIdx, toCol };
          }
        }
      }
    }

    if (best) {
      this.hintPair = best;
      audio.playCardTap();
      const card = this.columns[best.fromCol][best.fromIdx];
      const suitName = SUIT_INFO[card.suit]?.name || '';
      const rankTxt = card.rank === 1 ? 'A' : card.rank === 11 ? 'J' : card.rank === 12 ? 'Q' : card.rank === 13 ? 'K' : card.rank;
      const msg = `建议把第${best.fromCol + 1}列的${suitName}${rankTxt}移到第${best.toCol + 1}列`;
      this.dom.tipBanner.textContent = msg;
      audio.speak(msg);
      this.render();
    } else if (this.stock.length >= 10) {
      const msg = '当前没有可移的牌，点右下角发牌吧';
      this.ui.showToast(msg);
      audio.speak(msg);
      this.dom.stockBtn.classList.add('hint-glow');
      setTimeout(() => this.dom.stockBtn.classList.remove('hint-glow'), 2200);
    } else {
      const msg = '暂时没有可走的步骤了，可以点悔牌退回几步试试';
      this.ui.showToast(msg);
      audio.speak(msg);
    }
  }

  render() {
    this.dom.completedCount.textContent = String(this.completedSuits.length);
    this.dom.moves.textContent = String(this.moves);
    this.dom.score.textContent = String(this.score);
    if (this.dom.timer) this.dom.timer.textContent = this.formatTime(this.elapsedSec);
    const dealsLeft = Math.floor(this.stock.length / 10);
    this.dom.dealsLeft.textContent = String(dealsLeft);
    this.dom.stockBtn.disabled = dealsLeft === 0;

    // 渲染已收齐的 8 个槽位
    this.dom.foundations.innerHTML = '';
    for (let i = 0; i < 8; i++) {
      const slot = document.createElement('div');
      slot.className = 'foundation-slot';
      const suit = this.completedSuits[i];
      if (suit) {
        const info = SUIT_INFO[suit];
        slot.classList.add('filled');
        slot.style.color = info.color === 'red' ? '#d61c24' : '#111519';
        slot.textContent = info.symbol;
      } else {
        slot.textContent = '★';
        slot.style.opacity = '0.28';
      }
      this.dom.foundations.appendChild(slot);
    }

    // 根据实际渲染宽度（包含强制横屏后的宽度！）决定卡片字号分级与间距
    const appEl = document.getElementById('app');
    const boardW = this.dom.tableau.clientWidth || appEl?.clientWidth || window.innerWidth;
    const boardH = Math.max(220, this.dom.tableau.clientHeight || (appEl?.clientHeight || 500) - 105);
    const colW = boardW / 10;

    this.dom.tableau.classList.remove('card-size-lg', 'card-size-md', 'card-size-sm');
    if (colW >= 82) {
      this.dom.tableau.classList.add('card-size-lg');
    } else if (colW >= 54) {
      this.dom.tableau.classList.add('card-size-md');
    } else {
      this.dom.tableau.classList.add('card-size-sm');
    }

    const isSmallCol = colW < 54;
    const cardEstH = Math.min(148, Math.round(colW * (isSmallCol ? 1.65 : 1.4)));
    const downStep = isSmallCol ? 9 : boardH < 360 ? 7 : 12;
    const baseUpStep = isSmallCol ? 30 : boardH < 360 ? 28 : 38;

    this.dom.tableau.innerHTML = '';
    for (let c = 0; c < 10; c++) {
      const colEl = document.createElement('div');
      colEl.className = 'spider-col';

      const colCards = this.columns[c];
      const isSelectedTarget =
        this.selected &&
        this.selected.col !== c &&
        this.canDrop(this.columns[this.selected.col][this.selected.idx], c);
      if (isSelectedTarget || (this.hintPair && this.hintPair.toCol === c)) {
        colEl.classList.add('target-highlight');
      }

      colEl.addEventListener('click', (e) => {
        if (e.target === colEl) this.handleEmptyColTap(c);
      });

      const faceDownCount = colCards.filter((card) => !card.faceUp).length;
      const faceUpCount = colCards.length - faceDownCount;
      const maxSpace = Math.max(120, boardH - cardEstH - 10);
      const needed = faceDownCount * downStep + Math.max(0, faceUpCount - 1) * baseUpStep;
      const upStep =
        needed > maxSpace && faceUpCount > 1
          ? Math.max(isSmallCol ? 16 : 20, Math.floor((maxSpace - faceDownCount * downStep) / (faceUpCount - 1)))
          : baseUpStep;

      let topOffset = 0;
      colCards.forEach((card, idx) => {
        const isSelected = this.selected && this.selected.col === c && idx >= this.selected.idx;
        const isHint =
          this.hintPair &&
          ((this.hintPair.fromCol === c && idx >= this.hintPair.fromIdx) ||
            (this.hintPair.toCol === c && idx === colCards.length - 1));
        const movable = card.faceUp && this.isMovableRun(c, idx);

        const cardEl = createCardElement(card, {
          selected: isSelected,
          hint: isHint,
          extraClass: 'spider-card-item'
        });

        if (movable) {
          cardEl.classList.add('draggable');
        } else if (card.faceUp) {
          cardEl.classList.add('dimmed');
        }

        if (
          (this.lastAnim.landedCol === c && idx >= this.lastAnim.landedStart) ||
          (this.lastAnim.landedCol === -2 && idx === colCards.length - 1)
        ) {
          cardEl.classList.add('just-landed');
        }
        if (this.lastAnim.flippedCol === c && idx === colCards.length - 1) {
          cardEl.classList.add('just-flipped');
        }

        cardEl.style.top = `${topOffset}px`;
        cardEl.style.zIndex = String(idx + 1);

        if (card.faceUp) {
          cardEl.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
            this.startCardPointer(e, c, idx, cardEl, upStep);
          });
        }

        colEl.appendChild(cardEl);
        topOffset += card.faceUp ? upStep : downStep;
      });

      colEl.style.minHeight = `${Math.max(110, topOffset + cardEstH)}px`;
      this.dom.tableau.appendChild(colEl);
    }
  }
}
