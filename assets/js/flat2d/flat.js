// 2D版: 部屋を真上から見た見取り図（SVG）と、その下の作品一覧。
// どちらから開いても、同じ紹介パネルが開く。
import { ROOM, OBJECTS, PROPS, CABLES, TONES, STARS, shadowOf, labelFor } from '../room.js';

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

// ---- 絵（部品は room.js のデータから描く。色は TONES。インラインの style は CSP で使えない） ----
function partEl(p) {
  const fill = TONES[p.tone];
  let e;
  if (p.s === 'cyl') e = s('circle', { cx: p.cx, cy: p.cy, r: p.r, fill });
  else if (p.s === 'line') e = s('line', { x1: p.x1, y1: p.y1, x2: p.x2, y2: p.y2, stroke: fill, 'stroke-width': p.t });
  else e = s('rect', { x: p.x, y: p.y, width: p.w, height: p.h, rx: 1, fill });
  let cls = 'p';
  if (p.tone === 'screen') cls += ' glow';
  if (p.tone === 'led') cls += ' led';
  e.setAttribute('class', cls);
  return e;
}

// 部品の細部（2D だけの飾り線）。部品の上に重ねる
function detailEl(p) {
  const g = s('g', { class: 'd' });
  const line = (x1, y1, x2, y2, stroke, w) => g.appendChild(s('line', { x1, y1, x2, y2, stroke, 'stroke-width': w || 1 }));
  switch (p.detail) {
    case 'shelf':        // 棚の板の線
      line(p.x + 2, p.y + 16, p.x + p.w - 2, p.y + 16, '#0a110c', 1); break;
    case 'desk':         // 机の木目
      for (let i = 1; i < 4; i++) line(p.x + 4, p.y + i * 11, p.x + p.w - 4, p.y + i * 11, '#1c2b20', 1); break;
    case 'keys':
      for (let i = 0; i < 3; i++) line(p.x + 2, p.y + 2.5 + i * 2.6, p.x + p.w - 2, p.y + 2.5 + i * 2.6, TONES.key, 1.4); break;
    case 'mug':
      g.appendChild(s('circle', { cx: p.cx, cy: p.cy, r: p.r - 1.6, fill: TONES.coffee }));
      g.appendChild(s('path', { d: `M${p.cx + p.r} ${p.cy - 2} h3 v4 h-3`, fill: 'none', stroke: TONES.mug, 'stroke-width': 1.2 })); break;
    case 'paper':
      for (let i = 0; i < 4; i++) line(p.x + 3, p.y + 3 + i * 3, p.x + p.w - 3 - (i % 2) * 4, p.y + 3 + i * 3, '#7d8a75', .8); break;
    case 'map':
      g.appendChild(s('path', { d: `M${p.x + 4} ${p.y + 18} L${p.x + 18} ${p.y + 6} L${p.x + 32} ${p.y + 16} L${p.x + 48} ${p.y + 4}`, fill: 'none', stroke: '#3b6a4a', 'stroke-width': 1.2 })); break;
    case 'lens':
      g.appendChild(s('circle', { cx: p.cx, cy: p.cy, r: 7, fill: 'url(#g-halo)' })); break;
    case 'ship':         // 宇宙船の窓
      for (let i = 0; i < 3; i++) g.appendChild(s('circle', { cx: p.x + 10 + i * 9, cy: p.y + 3, r: 1, fill: TONES.sky })); break;
    case 'rack':         // 上面の通気口とケーブルの口
      for (let i = 0; i < 6; i++) line(p.x + 6, p.y + 8 + i * 6, p.x + p.w - 6, p.y + 8 + i * 6, '#223028', 1.4);
      g.appendChild(s('rect', { x: p.x + 20, y: p.y + 52, width: 12, height: 10, fill: '#0a0e0b', stroke: '#2b3a31', 'stroke-width': .8 })); break;
    case 'door':
      g.appendChild(s('rect', { x: p.x + 4, y: p.y + 2, width: p.w - 8, height: p.h - 4, fill: 'none', stroke: '#4a3a24', 'stroke-width': .8 })); break;
    case 'rug':
      g.appendChild(s('rect', { x: p.x + 7, y: p.y + 7, width: p.w - 14, height: p.h - 14, fill: 'none', stroke: TONES.rugEdge, 'stroke-width': 1.2, rx: 2 }));
      g.appendChild(s('rect', { x: p.x + 14, y: p.y + 14, width: p.w - 28, height: p.h - 28, fill: 'none', stroke: TONES.rugEdge, 'stroke-width': .6, 'stroke-dasharray': '3 3' })); break;
    case 'seat':         // 椅子の座面の縁
      g.appendChild(s('circle', { cx: p.cx, cy: p.cy, r: p.r - 3, fill: 'none', stroke: '#35566a', 'stroke-width': 1 })); break;
    case 'crate':
      line(p.x + 1, p.y + 1, p.x + p.w - 1, p.y + p.h - 1, '#4a381f', 1); line(p.x + p.w - 1, p.y + 1, p.x + 1, p.y + p.h - 1, '#4a381f', 1); break;
    case 'leaf':
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        g.appendChild(s('ellipse', { cx: p.cx + Math.cos(a) * 6, cy: p.cy + Math.sin(a) * 6, rx: 6, ry: 3, fill: '#3aa86a', transform: `rotate(${(a * 180) / Math.PI} ${p.cx + Math.cos(a) * 6} ${p.cy + Math.sin(a) * 6})` }));
      } break;
    case 'poster': {
      const cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      g.appendChild(s('circle', { cx, cy, r: Math.min(p.w, p.h) / 4, fill: TONES.posterMark })); break;
    }
    case 'window':
      STARS.forEach(([x, y]) => g.appendChild(s('circle', { cx: x, cy: y, r: .9, fill: '#d7f2e0' }))); break;
    case 'moon':
      g.appendChild(s('circle', { cx: p.x + p.w / 2, cy: p.y + p.h / 2, r: p.w / 2 - .5, fill: TONES.moon })); break;
    default: return null;
  }
  return g;
}

