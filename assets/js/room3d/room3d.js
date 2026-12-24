// 3D版（段階3: 表示と視点だけ）。?view=3d のときだけ読み込まれる。
// room.js のデータから、箱・円柱だけで部屋を組む。外部のモデルは使わない。
// 光は全体光1つ + 方向光1つ。あとは自ら光る素材だけ。影は計算せず、床に影の絵を貼る。
import * as THREE from 'three';
import { OrbitControls } from '/assets/vendor/three/OrbitControls.js';
import { ROOM, OBJECTS, PROPS, CABLES, TONES, GLOW_TONES, shadowOf } from '../room.js';

const WALL_H = 230;
const WALL_T = 4;
const cx0 = ROOM.width / 2, cz0 = ROOM.height / 2;   // 部屋の中央（平面座標）
const X = (x) => x - cx0;                            // 平面 x → 世界 X
const Z = (y) => y - cz0;                            // 平面 y → 世界 Z（手前が +Z）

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

const colorOf = (tone) => new THREE.Color(TONES[tone]);

// 平面の長方形（影の絵・光の広がり用）。床の上 y の高さ
function addFlatQuad(acc, x, y, w, h, yy) {
  const g = new THREE.PlaneGeometry(w, h);
  g.rotateX(-Math.PI / 2);
  g.translate(X(x + w / 2), yy, Z(y + h / 2));
  addGeo(acc, g, new THREE.Color(1, 1, 1));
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
  } else if (p.wall) {   // 壁に貼り付いた薄い物。描いた長方形の、壁に沿った長さと位置を使う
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
  const c = cv.getContext('2d');
  c.fillStyle = TONES.floor; c.fillRect(0, 0, cv.width, cv.height);
  c.strokeStyle = TONES.plank; c.lineWidth = 2;
  c.beginPath();
  for (let r = 0, y = 4; y < ROOM.height - 4; r++, y += 20) {
    if (r) { c.moveTo(0, y * S); c.lineTo(cv.width, y * S); }
    for (let x = 4 + ((r * 57) % 110); x < ROOM.width - 4; x += 110) { c.moveTo(x * S, y * S); c.lineTo(x * S, (y + 20) * S); }
  }
  c.stroke();
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function haloTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 128;
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(93,255,154,0.55)'); g.addColorStop(1, 'rgba(93,255,154,0)');
  c.fillStyle = g; c.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(cv);
}

