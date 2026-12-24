// 部屋の配置と名前。2D版（見取り図）と3D版で共用する。
// 座標は真上から見た部屋（幅400×奥行300、1単位≒1cm）。x は右、y は手前（下）向き。
// 部品（part）の形式: { s:'box'|'cyl'|'line', x,y,w,h | cx,cy,r | x1,y1,x2,y2,t, z:床からの高さ, ht:高さ, tone:色の名前, detail?, wall? }
//   wall: 'N'|'S'|'W'|'E' … その壁に貼り付いた薄い物。2D では描いた長方形のまま、3D では壁に沿って貼る。
// OBJECTS の hit は触れる範囲（スマホで押せるよう 44 以上）。小物（飾り）は hit を持たず、何も起きない。
export const ROOM = { width: 400, height: 300 };

// 色の名前 → 色。2D と 3D で同じ色を使う
export const TONES = {
  floor: '#0d140f', plank: '#16241b', rug: '#1b3b2c', rugEdge: '#2f6a4a',
  woodDark: '#1a271e', wood: '#26392b', metal: '#4b6656', metalDark: '#2b3a31',
  screen: '#0a2a18', keyboard: '#2c3d33', key: '#41584a', paper: '#cfd8c4', mug: '#d8d2c0', coffee: '#5a3a1e',
  crate: '#6b5230', crate2: '#7a6038', bookA: '#8a7a3a', bookB: '#3f7a57', bookC: '#7a4a5a',
  fabric: '#233a4a', pot: '#6a4a34', leaf: '#2f8a55',
  poster1: '#7a3a5a', poster2: '#2f5a8a', posterMark: '#e8d27a',
  cork: '#7a5a34', pin: '#e0584a', rack: '#101612', rackUnit: '#1b251e', led: '#5dff9a',
  door: '#2a2118', brass: '#c9a24a', board: '#e8efe9', ship: '#6e8f7b', tube: '#9bd0b0',
  wall: '#101a13', sky: '#0c1a3a', moon: '#e8efd0', cable: '#2f4a3a', glass: '#2a5a44',
};
// 自ら光る色（3D の「光る素材」）
export const GLOW_TONES = ['screen', 'led', 'sky', 'moon'];

const b = (x, y, w, h, z, ht, tone, extra) => ({ s: 'box', x, y, w, h, z, ht, tone, ...extra });
const c = (cx, cy, r, z, ht, tone, extra) => ({ s: 'cyl', cx, cy, r, z, ht, tone, ...extra });
const l = (x1, y1, x2, y2, t, z, tone, extra) => ({ s: 'line', x1, y1, x2, y2, t, z, ht: t, tone, ...extra });

// ---- 本棚の本 ----
const books = [];
for (let i = 0; i < 12; i++) {
  const tone = ['bookB', 'bookB', 'bookA', 'bookC'][i % 4];
  books.push(b(23 + i * 8, 17 + (i % 2) * 3, 6, 26 - (i % 2) * 3, 110, 24 - (i % 3) * 3, tone));
}
// ---- サーバーラックの前面ランプ（前面は左向き） ----
const leds = [];
for (let i = 0; i < 5; i++) leds.push(b(349, 211 + i * 13, 2, 3, 30 + i * 28, 3, 'led'));
// ---- 星 ----
export const STARS = [[388, 98], [391, 112], [387, 126], [390, 140], [388, 152], [391, 162], [386, 106]];