function shadowEl(p) {
  const sh = shadowOf(p);
  if (!sh) return null;
  if (sh.s === 'cyl') return s('circle', { cx: sh.cx, cy: sh.cy, r: sh.r, class: 'shadow' });
  return s('rect', { x: sh.x, y: sh.y, width: sh.w, height: sh.h, rx: 2, class: 'shadow' });
}

function drawPart(parent, p) {
  if (p.detail === 'screen') {  // 画面の光が椅子のほうへ広がる
    parent.appendChild(s('polygon', { class: 'cone',
      points: `${p.x + 4},${p.y + p.h} ${p.x + p.w - 4},${p.y + p.h} ${p.x + p.w + 22},${p.y + 40} ${p.x - 22},${p.y + 40}`, fill: 'url(#g-cone)' }));
  }
  parent.appendChild(partEl(p));
  const d = detailEl(p);
  if (d) parent.appendChild(d);
}

// 床・ラグ・光・ケーブル・影（物より下の層）
function buildBackdrop(svg) {
  const defs = s('defs', {});
  const stop = (o, color, op) => s('stop', { offset: o, 'stop-color': color, 'stop-opacity': op });
  defs.appendChild(s('radialGradient', { id: 'g-halo' }, stop(0, '#5dff9a', .5), stop(1, '#5dff9a', 0)));
  defs.appendChild(s('radialGradient', { id: 'g-vig', cx: .5, cy: .5, r: .75 }, stop(.6, '#000', 0), stop(1, '#000', .6)));
  defs.appendChild(s('linearGradient', { id: 'g-cone', x1: 0, y1: 0, x2: 0, y2: 1 }, stop(0, '#5dff9a', .32), stop(1, '#5dff9a', 0)));
  defs.appendChild(s('linearGradient', { id: 'g-moon', x1: 1, y1: 0, x2: 0, y2: 0 }, stop(0, '#9fc4ff', .22), stop(1, '#9fc4ff', 0)));
  svg.appendChild(defs);

  svg.appendChild(s('rect', { x: 4, y: 4, width: ROOM.width - 8, height: ROOM.height - 8, fill: TONES.floor, class: 'floor' }));
  // 床板（横の継ぎ目と、ずらした縦の継ぎ目）
  let d = '';
  for (let r = 0, y = 4; y < ROOM.height - 4; r++, y += 20) {
    if (r) d += `M4 ${y}H${ROOM.width - 4}`;
    for (let x = 4 + ((r * 57) % 110); x < ROOM.width - 4; x += 110) d += `M${x} ${y}v20`;
  }
  svg.appendChild(s('path', { d, stroke: TONES.plank, 'stroke-width': 1, fill: 'none' }));
  // 窓から差す月明かり
  svg.appendChild(s('polygon', { points: '384,92 384,168 300,205 300,56', fill: 'url(#g-moon)' }));
  // ラグ
  PROPS.filter((p) => p.detail === 'rug').forEach((p) => drawPart(svg, p));
  // 画面とランプの明かり
  svg.appendChild(s('circle', { cx: 200, cy: 244, r: 78, fill: 'url(#g-halo)', class: 'halo' }));
  svg.appendChild(s('circle', { cx: 370, cy: 240, r: 40, fill: 'url(#g-halo)', class: 'halo2' }));
  // ケーブル
  CABLES.forEach((pts) => svg.appendChild(s('polyline', { points: pts.map((q) => q.join(',')).join(' '), class: 'cable', fill: 'none' })));
  // 影
  const sh = s('g', { class: 'shadows' });
  [...PROPS, ...OBJECTS.flatMap((o) => o.parts)].forEach((p) => { const e = shadowEl(p); if (e) sh.appendChild(e); });
  svg.appendChild(sh);
}

