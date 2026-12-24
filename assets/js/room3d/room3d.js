// 3D版。?view=3d のときだけ読み込まれる。視点は固定（動かせない）。
// 操作: マウスを乗せると光って名札が出る → クリックで紹介パネル。画面下の一覧（Tab/Enter）からも同じ。
// room.js のデータから、箱・円柱だけで部屋を組む。外部のモデルは使わない。
// 光は全体光1つ + 方向光1つ。あとは自ら光る素材だけ。影は計算せず、床に影の絵を貼る。
// 3D版は、手前（南）の壁を低くし、扉を西の壁に移すなど、2D版と配置が少し違う。物の名前と役割は共通。
import * as THREE from 'three';
import { ROOM, OBJECTS, PROPS, CABLES, TONES, GLOW_TONES, shadowOf, labelFor } from '../room.js';

const WALL_H = 200;       // 北・西・東の壁の高さ
const SOUTH_WALL_H = 20;  // 手前（南）の壁は低くして、中が見えるようにする
const WALL_T = 4;
const cx0 = ROOM.width / 2, cz0 = ROOM.height / 2;   // 部屋の中央（平面座標）
const X = (x) => x - cx0;                            // 平面 x → 世界 X
const Z = (y) => y - cz0;                            // 平面 y → 世界 Z（手前が +Z）

// 固定の視点。南の上から、部屋の中央を見下ろす
const VIEW = { fov: 36, pitchDeg: 50, margin: 0.93 };

const b = (x, y, w, h, z, ht, tone, extra) => ({ s: 'box', x, y, w, h, z, ht, tone, ...extra });
const c = (cx, cy, r, z, ht, tone, extra) => ({ s: 'cyl', cx, cy, r, z, ht, tone, ...extra });
const l = (x1, y1, x2, y2, t, z, tone, extra) => ({ s: 'line', x1, y1, x2, y2, t, z, ht: t, tone, ...extra });

// 3D版だけの色の差（光が強く当たる面が白く飛ばないように、暗い物は少し持ち上げる）
const TONES_3D = { board: '#7d8a80', rack: '#27382e', rackUnit: '#3a5042', door: '#5a4630', woodDark: '#233328' };

// 3D版だけの配置の差（2D版の見た目は room.js のまま。物の名前と役割は共通）
const PARTS_3D = {
  // 扉は西の壁へ（南の壁は低くしたため）
  'locked-door': [b(6, 198, 12, 46, 0, 180, 'door', { wall: 'W' }), c(14, 236, 2.5, 90, 6, 'brass')],
  // ラック: 前面（西向き）の機器とランプが見えるようにする
  'server-rack': [
    b(352, 222, 36, 70, 0, 150, 'rack'),
    ...[0, 1, 2, 3, 4].flatMap((i) => [b(349, 226 + i * 12.5, 3, 10, 14 + i * 26, 18, 'rackUnit'), b(348, 229 + i * 12.5, 2, 4, 26 + i * 26, 4, 'led')]),
  ],
  // 望遠鏡: 細い部分を太くして、画面で見つけやすくする
  telescope: [
    l(322, 140, 310, 156, 3, 0, 'metal'), l(322, 140, 336, 156, 3, 0, 'metal'), l(322, 140, 322, 160, 3, 0, 'metal'),
    c(322, 140, 3.5, 0, 104, 'metalDark'),
    l(322, 140, 354, 110, 11, 104, 'tube'),
    c(354, 110, 6, 102, 14, 'led'),
  ],
  // 書き置きのホワイトボード: 固定の視点から文字が読めるよう、北の壁（本棚と宇宙船の棚の上）へ移す
  whiteboard: [b(24, 4, 188, 12, 146, 50, 'board', { wall: 'N' })],
  // 宇宙船の模型: 大きめに。棚を低くして（高さ120→92）、書き置きのホワイトボードから離す
  'shelf-ship': [
    b(135, 5, 70, 14, 92, 3, 'wood'),
    b(148, 8, 52, 8, 95, 20, 'ship'), b(160, 5, 26, 14, 95, 3, 'ship'), b(184, 8, 6, 8, 115, 16, 'ship'),
  ],
};
const colorOf = (tone) => new THREE.Color(TONES_3D[tone] || TONES[tone]);

// ---- 形を1つの BufferGeometry に束ねる（描画命令を減らす） ----
function makeAcc() { return { pos: [], nor: [], col: [], idx: [] }; }

