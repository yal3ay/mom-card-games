/**
 * 拖拉机 / 升级 80分（两副牌 108 张 · 四人单机版）
 * 座位：0 = 妈妈(南), 1 = 西家(对手), 2 = 对家(北·队友), 3 = 东家(对手)
 * 逆时针出牌顺序：0 -> 3 -> 2 -> 1 -> 0
 */

import { audio } from './audio.js?v=26';
import { createCardElement, cardPointValue, suitSvg, SUIT_INFO, RANK_LABELS } from './cards.js?v=27';
import { careerStats } from './stats.js?v=15';
import { fx } from './fx.js?v=19';

const SEAT_NAMES = ['妈妈', '西家', '对家', '东家'];
const SUITS = ['spade', 'heart', 'club', 'diamond'];
const SAVE_KEY = 'mom_cards_tractor_progress_v1';
const MIDGAME_KEY = 'mom_cards_tractor_midgame_v1';

function safeReadStore(key) {
  try {
    const ls = localStorage.getItem(key);
    if (ls) return ls;
    if (typeof window !== 'undefined' && window.AndroidStore?.get) {
      const nat = window.AndroidStore.get(key);
      if (nat) {
        localStorage.setItem(key, nat);
        return nat;
      }
    }
  } catch (_) {}
  return null;
}

function safeWriteStore(key, val) {
  try {
    localStorage.setItem(key, val);
    if (typeof window !== 'undefined' && window.AndroidStore?.set) {
      window.AndroidStore.set(key, val);
    }
  } catch (_) {}
}

export class TractorGame {
  constructor(ui) {
    this.ui = ui;
    this.timers = [];
    this.started = false;

    // 跨局等级进度（0/2 为妈妈队，1/3 为对手队）
    this.momTeamLevel = 2;
    this.oppTeamLevel = 2;
    this.dealerSeat = null; // 首局谁亮主谁坐庄

    // 本局状态
    this.phase = 'idle'; // idle | bidding | burying | playing | roundEnd
    this.level = 2;
    this.trumpSuit = null; // 'spade'|'heart'|'club'|'diamond'|null
    this.bidderSeat = null;
    this.bidStrength = 0; // 1=单张亮主, 2=一对反主, 3=双王无主

    this.hands = [[], [], [], []];
    this.bottomCards = [];
    this.pickedBottomIds = new Set();

    this.defenderPoints = 0;
    this.currentLeader = 0;
    this.currentTurn = 0;
    this.currentTrick = []; // [{ seat, cards, analysis }]
    this.lastTrick = null;
    this.trickUndoSnapshot = null;

    this.selectedIds = new Set();
    this.opponentSharpness = 0.75; // 动态对手聪明度（按等级与连胜/连输自动调节）
    this.bubbleTimers = {};
    this.idleHintTimer = null;

    this.dom = {
      level: document.getElementById('tractor-level'),
      trumpPill: document.getElementById('tractor-trump-pill'),
      dealerPill: document.getElementById('tractor-dealer-pill'),
      points: document.getElementById('tractor-points'),
      phaseBanner: document.getElementById('tractor-phase-banner'),
      bidPanel: document.getElementById('tractor-bid-panel'),
      bidTitle: document.getElementById('tractor-bid-title'),
      bidButtons: document.getElementById('tractor-bid-buttons'),
      btnPassBid: document.getElementById('tractor-btn-pass-bid'),
      momHand: document.getElementById('tractor-mom-hand'),
      btnHint: document.getElementById('tractor-btn-hint'),
      btnClear: document.getElementById('tractor-btn-clear'),
      btnPlay: document.getElementById('tractor-btn-play'),
      btnAutoBury: document.getElementById('tractor-btn-auto-bury'),
      btnConfirmBury: document.getElementById('tractor-btn-confirm-bury'),
      btnNextRound: document.getElementById('tractor-btn-next-round')
    };

    this.loadProgress();
    this.bindEvents();
  }

  loadProgress() {
    try {
      const saved = JSON.parse(safeReadStore(SAVE_KEY) || 'null');
      if (saved) {
        this.momTeamLevel = saved.momTeamLevel || 2;
        this.oppTeamLevel = saved.oppTeamLevel || 2;
        if (saved.dealerSeat === 0 || saved.dealerSeat === 1 || saved.dealerSeat === 2 || saved.dealerSeat === 3) {
          this.dealerSeat = saved.dealerSeat;
        }
      }
    } catch (_) {}
  }

  saveProgress() {
    safeWriteStore(
      SAVE_KEY,
      JSON.stringify({
        momTeamLevel: this.momTeamLevel,
        oppTeamLevel: this.oppTeamLevel,
        dealerSeat: this.dealerSeat
      })
    );
  }

  saveMidgame() {
    if (this.phase !== 'playing') {
      safeWriteStore(MIDGAME_KEY, '');
      return;
    }
    safeWriteStore(
      MIDGAME_KEY,
      JSON.stringify({
        level: this.level,
        trumpSuit: this.trumpSuit,
        bidderSeat: this.bidderSeat,
        dealerSeat: this.dealerSeat,
        defenderPoints: this.defenderPoints,
        currentLeader: this.currentLeader,
        hands: this.hands,
        bottomCards: this.bottomCards
      })
    );
  }

  loadMidgame() {
    try {
      const raw = safeReadStore(MIDGAME_KEY);
      if (!raw) return false;
      const d = JSON.parse(raw);
      if (!d || !Array.isArray(d.hands) || d.hands.length !== 4 || d.hands[0].length === 0) return false;
      this.level = d.level || this.momTeamLevel;
      this.trumpSuit = d.trumpSuit ?? null;
      this.bidderSeat = d.bidderSeat ?? 0;
      this.dealerSeat = d.dealerSeat ?? 0;
      this.defenderPoints = d.defenderPoints || 0;
      this.currentLeader = d.currentLeader ?? this.dealerSeat;
      this.currentTurn = this.currentLeader;
      this.hands = d.hands;
      this.bottomCards = d.bottomCards || [];
      this.currentTrick = [];
      this.lastTrick = null;
      this.selectedIds.clear();
      this.phase = 'playing';
      this.saveTrickUndoSnapshot();
      return true;
    } catch (_) {
      return false;
    }
  }

  clearTimers() {
    this.timers.forEach((t) => clearTimeout(t));
    this.timers = [];
  }

  schedule(fn, ms) {
    const id = setTimeout(fn, ms);
    this.timers.push(id);
    return id;
  }

