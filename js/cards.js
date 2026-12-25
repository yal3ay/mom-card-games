/**
 * 共享扑克牌渲染组件（适老化超大字号版 Jumbo-Index）
 * - 使用清晰锐利的 SVG 花色路径（绝不用参差模糊的系统 emoji）
 * - 严格的上下双区布局：顶部大号横排“点数 + 花色”，下半区清晰主徽章，绝不重叠遮挡
 * - 支持四色护眼区分模式（黑桃黑 / 红桃红 / 梅花绿 / 方块蓝）
 */

export const SUIT_INFO = {
  spade:   { symbol: '♠', name: '黑桃', color: 'black' },
  heart:   { symbol: '♥', name: '红桃', color: 'red' },
  club:    { symbol: '♣', name: '梅花', color: 'black' },
  diamond: { symbol: '♦', name: '方块', color: 'red' },
  joker:   { symbol: '★', name: '王',   color: 'red' }
};

export const RANK_LABELS = {
  1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7',
  8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K',
  14: 'A', 15: '小王', 16: '大王'
};

const SUIT_SVG_PATHS = {
  spade:
    '<path d="M12 2C9.5 6.2 3.5 10.2 3.5 14.3c0 2.6 2 4.4 4.3 4.4 1.5 0 2.7-.7 3.4-1.8-.2 1.8-.9 3.4-2.4 4.6h6.4c-1.5-1.2-2.2-2.8-2.4-4.6.7 1.1 1.9 1.8 3.4 1.8 2.3 0 4.3-1.8 4.3-4.4C20.5 10.2 14.5 6.2 12 2z"/>',
  heart:
    '<path d="M12 21.3C6.8 17.1 2.5 13.4 2.5 8.7 2.5 5.4 5 3 8 3c1.8 0 3.3.9 4 2.3C12.7 3.9 14.2 3 16 3c3 0 5.5 2.4 5.5 5.7 0 4.7-4.3 8.4-9.5 12.6z"/>',
  club:
    '<path d="M12 2.5a4.1 4.1 0 0 0-3.4 6.4 4.1 4.1 0 1 0 .8 7.8c.7-.2 1.3-.6 1.8-1.1-.2 2.1-.9 3.8-2.4 5.1h6.4c-1.5-1.3-2.2-3-2.4-5.1.5.5 1.1.9 1.8 1.1a4.1 4.1 0 1 0 .8-7.8A4.1 4.1 0 0 0 12 2.5z"/>',
  diamond:
    '<path d="M12 2L21 12L12 22L3 12Z"/>'
};

export function suitSvg(suit, cls = 'suit-svg') {
  const path = SUIT_SVG_PATHS[suit] || SUIT_SVG_PATHS.spade;
  return `<svg class="${cls}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${path}</svg>`;
}

/**
 * 创建一张清晰大字扑克牌 DOM 元素
 * @param {object} card { suit, rank, faceUp }
 * @param {object} opts { isTrump, points, isBottom, selected, hint, extraClass }
 */
export function createCardElement(card, opts = {}) {
  const el = document.createElement('div');
  const faceUp = card.faceUp !== false;

  el.className = 'playing-card';
  if (opts.extraClass) el.classList.add(opts.extraClass);

  if (!faceUp) {
    el.classList.add('face-down');
    return el;
  }

  if (opts.selected) el.classList.add('selected');
  if (opts.hint) el.classList.add('hint-glow');
  if (opts.isTrump) el.classList.add('is-trump');

  // 大小王：清晰大字，绝不遮挡
  if (card.suit === 'joker') {
    const isBig = card.rank === 16;
    el.classList.add('joker-card', isBig ? 'suit-heart' : 'suit-spade', isBig ? 'joker-big-card' : 'joker-small-card');
    el.innerHTML = `
      <div class="card-top-bar joker-top-bar">
        <span class="joker-title">${isBig ? '大王' : '小王'}</span>
      </div>
      <div class="card-body">
        <div class="joker-big-label">${isBig ? '大<br>王' : '小<br>王'}</div>
      </div>
      ${opts.isTrump ? '<span class="card-badge-trump">主</span>' : ''}
      ${opts.isBottom ? '<span class="card-badge-bottom">底</span>' : ''}
    `;
    return el;
  }

  const info = SUIT_INFO[card.suit] || SUIT_INFO.spade;
  el.classList.add(`suit-${card.suit}`);
  if (info.color === 'red') el.classList.add('red');

  const label = RANK_LABELS[card.rank] || String(card.rank);
  const isTen = label === '10';
  const isCourt = label === 'J' || label === 'Q' || label === 'K';

  const bodyHtml = isCourt
    ? `<div class="court-medallion">
         <span class="court-big-letter">${label}</span>
         ${suitSvg(card.suit, 'court-suit-svg')}
       </div>`
    : suitSvg(card.suit, 'center-suit-svg');

  el.innerHTML = `
    <div class="card-top-bar">
      <span class="card-rank${isTen ? ' rank-ten' : ''}">${label}</span>
      ${suitSvg(card.suit, 'top-suit-svg')}
    </div>
    <div class="card-body">
      ${bodyHtml}
    </div>
    ${opts.isTrump ? '<span class="card-badge-trump">主</span>' : ''}
    ${opts.points ? `<span class="card-badge-point">${opts.points}分</span>` : ''}
    ${opts.isBottom ? '<span class="card-badge-bottom">底</span>' : ''}
  `;

  return el;
}

export function cardPointValue(card) {
  if (!card || card.suit === 'joker') return 0;
  if (card.rank === 5) return 5;
  if (card.rank === 10 || card.rank === 13) return 10;
  return 0;
}