function addGeo(acc, geo, color) {
  const pos = geo.attributes.position, nor = geo.attributes.normal;
  const base = acc.pos.length / 3;
  for (let i = 0; i < pos.count; i++) {
    acc.pos.push(pos.getX(i), pos.getY(i), pos.getZ(i));
    acc.nor.push(nor.getX(i), nor.getY(i), nor.getZ(i));
    acc.col.push(color.r, color.g, color.b);
  }
  const index = geo.index;
  for (let i = 0; i < index.count; i++) acc.idx.push(base + index.getX(i));
  geo.dispose();
}

function toGeometry(acc) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(acc.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(acc.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(acc.col, 3));
  g.setIndex(acc.idx);
  return g;
}

function addPart(lit, glow, p) {
  const acc = GLOW_TONES.includes(p.tone) ? glow : lit;
  const color = colorOf(p.tone);
  let g;
  if (p.s === 'cyl') {
    g = new THREE.CylinderGeometry(p.r, p.r, p.ht, 8);       // 8角形（角ばった形）
    g.translate(X(p.cx), p.z + p.ht / 2, Z(p.cy));
  } else if (p.s === 'line') {
    const dx = p.x2 - p.x1, dz = p.y2 - p.y1;
    g = new THREE.BoxGeometry(Math.hypot(dx, dz), p.t, p.t);
    g.rotateY(-Math.atan2(dz, dx));
    g.translate(X((p.x1 + p.x2) / 2), p.z + p.t / 2, Z((p.y1 + p.y2) / 2));
  } else if (p.wall) {   // 壁に貼り付いた薄い物
    const T = 3, inset = WALL_T + T / 2;
    if (p.wall === 'N' || p.wall === 'S') {
      g = new THREE.BoxGeometry(p.w, p.ht, T);
      g.translate(X(p.x + p.w / 2), p.z + p.ht / 2, p.wall === 'N' ? Z(inset) : Z(ROOM.height - inset));
    } else {
      g = new THREE.BoxGeometry(T, p.ht, p.h);
      g.translate(p.wall === 'W' ? X(inset) : X(ROOM.width - inset), p.z + p.ht / 2, Z(p.y + p.h / 2));
    }
  } else {
    g = new THREE.BoxGeometry(p.w, p.ht, p.h);
    g.translate(X(p.x + p.w / 2), p.z + p.ht / 2, Z(p.y + p.h / 2));
  }
  addGeo(acc, g, color);
}

