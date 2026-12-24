// 2D版: 部屋を真上から見た見取り図（SVG）と、その下の作品一覧。
// どちらから開いても、同じ紹介パネルが開く。
import { ROOM, OBJECTS } from '../room.js';

const NS = 'http://www.w3.org/2000/svg';
const STATUS_LABEL = { public: '公開中', private: '非公開', wip: '制作中' };

function s(tag, attrs, ...kids) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  kids.forEach((c) => e.appendChild(c));
  return e;
}

function h(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 一言 = 紹介文の最初の1文
function oneLine(text) {
  const i = text.indexOf('。');
  return i < 0 ? text : text.slice(0, i + 1);
}

// ---- 物の絵（色は CSS のクラスで付ける。インラインの style は CSP で使えない） ----
const DRAW = {
  bookshelf() {
    const g = s('g', {}, s('rect', { class: 'furn', x: 20, y: 14, width: 100, height: 32 }));
    for (let i = 0; i < 12; i++) {
      g.appendChild(s('rect', { class: i % 3 ? 'book' : 'book b2', x: 23 + i * 8, y: 17 + (i % 2) * 3, width: 6, height: 26 - (i % 2) * 3 }));
    }
    return g;
  },
  monitor() {
    return s('g', {},
      s('rect', { class: 'furn', x: 150, y: 214, width: 100, height: 46 }),   // 机
      s('rect', { class: 'screen glow', x: 182, y: 222, width: 36, height: 22 }),
      s('rect', { class: 'stand', x: 196, y: 245, width: 8, height: 5 }),
      s('rect', { class: 'furn-light', x: 186, y: 252, width: 28, height: 6 }));  // キーボード
  },
  telescope() {
    return s('g', {},
      s('line', { class: 'tube', x1: 322, y1: 140, x2: 352, y2: 112 }),
      s('line', { class: 'leg', x1: 322, y1: 140, x2: 312, y2: 154 }),
      s('line', { class: 'leg', x1: 322, y1: 140, x2: 334, y2: 154 }),
      s('line', { class: 'leg', x1: 322, y1: 140, x2: 322, y2: 156 }),
      s('circle', { class: 'lens', cx: 352, cy: 112, r: 4 }));
  },
  corkboard() {
    return s('g', {},
      s('rect', { class: 'cork', x: 230, y: 14, width: 124, height: 32 }),
      s('rect', { class: 'map', x: 250, y: 18, width: 52, height: 24 }),
      s('path', { class: 'map-line', d: 'M254 36 L268 24 L282 34 L298 22' }),
      s('circle', { class: 'pin', cx: 326, cy: 24, r: 3 }),
      s('circle', { class: 'pin', cx: 340, cy: 36, r: 3 }));
  },
  'shelf-ship'() {
    return s('g', {},
      s('rect', { class: 'furn', x: 135, y: 14, width: 70, height: 6 }),
      s('path', { class: 'ship', d: 'M148 14 L170 8 L192 14 Z' }));
  },
  'server-rack'() {
    const g = s('g', {}, s('rect', { class: 'rack', x: 352, y: 205, width: 36, height: 70 }));
    for (let i = 0; i < 5; i++) {
      g.appendChild(s('rect', { class: 'rack-unit', x: 356, y: 210 + i * 13, width: 28, height: 9 }));
      g.appendChild(s('circle', { class: 'led', cx: 380, cy: 214.5 + i * 13, r: 1.6 }));
    }
    return g;
  },
  'locked-door'() {
    return s('g', {},
      s('rect', { class: 'door', x: 40, y: 284, width: 44, height: 12 }),
      s('circle', { class: 'lock', cx: 76, cy: 290, r: 2.5 }));
  },
  whiteboard() {
    return s('g', {}, s('rect', { class: 'board', x: 6, y: 100, width: 12, height: 90 }));
  },
};

function labelText(o, worksById) {
  if (o.kind === 'about') return o.thing + '：やまがたについて';
  const w = worksById[o.target.split('/')[2]];
  return o.thing + '：' + (w ? w.title : '');
}

export function mountFlat(root, works, { open }) {
  const worksById = {};
  works.forEach((w) => { worksById[w.id] = w; });

  const heading = h('h1', 'room-title', 'やまがたの部屋');
  heading.tabIndex = -1;
  root.appendChild(heading);
  root.appendChild(h('p', 'muted', '部屋の物に触れると名前が出ます。もう一度触れると開きます。'));

  // ---- 見取り図 ----
  const svg = s('svg', {
    class: 'plan', viewBox: '0 0 ' + ROOM.width + ' ' + ROOM.height,
    role: 'group', 'aria-label': '部屋の見取り図（真上から）',
  });
  svg.appendChild(s('rect', { class: 'floor', x: 4, y: 4, width: ROOM.width - 8, height: ROOM.height - 8 }));
  svg.appendChild(s('rect', { class: 'window', x: 392, y: 90, width: 4, height: 80 }));

  let armedId = null;
  const nodes = {};
  function setArmed(id) {
    armedId = id;
    for (const k in nodes) nodes[k].classList.toggle('armed', k === id);
  }

  OBJECTS.forEach((o) => {
    const g = s('g', { class: 'obj ' + o.kind, 'data-id': o.id });
    g.appendChild(DRAW[o.id]());
    if (o.target) {
      const text = labelText(o, worksById);
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute('aria-label', text + 'を開く');
      g.appendChild(s('rect', { class: 'hit', x: o.hit.x, y: o.hit.y, width: o.hit.w, height: o.hit.h }));
      // 名前のふだ（触れる/フォーカスで表示）。幅は文字数からの概算
      const w = text.length * 13 + 16;
      const cx = Math.min(Math.max(o.hit.x + o.hit.w / 2, w / 2 + 6), ROOM.width - w / 2 - 6);
      const y = o.labelBelow ? o.hit.y + o.hit.h + 4 : o.hit.y - 24;
      const tag = s('g', { class: 'tag', 'aria-hidden': 'true' },
        s('rect', { x: cx - w / 2, y, width: w, height: 20, rx: 3 }));
      const t = s('text', { x: cx, y: y + 14, 'text-anchor': 'middle' });
      t.textContent = text;
      tag.appendChild(t);
      g.appendChild(tag);

      g.addEventListener('click', () => {
        if (armedId === o.id) { setArmed(null); open('#' + o.target, g); }
        else setArmed(o.id);
      });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open('#' + o.target, g); }
      });
      g.addEventListener('blur', () => { if (armedId === o.id) setArmed(null); });
      nodes[o.id] = g;
    } else {
      g.setAttribute('aria-hidden', 'true');
    }
    svg.appendChild(g);
  });
  // 何もないところに触れたら、名前の表示を消す
  svg.addEventListener('click', (e) => { if (!e.target.closest('.obj.work, .obj.about')) setArmed(null); });
  root.appendChild(svg);

  // ---- 作品一覧 ----
  root.appendChild(h('h2', 'list-title', '作品一覧'));
  const ul = h('ul', 'worklist');
  works.slice().sort((a, b) => a.order - b.order).forEach((w) => {
    const li = h('li');
    const a = h('a', 'workrow');
    a.href = '#/works/' + encodeURIComponent(w.id);
    a.appendChild(h('span', 'workrow-title', w.title));
    a.appendChild(h('span', 'workrow-line', oneLine(w.summary)));
    a.appendChild(h('span', 'badge badge-' + w.status, STATUS_LABEL[w.status] || w.status));
    a.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      e.preventDefault();
      open('#/works/' + encodeURIComponent(w.id), a);
    });
    li.appendChild(a);
    ul.appendChild(li);
  });
  root.appendChild(ul);

  return { heading };
}