// CTF の入口。2D版では、押すと「3D版で遊べます」の案内が開くだけ（room.js の物の定義には手を入れない）
const CTF_DOORS = {
  whiteboard: { target: '/ctf', text: 'ホワイトボード：書き置き', hit: { x: 0, y: 92, w: 56, h: 106 } },
  'locked-door': { target: '/ctf', text: '扉：鍵がかかっている', hit: { x: 34, y: 250, w: 58, h: 50 } },
};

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
  buildBackdrop(svg);
  // 小物（飾り）。反応しない
  const props = s('g', { class: 'props', 'aria-hidden': 'true' });
  PROPS.filter((p) => p.detail !== 'rug').forEach((p) => drawPart(props, p));
  svg.appendChild(props);

  let armedId = null;
  const nodes = {};
  function setArmed(id) {
    armedId = id;
    for (const k in nodes) nodes[k].classList.toggle('armed', k === id);
  }

  OBJECTS.forEach((o) => {
    const door = CTF_DOORS[o.id];
    const target = o.target || (door && door.target);
    const hit = o.hit || (door && door.hit);
    const g = s('g', { class: 'obj ' + (door ? 'ctf' : o.kind), 'data-id': o.id });
    o.parts.forEach((p) => drawPart(g, p));
    if (target) {
      const text = door ? door.text : labelFor(o, worksById);
      g.setAttribute('tabindex', '0');
      g.setAttribute('role', 'button');
      g.setAttribute('aria-label', text + 'を開く');
      g.appendChild(s('rect', { class: 'hit', x: hit.x, y: hit.y, width: hit.w, height: hit.h }));
      // 名前のふだ（触れる/フォーカスで表示）。幅は文字数からの概算
      const w = text.length * 13 + 16;
      const cx = Math.min(Math.max(hit.x + hit.w / 2, w / 2 + 6), ROOM.width - w / 2 - 6);
      const y = o.labelBelow ? hit.y + hit.h + 4 : hit.y - 24;
      const tag = s('g', { class: 'tag', 'aria-hidden': 'true' },
        s('rect', { x: cx - w / 2, y, width: w, height: 20, rx: 3 }));
      const t = s('text', { x: cx, y: y + 14, 'text-anchor': 'middle' });
      t.textContent = text;
      tag.appendChild(t);
      g.appendChild(tag);

      g.addEventListener('click', () => {
        if (armedId === o.id) { setArmed(null); open('#' + target, g); }
        else setArmed(o.id);
      });
      g.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open('#' + target, g); }
      });
      g.addEventListener('blur', () => { if (armedId === o.id) setArmed(null); });
      nodes[o.id] = g;
    } else {
      g.setAttribute('aria-hidden', 'true');
    }
    svg.appendChild(g);
  });
  svg.appendChild(s('rect', { x: 0, y: 0, width: ROOM.width, height: ROOM.height, fill: 'url(#g-vig)', class: 'vig' }));
  // 何もないところに触れたら、名前の表示を消す
  svg.addEventListener('click', (e) => { if (!e.target.closest('.obj.work, .obj.about, .obj.ctf')) setArmed(null); });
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