// ---- Canvas で描く絵・文字 ----
function floorTexture() {
  const S = 2, cv = document.createElement('canvas');
  cv.width = ROOM.width * S; cv.height = ROOM.height * S;
  const c2 = cv.getContext('2d');
  c2.fillStyle = TONES.floor; c2.fillRect(0, 0, cv.width, cv.height);
  c2.strokeStyle = TONES.plank; c2.lineWidth = 2;
  c2.beginPath();
  for (let r = 0, y = 4; y < ROOM.height - 4; r++, y += 20) {
    if (r) { c2.moveTo(0, y * S); c2.lineTo(cv.width, y * S); }
    for (let x = 4 + ((r * 57) % 110); x < ROOM.width - 4; x += 110) { c2.moveTo(x * S, y * S); c2.lineTo(x * S, (y + 20) * S); }
  }
  c2.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function haloTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c2 = cv.getContext('2d');
  const g = c2.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(93,255,154,0.55)'); g.addColorStop(1, 'rgba(93,255,154,0)');
  c2.fillStyle = g; c2.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

function screenTexture() {
  const cv = document.createElement('canvas'); cv.width = 288; cv.height = 160;
  const c2 = cv.getContext('2d');
  c2.fillStyle = '#06180d'; c2.fillRect(0, 0, 288, 160);
  c2.fillStyle = '#5dff9a'; c2.font = '16px monospace'; c2.textBaseline = 'top';
  ['> ls works/', 'study-tools', 'hoshimi-map', 'baito-map', '> _'].forEach((s, i) => c2.fillText(s, 12, 12 + i * 24));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 手書き風の文字（1文字ずつ少しずらし、傾ける）。面の大きさ w×h（部屋の単位）に合わせて描く
const HAND_FONT = '"Segoe Print","Bradley Hand","Chalkboard SE","Klee One","Yusei Magic","Zen Kurenaido","Comic Sans MS","Noto Sans JP",cursive';
function handwritingTexture(lines, w, h, bg) {
  const S = 10, cv = document.createElement('canvas');
  cv.width = Math.round(w * S); cv.height = Math.round(h * S);
  const c2 = cv.getContext('2d');
  c2.fillStyle = bg; c2.fillRect(0, 0, cv.width, cv.height);
  const margin = cv.width * 0.05;
  c2.textBaseline = 'alphabetic';
  // いちばん長い行が幅に収まる大きさにする（行の高さにも収める）
  c2.font = '700 100px ' + HAND_FONT;
  const widest = Math.max(1, ...lines.map((t) => c2.measureText(t).width));
  const size = Math.min(100 * (cv.width - margin * 2) / widest, (cv.height - margin * 2) / (lines.length * 1.35));
  c2.font = '700 ' + size + 'px ' + HAND_FONT;
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 - 0.5; };
  c2.fillStyle = '#0b1740';
  lines.forEach((t, i) => {
    let x = margin + rnd() * size * 0.3;
    const y = margin + size * 1.05 + i * size * 1.35 + rnd() * size * 0.1;
    for (const ch of t) {
      c2.save();
      c2.translate(x, y + rnd() * size * 0.08);
      c2.rotate(rnd() * 0.09);
      c2.fillText(ch, 0, 0);
      c2.restore();
      x += c2.measureText(ch).width * (1 + rnd() * 0.04);
    }
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- 部屋を組む（画面や DOM には触れない） ----
function buildRoom() {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050805');

  // 光: 全体光1つ + 方向光1つ（窓の外の月明かり）。影の計算はしない
  scene.add(new THREE.AmbientLight('#b4e8cc', 2.4));
  const sun = new THREE.DirectionalLight('#bcd4ff', 1.5);
  sun.position.set(300, 220, -40);
  scene.add(sun);

  const statics = [];   // 物ではないもの（床・壁・小物）
  const add = (m, id) => { m.userData.id = id || null; scene.add(m); return m; };

  // 床
  statics.push(add(new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, ROOM.height).rotateX(-Math.PI / 2),
    new THREE.MeshLambertMaterial({ map: floorTexture() }))));

  // 小物。南の壁の物は外し、観葉植物は扉から離す
  const props = PROPS.filter((p) => p.wall !== 'S')
    .map((p) => (p.tone === 'pot' || p.tone === 'leaf' ? { ...p, cx: 54, cy: 280 } : p));
  // 壁と小物（飾り）を1つの塊に
  const lit = makeAcc(), glow = makeAcc();
  const wallColor = colorOf('wall');
  const wall = (w, d, h, x, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, h / 2, z); addGeo(lit, g, wallColor); };
  wall(ROOM.width, WALL_T, WALL_H, 0, Z(WALL_T / 2));                    // 北
  wall(ROOM.width, WALL_T, SOUTH_WALL_H, 0, Z(ROOM.height - WALL_T / 2)); // 南（低い）
  wall(WALL_T, ROOM.height, WALL_H, X(WALL_T / 2), 0);                   // 西
  wall(WALL_T, ROOM.height, WALL_H, X(ROOM.width - WALL_T / 2), 0);      // 東
  props.forEach((p) => addPart(lit, glow, p));
  CABLES.forEach((pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      addPart(lit, glow, l(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], 1.6, 1, 'cable'));
    }
  });
  statics.push(add(new THREE.Mesh(toGeometry(lit), new THREE.MeshLambertMaterial({ vertexColors: true }))));
  statics.push(add(new THREE.Mesh(toGeometry(glow), new THREE.MeshBasicMaterial({ vertexColors: true }))));

  // 物（反応する物・飾り）。1つずつ別のメッシュにする（光らせる・拾う・計測するため）
  const objects = {};
  OBJECTS.forEach((o) => {
    const parts = PARTS_3D[o.id] || o.parts;
    const l1 = makeAcc(), g1 = makeAcc();
    parts.forEach((p) => addPart(l1, g1, p));
    const litMat = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: new THREE.Color('#5dff9a'), emissiveIntensity: 0 });
    const meshes = [add(new THREE.Mesh(toGeometry(l1), litMat), o.id)];
    if (g1.pos.length) meshes.push(add(new THREE.Mesh(toGeometry(g1), new THREE.MeshBasicMaterial({ vertexColors: true })), o.id));
    const box = new THREE.Box3();
    meshes.forEach((m) => { m.geometry.computeBoundingBox(); box.union(m.geometry.boundingBox); });
    objects[o.id] = { def: o, parts, meshes, litMat, box, interactive: !!o.target, target: o.target, thing: o.thing, surfaceMats: [] };
  });
  // 扉: 北の端（蝶番）を軸に、部屋の内側へ開く。形を蝶番が原点になるようにずらし、メッシュのほうを回す
  const doorDef = objects['locked-door'];
  const slab = PARTS_3D['locked-door'][0];
  const hinge = new THREE.Vector3(X(WALL_T + 1.5), 0, Z(slab.y));
  doorDef.meshes[0].geometry.translate(-hinge.x, 0, -hinge.z);
  doorDef.meshes[0].position.copy(hinge);
  // 戸口の光る面（扉が開いたとき、壁の面に見える）と、床に差す薄い光
  const doorway = new THREE.Mesh(new THREE.PlaneGeometry(slab.h, slab.ht).rotateY(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: '#5dff9a', transparent: true, opacity: 0, depthWrite: false }));
  doorway.position.set(X(WALL_T + 0.15), slab.ht / 2, Z(slab.y + slab.h / 2));
  doorway.visible = false;
  doorway.userData.id = 'locked-door';
  const floorLight = new THREE.Mesh(new THREE.PlaneGeometry(120, 120).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: haloTexture(), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  floorLight.position.set(X(26), 1.25, Z(slab.y + slab.h / 2));
  floorLight.visible = false;
  scene.add(doorway, floorLight);
  const door = { o: doorDef, mesh: doorDef.meshes[0], hinge, doorway, floorLight, t: 0 };

  // モニターの文字（Canvas）。画面は椅子のほうの面（+Z）
  const screen = OBJECTS.find((o) => o.id === 'monitor').parts.find((p) => p.detail === 'screen');
  const face = new THREE.Mesh(new THREE.PlaneGeometry(screen.w - 4, screen.ht - 4), new THREE.MeshBasicMaterial({ map: screenTexture() }));
  face.position.set(X(screen.x + screen.w / 2), screen.z + screen.ht / 2, Z(screen.y + screen.h) + 0.2);
  face.userData.id = 'monitor';
  scene.add(face);
  objects.monitor.meshes.push(face);

  // 影の絵（床に貼る）と光の広がり。拾う対象には入れない
  const sh = makeAcc();
  const allParts = [...props, ...Object.values(objects).flatMap((ob) => ob.parts)];
  allParts.forEach((p) => {
    const d = shadowOf(p);
    if (!d) return;
    const g = d.s === 'cyl'
      ? new THREE.CircleGeometry(d.r, 8).rotateX(-Math.PI / 2).translate(X(d.cx), 1.1, Z(d.cy))
      : new THREE.PlaneGeometry(d.w, d.h).rotateX(-Math.PI / 2).translate(X(d.x + d.w / 2), 1.1, Z(d.y + d.h / 2));
    addGeo(sh, g, new THREE.Color(1, 1, 1));
  });
  const shadowGeo = toGeometry(sh);
  shadowGeo.deleteAttribute('color');
  const decals = [new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false }))];
  const haloMat = new THREE.MeshBasicMaterial({ map: haloTexture(), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  [[200, 244, 160], [370, 257, 90]].forEach(([x, y, d]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(d, d).rotateX(-Math.PI / 2), haloMat);
    m.position.set(X(x), 1.3, Z(y));
    decals.push(m);
  });
  decals.forEach((m) => scene.add(m));

  // 画面に必ず収めたい点（床の四隅と、壁の上の角）
  const hx = ROOM.width / 2, hz = ROOM.height / 2;
  const fitPoints = [];
  [-1, 1].forEach((sx) => {
    fitPoints.push(new THREE.Vector3(sx * hx, 0, -hz), new THREE.Vector3(sx * hx, 0, hz));       // 床の四隅
    fitPoints.push(new THREE.Vector3(sx * hx, WALL_H, -hz), new THREE.Vector3(sx * hx, WALL_H, hz)); // 北・西・東の壁の上
    fitPoints.push(new THREE.Vector3(sx * hx, SOUTH_WALL_H, hz));                                    // 手前の低い壁の上
  });

  return { scene, objects, statics, decals, fitPoints, door };
}