function screenTexture() {
  const cv = document.createElement('canvas'); cv.width = 288; cv.height = 160;
  const c = cv.getContext('2d');
  c.fillStyle = '#06180d'; c.fillRect(0, 0, 288, 160);
  c.fillStyle = '#5dff9a'; c.font = '16px monospace'; c.textBaseline = 'top';
  ['> ls works/', 'study-tools', 'hoshimi-map', 'baito-map', '> _'].forEach((s, i) => c.fillText(s, 12, 12 + i * 24));
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- 視点の制限（部屋の外・床下・家具の中に出さない） ----
const LIMIT = { x: 148, zMin: -98, zMax: 140, yMin: 115, yMax: 340 };

export function mountRoom3d(root) {
  const heading = document.createElement('h1');
  heading.className = 'room-title';
  heading.textContent = 'やまがたの部屋';
  heading.tabIndex = -1;
  root.appendChild(heading);
  const hint = document.createElement('p');
  hint.className = 'muted';
  hint.textContent = '3D版（表示と視点の確認用）。ドラッグで回し、ホイールかピンチで寄れます。';
  root.appendChild(hint);

  const stage = document.createElement('div');
  stage.className = 'stage3d';
  root.appendChild(stage);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'low-power' });
  } catch (e) {
    const p = document.createElement('p');
    p.textContent = '3D表示を開始できませんでした（WebGL が使えない環境です）。';
    stage.appendChild(p);
    return { heading };
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const canvas = renderer.domElement;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '部屋の3D表示。ドラッグで回転、ホイールかピンチで拡大縮小');
  stage.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#050805');

  // 光: 全体光1つ + 方向光1つ（窓の外の月明かり）。影の計算はしない
  scene.add(new THREE.AmbientLight('#b4e8cc', 2.4));
  const sun = new THREE.DirectionalLight('#bcd4ff', 1.5);
  sun.position.set(300, 220, -40);
  scene.add(sun);

  // 床
  const floorMat = new THREE.MeshLambertMaterial({ map: floorTexture() });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.width, ROOM.height).rotateX(-Math.PI / 2), floorMat);
  scene.add(floor);

  // 壁（上は開けてある）
  const lit = makeAcc(), glow = makeAcc();
  const wallColor = colorOf('wall');
  const wall = (w, d, x, z) => { const g = new THREE.BoxGeometry(w, WALL_H, d); g.translate(x, WALL_H / 2, z); addGeo(lit, g, wallColor); };
  wall(ROOM.width, WALL_T, 0, Z(WALL_T / 2));
  wall(ROOM.width, WALL_T, 0, Z(ROOM.height - WALL_T / 2));
  wall(WALL_T, ROOM.height, X(WALL_T / 2), 0);
  wall(WALL_T, ROOM.height, X(ROOM.width - WALL_T / 2), 0);

  // 物（部品）
  const parts = [...PROPS, ...OBJECTS.flatMap((o) => o.parts)];
  parts.forEach((p) => addPart(lit, glow, p));
  // 床のケーブル（細い箱）
  CABLES.forEach((pts) => {
    for (let i = 0; i < pts.length - 1; i++) {
      addPart(lit, glow, { s: 'line', x1: pts[i][0], y1: pts[i][1], x2: pts[i + 1][0], y2: pts[i + 1][1], t: 1.6, z: 1, ht: 1.6, tone: 'cable' });
    }
  });
  scene.add(new THREE.Mesh(toGeometry(lit), new THREE.MeshLambertMaterial({ vertexColors: true })));
  scene.add(new THREE.Mesh(toGeometry(glow), new THREE.MeshBasicMaterial({ vertexColors: true })));

  // 影の絵（床に貼る）
  const sh = makeAcc();
  parts.forEach((p) => {
    const d = shadowOf(p);
    if (!d) return;
    if (d.s === 'cyl') {
      const g = new THREE.CircleGeometry(d.r, 8).rotateX(-Math.PI / 2);
      g.translate(X(d.cx), 1.1, Z(d.cy));
      addGeo(sh, g, new THREE.Color(1, 1, 1));
    } else addFlatQuad(sh, d.x, d.y, d.w, d.h, 1.1);
  });
  const shadowGeo = toGeometry(sh);
  shadowGeo.deleteAttribute('color');
  scene.add(new THREE.Mesh(shadowGeo, new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false })));

  // 光の広がり（画面とラックの明かり）
  const halo = haloTexture();
  const haloMat = new THREE.MeshBasicMaterial({ map: halo, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  [[200, 244, 160], [370, 240, 90]].forEach(([x, y, d]) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(d, d).rotateX(-Math.PI / 2), haloMat);
    m.position.set(X(x), 1.3, Z(y));
    scene.add(m);
  });

  // モニターの文字（Canvas）。画面は椅子のほうの面（+Z）
  const screen = OBJECTS.find((o) => o.id === 'monitor').parts.find((p) => p.detail === 'screen');
  const face = new THREE.Mesh(new THREE.PlaneGeometry(screen.w - 4, screen.ht - 4), new THREE.MeshBasicMaterial({ map: screenTexture() }));
  face.position.set(X(screen.x + screen.w / 2), screen.z + screen.ht / 2, Z(screen.y + screen.h) + 0.2);
  scene.add(face);

  // ---- 視点 ----
  const camera = new THREE.PerspectiveCamera(62, 1, 5, 1200);
  camera.position.set(0, 310, 110);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 30, 0);             // 部屋の中央が軸
  controls.enablePan = false;
  controls.enableDamping = false;            // 慣性をつけない（動いたときだけ描くため）
  controls.minDistance = 120;
  controls.maxDistance = 400;
  controls.maxPolarAngle = Math.PI * 0.48;   // 床の下に回り込めない
  controls.minPolarAngle = 0.15;
  controls.update();

  function clampCamera() {
    const p = camera.position;
    p.x = Math.min(LIMIT.x, Math.max(-LIMIT.x, p.x));
    p.z = Math.min(LIMIT.zMax, Math.max(LIMIT.zMin, p.z));
    p.y = Math.min(LIMIT.yMax, Math.max(LIMIT.yMin, p.y));
    camera.lookAt(controls.target);
  }
  clampCamera();

  // ---- 動いたときだけ描く ----
  let frames = 0, queued = false;
  function render() {
    queued = false;
    renderer.render(scene, camera);
    frames++;
    // 動作確認用の記録（描画命令・三角形・描いた回数・視点の位置）
    canvas.dataset.calls = String(renderer.info.render.calls);
    canvas.dataset.triangles = String(renderer.info.render.triangles);
    canvas.dataset.frames = String(frames);
    canvas.dataset.cam = [camera.position.x, camera.position.y, camera.position.z].map((v) => Math.round(v)).join(',');
  }
  function request() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(render);
  }
  controls.addEventListener('change', () => { clampCamera(); request(); });

  function resize() {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    request();
  }
  new ResizeObserver(resize).observe(stage);
  resize();
  request();

  return { heading };
}