// 反応する物と、飾りの物（OBJECTS）。id・thing・target・hit は変えない。
export const OBJECTS = [
  { id: 'bookshelf', thing: '本棚', kind: 'about', target: '/about',
    hit: { x: 14, y: 8, w: 112, h: 48 }, labelBelow: true,
    parts: [b(20, 14, 100, 32, 0, 110, 'woodDark', { detail: 'shelf' }), ...books] },
  { id: 'monitor', thing: 'モニター', kind: 'work', target: '/works/study-tools',
    hit: { x: 140, y: 204, w: 120, h: 62 },
    parts: [
      b(150, 214, 100, 46, 0, 72, 'wood', { detail: 'desk' }),
      b(190, 228, 20, 7, 72, 2, 'metalDark'),                       // スタンドの底
      b(197, 230, 6, 4, 74, 8, 'metal'),                            // スタンドの柱
      b(180, 233, 40, 5, 80, 24, 'screen', { detail: 'screen' }),   // 画面（手前の椅子のほうを向く）
      b(184, 244, 32, 9, 72, 2, 'keyboard', { detail: 'keys' }),
      b(222, 246, 7, 10, 72, 2, 'keyboard'),                        // マウス
      c(240, 248, 4.5, 72, 9, 'mug', { detail: 'mug' }),
      b(157, 238, 20, 15, 72, 1, 'paper', { detail: 'paper' }),
    ] },
  { id: 'telescope', thing: '望遠鏡', kind: 'work', target: '/works/hoshimi-map',
    hit: { x: 304, y: 100, w: 60, h: 60 },
    parts: [
      l(322, 140, 312, 154, 2, 0, 'metal'), l(322, 140, 334, 154, 2, 0, 'metal'), l(322, 140, 322, 156, 2, 0, 'metal'),
      c(322, 140, 2.5, 0, 104, 'metalDark'),
      l(322, 140, 352, 112, 7, 104, 'tube'),
      c(352, 112, 4, 102, 10, 'led', { detail: 'lens' }),
    ] },
  { id: 'corkboard', thing: 'コルクボードと地図', kind: 'work', target: '/works/baito-map',
    hit: { x: 222, y: 8, w: 140, h: 48 }, labelBelow: true,
    parts: [
      b(230, 14, 124, 32, 90, 70, 'cork', { wall: 'N' }),
      b(250, 18, 52, 24, 105, 40, 'paper', { wall: 'N', detail: 'map' }),
      b(324, 22, 4, 4, 125, 4, 'pin', { wall: 'N' }),
      b(338, 34, 4, 4, 100, 4, 'pin', { wall: 'N' }),
      b(308, 20, 12, 10, 120, 12, 'paper', { wall: 'N' }),
    ] },
  // 飾り（反応しない）
  { id: 'shelf-ship', thing: '棚の宇宙船の模型', kind: 'decor', target: null,
    parts: [b(135, 5, 70, 14, 120, 3, 'wood'), b(150, 9, 40, 6, 123, 5, 'ship', { detail: 'ship' }),
            b(164, 6, 12, 12, 123, 2, 'ship'), b(186, 8, 4, 8, 128, 6, 'ship')] },
  { id: 'server-rack', thing: 'サーバーラック', kind: 'decor', target: null,
    parts: [b(352, 205, 36, 70, 0, 160, 'rack', { detail: 'rack' }), ...leds] },
  { id: 'locked-door', thing: '鍵のかかった扉', kind: 'decor', target: null,
    parts: [b(40, 284, 44, 12, 0, 190, 'door', { wall: 'S', detail: 'door' }), c(76, 290, 2.5, 95, 6, 'brass')] },
  { id: 'whiteboard', thing: '白紙のホワイトボード', kind: 'decor', target: null,
    parts: [b(6, 100, 12, 90, 80, 80, 'board', { wall: 'W' })] },
];

// 床と壁と、その他の小物（すべて飾り）
export const PROPS = [
  // ラグ
  b(112, 78, 168, 112, 0, 1, 'rug', { detail: 'rug', flat: true }),
  // 椅子（机の手前）
  c(200, 274, 11, 0, 45, 'fabric', { detail: 'seat' }),
  b(189, 284, 22, 4, 45, 42, 'fabric'),
  // 棚の下の箱と本の山
  b(140, 30, 20, 16, 0, 18, 'crate', { detail: 'crate' }),
  b(164, 34, 16, 14, 0, 14, 'crate2', { detail: 'crate' }),
  b(144, 34, 12, 10, 18, 10, 'crate2', { detail: 'crate' }),
  b(186, 30, 16, 11, 0, 5, 'bookA'), b(188, 31, 13, 10, 5, 4, 'bookC'),
  // 観葉植物
  c(26, 262, 9, 0, 16, 'pot'), c(26, 262, 13, 16, 24, 'leaf', { detail: 'leaf' }),
  // ポスター（左の壁、下の壁）
  b(6, 44, 12, 38, 90, 60, 'poster1', { wall: 'W', detail: 'poster' }),
  b(296, 284, 34, 12, 100, 50, 'poster2', { wall: 'S', detail: 'poster' }),
  // 窓（右の壁）。夜空と月
  b(384, 90, 12, 80, 90, 100, 'sky', { wall: 'E', detail: 'window' }),
  b(386, 108, 8, 8, 150, 8, 'moon', { wall: 'E', detail: 'moon' }),
];

// 床を這うケーブル（机の脇 → ラック）
export const CABLES = [
  [[250, 252], [284, 262], [320, 266], [352, 258]],
  [[352, 232], [336, 236], [322, 250]],
];

// 床に落とす影の形（2D は描き、3D は床に影の絵を貼る）。影を持たない部品は null
export function shadowOf(p) {
  if (p.wall || p.z > 0 || p.flat || p.s === 'line' || p.ht < 4) return null;
  const o = Math.min(6, 2 + p.ht / 40);
  if (p.s === 'cyl') return { s: 'cyl', cx: p.cx + o, cy: p.cy + o * 1.2, r: p.r };
  return { s: 'box', x: p.x + o, y: p.y + o * 1.2, w: p.w, h: p.h };
}

// 名札の文言（2D版・3D版で共通）。例: 「望遠鏡：星見マップ」
export function labelFor(o, worksById) {
  if (o.kind === 'about') return o.thing + '：やまがたについて';
  const w = worksById[o.target.split('/')[2]];
  return o.thing + '：' + (w ? w.title : '');
}