// ---- 固定の視点: 画面の縦横比に合わせて、部屋全体がちょうど収まる位置に置く ----
function fitCamera(camera, w, h, fitPoints) {
  const aspect = w / h;
  camera.aspect = aspect;
  camera.fov = VIEW.fov;
  const tanV = Math.tan(THREE.MathUtils.degToRad(VIEW.fov / 2)), tanH = tanV * aspect;
  const p = THREE.MathUtils.degToRad(VIEW.pitchDeg);
  const dir = new THREE.Vector3(0, -Math.sin(p), -Math.cos(p));   // 北向きに見下ろす
  const right = new THREE.Vector3(1, 0, 0);
  const up = new THREE.Vector3(0, Math.cos(p), -Math.sin(p));
  const m = VIEW.margin;
  const T = new THREE.Vector3(0, 60, 0);
  const v = new THREE.Vector3();

  function extent(P) {
    let minx = 1e9, maxx = -1e9, miny = 1e9, maxy = -1e9, depth = 0;
    fitPoints.forEach((pt) => {
      v.copy(pt).sub(P);
      const zc = v.dot(dir);
      const nx = v.dot(right) / (zc * tanH), ny = v.dot(up) / (zc * tanV);
      minx = Math.min(minx, nx); maxx = Math.max(maxx, nx); miny = Math.min(miny, ny); maxy = Math.max(maxy, ny); depth += zc;
    });
    return { minx, maxx, miny, maxy, depth: depth / fitPoints.length };
  }
  function place(d) {
    const P = T.clone().addScaledVector(dir, -d);
    for (let i = 0; i < 10; i++) {   // 中央に寄せる
      const e = extent(P);
      P.addScaledVector(right, ((e.minx + e.maxx) / 2) * tanH * e.depth);
      P.addScaledVector(up, ((e.miny + e.maxy) / 2) * tanV * e.depth);
    }
    const e = extent(P);
    return { P, ok: (e.maxx - e.minx) / 2 <= m && (e.maxy - e.miny) / 2 <= m };
  }
  let lo = 100, hi = 4000;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (place(mid).ok) hi = mid; else lo = mid; }
  const P = place(hi).P;
  camera.position.copy(P);
  camera.lookAt(P.clone().add(dir));
  camera.near = 20; camera.far = 3000;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
}