  bindEvents() {
    this.dom.btnPassBid.addEventListener('click', () => this.finishBidding());
    this.dom.btnClear.addEventListener('click', () => {
      this.selectedIds.clear();
      audio.playCardTap();
      this.renderHandAndControls();
    });
    this.dom.btnHint.addEventListener('click', () => this.applyHintForMom());
    this.dom.btnPlay.addEventListener('click', () => this.handleMomPlay());
    this.dom.btnAutoBury.addEventListener('click', () => this.autoSelectBuryForMom());
    this.dom.btnConfirmBury.addEventListener('click', () => this.confirmMomBury());
    this.dom.btnNextRound?.addEventListener('click', () => this.startNewRound());

    // 快捷趣味互动按钮与浮板
    const chatBtn = document.getElementById('tractor-btn-chat');
    const chatTray = document.getElementById('tractor-chat-tray');
    if (chatBtn && chatTray) {
      chatBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        chatTray.classList.toggle('hidden');
      });
      chatTray.querySelectorAll('.chat-option').forEach((opt) => {
        opt.addEventListener('click', () => {
          chatTray.classList.add('hidden');
          if (opt.dataset.action === 'music') {
            const next = audio.cycleMusicStyle();
            this.showSeatBubble(0, `换一首${next.label}听听！`);
            this.ui.showToast(`已切换音乐：${next.label}`);
            return;
          }
          const msg = opt.dataset.msg;
          const replySeat = Number(opt.dataset.replySeat || 2);
          const reply = opt.dataset.reply || '好的好的！';
          if (msg) {
            this.showSeatBubble(0, msg);
            audio.speak(msg);
            this.schedule(() => this.showSeatBubble(replySeat, reply), 750);
          }
        });
      });
    }

    document.getElementById('tractor-btn-last').addEventListener('click', () => this.showLastTrickModal());
    document.getElementById('tractor-btn-bottom').addEventListener('click', () => this.showBottomModal());
    document.getElementById('tractor-btn-undo').addEventListener('click', () => this.undoTrick());
    document.getElementById('tractor-btn-new').addEventListener('click', () => {
      this.ui.showModal({
        title: '开始新一局拖拉机？',
        html: '<p>您可以直接重新发牌，或者重置回“打 2”重新开始升级。</p>',
        buttons: [
          { label: '继续当前局', primary: false },
          {
            label: '重置回打 2',
            primary: false,
            onClick: () => {
              this.momTeamLevel = 2;
              this.oppTeamLevel = 2;
              this.dealerSeat = null;
              this.saveProgress();
              this.startNewRound();
            }
          },
          { label: '重新发牌', primary: true, onClick: () => this.startNewRound() }
        ]
      });
    });

    const helpBtn = document.getElementById('tractor-btn-help');
    if (helpBtn) helpBtn.addEventListener('click', () => {
      this.ui.showModal({
        title: '拖拉机（80分升级）怎么玩',
        html: `
          <ul>
            <li><strong>分组</strong>：<strong>妈妈</strong>和正对面的<strong>对家</strong>是一伙；左边的西家和右边的东家是一伙。</li>
            <li><strong>亮主与扣底</strong>：手里有当前级牌（比如打 2 时有 2）就可以点按钮<strong>亮主</strong>。坐庄后拿 8 张底牌，再扣掉 8 张不想要的牌（可点<strong>“帮我选底”</strong>）。</li>
            <li><strong>牌的大小</strong>：<strong>大王 &gt; 小王 &gt; 主级牌 &gt; 副级牌 &gt; 主花色 A..2 &gt; 副花色 A..2</strong>。所有主牌都排在最左边并标了金色<strong>“主”</strong>字！</li>
            <li><strong>出牌牌型</strong>：支持<strong>单张、对子、连对（拖拉机）和甩牌</strong>。有带红色角标的 <strong>5（5分）、10（10分）、K（10分）</strong> 都是分牌。</li>
            <li><strong>胜负升级</strong>：闲家抓满 <strong>80 分</strong>就上台坐庄，不够 80 分则庄家继续坐庄并升级！不会出牌时点<strong>“智能提示”</strong>即可。</li>
          </ul>
        `,
        buttons: [{ label: '明白了，继续玩', primary: true }]
      });
    });
  }

  enter() {
    if (!this.started) {
      this.started = true;
      if (this.loadMidgame()) {
        this.renderAll();
        this.ui.showToast(`已为您恢复上次打到一半的牌局（打 ${RANK_LABELS[this.level]}）`);
        this.advanceTurn();
      } else {
        this.startNewRound();
      }
      return;
    }
    this.renderAll();
    // 若离开前在等待计时器（电脑思考/扣底/亮主自动过渡），返回后自动续跑防止卡局
    if (this.phase === 'playing') {
      this.advanceTurn();
    } else if (this.phase === 'burying' && this.dealerSeat !== 0) {
      this.scheduleAiBury();
    } else if (this.phase === 'bidding' && this.dom.bidPanel.classList.contains('hidden')) {
      this.schedule(() => this.finishBidding(), 600);
    }
  }

  leave() {
    this.clearTimers();
  }

  /* ================== 牌型与大小核心规则 ================== */

  isMomTeam(seat) {
    return seat === 0 || seat === 2;
  }

  isDealerTeam(seat) {
    if (this.dealerSeat === null) return false;
    return this.isMomTeam(seat) === this.isMomTeam(this.dealerSeat);
  }

  nextSeat(seat) {
    // 逆时针：南(0) -> 东(3) -> 北(2) -> 西(1) -> 南(0)
    return (seat + 3) % 4;
  }

  isTrump(card) {
    if (card.suit === 'joker') return true;
    if (card.rank === this.level) return true;
    if (this.trumpSuit && card.suit === this.trumpSuit) return true;
    return false;
  }

  effectiveSuit(card) {
    return this.isTrump(card) ? 'TRUMP' : card.suit;
  }

  /**
   * 计算同门牌内的紧密连续序号（用于比大小和判定拖拉机相邻！）
   */
  orderValue(card) {
    if (card.suit === 'joker') {
      return card.rank === 16 ? 115 : 114;
    }
    if (card.rank === this.level) {
      if (this.trumpSuit && card.suit === this.trumpSuit) return 113;
      return 112;
    }
    // 普通点数 2..14 跳过当前 level，紧密映射到 0..11
    const dense = card.rank > this.level ? card.rank - 3 : card.rank - 2;
    if (this.trumpSuit && card.suit === this.trumpSuit) {
      return 100 + dense;
    }
    return dense;
  }

  cardExactKey(card) {
    return `${card.suit}_${card.rank}`;
  }

  sortHand(hand) {
    const suitOrder = { TRUMP: 0, spade: 1, heart: 2, club: 3, diamond: 4 };
    hand.sort((a, b) => {
      const sa = suitOrder[this.effectiveSuit(a)];
      const sb = suitOrder[this.effectiveSuit(b)];
      if (sa !== sb) return sa - sb;
      const oa = this.orderValue(a);
      const ob = this.orderValue(b);
      if (oa !== ob) return ob - oa; // 大牌在左
      if (a.suit !== b.suit) return SUITS.indexOf(a.suit) - SUITS.indexOf(b.suit);
      return a.id - b.id;
    });
  }

  /**
   * 提取一组同门牌里的对子、拖拉机与单张结构
   */
  decomposeSameSuit(cards) {
    const byExact = new Map();
    for (const c of cards) {
      const k = this.cardExactKey(c);
      if (!byExact.has(k)) byExact.set(k, []);
      byExact.get(k).push(c);
    }

    const pairs = [];
    const singles = [];
    for (const group of byExact.values()) {
      if (group.length === 2) {
        pairs.push({
          cards: group,
          orderVal: this.orderValue(group[0]),
          exactKey: this.cardExactKey(group[0])
        });
      } else {
        singles.push({ cards: [group[0]], orderVal: this.orderValue(group[0]) });
      }
    }

    // 贪心把连续 orderVal 的对子组合成最长拖拉机
    pairs.sort((a, b) => a.orderVal - b.orderVal);
    const used = new Array(pairs.length).fill(false);
    const tractors = [];

    for (let i = 0; i < pairs.length; i++) {
      if (used[i]) continue;
      const chain = [pairs[i]];
      used[i] = true;
      let curVal = pairs[i].orderVal;
      for (let j = i + 1; j < pairs.length; j++) {
        if (!used[j] && pairs[j].orderVal === curVal + 1) {
          chain.push(pairs[j]);
          used[j] = true;
          curVal = pairs[j].orderVal;
        }
      }
      if (chain.length >= 2) {
        tractors.push({
          len: chain.length,
          keyVal: chain[chain.length - 1].orderVal,
          pairs: chain,
          cards: chain.flatMap((p) => p.cards)
        });
      } else {
        used[i] = false; // 放回单对
      }
    }

    const soloPairs = pairs.filter((_, idx) => !used[idx]);
    return { tractors, soloPairs, singles, totalPairs: pairs.length };
  }

  analyzePlay(cards) {
    if (!cards || !cards.length) return null;
    const suit = this.effectiveSuit(cards[0]);
    const sameSuit = cards.every((c) => this.effectiveSuit(c) === suit);
    if (!sameSuit) {
      return { type: 'mixed', suit: null, count: cards.length };
    }

    if (cards.length === 1) {
      return { type: 'single', suit, count: 1, keyVal: this.orderValue(cards[0]) };
    }

    const dec = this.decomposeSameSuit(cards);
    if (cards.length === 2 && dec.soloPairs.length === 1) {
      return { type: 'pair', suit, count: 2, keyVal: dec.soloPairs[0].orderVal };
    }

    if (dec.tractors.length === 1 && dec.soloPairs.length === 0 && dec.singles.length === 0) {
      return {
        type: 'tractor',
        suit,
        count: cards.length,
        tractorLen: dec.tractors[0].len,
        keyVal: dec.tractors[0].keyVal
      };
    }

    return {
      type: 'throw',
      suit,
      count: cards.length,
      tractors: dec.tractors,
      soloPairs: dec.soloPairs,
      singles: dec.singles,
      keyVal: Math.max(...cards.map((c) => this.orderValue(c)))
    };
  }

  /**
   * 检查甩牌是否能成功；若失败返回必须改出的最小组成部分
   */
  checkThrowAgainstOthers(leaderSeat, analysis) {
    const suit = analysis.suit;
    const beatenComponents = [];

    for (let s = 0; s < 4; s++) {
      if (s === leaderSeat) continue;
      const inSuit = this.hands[s].filter((c) => this.effectiveSuit(c) === suit);
      if (!inSuit.length) continue;
      const oppDec = this.decomposeSameSuit(inSuit);
      const oppMaxSingle = Math.max(...inSuit.map((c) => this.orderValue(c)));
      const oppAllPairs = [...oppDec.soloPairs, ...oppDec.tractors.flatMap((t) => t.pairs)];
      const oppMaxPair = oppAllPairs.length ? Math.max(...oppAllPairs.map((p) => p.orderVal)) : -1;

      for (const sg of analysis.singles) {
        if (oppMaxSingle > sg.orderVal) {
          beatenComponents.push({ score: sg.orderVal, cards: sg.cards });
        }
      }
      for (const pr of analysis.soloPairs) {
        if (oppMaxPair > pr.orderVal) {
          beatenComponents.push({ score: 200 + pr.orderVal, cards: pr.cards });
        }
      }
      for (const tr of analysis.tractors) {
        const hasBiggerTr = oppDec.tractors.some((ot) => ot.len >= tr.len && ot.keyVal > tr.keyVal);
        if (hasBiggerTr) {
          beatenComponents.push({ score: 400 + tr.keyVal, cards: tr.cards });
        }
      }
    }

    if (!beatenComponents.length) return { ok: true };
    beatenComponents.sort((a, b) => a.score - b.score);
    return { ok: false, forcedCards: beatenComponents[0].cards };
  }

  /**
   * 校验跟牌是否合法
   */
  validateFollow(selected, hand, leadAnalysis) {
    if (selected.length !== leadAnalysis.count) {
      return {
        ok: false,
        reason: `这轮需要出 ${leadAnalysis.count} 张牌，您现在选了 ${selected.length} 张`
      };
    }

    const suit = leadAnalysis.suit;
    const suitLabel = suit === 'TRUMP' ? '主牌' : SUIT_INFO[suit].name;
    const handInSuit = hand.filter((c) => this.effectiveSuit(c) === suit);
    const selInSuit = selected.filter((c) => this.effectiveSuit(c) === suit);

    const requiredSuitCount = Math.min(handInSuit.length, leadAnalysis.count);
    if (selInSuit.length < requiredSuitCount) {
      return {
        ok: false,
        reason: `您手里还有${suitLabel}，这轮必须先跟${suitLabel}哦`
      };
    }

    if (handInSuit.length >= leadAnalysis.count) {
      const handDec = this.decomposeSameSuit(handInSuit);
      const selDec = this.decomposeSameSuit(selInSuit);

      if (leadAnalysis.type === 'pair') {
        if (handDec.totalPairs >= 1 && selDec.totalPairs < 1) {
          return { ok: false, reason: `领出了对子，您手里有${suitLabel}对子时必须出对子哦` };
        }
      } else if (leadAnalysis.type === 'tractor') {
        const maxHandTr = handDec.tractors.reduce((m, t) => Math.max(m, t.len), 0);
        if (maxHandTr >= leadAnalysis.tractorLen) {
          const maxSelTr = selDec.tractors.reduce((m, t) => Math.max(m, t.len), 0);
          if (maxSelTr < leadAnalysis.tractorLen) {
            return { ok: false, reason: `领出了拖拉机，手里有${suitLabel}拖拉机时要跟拖拉机哦` };
          }
        } else {
          const reqPairs = Math.min(handDec.totalPairs, leadAnalysis.tractorLen);
          if (selDec.totalPairs < reqPairs) {
            return { ok: false, reason: `领出了拖拉机，手里有${suitLabel}对子时必须先跟出 ${reqPairs} 个对子` };
          }
        }
      } else if (leadAnalysis.type === 'throw') {
        const maxLeadTr = leadAnalysis.tractors.reduce((m, t) => Math.max(m, t.len), 0);
        const maxHandTr = handDec.tractors.reduce((m, t) => Math.max(m, t.len), 0);
        if (maxLeadTr >= 2 && maxHandTr >= maxLeadTr) {
          const maxSelTr = selDec.tractors.reduce((m, t) => Math.max(m, t.len), 0);
          if (maxSelTr < maxLeadTr) {
            return { ok: false, reason: `甩牌中包含拖拉机，您手里有${suitLabel}拖拉机时必须跟拖拉机哦` };
          }
        }
        const leadPairsNeeded =
          leadAnalysis.soloPairs.length +
          leadAnalysis.tractors.reduce((s, t) => s + t.len, 0);
        const reqPairs = Math.min(handDec.totalPairs, leadPairsNeeded);
        if (selDec.totalPairs < reqPairs) {
          return { ok: false, reason: `甩牌中包含对子，您手里有${suitLabel}对子时需要尽量跟对子哦` };
        }
      }
    }

    return { ok: true };
  }

  /**
   * 判断某手牌能否作为“毙牌”或“同门大牌”压过当前最大牌
   */
  canBeat(candidateCards, bestCards, leadAnalysis) {
    const cand = this.analyzePlay(candidateCards);
    const best = this.analyzePlay(bestCards);
    if (!cand || cand.type === 'mixed') return false;

    const leadSuit = leadAnalysis.suit;
    const isCandTrumpCut = leadSuit !== 'TRUMP' && cand.suit === 'TRUMP';
    const isBestTrumpCut = leadSuit !== 'TRUMP' && best.suit === 'TRUMP';

    // 如果当前最大是主牌毙牌，副牌绝对压不过
    if (isBestTrumpCut && !isCandTrumpCut) return false;
    // 如果既不是同门，也不是全主牌毙牌，不能压
    if (cand.suit !== leadSuit && !isCandTrumpCut) return false;

    // 校验结构匹配
    if (leadAnalysis.type === 'single') {
      if (isCandTrumpCut && !isBestTrumpCut) return true;
      return cand.keyVal > best.keyVal;
    }

    if (leadAnalysis.type === 'pair') {
      if (cand.type !== 'pair') return false;
      if (isCandTrumpCut && !isBestTrumpCut) return true;
      return cand.keyVal > best.keyVal;
    }

    if (leadAnalysis.type === 'tractor') {
      if (cand.type !== 'tractor' || cand.tractorLen !== leadAnalysis.tractorLen) return false;
      if (isCandTrumpCut && !isBestTrumpCut) return true;
      return cand.keyVal > best.keyVal;
    }

    // 甩牌：需要结构完全压制（仅全主毙牌常见）
    if (leadAnalysis.type === 'throw') {
      if (!isCandTrumpCut) return false; // 甩牌已验证同门无人更大
      const leadTrLens = leadAnalysis.tractors.map((t) => t.len).sort((a, b) => b - a);
      const leadPairCount =
        leadAnalysis.soloPairs.length + leadAnalysis.tractors.reduce((s, t) => s + t.len, 0);

      const candDec = this.decomposeSameSuit(candidateCards);
      const candTrLens = candDec.tractors.map((t) => t.len).sort((a, b) => b - a);
      if (candDec.totalPairs < leadPairCount) return false;
      for (let i = 0; i < leadTrLens.length; i++) {
        if ((candTrLens[i] || 0) < leadTrLens[i]) return false;
      }
      if (!isBestTrumpCut) return true;
      // 比较主毙牌里主结构的最大值
      const bestDec = this.decomposeSameSuit(bestCards);
      if (leadTrLens.length > 0) {
        return candDec.tractors[0].keyVal > bestDec.tractors[0].keyVal;
      }
      if (leadPairCount > 0) {
        const cMaxP = Math.max(...[...candDec.soloPairs, ...candDec.tractors.flatMap((t) => t.pairs)].map((p) => p.orderVal));
        const bMaxP = Math.max(...[...bestDec.soloPairs, ...bestDec.tractors.flatMap((t) => t.pairs)].map((p) => p.orderVal));
        return cMaxP > bMaxP;
      }
      return cand.keyVal > best.keyVal;
    }

    return false;
  }

  getTrickWinningEntry(trick) {
    if (!trick.length) return null;
    const leadAnalysis = trick[0].analysis;
    let best = trick[0];
    for (let i = 1; i < trick.length; i++) {
      if (this.canBeat(trick[i].cards, best.cards, leadAnalysis)) {
        best = trick[i];
      }
    }
    return best;
  }

  /* ================== 开局、亮主、扣底流程 ================== */

  computeDynamicBalance() {
    const winStreak = careerStats.data.winStreak || 0;
    const lossStreak = careerStats.data.lossStreak || 0;
    const lvl = this.level || 2;
    const jitter = (Math.random() - 0.5) * 0.24;

    let luckBias = jitter;
    let sharpness = 0.72 + Math.min(0.22, (lvl - 2) * 0.025) + jitter * 0.5;

    if (lossStreak >= 2) {
      luckBias = 0.35 + Math.random() * 0.25;
      sharpness = 0.45;
    } else if (winStreak >= 3) {
      luckBias = -0.32 - Math.random() * 0.2;
      sharpness = 0.94;
    } else if (lvl >= 8 && Math.random() < 0.6) {
      luckBias -= 0.16;
      sharpness = Math.min(0.96, sharpness + 0.1);
    }

    this.opponentSharpness = Math.max(0.38, Math.min(0.98, sharpness));
    return luckBias;
  }

  showSeatBubble(seat, text) {
    const el = document.getElementById(`chat-bubble-${seat}`);
    if (!el) return;
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(this.bubbleTimers[seat]);
    this.bubbleTimers[seat] = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  pickLine(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  startNewRound() {
    this.clearTimers();
    clearTimeout(this.idleHintTimer);
    this.phase = 'bidding';
    this.trumpSuit = null;
    this.bidderSeat = null;
    this.bidStrength = 0;
    this.defenderPoints = 0;
    this.currentTrick = [];
    this.lastTrick = null;
    this.trickUndoSnapshot = null;
    this.selectedIds.clear();
    this.pickedBottomIds.clear();

    // 决定本局打几
    if (this.dealerSeat === null) {
      this.level = this.momTeamLevel;
    } else {
      this.level = this.isMomTeam(this.dealerSeat) ? this.momTeamLevel : this.oppTeamLevel;
    }

    const luckBias = this.computeDynamicBalance();

    // 生成两副 108 张牌
    const deck = [];
    let uid = 0;
    for (let d = 0; d < 2; d++) {
      for (const suit of SUITS) {
        for (let rank = 2; rank <= 14; rank++) {
          deck.push({ id: uid++, suit, rank, deck: d });
        }
      }
      deck.push({ id: uid++, suit: 'joker', rank: 15, deck: d });
      deck.push({ id: uid++, suit: 'joker', rank: 16, deck: d });
    }

    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }

    this.bottomCards = deck.slice(0, 8);
    const dealPool = deck.slice(8);
    this.hands = [[], [], [], []];
    for (let i = 0; i < 100; i++) {
      this.hands[i % 4].push(dealPool[i]);
    }

    // 根据等级与连胜/连输柔和调节 1~2 张关键大牌，让手气有起伏、既不老赢也不老输
    if (Math.abs(luckBias) > 0.22) {
      const swaps = Math.abs(luckBias) > 0.4 ? 2 : 1;
      const favSeats = luckBias > 0 ? [0, 2] : [1, 3];
      const otherSeats = luckBias > 0 ? [1, 3] : [0, 2];
      for (let k = 0; k < swaps; k++) {
        const dst = favSeats[k % 2];
        const src = otherSeats[k % 2];
        const bigIdx = this.hands[src].findIndex((c) => c.suit === 'joker' || c.rank === this.level || c.rank === 14);
        const smallIdx = this.hands[dst].findIndex((c) => c.suit !== 'joker' && c.rank !== this.level && c.rank <= 7 && cardPointValue(c) === 0);
        if (bigIdx !== -1 && smallIdx !== -1) {
          const tmp = this.hands[src][bigIdx];
          this.hands[src][bigIdx] = this.hands[dst][smallIdx];
          this.hands[dst][smallIdx] = tmp;
        }
      }
    }

    audio.playDeal();
    audio.speak(`新一局开始，本局打${RANK_LABELS[this.level]}，请看牌亮主`);
    this.ui.announceRewardExtras?.(careerStats.recordPlayStarted());

    if (luckBias > 0.25) {
      this.schedule(() => this.showSeatBubble(2, '这把手气看着不错，加油！'), 500);
    } else if (luckBias < -0.25) {
      this.schedule(() => this.showSeatBubble(3, '这局我们可要认真打啦！'), 500);
    } else {
      this.schedule(() => this.showSeatBubble(2, this.pickLine(['开局啦，配合打好哦！', '来吧，看看谁手气旺！'])), 500);
    }

    // 先看电脑是否有强亮主，确定后再按主花色排序，保证所有主牌立刻整齐排在最左边！
    this.aiConsiderBid();
    this.hands.forEach((h) => this.sortHand(h));
    this.showMomBidOptions();
    this.renderAll();
  }

  aiConsiderBid() {
    // 电脑只在手里有级牌时按概率亮主
    for (const seat of [3, 2, 1]) {
      const levelCards = this.hands[seat].filter((c) => c.rank === this.level);
      if (!levelCards.length) continue;
      // 找手里最长花色的级牌
      const counts = {};
      for (const s of SUITS) {
        counts[s] = this.hands[seat].filter((c) => c.suit === s).length;
      }
      // 优先对子级牌
      for (const s of SUITS) {
        const pairCnt = levelCards.filter((c) => c.suit === s).length;
        if (pairCnt === 2 && this.bidStrength < 2) {
          this.trumpSuit = s;
          this.bidderSeat = seat;
          this.bidStrength = 2;
          return;
        }
      }
      if (this.bidStrength === 0) {
        levelCards.sort((a, b) => counts[b.suit] - counts[a.suit]);
        if (counts[levelCards[0].suit] >= 5 || Math.random() < 0.45) {
          this.trumpSuit = levelCards[0].suit;
          this.bidderSeat = seat;
          this.bidStrength = 1;
          return;
        }
      }
    }
  }

  showMomBidOptions() {
    const momHand = this.hands[0];
    const options = [];

    for (const s of SUITS) {
      const cnt = momHand.filter((c) => c.suit === s && c.rank === this.level).length;
      if (cnt >= 1 && this.bidStrength === 0) {
        options.push({ suit: s, strength: 1, label: `${SUIT_INFO[s].symbol} ${SUIT_INFO[s].name}亮主` });
      }
      if (cnt === 2 && this.bidStrength < 2) {
        options.push({ suit: s, strength: 2, label: `一对${SUIT_INFO[s].symbol}${RANK_LABELS[this.level]} 反主` });
      }
    }

    const bigJokers = momHand.filter((c) => c.suit === 'joker' && c.rank === 16).length;
    const smallJokers = momHand.filter((c) => c.suit === 'joker' && c.rank === 15).length;
    if ((bigJokers === 2 || smallJokers === 2) && this.bidStrength < 3) {
      options.push({ suit: null, strength: 3, label: '双王无主' });
    }

    this.dom.bidButtons.innerHTML = '';
    if (options.length > 0) {
      this.dom.bidPanel.classList.remove('hidden');
      if (this.bidderSeat !== null) {
        const curName = this.trumpSuit ? SUIT_INFO[this.trumpSuit].name : '无主';
        this.dom.bidTitle.textContent = `${SEAT_NAMES[this.bidderSeat]}亮了 ${curName}，妈妈要反主吗？`;
        this.dom.btnPassBid.textContent = '不反主，直接开打';
      } else {
        this.dom.bidTitle.textContent = `妈妈手里有 ${RANK_LABELS[this.level]}，要不要亮主坐庄？`;
        this.dom.btnPassBid.textContent = '暂不亮主';
      }

      options.forEach((opt) => {
        const btn = document.createElement('button');
        btn.className = 'btn-bid-suit';
        if (opt.suit === 'heart' || opt.suit === 'diamond' || opt.suit === null) {
          btn.classList.add('red');
        }
        btn.textContent = opt.label;
        btn.addEventListener('click', () => {
          this.trumpSuit = opt.suit;
          this.bidderSeat = 0;
          this.bidStrength = opt.strength;
          const label = opt.suit ? SUIT_INFO[opt.suit].name : '无主';
          audio.playChime();
          audio.speak(`妈妈亮了${label}主`);
          this.ui.showToast(`妈妈成功亮出 ${label} 为主`);
          this.finishBidding();
        });
        this.dom.bidButtons.appendChild(btn);
      });
    } else {
      this.dom.bidPanel.classList.add('hidden');
      const curDesc =
        this.bidderSeat !== null
          ? `${SEAT_NAMES[this.bidderSeat]}亮了 ${SUIT_INFO[this.trumpSuit].name} 为主`
          : '无人亮主，自动翻底牌定主';
      this.dom.phaseBanner.textContent = `${curDesc}，即将进入扣底...`;
      this.schedule(() => this.finishBidding(), 1200);
    }
  }

  finishBidding() {
    this.dom.bidPanel.classList.add('hidden');

    // 如果无人亮主，翻第一张非王底牌定主
    if (this.bidderSeat === null) {
      const flip = this.bottomCards.find((c) => c.suit !== 'joker') || { suit: 'heart' };
      this.trumpSuit = flip.suit;
      this.bidderSeat = 0; // 让妈妈坐庄更有乐趣！
      this.ui.showToast(`无人亮主，翻底牌定 ${SUIT_INFO[this.trumpSuit].name} 为主，妈妈坐庄！`);
    }

    if (this.dealerSeat === null) {
      this.dealerSeat = this.bidderSeat;
    }

    // 所有人按新主花色重新理牌
    this.hands.forEach((h) => this.sortHand(h));
    this.phase = 'burying';
    this.selectedIds.clear();

    if (this.dealerSeat === 0) {
      // 妈妈坐庄：收下 8 张底牌并扣底
      this.pickedBottomIds = new Set(this.bottomCards.map((c) => c.id));
      this.hands[0].push(...this.bottomCards);
      this.bottomCards = [];
      this.sortHand(this.hands[0]);
      audio.playDeal();
      audio.speak('妈妈坐庄，请选 8 张牌扣底');
      this.dom.phaseBanner.textContent = '妈妈坐庄！请点选 8 张牌扣底（也可点“帮我选底”）';
      this.renderAll();
    } else {
      // 电脑坐庄自动扣底
      this.dom.phaseBanner.textContent = `${SEAT_NAMES[this.dealerSeat]}坐庄，正在扣底...`;
      this.renderAll();
      this.scheduleAiBury();
    }
  }

  scheduleAiBury() {
    const d = this.dealerSeat;
    this.schedule(() => {
      if (this.phase !== 'burying' || this.dealerSeat !== d) return;
      this.hands[d].push(...this.bottomCards);
      this.sortHand(this.hands[d]);
      const buried = this.pickSmartBuryCards(this.hands[d]);
      const buriedSet = new Set(buried.map((c) => c.id));
      this.bottomCards = buried;
      this.hands[d] = this.hands[d].filter((c) => !buriedSet.has(c.id));
      this.sortHand(this.hands[d]);
      audio.playCardTap();
      audio.speak(`${SEAT_NAMES[d]}扣底完成，开始出牌`);
      this.startPlayingPhase();
    }, 900);
  }

  pickSmartBuryCards(hand) {
    // 优先扣掉副牌里非分牌、单张、弱牌，尽量造绝门，不轻易扣主牌和 A/对子
    const suitCounts = {};
    for (const s of SUITS) {
      suitCounts[s] = hand.filter((c) => this.effectiveSuit(c) === s).length;
    }
    const exactCounts = {};
    for (const c of hand) {
      const k = this.cardExactKey(c);
      exactCounts[k] = (exactCounts[k] || 0) + 1;
    }

    const scored = hand.map((c) => {
      let keepScore = 0;
      if (this.isTrump(c)) keepScore += 120 + this.orderValue(c);
      else {
        keepScore += this.orderValue(c) * 4;
        if (c.rank === 14) keepScore += 45; // 保留副牌 A
        if (suitCounts[c.suit] <= 3) keepScore -= 25; // 短门优先扣光造绝门
      }
      if (exactCounts[this.cardExactKey(c)] === 2) keepScore += 35; // 尽量不拆对子
      if (cardPointValue(c) > 0) keepScore += 28; // 避免扣太多分牌被抠底
      return { card: c, keepScore };
    });

    scored.sort((a, b) => a.keepScore - b.keepScore);
    return scored.slice(0, 8).map((x) => x.card);
  }

  autoSelectBuryForMom() {
    if (this.phase !== 'burying' || this.dealerSeat !== 0) return;
    const picks = this.pickSmartBuryCards(this.hands[0]);
    this.selectedIds = new Set(picks.map((c) => c.id));
    audio.playCardTap();
    const msg = '已帮妈妈选好8张建议扣底的牌，满意的话点扣底就行';
    this.ui.showToast(msg);
    audio.speak(msg);
    this.renderHandAndControls();
  }

  confirmMomBury() {
    if (this.phase !== 'burying' || this.selectedIds.size !== 8) return;
    this.bottomCards = this.hands[0].filter((c) => this.selectedIds.has(c.id));
    this.hands[0] = this.hands[0].filter((c) => !this.selectedIds.has(c.id));
    this.selectedIds.clear();
    this.pickedBottomIds.clear();
    this.sortHand(this.hands[0]);
    audio.playChime();
    audio.speak('扣底完成，请妈妈先出牌');
    this.startPlayingPhase();
  }

  /* ================== 出牌与回合推进 ================== */

  startPlayingPhase() {
    this.phase = 'playing';
    this.currentLeader = this.dealerSeat;
    this.currentTurn = this.dealerSeat;
    this.currentTrick = [];
    this.saveTrickUndoSnapshot();
    this.saveMidgame();
    this.renderAll();
    this.advanceTurn();
  }

  saveTrickUndoSnapshot() {
    this.trickUndoSnapshot = {
      hands: this.hands.map((h) => h.map((c) => ({ ...c }))),
      currentLeader: this.currentLeader,
      currentTurn: this.currentLeader,
      defenderPoints: this.defenderPoints
    };
  }

  undoTrick() {
    if (this.phase !== 'playing' || !this.trickUndoSnapshot) {
      this.ui.showToast('当前不能悔牌哦');
      return;
    }
    this.clearTimers();
    this.hands = this.trickUndoSnapshot.hands.map((h) => h.map((c) => ({ ...c })));
    this.currentLeader = this.trickUndoSnapshot.currentLeader;
    this.currentTurn = this.trickUndoSnapshot.currentTurn;
    this.defenderPoints = this.trickUndoSnapshot.defenderPoints;
    this.currentTrick = [];
    this.selectedIds.clear();
    audio.playCardTap();
    this.ui.showToast('已回到本轮刚开始，您可以重新出牌啦');
    this.renderAll();
    this.advanceTurn();
  }

  advanceTurn() {
    if (this.phase !== 'playing') return;

    if (this.currentTrick.length === 4) {
      this.schedule(() => this.resolveCurrentTrick(), 950);
      return;
    }

    if (this.currentTurn === 0) {
      const lead = this.currentTrick[0]?.analysis;
      if (!lead) {
        this.dom.phaseBanner.textContent = '轮到妈妈领出！请选单张、对子或拖拉机';
      } else {
        const suitName = lead.suit === 'TRUMP' ? '主牌' : SUIT_INFO[lead.suit].name;
        const typeName =
          lead.type === 'pair' ? '对子' : lead.type === 'tractor' ? '拖拉机' : lead.type === 'throw' ? '甩牌' : '单张';
        this.dom.phaseBanner.textContent = `轮到妈妈跟牌（本轮需出 ${lead.count} 张 · ${suitName}${typeName}）`;
      }
      clearTimeout(this.idleHintTimer);
      this.idleHintTimer = setTimeout(() => {
        if (this.phase === 'playing' && this.currentTurn === 0) {
          this.showSeatBubble(2, '不着急慢慢想，点提示也行哦');
        }
      }, 12000);
      this.renderAll();
    } else {
      clearTimeout(this.idleHintTimer);
      this.dom.phaseBanner.textContent = `${SEAT_NAMES[this.currentTurn]}正在思考出牌...`;
      this.renderAll();
      const seat = this.currentTurn;
      this.schedule(() => this.executeAiTurn(seat), 680);
    }
  }

  handleMomPlay() {
    if (this.phase !== 'playing' || this.currentTurn !== 0 || this.currentTrick.length >= 4) return;
    const selected = this.hands[0].filter((c) => this.selectedIds.has(c.id));
    if (!selected.length) return;

    if (this.currentTrick.length === 0) {
      // 妈妈领出
      const analysis = this.analyzePlay(selected);
      if (!analysis || analysis.type === 'mixed') {
        audio.playSoftError();
        const msg = '领出多张牌时，必须是同一门花色或全是主牌哦';
        this.ui.showToast(msg);
        audio.speak(msg);
        return;
      }
      if (analysis.type === 'throw') {
        const chk = this.checkThrowAgainstOthers(0, analysis);
        if (!chk.ok) {
          audio.playSoftError();
          this.ui.showToast('对手手里有更大的同门牌，甩牌失败，已自动为您改出小牌');
          audio.speak('甩牌被压住了');
          this.commitPlay(0, chk.forcedCards);
          return;
        }
      }
      this.commitPlay(0, selected);
    } else {
      const lead = this.currentTrick[0].analysis;
      const check = this.validateFollow(selected, this.hands[0], lead);
      if (!check.ok) {
        audio.playSoftError();
        this.ui.showToast(check.reason);
        audio.speak(check.reason);
        return;
      }
      this.commitPlay(0, selected);
    }
  }

  commitPlay(seat, cards) {
    const idSet = new Set(cards.map((c) => c.id));
    this.hands[seat] = this.hands[seat].filter((c) => !idSet.has(c.id));
    if (seat === 0) this.selectedIds.clear();

    const analysis = this.analyzePlay(cards);
    const isLead = this.currentTrick.length === 0;
    const prevBest = !isLead ? this.getTrickWinningEntry(this.currentTrick) : null;

    this.currentTrick.push({ seat, cards, analysis });

    // 打击感音效 + 爆炸粒子特效 + 中文播报
    const seatCoords = {
      0: [0.5, 0.56],
      1: [0.24, 0.44],
      2: [0.5, 0.25],
      3: [0.76, 0.44]
    };
    const [fxX, fxY] = seatCoords[seat] || [0.5, 0.48];
    const hasBigJoker = cards.some((c) => c.suit === 'joker' && c.rank === 16);

    if (isLead) {
      if (analysis.type === 'tractor') {
        audio.playImpactBoom(true);
        fx.tractorExplosion();
        audio.speak(`${SEAT_NAMES[seat]}出拖拉机！`);
        this.showCallout('拖 拉 机！');
        if (seat === 0) {
          this.showSeatBubble(2, this.pickLine(['太漂亮啦！大拖拉机！', '厉害厉害，这把稳了！']));
          this.schedule(() => this.showSeatBubble(1, '哎呀，这手牌太大了！'), 450);
        }
      } else if (analysis.type === 'throw') {
        audio.playImpactBoom(true);
        fx.tractorExplosion();
        audio.speak(`${SEAT_NAMES[seat]}甩牌`);
        this.showCallout('甩 牌！');
        if (seat === 0) this.showSeatBubble(2, '好一手漂亮的甩牌！');
      } else if (hasBigJoker) {
        audio.playImpactBoom(false);
        fx.trumpCutExplosion();
        audio.speak(`${SEAT_NAMES[seat]}出大王！`);
        this.showCallout('大 王 压 阵！');
      } else {
        audio.playCardSlam();
        fx.cardSlam(fxX, fxY);
        if (analysis.type === 'pair') {
          audio.speak(`${SEAT_NAMES[seat]}出对子`);
        }
      }
    } else {
      const lead = this.currentTrick[0].analysis;
      const newBest = this.getTrickWinningEntry(this.currentTrick);
      if (newBest.seat === seat && prevBest && lead.suit !== 'TRUMP' && analysis.suit === 'TRUMP') {
        audio.playImpactBoom(false);
        fx.trumpCutExplosion();
        audio.speak(`${SEAT_NAMES[seat]}主牌杀！`);
        this.showCallout('主 牌 杀！');
        if (seat === 0) {
          this.showSeatBubble(2, '杀得漂亮！');
          this.schedule(() => this.showSeatBubble(3, '哎哟，被妈妈杀掉了！'), 420);
        } else if (!this.isMomTeam(seat)) {
          this.showSeatBubble(seat, '嘿嘿，我手里还有主！');
        }
      } else if (hasBigJoker && newBest.seat === seat) {
        audio.playImpactBoom(false);
        fx.trumpCutExplosion();
        audio.speak(`${SEAT_NAMES[seat]}大王管上！`);
        this.showCallout('大 王 管 上！');
      } else {
        audio.playCardSlam();
        fx.cardSlam(fxX, fxY);
      }
    }

    this.currentTurn = this.nextSeat(seat);
    this.renderAll();
    this.advanceTurn();
  }

  resolveCurrentTrick() {
    const winnerEntry = this.getTrickWinningEntry(this.currentTrick);
    const winner = winnerEntry.seat;
    const trickPoints = this.currentTrick.reduce(
      (sum, entry) => sum + entry.cards.reduce((s, c) => s + cardPointValue(c), 0),
      0
    );

    if (!this.isDealerTeam(winner) && trickPoints > 0) {
      this.defenderPoints += trickPoints;
      if (trickPoints >= 15) {
        audio.playCoinBurst();
        fx.pointsBurst();
      } else {
        audio.playChime();
      }
      this.showCallout(`+${trickPoints} 分！`, true);
      this.ui.showToast(`${SEAT_NAMES[winner]}赢下本轮，闲家拿到 ${trickPoints} 分！`);
      if (trickPoints >= 15) {
        if (this.isMomTeam(winner)) this.showSeatBubble(2, '大丰收！这把抓了好多分！');
        else this.showSeatBubble(2, '没事，下轮咱们抢回来！');
      }
    } else if (trickPoints > 0) {
      if (trickPoints >= 15 && this.isMomTeam(winner)) {
        audio.playCoinBurst();
        fx.pointsBurst();
        this.showSeatBubble(2, '稳稳保住大分数，真棒！');
      }
      this.ui.showToast(`${SEAT_NAMES[winner]}保住了本轮 ${trickPoints} 分！`);
    }

    this.lastTrick = this.currentTrick.map((e) => ({ seat: e.seat, cards: [...e.cards] }));

    // 检查是否打完所有手牌（兜底检查全员手牌）
    if (this.hands[0].length === 0 || this.hands.every((h) => h.length === 0)) {
      this.finishRound(winner, winnerEntry.analysis);
      return;
    }

    this.currentLeader = winner;
    this.currentTurn = winner;
    this.currentTrick = [];
    this.saveTrickUndoSnapshot();
    this.saveMidgame();
    this.renderAll();
    this.advanceTurn();
  }

  finishRound(lastWinner, lastWinAnalysis) {
    this.clearTimers();
    this.phase = 'roundEnd';
    const prevMomLevel = this.momTeamLevel;
    const prevOppLevel = this.oppTeamLevel;

    let bottomPoints = this.bottomCards.reduce((s, c) => s + cardPointValue(c), 0);
    let bottomBonus = 0;
    let multiplier = 1;

    if (!this.isDealerTeam(lastWinner) && bottomPoints > 0) {
      if (lastWinAnalysis.type === 'tractor') multiplier = 8;
      else if (lastWinAnalysis.type === 'pair') multiplier = 4;
      else multiplier = 2;
      bottomBonus = bottomPoints * multiplier;
      this.defenderPoints += bottomBonus;
    }

    const pts = this.defenderPoints;
    const dealerIsMomTeam = this.isMomTeam(this.dealerSeat);
    let headline = '';
    let detail = '';
    let levelDiffHtml = '';
    let momTeamWonRound = false;
    let momChampion = false;
    let levelsUp = 0;

    if (pts >= 80) {
      // 闲家上台
      const up = pts >= 200 ? 3 : pts >= 160 ? 2 : pts >= 120 ? 1 : 0;
      levelsUp = up;
      momTeamWonRound = !dealerIsMomTeam;
      if (momTeamWonRound) {
        if (this.momTeamLevel === 14 && up > 0) {
          momChampion = true;
          this.momTeamLevel = 2;
          this.oppTeamLevel = 2;
        } else {
          this.momTeamLevel = Math.min(14, this.momTeamLevel + up);
        }
        this.dealerSeat = 0;
        headline = momChampion ? '妈妈打过 A 夺得大满贯冠军！' : '恭喜妈妈和对家上台坐庄！';
        detail = up > 0 ? `太厉害了！一共抓了 ${pts} 分，直接连升 ${up} 级！` : `稳稳抓满 ${pts} 分，下局轮到妈妈坐庄！`;
        levelDiffHtml = `妈妈队等级：打 ${RANK_LABELS[prevMomLevel]} ➔ <strong style="color:#ffd86b;">打 ${RANK_LABELS[this.momTeamLevel]}</strong>`;
      } else {
        this.oppTeamLevel = Math.min(14, this.oppTeamLevel + up);
        this.dealerSeat = 1;
        headline = '差一点就守住了，妈妈继续加油！';
        detail = `对手抓了 ${pts} 分上台了，没关系，咱们下局把庄抢回来！`;
        levelDiffHtml = `对手队等级：打 ${RANK_LABELS[prevOppLevel]} ➔ 打 ${RANK_LABELS[this.oppTeamLevel]}`;
      }
    } else {
      // 庄家守庄升级
      const up = pts === 0 ? 3 : pts < 40 ? 2 : 1;
      levelsUp = up;
      momTeamWonRound = dealerIsMomTeam;
      if (momTeamWonRound) {
        if (this.momTeamLevel === 14) {
          momChampion = true;
          this.momTeamLevel = 2;
          this.oppTeamLevel = 2;
        } else {
          this.momTeamLevel = Math.min(14, this.momTeamLevel + up);
        }
        this.dealerSeat = this.dealerSeat === 0 ? 2 : 0;
        headline = momChampion ? '妈妈打过 A 夺得大满贯冠军！' : `恭喜妈妈赢啦！连升 ${up} 级！`;
        detail = pts === 0 ? '大光对手一分没让拿，直接连升 3 级！' : `闲家只拿到 ${pts} 分，妈妈守庄太稳啦！`;
        levelDiffHtml = `妈妈队等级：打 ${RANK_LABELS[prevMomLevel]} ➔ <strong style="color:#ffd86b;">打 ${RANK_LABELS[this.momTeamLevel]}</strong>`;
      } else {
        this.oppTeamLevel = Math.min(14, this.oppTeamLevel + up);
        this.dealerSeat = this.dealerSeat === 1 ? 3 : 1;
        headline = '妈妈继续加油，下局一定赢回来！';
        detail = `咱们这局抓了 ${pts} 分，离 80 分就差一口气啦，下把准行！`;
        levelDiffHtml = `对手队等级：打 ${RANK_LABELS[prevOppLevel]} ➔ 打 ${RANK_LABELS[this.oppTeamLevel]}`;
      }
    }

    // 记录荣誉积分、小红花、今日任务与勋章
    if (!dealerIsMomTeam && pts > 0) {
      careerStats.recordActivityProgress(pts);
    }
    const statRes = momTeamWonRound
      ? careerStats.recordWin('tractor', 100 + levelsUp * 40 + (momChampion ? 300 : 0), momChampion, this.momTeamLevel)
      : careerStats.recordLoss(25);
    this.ui.updateCareerUI?.();
    if (statRes.questRewards?.length || statRes.newMedals?.length) {
      this.ui.announceRewardExtras?.(statRes);
    }

    const nextLevelLabel = RANK_LABELS[this.isMomTeam(this.dealerSeat) ? this.momTeamLevel : this.oppTeamLevel];
    this.dom.phaseBanner.textContent = momTeamWonRound
      ? `妈妈赢啦！点下方“下一局”继续打 ${nextLevelLabel}`
      : `本局结束，点下方“下一局”继续打 ${nextLevelLabel}`;

    this.saveProgress();
    this.saveMidgame();
    this.renderAll();

    // 音效、语音和全屏礼花全部安全包裹，绝不影响弹窗显示
    try {
      if (momTeamWonRound) {
        audio.playWin();
        const streakSay = statRes.streak >= 2 ? `已经${statRes.streak}连胜了，` : '';
        audio.speak(`恭喜妈妈赢啦！${streakSay}下局打${nextLevelLabel}，真棒！`);
        this.ui.launchConfetti();
      } else {
        audio.playChime();
        audio.speak('没关系，妈妈继续加油，下一局咱们赢回来！');
      }
    } catch (_) {}

    const bottomNote =
      bottomBonus > 0
        ? `<p style="color:#ffd86b;margin:6px 0;">闲家成功抠底！底牌 ${bottomPoints} 分 × ${multiplier} 倍 = <strong>+${bottomBonus} 分</strong></p>`
        : `<p style="margin:6px 0;opacity:0.9;">底牌含 ${bottomPoints} 分（未被抠底）</p>`;

    const scoreNote = momTeamWonRound
      ? `<div class="reward-box win">本局奖励 <strong>+${statRes.earned} 积分</strong> · <strong>+${statRes.flowersEarned} 朵小红花</strong>${statRes.streak >= 2 ? ` · <strong>${statRes.streak} 连胜</strong>` : ''}<br/>当前称号：<strong>${statRes.title}</strong>（总积分 ${statRes.totalPoints}）</div>`
      : `<div class="reward-box encourage">送给妈妈鼓励奖：<strong>+${statRes.earned} 积分 · +1 朵小红花</strong><br/>总积分 ${statRes.totalPoints} · 当前战绩 <strong>${careerStats.data.totalWins} 胜 ${careerStats.data.totalLosses} 负</strong>，下把肯定赢！</div>`;

    this.ui.showModal({
      title: headline,
      dismissible: false,
      html: `
        <p style="font-size:19px;margin:4px 0 8px;">${detail}</p>
        <p style="margin:6px 0;">${levelDiffHtml}</p>
        ${bottomNote}
        <p style="margin:6px 0;">闲家本局总得分：<strong>${pts} 分</strong>（满 80 分上台）</p>
        ${scoreNote}
      `,
      buttons: [
        { label: '返回大厅', primary: false, onClick: () => this.ui.goHome() },
        { label: `开始下一局（打 ${nextLevelLabel}）▸`, primary: true, onClick: () => this.startNewRound() }
      ]
    });
  }

  /* ================== 智能电脑 AI 与 妈妈提示引擎 ================== */

  executeAiTurn(seat) {
    if (this.phase !== 'playing' || this.currentTurn !== seat) return;
    const chosen = this.chooseSmartPlay(seat);
    this.commitPlay(seat, chosen);
  }

  describeCardsForVoice(cards) {
    if (!cards || !cards.length) return '';
    const analysis = this.analyzePlay(cards);
    const first = cards[0];
    const suitName = first.suit === 'joker' ? '' : SUIT_INFO[first.suit]?.name || '';
    const rankName = RANK_LABELS[first.rank] || String(first.rank);
    if (cards.length === 1) return `${suitName}${rankName}`;
    if (analysis?.type === 'pair') return `一对${suitName}${rankName}`;
    if (analysis?.type === 'tractor') return `${analysis.suit === 'TRUMP' ? '主牌' : suitName}拖拉机`;
    return `这${cards.length}张牌`;
  }

  applyHintForMom() {
    if (this.phase === 'burying' && this.dealerSeat === 0) {
      this.autoSelectBuryForMom();
      return;
    }
    if (this.phase !== 'playing' || this.currentTurn !== 0 || this.currentTrick.length >= 4) {
      const msg = '还没轮到妈妈出牌哦，请稍等一下';
      this.ui.showToast(msg);
      audio.speak(msg);
      return;
    }
    const suggestion = this.chooseSmartPlay(0);
    this.selectedIds = new Set(suggestion.map((c) => c.id));
    audio.playCardTap();
    const desc = this.describeCardsForVoice(suggestion);
    const msg = `建议出${desc}，点金色出牌按钮就能打出去`;
    this.ui.showToast(msg);
    audio.speak(msg);
    this.renderHandAndControls();
  }

  chooseSmartPlay(seat) {
    const hand = this.hands[seat];
    if (this.currentTrick.length === 0) {
      return this.chooseSmartLead(seat, hand);
    }
    return this.chooseSmartFollow(seat, hand, this.currentTrick[0].analysis);
  }

  chooseSmartLead(seat, hand) {
    // 1. 优先出副牌拖拉机或大对子，其次副牌 A/K，其次主牌拖拉机/对子，最后出小单张
    const buckets = ['spade', 'heart', 'club', 'diamond', 'TRUMP'];
    for (const s of buckets) {
      const inSuit = hand.filter((c) => this.effectiveSuit(c) === s);
      if (inSuit.length < 4) continue;
      const dec = this.decomposeSameSuit(inSuit);
      if (dec.tractors.length) return dec.tractors[0].cards;
    }

    // 副牌 A 或大对子
    for (const s of SUITS) {
      if (s === this.trumpSuit) continue;
      const inSuit = hand.filter((c) => this.effectiveSuit(c) === s);
      if (!inSuit.length) continue;
      const dec = this.decomposeSameSuit(inSuit);
      if (dec.soloPairs.length) {
        const topPair = [...dec.soloPairs].sort((a, b) => b.orderVal - a.orderVal)[0];
        if (topPair.orderVal >= 9) return topPair.cards;
      }
      const ace = inSuit.find((c) => c.rank === 14 && c.rank !== this.level);
      if (ace) return [ace];
    }

    // 任意对子
    for (const s of buckets) {
      const inSuit = hand.filter((c) => this.effectiveSuit(c) === s);
      const dec = this.decomposeSameSuit(inSuit);
      if (dec.soloPairs.length) return dec.soloPairs[0].cards;
    }

    // 出非分牌里最稳的一张副牌，没有副牌则出最小主牌
    const sideCards = hand.filter((c) => !this.isTrump(c));
    const pool = sideCards.length ? sideCards : hand;
    const sorted = [...pool].sort((a, b) => {
      const pa = cardPointValue(a);
      const pb = cardPointValue(b);
      if (pa !== pb) return pa - pb;
      return this.orderValue(a) - this.orderValue(b);
    });
    return [sorted[0]];
  }

  chooseSmartFollow(seat, hand, lead) {
    const suit = lead.suit;
    const count = lead.count;
    const inSuit = hand.filter((c) => this.effectiveSuit(c) === suit);
    const currentBest = this.getTrickWinningEntry(this.currentTrick);
    const partnerWinning = this.isMomTeam(currentBest.seat) === this.isMomTeam(seat);

    // 情况 A：手里有足够同门牌，必须跟满
    if (inSuit.length >= count) {
      const dec = this.decomposeSameSuit(inSuit);

      if (lead.type === 'single') {
        const sorted = [...inSuit].sort((a, b) => this.orderValue(a) - this.orderValue(b));
        if (partnerWinning) {
          // 队友大，给分牌！
          const ptsCard = [...inSuit].filter((c) => cardPointValue(c) > 0).sort((a, b) => cardPointValue(b) - cardPointValue(a))[0];
          if (ptsCard) return [ptsCard];
          return [sorted[0]];
        }
        // 对手大，尝试用最小能压过的牌赢下来
        const beaters = sorted.filter((c) => this.canBeat([c], currentBest.cards, lead));
        if (beaters.length) return [beaters[0]];
        // 压不过则出非分小牌
        const noPts = sorted.filter((c) => cardPointValue(c) === 0);
        return [noPts[0] || sorted[0]];
      }

      if (lead.type === 'pair') {
        const allPairs = [...dec.soloPairs, ...dec.tractors.flatMap((t) => t.pairs)].sort((a, b) => a.orderVal - b.orderVal);
        if (allPairs.length) {
          if (partnerWinning) {
            const ptPair = allPairs.find((p) => cardPointValue(p.cards[0]) > 0);
            return (ptPair || allPairs[0]).cards;
          }
          const beat = allPairs.find((p) => this.canBeat(p.cards, currentBest.cards, lead));
          return (beat || allPairs[0]).cards;
        }
        return this.pickLowestCards(inSuit, 2, partnerWinning);
      }

      if (lead.type === 'tractor') {
        const matchingTr = dec.tractors.filter((t) => t.len >= lead.tractorLen);
        if (matchingTr.length) {
          const tr = matchingTr[0];
          return tr.pairs.slice(0, lead.tractorLen).flatMap((p) => p.cards);
        }
        // 凑齐尽量多的对子 + 垫同门牌
        const picked = [];
        const allPairs = [...dec.soloPairs, ...dec.tractors.flatMap((t) => t.pairs)].sort((a, b) => a.orderVal - b.orderVal);
        for (const p of allPairs) {
          if (picked.length + 2 <= count) picked.push(...p.cards);
        }
        const pickedIds = new Set(picked.map((c) => c.id));
        const rem = inSuit.filter((c) => !pickedIds.has(c.id));
        picked.push(...this.pickLowestCards(rem, count - picked.length, partnerWinning));
        return picked;
      }

      // 甩牌跟牌：先满足必须跟的拖拉机与对子数，其余按小牌补足
      const picked = [];
      const pickedIds = new Set();
      const maxLeadTr = lead.tractors.reduce((m, t) => Math.max(m, t.len), 0);
      if (maxLeadTr >= 2) {
        const matchTr = dec.tractors.find((t) => t.len >= maxLeadTr);
        if (matchTr) {
          const trCards = matchTr.pairs.slice(0, maxLeadTr).flatMap((p) => p.cards);
          trCards.forEach((c) => {
            picked.push(c);
            pickedIds.add(c.id);
          });
        }
      }
      const leadPairsNeeded = lead.soloPairs.length + lead.tractors.reduce((s, t) => s + t.len, 0);
      const allPairs = [...dec.soloPairs, ...dec.tractors.flatMap((t) => t.pairs)].sort((a, b) => a.orderVal - b.orderVal);
      for (const p of allPairs) {
        if (p.cards.some((c) => pickedIds.has(c.id))) continue;
        if (picked.length / 2 < leadPairsNeeded && picked.length + 2 <= count) {
          p.cards.forEach((c) => {
            picked.push(c);
            pickedIds.add(c.id);
          });
        }
      }
      const rem = inSuit.filter((c) => !pickedIds.has(c.id));
      picked.push(...this.pickLowestCards(rem, count - picked.length, partnerWinning));
      return picked;
    }

    // 情况 B：缺门！可以垫牌或全主毙牌（对手按动态难度决定是否积极主牌杀）
    const wantToCut = this.isMomTeam(seat) || Math.random() < this.opponentSharpness;
    if (inSuit.length === 0 && suit !== 'TRUMP' && !partnerWinning && wantToCut) {
      const trumps = hand.filter((c) => this.isTrump(c));
      if (trumps.length >= count) {
        const trDec = this.decomposeSameSuit(trumps);
        if (lead.type === 'single') {
          const sortedT = [...trumps].sort((a, b) => this.orderValue(a) - this.orderValue(b));
          const beater = sortedT.find((c) => this.canBeat([c], currentBest.cards, lead));
          if (beater) return [beater];
        } else if (lead.type === 'pair') {
          const allP = [...trDec.soloPairs, ...trDec.tractors.flatMap((t) => t.pairs)].sort((a, b) => a.orderVal - b.orderVal);
          const beater = allP.find((p) => this.canBeat(p.cards, currentBest.cards, lead));
          if (beater) return beater.cards;
        } else if (lead.type === 'tractor') {
          const beater = trDec.tractors.find((t) => t.len >= lead.tractorLen && this.canBeat(t.pairs.slice(0, lead.tractorLen).flatMap((p) => p.cards), currentBest.cards, lead));
          if (beater) return beater.pairs.slice(0, lead.tractorLen).flatMap((p) => p.cards);
        }
      }
    }

    // 垫牌：先把剩的同门牌都出了，剩下从其它副牌里挑（队友大塞分，对手大垫无分小牌）
    const picked = [...inSuit];
    const pickedIds = new Set(picked.map((c) => c.id));
    const others = hand.filter((c) => !pickedIds.has(c.id));
    const sideOthers = others.filter((c) => !this.isTrump(c));
    const trumpOthers = others.filter((c) => this.isTrump(c));
    const orderedPool = [
      ...this.pickLowestCards(sideOthers, sideOthers.length, partnerWinning),
      ...this.pickLowestCards(trumpOthers, trumpOthers.length, partnerWinning)
    ];
    picked.push(...orderedPool.slice(0, count - picked.length));
    return picked;
  }

  pickLowestCards(pool, n, preferPoints) {
    if (n <= 0) return [];
    const sorted = [...pool].sort((a, b) => {
      const pa = cardPointValue(a);
      const pb = cardPointValue(b);
      if (preferPoints && pa !== pb) return pb - pa;
      if (!preferPoints && pa !== pb) return pa - pb;
      return this.orderValue(a) - this.orderValue(b);
    });
    return sorted.slice(0, n);
  }

  /* ================== 弹窗查看：上一轮 & 底牌 ================== */

  showLastTrickModal() {
    if (!this.lastTrick) {
      this.ui.showToast('还没有打完的上一轮牌哦');
      return;
    }
    const wrap = document.createElement('div');
    this.lastTrick.forEach((entry) => {
      const rowTitle = document.createElement('div');
      rowTitle.style.fontWeight = '700';
      rowTitle.style.marginTop = '8px';
      rowTitle.textContent = `${SEAT_NAMES[entry.seat]}：`;
      wrap.appendChild(rowTitle);

      const row = document.createElement('div');
      row.className = 'preview-cards-row';
      entry.cards.forEach((c) => {
        row.appendChild(createCardElement(c, { isTrump: this.isTrump(c), points: cardPointValue(c) }));
      });
      wrap.appendChild(row);
    });

    this.ui.showModal({
      title: '上一轮出牌记录',
      node: wrap,
      buttons: [{ label: '关闭', primary: true }]
    });
  }

  showBottomModal() {
    if (this.phase === 'bidding' || !this.bottomCards.length) {
      this.ui.showToast('扣底完成后才能查看底牌哦');
      return;
    }
    if (this.dealerSeat !== 0 && this.phase !== 'roundEnd') {
      this.ui.showToast('只有庄家可以随时查看自己扣的底牌哦');
      return;
    }
    const row = document.createElement('div');
    row.className = 'preview-cards-row';
    this.bottomCards.forEach((c) => {
      row.appendChild(createCardElement(c, { isTrump: this.isTrump(c), points: cardPointValue(c) }));
    });
    const pts = this.bottomCards.reduce((s, c) => s + cardPointValue(c), 0);
    const wrap = document.createElement('div');
    wrap.innerHTML = `<p style="margin-top:0;">您扣下的 8 张底牌（共含 <strong>${pts} 分</strong>）：</p>`;
    wrap.appendChild(row);

    this.ui.showModal({
      title: '妈妈的 8 张底牌',
      node: wrap,
      buttons: [{ label: '收起来', primary: true }]
    });
  }

  showCallout(text, isPoints = false) {
    const el = document.getElementById('tractor-fx-callout');
    if (!el) return;
    el.textContent = text;
    el.className = 'fx-callout' + (isPoints ? ' fx-points' : '');
    // 重新触发动画
    void el.offsetWidth;
    clearTimeout(this._fxTimer);
    this._fxTimer = setTimeout(() => el.classList.add('hidden'), 1250);
  }

  /* ================== 界面渲染 ================== */

  renderAll() {
    this.dom.level.textContent = RANK_LABELS[this.level];
    this.dom.points.textContent = String(this.defenderPoints);
    const scoreFill = document.getElementById('tractor-score-fill');
    if (scoreFill) {
      scoreFill.style.width = `${Math.min(100, Math.round((this.defenderPoints / 80) * 100))}%`;
    }

    const embSuitBox = document.getElementById('emblem-suit-box');
    const embSuitName = document.getElementById('emblem-suit-name');
    const embLevel = document.getElementById('emblem-level');
    if (embLevel) embLevel.textContent = `打 ${RANK_LABELS[this.level]}`;

    if (this.bidderSeat === null) {
      this.dom.trumpPill.textContent = '主:待定';
      if (embSuitName) embSuitName.textContent = '待定';
      if (embSuitBox) { embSuitBox.innerHTML = '？'; embSuitBox.classList.remove('red'); }
    } else if (this.trumpSuit === null) {
      this.dom.trumpPill.textContent = '主:无主';
      if (embSuitName) embSuitName.textContent = '无主';
      if (embSuitBox) { embSuitBox.innerHTML = '王'; embSuitBox.classList.add('red'); }
    } else {
      const info = SUIT_INFO[this.trumpSuit];
      this.dom.trumpPill.textContent = `主:${info.symbol}${info.name}`;
      if (embSuitName) embSuitName.textContent = info.name;
      if (embSuitBox) {
        embSuitBox.innerHTML = suitSvg(this.trumpSuit);
        embSuitBox.classList.toggle('red', info.color === 'red');
      }
    }

    if (this.dealerSeat === null) {
      this.dom.dealerPill.textContent = '庄家：待定';
    } else {
      const side = this.isMomTeam(this.dealerSeat) ? '我方坐庄' : '对手坐庄';
      this.dom.dealerPill.textContent = `庄家：${SEAT_NAMES[this.dealerSeat]} (${side})`;
    }

    // 防止非亮主阶段亮主面板残留
    if (this.phase !== 'bidding') {
      this.dom.bidPanel.classList.add('hidden');
    }

    // 更新电脑剩余牌数、牌背数字角标 & 当前出牌高亮
    [1, 2, 3].forEach((seat) => {
      const cnt = this.hands[seat].length;
      const el = document.getElementById(`cards-left-${seat}`);
      if (el) el.textContent = String(cnt);
      const stackNum = document.getElementById(`stack-num-${seat}`);
      if (stackNum) {
        stackNum.textContent = String(cnt);
        if (stackNum.parentElement) stackNum.parentElement.style.opacity = cnt > 0 ? '1' : '0.25';
      }
      const seatBox = document.getElementById(seat === 1 ? 'seat-west' : seat === 2 ? 'seat-north' : 'seat-east');
      const badge = seatBox?.querySelector('.player-frame') || seatBox?.querySelector('.player-badge');
      if (badge) badge.classList.toggle('active-turn', this.phase === 'playing' && this.currentTurn === seat);
    });

    // 渲染本轮桌面已出的牌
    const winSeat = this.currentTrick.length ? this.getTrickWinningEntry(this.currentTrick).seat : -1;
    for (let s = 0; s < 4; s++) {
      const slot = document.getElementById(`trick-slot-${s}`);
      if (!slot) continue;
      slot.innerHTML = '';
      const entry = this.currentTrick.find((e) => e.seat === s);
      if (entry) {
        entry.cards.forEach((c) => {
          const el = createCardElement(c, {
            isTrump: this.isTrump(c),
            points: cardPointValue(c)
          });
          if (s === winSeat && this.currentTrick.length > 1) {
            el.classList.add('winning-play');
          }
          slot.appendChild(el);
        });
      }
    }

    this.renderHandAndControls();
  }

  renderHandAndControls() {
    const isBurying = this.phase === 'burying' && this.dealerSeat === 0;
    const isRoundEnd = this.phase === 'roundEnd';
    const isMomTurn = this.phase === 'playing' && this.currentTurn === 0 && this.currentTrick.length < 4;

    // 非妈妈操作回合自动收起按钮栏，绝不遮挡牌桌；结束时显示醒目“下一局”按钮绝不卡局！
    const controlsEl = document.getElementById('tractor-controls');
    if (controlsEl) {
      controlsEl.classList.toggle('controls-hidden', !isBurying && !isMomTurn && !isRoundEnd);
    }

    this.dom.btnPlay.classList.toggle('hidden', isBurying || isRoundEnd);
    this.dom.btnHint.classList.toggle('hidden', isBurying || isRoundEnd);
    this.dom.btnClear.classList.toggle('hidden', isRoundEnd);
    this.dom.btnAutoBury.classList.toggle('hidden', !isBurying);
    this.dom.btnConfirmBury.classList.toggle('hidden', !isBurying);
    if (this.dom.btnNextRound) {
      this.dom.btnNextRound.classList.toggle('hidden', !isRoundEnd);
      if (isRoundEnd) {
        const nextLvl = RANK_LABELS[this.isMomTeam(this.dealerSeat) ? this.momTeamLevel : this.oppTeamLevel];
        this.dom.btnNextRound.textContent = `开始下一局（打 ${nextLvl}）▸`;
      }
    }

    if (isBurying) {
      this.dom.btnConfirmBury.textContent = `扣底 (${this.selectedIds.size}/8)`;
      this.dom.btnConfirmBury.disabled = this.selectedIds.size !== 8;
    } else {
      this.dom.btnPlay.disabled = !isMomTurn || this.selectedIds.size === 0;
    }

    // 纯竖屏精准防溢出排布：<=11 张单排，12~26 张 2 排，27~33 张（扣底）自动 3 排，严格贴合容器宽绝不把左边大王顶出屏幕！
    const hand = this.hands[0];
    this.dom.momHand.innerHTML = '';

    const appEl = document.getElementById('app');
    const effW = Math.max(300, (this.dom.momHand.clientWidth || appEl?.clientWidth || window.innerWidth) - 18);
    const cardW = effW >= 520 ? 82 : 60;

    const rows = [];
    if (hand.length >= 27) {
      // 扣底 33 张 -> 3 排（11 + 11 + 11），每张宽敞露头绝不溢出！
      const per = Math.ceil(hand.length / 3);
      rows.push(hand.slice(0, per));
      rows.push(hand.slice(per, per * 2));
      rows.push(hand.slice(per * 2));
    } else if (hand.length > 11) {
      const splitAt = Math.ceil(hand.length / 2);
      rows.push(hand.slice(0, splitAt));
      rows.push(hand.slice(splitAt));
    } else {
      rows.push(hand);
    }

    this.dom.momHand.classList.toggle('rows-3', rows.length >= 3);

    rows.forEach((rowCards, rowIdx) => {
      const rowEl = document.createElement('div');
      rowEl.className = 'hand-row';
      rowEl.style.zIndex = String((rowIdx + 1) * 10);
      const n = rowCards.length;
      // 严格按容器宽度计算步距，绝不超出左右边缘半像素！
      let step = cardW - 14;
      if (n > 1) {
        const fitStep = Math.floor((effW - cardW) / (n - 1));
        step = Math.max(16, Math.min(cardW - 12, fitStep));
      }
      const overlap = step - cardW;

      rowCards.forEach((card, idx) => {
        const wrap = document.createElement('div');
        wrap.className = 'hand-card-wrap';
        wrap.dataset.cardId = String(card.id);
        wrap.style.zIndex = String(idx + 1);
        if (idx > 0) wrap.style.marginLeft = `${overlap}px`;
        const isSel = this.selectedIds.has(card.id);
        if (isSel) wrap.classList.add('selected');

        const cardEl = createCardElement(card, {
          isTrump: this.isTrump(card),
          points: cardPointValue(card),
          isBottom: isBurying && this.pickedBottomIds.has(card.id),
          selected: isSel
        });

        cardEl.addEventListener('pointerdown', (e) => {
          if (this.phase !== 'playing' && !isBurying) return;
          if (e.button !== undefined && e.button !== 0) return;
          e.preventDefault();
          this.startHandGesture(e, card.id, isBurying);
        });

        wrap.appendChild(cardEl);
        rowEl.appendChild(wrap);
      });
      this.dom.momHand.appendChild(rowEl);
    });
  }

  /**
   * 妈妈手牌支持：轻点切换、上滑选起、下滑放回、左右滑过批量连选/连收
   */
  startHandGesture(e, startCardId, isBurying) {
    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const initiallySelected = this.selectedIds.has(startCardId);
    const isForcedLandscape = document.body.classList.contains('force-landscape');

    let mode = 'pending'; // pending | vertical | horizontal
    let verticalApplied = false;
    const targetStateForHorizontal = !initiallySelected;
    const touchedIds = new Set();

    const applyCardState = (cardId, wantSelected) => {
      const has = this.selectedIds.has(cardId);
      if (wantSelected === has) return false;
      if (wantSelected) {
        if (isBurying && this.selectedIds.size >= 8) {
          this.ui.showToast('已经选满 8 张底牌啦，下滑或轻点任意已选牌即可取消');
          return false;
        }
        this.selectedIds.add(cardId);
      } else {
        this.selectedIds.delete(cardId);
      }
      // 立即更新该张牌的视觉升降，不重建整个 DOM，滑动过程丝滑无闪烁！
      const wrap = this.dom.momHand.querySelector(`.hand-card-wrap[data-card-id="${cardId}"]`);
      if (wrap) {
        wrap.classList.toggle('selected', wantSelected);
        wrap.querySelector('.playing-card')?.classList.toggle('selected', wantSelected);
      }
      this.updateControlButtonsOnly();
      audio.playCardTap();
      return true;
    };

    const findCardIdAtPoint = (x, y) => {
      const el = document.elementFromPoint(x, y);
      const wrap = el?.closest?.('.hand-card-wrap');
      return wrap ? Number(wrap.dataset.cardId) : null;
    };

    const onMove = (ev) => {
      if (ev.pointerId !== pointerId) return;
      ev.preventDefault();
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      if (mode === 'pending') {
        const hitNow = findCardIdAtPoint(ev.clientX, ev.clientY);
        // 优先灵敏响应左右滑过选牌（划到相邻牌或横向移动 >= 8px 立刻进入左右连选模式）
        if ((hitNow !== null && hitNow !== startCardId) || (Math.abs(dx) >= 8 && Math.abs(dx) >= Math.abs(dy) * 0.7)) {
          mode = 'horizontal';
          touchedIds.add(startCardId);
          applyCardState(startCardId, targetStateForHorizontal);
        } else if (Math.abs(dy) >= 16 && Math.abs(dx) < 12) {
          mode = 'vertical';
        } else {
          return;
        }
      }

      if (mode === 'vertical' && !verticalApplied) {
        if (dy > 16) {
          verticalApplied = true;
          applyCardState(startCardId, false);
        } else if (dy < -16) {
          verticalApplied = true;
          applyCardState(startCardId, true);
        }
      } else if (mode === 'horizontal') {
        const hitId = findCardIdAtPoint(ev.clientX, ev.clientY);
        if (hitId !== null && !touchedIds.has(hitId)) {
          touchedIds.add(hitId);
          applyCardState(hitId, targetStateForHorizontal);
        }
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };

    const onUp = (ev) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
      if (mode === 'pending') {
        // 轻点 -> 直接切换选中/取消
        applyCardState(startCardId, !initiallySelected);
      }
    };

    const onCancel = (ev) => {
      if (ev.pointerId !== pointerId) return;
      cleanup();
    };

    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  }

  updateControlButtonsOnly() {
    const isBurying = this.phase === 'burying' && this.dealerSeat === 0;
    const isMomTurn = this.phase === 'playing' && this.currentTurn === 0 && this.currentTrick.length < 4;
    if (isBurying) {
      this.dom.btnConfirmBury.textContent = `扣底 (${this.selectedIds.size}/8)`;
      this.dom.btnConfirmBury.disabled = this.selectedIds.size !== 8;
    } else {
      this.dom.btnPlay.disabled = !isMomTurn || this.selectedIds.size === 0;
    }
  }
}
