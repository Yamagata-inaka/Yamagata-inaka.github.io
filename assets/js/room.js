// 部屋の物の配置と名前。2D版（見取り図）と、後の3D版で共用する。
// 座標は真上から見た部屋（幅400×奥行300）の中の位置。hit は触れる範囲（スマホで押せるよう 44 以上にしてある）。
export const ROOM = { width: 400, height: 300 };

// target: 開く先（#/ のあと）。null は飾りで、何も起きない。
export const OBJECTS = [
  { id: 'bookshelf', thing: '本棚',           kind: 'about', target: '/about',
    hit: { x: 14, y: 8, w: 112, h: 48 }, labelBelow: true },
  { id: 'monitor',   thing: 'モニター',       kind: 'work',  target: '/works/study-tools',
    hit: { x: 140, y: 204, w: 120, h: 62 } },
  { id: 'telescope', thing: '望遠鏡',         kind: 'work',  target: '/works/hoshimi-map',
    hit: { x: 304, y: 100, w: 60, h: 60 } },
  { id: 'corkboard', thing: 'コルクボードと地図', kind: 'work', target: '/works/baito-map',
    hit: { x: 222, y: 8, w: 140, h: 48 }, labelBelow: true },
  // 飾り（反応しない）
  { id: 'shelf-ship',  thing: '棚の宇宙船の模型', kind: 'decor', target: null },
  { id: 'server-rack', thing: 'サーバーラック',   kind: 'decor', target: null },
  { id: 'locked-door', thing: '鍵のかかった扉',   kind: 'decor', target: null },
  { id: 'whiteboard',  thing: '白紙のホワイトボード', kind: 'decor', target: null },
];