// 名札（Canvas で描いた文字を、画面上で一定の大きさの板に貼る）
function makeTag(text) {
  const cv = document.createElement('canvas');
  const c2 = cv.getContext('2d');
  const font = '600 28px system-ui, "Hiragino Sans", "Noto Sans JP", sans-serif';
  c2.font = font;
  const w = Math.ceil(c2.measureText(text).width) + 36, h = 52;
  cv.width = w; cv.height = h;
  c2.font = font;
  c2.fillStyle = '#000'; c2.strokeStyle = '#5dff9a'; c2.lineWidth = 3;
  c2.beginPath(); c2.roundRect(2, 2, w - 4, h - 4, 10); c2.fill(); c2.stroke();
  c2.fillStyle = '#d7f2e0'; c2.textBaseline = 'middle'; c2.fillText(text, 18, h / 2 + 1);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, depthWrite: false, transparent: true, sizeAttenuation: false }));
  sprite.center.set(0.5, 0);
  sprite.renderOrder = 10;
  sprite.visible = false;
  sprite.userData.aspect = w / h;
  return sprite;
}

const TAG_H = 30;   // 名札の高さ（画面上のピクセル）

export function mountRoom3d(root, works, { open }) {
  const worksById = {};
  works.forEach((w) => { worksById[w.id] = w; });
  root.classList.add('app3d');
  const stage = document.createElement('div');
  stage.className = 'stage3d';
  const bar = document.createElement('div');
  bar.className = 'bar3d';
  const heading = document.createElement('h1');
  heading.className = 'room-title room-title3d';
  heading.textContent = 'やまがたの部屋';
  heading.tabIndex = -1;
  const nav = document.createElement('nav');
  nav.className = 'things3d';
  nav.setAttribute('aria-label', '部屋の物');
  const navTitle = document.createElement('span');
  navTitle.className = 'things3d-title';
  navTitle.textContent = '部屋の物';
  const ul = document.createElement('ul');
  nav.append(navTitle, ul);
  bar.append(heading, nav);
  root.append(stage, bar);

  // 起動に失敗したら例外を投げる（呼び出し側が2D版に切り替える）
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  let stopped = false, observer = null;
  try {
    return start(renderer);
  } catch (e) {
    stopped = true;            // 予約済みの描画や大きさの監視が、あとから動かないようにする
    if (observer) observer.disconnect();
    renderer.dispose();
    throw e;
  }

  function start(renderer) {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '部屋の3D表示。物に触れると名前が出ます。同じ物は画面下の一覧からも選べます');
  stage.appendChild(canvas);

  const room = buildRoom();
  const camera = new THREE.PerspectiveCamera(VIEW.fov, 1, 20, 3000);
  const things = [];
  const pickables = [...room.statics, ...Object.values(room.objects).flatMap((o) => o.meshes)];

  // 名札と、一覧のボタン（CTF の仕掛けで、あとから足すこともある）
  function registerThing(o) {
    o.label = o.ctfLabel || labelFor(o.def, worksById);
    o.tag = makeTag(o.label);
    room.scene.add(o.tag);
    o.anchor = new THREE.Vector3((o.box.min.x + o.box.max.x) / 2, o.box.max.y + 2, (o.box.min.z + o.box.max.z) / 2);
    const li = document.createElement('li');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'thing3d';
    btn.textContent = o.thing;
    btn.setAttribute('aria-label', o.label + 'を開く');
    btn.addEventListener('click', () => open('#' + o.target, btn));
    btn.addEventListener('focus', () => { state.focus = o.def.id; state.last = 'focus'; update(); });
    btn.addEventListener('blur', () => { if (state.focus === o.def.id) { state.focus = null; update(); } });
    li.appendChild(btn);
    ul.appendChild(li);
    o.button = btn;
    things.push(o);
  }
  function unregisterThing(o) {
    const id = o.def.id;
    things.splice(things.indexOf(o), 1);
    if (state.focus === id) state.focus = null;
    if (state.hover === id) state.hover = null;
    if (state.armed === id) state.armed = null;
    if (state.pinned === id) state.pinned = null;
    if (shown === id) { shown = null; o.litMat.emissiveIntensity = 0; }
    room.scene.remove(o.tag);
    o.tag.material.map.dispose();
    o.tag.material.dispose();
    o.button.closest('li').remove();
    o.button = null;
    update();
    request();
  }

  // ---- 表示が変わるときだけ描く ----
  let queued = false;
  function render() {
    queued = false;
    if (stopped) return;
    placeTag();
    renderer.render(room.scene, camera);
  }
  function request() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  }

  // ---- 光らせる物: 一覧で選んだ（キーボード）か、マウスを乗せた/1回触れた（タッチ）か、直前に操作したほう ----
  const state = { focus: null, hover: null, armed: null, last: 'pointer', pinned: null };   // pinned: 何も触れていないとき光らせておく物（CTF の入口）
  let shown = null;
  Object.values(room.objects).filter((o) => o.interactive).forEach(registerThing);
  function update() {
    const id = (state.last === 'focus' ? state.focus : state.hover || state.armed) || state.pinned || null;
    canvas.style.cursor = state.hover ? 'pointer' : '';
    if (id === shown) return;
    shown = id;
    things.forEach((o) => {
      const on = o.def.id === id;
      o.litMat.emissiveIntensity = on ? 0.32 : 0;
      o.surfaceMats.forEach((m) => { m.emissiveIntensity = on ? 0.1 : 0; });   // 文字の面は弱めに光らせる（読めなくならないように）
      o.tag.visible = on;
    });
    request();
  }

  // 名札を、物の上に置く（画面の外にはみ出さないように寄せる）
  function placeTag() {
    const o = things.find((t) => t.def.id === shown);
    if (!o) return;
    const cssW = stage.clientWidth, cssH = stage.clientHeight;
    const tagW = TAG_H * o.tag.userData.aspect;
    const ndc = o.anchor.clone().project(camera);
    let px = (ndc.x + 1) / 2 * cssW, py = (1 - ndc.y) / 2 * cssH;   // 名札の下端の中央（画面上の位置）
    px = Math.min(Math.max(px, tagW / 2 + 6), cssW - tagW / 2 - 6);
    py = Math.max(py, TAG_H + 6);
    const p = new THREE.Vector3(px / cssW * 2 - 1, 1 - py / cssH * 2, ndc.z).unproject(camera);
    o.tag.position.copy(p);
    const s = TAG_H * 2 * Math.tan(THREE.MathUtils.degToRad(VIEW.fov / 2)) / cssH;
    o.tag.scale.set(s * o.tag.userData.aspect, s, 1);
  }

  // ---- 画面上の点にある物（見えている面で決める）。反応する物なら id を返す ----
  const ray = new THREE.Raycaster();
  const ndcPt = new THREE.Vector2();
  function pick(e) {
    const r = canvas.getBoundingClientRect();
    ndcPt.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndcPt, camera);
    const hit = ray.intersectObjects(pickables, false)[0];
    const id = hit && hit.object.userData.id;
    return id && room.objects[id].interactive ? id : null;
  }

  let pointerType = 'mouse';
  canvas.addEventListener('pointerdown', (e) => { pointerType = e.pointerType; });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    state.last = 'pointer';
    state.hover = pick(e);
    update();
  });
  canvas.addEventListener('pointerleave', () => { state.hover = null; update(); });
  canvas.addEventListener('click', (e) => {
    const id = pick(e);
    if (pointerType === 'touch') {            // タッチ: 1回目で名前、2回目で開く（2D版と同じ）
      state.last = 'pointer';
      if (id && state.armed === id) { state.armed = null; update(); open('#' + room.objects[id].target, room.objects[id].button); }
      else { state.armed = id; update(); }
      return;
    }
    if (id) open('#' + room.objects[id].target, room.objects[id].button);
  });

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    fitCamera(camera, w, h, room.fitPoints);
    request();
  }
  observer = new ResizeObserver(resize);
  observer.observe(stage);
  resize();
  render();   // 最初の1枚はここで描く。描けなければ例外になり、2D版に切り替わる

  // ---- CTF の仕掛けが使う窓口（決まった操作だけ。復号した中身をプログラムとして実行することはしない） ----
  const surfaces = [];
  let note = null;

  // ---- 扉の開け閉め。動く間だけ、毎フレーム描く ----
  const door = room.door;
  const reducedMotion = () => !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  const DOOR_MS = 1200;
  let doorPending = false, doorAnim = null;
  const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
  function setDoor(t) {   // t: 0（閉）〜 1（開）
    door.t = t;
    door.mesh.rotation.y = t * Math.PI / 2;
    door.doorway.visible = t > 0;
    door.floorLight.visible = t > 0;
    door.doorway.material.opacity = 0.9 * t;
    door.floorLight.material.opacity = 0.7 * t;
    const i = pickables.indexOf(door.doorway);
    if (t > 0 && i < 0) pickables.push(door.doorway);
    if (t === 0 && i >= 0) pickables.splice(i, 1);
  }
  function placeDoorAnchor() {   // 名札の位置を、いまの扉の上に合わせる
    door.mesh.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(door.mesh);
    door.o.anchor.set((box.min.x + box.max.x) / 2, box.max.y + 2, (box.min.z + box.max.z) / 2);
  }
  function finishDoor() {
    if (doorAnim) { cancelAnimationFrame(doorAnim.raf); doorAnim = null; }
    setDoor(1);
    if (door.o.anchor) placeDoorAnchor();
    request();
  }
  function playDoor() {
    if (!doorPending) return;
    doorPending = false;
    if (door.o.button) door.o.button.focus({ preventScroll: true });   // パネルを閉じたあと、押した物ではなく、いま開く扉に光と名札を移す
    if (reducedMotion() || document.hidden) { finishDoor(); return; }
    const t0 = performance.now();
    const step = (now) => {
      if (stopped || !doorAnim) return;
      const k = Math.min(1, (now - t0) / DOOR_MS);
      setDoor(ease(k));
      render();   // 動く間は毎フレーム描く
      if (k < 1) doorAnim.raf = requestAnimationFrame(step); else finishDoor();
    };
    doorAnim = { raf: requestAnimationFrame(step) };
  }
  // タブが裏に回ったら、動きを待たずに開いた状態にする
  document.addEventListener('visibilitychange', () => { if (document.hidden && doorAnim) finishDoor(); });

  const ctf = {
    api: 2,   // 窓口の版（ctf.js が、扉の仕掛けを使えるか確かめる）
    // 飾りの物を、押せる物にする。名札・段・一覧の名前を決める。作品・自己紹介の物は変えない
    enableObject(id, { thing, title, stage }) {
      const o = room.objects[id];
      if (!o || (o.interactive && !o.ctf)) return false;
      if (o.ctf) unregisterThing(o);   // 前の段で押せる物にしたものは、いったん外して付け直す（行き先を最新の段にする）
      o.interactive = true;
      o.ctf = true;
      o.target = '/ctf/' + stage;
      o.thing = thing;
      o.ctfLabel = thing + '：' + title;
      registerThing(o);
      request();
      return true;
    },
    // 物の表面に Canvas で文字を描く（壁に貼り付いた物ならその面、そうでなければ正面）
    surfaceText(id, { lines }) {
      const o = room.objects[id];
      if (!o) return false;
      const p = o.parts.find((q) => q.wall && q.s === 'box') || o.parts.find((q) => q.s === 'box');
      if (!p) return false;
      const T = 3, inset = WALL_T + T / 2, gap = T / 2 + 0.2;
      let w, pos, rotY = 0;
      const yc = p.z + p.ht / 2;
      if (p.wall === 'W') { w = p.h; pos = [X(inset) + gap, yc, Z(p.y + p.h / 2)]; rotY = Math.PI / 2; }
      else if (p.wall === 'E') { w = p.h; pos = [X(ROOM.width - inset) - gap, yc, Z(p.y + p.h / 2)]; rotY = -Math.PI / 2; }
      else if (p.wall === 'N') { w = p.w; pos = [X(p.x + p.w / 2), yc, Z(inset) + gap]; }
      else if (p.wall === 'S') { w = p.w; pos = [X(p.x + p.w / 2), yc, Z(ROOM.height - inset) - gap]; rotY = Math.PI; }
      else { w = p.w; pos = [X(p.x + p.w / 2), yc, Z(p.y + p.h) + 0.2]; }
      const tex = handwritingTexture(lines, w, p.ht, colorOf(p.tone).getStyle());
      tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      const mat = new THREE.MeshLambertMaterial({ map: tex, emissive: new THREE.Color('#5dff9a'), emissiveIntensity: shown === id ? 0.1 : 0 });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, p.ht).rotateY(rotY), mat);
      mesh.position.set(...pos);
      mesh.userData.id = id;
      room.scene.add(mesh);
      o.meshes.push(mesh);
      o.surfaceMats.push(mat);
      pickables.push(mesh);
      surfaces.push({ o, mesh });
      request();
      return true;
    },
    // まだ気づかれていない入口を、何も触れていないときも光らせて名札を出しておく（動きはつけない）。null で解除
    pin(id) {
      const o = id && room.objects[id];
      state.pinned = o && o.interactive ? id : null;
      update();
    },
    // 画面下の「部屋の物」の横に、案内の一文を出す。null で消す
    setNote(text) {
      if (!note && text) {
        note = document.createElement('span');
        note.className = 'things3d-note';
        note.setAttribute('role', 'status');
        nav.insertBefore(note, ul);
      }
      if (note) { note.textContent = text || ''; note.hidden = !text; }
    },
    // 扉を開ける。play なら、あとで playDoor が呼ばれたときに1回だけ動かす（それまで閉じたまま）。そうでなければ、すぐ開いた状態にする
    openDoor(id, { play }) {
      if (id !== 'locked-door') return false;
      if (play && !reducedMotion()) { doorPending = true; return true; }
      doorPending = false;
      finishDoor();
      return true;
    },
    playDoor,
    // 仕掛けで足したものを、全部もとに戻す（「進行を消す」）
    reset() {
      if (doorAnim) { cancelAnimationFrame(doorAnim.raf); doorAnim = null; }
      doorPending = false;
      setDoor(0);
      surfaces.splice(0).forEach(({ o, mesh }) => {
        room.scene.remove(mesh);
        o.meshes.splice(o.meshes.indexOf(mesh), 1);
        pickables.splice(pickables.indexOf(mesh), 1);
        o.surfaceMats.splice(o.surfaceMats.indexOf(mesh.material), 1);
        mesh.material.map.dispose(); mesh.material.dispose(); mesh.geometry.dispose();
      });
      Object.values(room.objects).filter((o) => o.ctf).forEach((o) => {
        unregisterThing(o);
        o.interactive = false; o.ctf = false;
        o.target = o.def.target; o.thing = o.def.thing; o.ctfLabel = null;
      });
      request();
    },
  };

  return { heading, ctf };
  }
}
