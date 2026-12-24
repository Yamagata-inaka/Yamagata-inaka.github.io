// 入口。URL の # で、部屋（#/）・作品パネル（#/works/<id>）・自己紹介（#/about）を切り替える。
// 3D版か2D版かは、次を全部満たすときだけ3D版（ブラウザ名では決めない）。
//   細かく指せる入力（pointer: fine）/ 画面の幅が900px以上 / WebGL2 が使える / 3Dの起動中にエラーが出ない
// ?view=2d / ?view=3d なら判定を無視して指定の版を出す（?view=3d でも3Dが動かなければ2D版）。
// Three.js は3D版のときだけ読み込む。
import { loadWorks } from './works.js';
import { createPanel } from './panel.js';

const root = document.getElementById('app');

const MIN_WIDTH_3D = 900;

function hasWebGL2() {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return false;
    const lose = gl.getExtension('WEBGL_lose_context');
    if (lose) lose.loseContext();   // 確認用に作った文脈はすぐ手放す
    return true;
  } catch (e) {
    return false;
  }
}

// 判定。requested は ?view= の値（なければ null）
function wants3d(requested) {
  if (requested === '2d') return false;
  if (requested !== '3d') {
    if (!matchMedia('(pointer: fine)').matches) return false;
    if (!matchMedia('(min-width: ' + MIN_WIDTH_3D + 'px)').matches) return false;
  }
  return hasWebGL2();
}

// 「2D/3D切替」ボタン。押すと ?view= を付けて開き直す（#/works/... は引き継ぐ。切り替えの記憶はしない）
function createToggle(nextView, className) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.textContent = '2D/3D切替';
  b.setAttribute('aria-label', '2D/3D切替（' + nextView.toUpperCase() + '版で開き直す）');
  b.addEventListener('click', () => {
    location.href = location.pathname + '?view=' + nextView + location.hash;
  });
  return b;
}

async function main() {
  let works;
  try {
    works = await loadWorks();
  } catch (e) {
    const p = document.createElement('p');
    p.className = 'muted';
    p.textContent = '作品データを読み込めませんでした。';
    root.appendChild(p);
    return;
  }

  let current = 'room';        // いま出しているもの: room / panel
  let fromRoom = false;        // 部屋から開いたか（閉じるときに「戻る」で戻れるか）
  let lastTrigger = null;      // 開いたきっかけの要素（閉じたらフォーカスを戻す）
  let firstRoute = true;

  const requested = new URLSearchParams(location.search).get('view');
  const ctx = { open(hash, trigger) { lastTrigger = trigger; location.hash = hash; } };

  let flat = null;
  let mode = '2d';
  if (wants3d(requested)) {
    try {
      flat = (await import('./room3d/room3d.js')).mountRoom3d(root, works, ctx);
      mode = '3d';
    } catch (e) {
      // 3Dが起動できなかった。途中まで作った画面を捨てて2D版にする
      root.className = '';
      root.replaceChildren();
    }
  }
  if (!flat) flat = (await import('./flat2d/flat.js')).mountFlat(root, works, ctx);
  if (requested === '3d' && mode === '2d') {
    const note = document.createElement('p');
    note.className = 'muted';
    note.setAttribute('role', 'status');
    note.textContent = 'この環境では3D版を表示できないため、2D版を表示しています。';
    flat.heading.after(note);
  }

  // 3D版を指定したのに2D版になったときは、押すと2D版を指定する（同じ失敗を繰り返さない）
  const nextView = mode === '3d' || requested === '3d' ? '2d' : '3d';
  const panel = createPanel({
    onRequestClose: closePanel,
    barExtra: createToggle(nextView, 'toggle-view toggle-in-panel'),
  });
  document.body.appendChild(createToggle(nextView, 'toggle-view'));

  function parse() {
    const h = location.hash.replace(/^#/, '');
    if (h === '' || h === '/') return { type: 'room' };
    if (h === '/about') return { type: 'about' };
    const m = h.match(/^\/works\/([^/]+)$/);
    if (m) {
      let id;
      try { id = decodeURIComponent(m[1]); } catch (e) { return { type: 'unknown' }; }
      const work = works.find((w) => w.id === id);
      if (work) return { type: 'work', work };
    }
    return { type: 'unknown' };
  }

  function route() {
    let r = parse();
    if (r.type === 'unknown') {
      // 知らない行き先は部屋に戻す（履歴は増やさない）
      history.replaceState(null, '', location.pathname + location.search + '#/');
      r = { type: 'room' };
    }
    if (r.type === 'room') {
      panel.hide(lastTrigger || flat.heading);
      current = 'room';
      fromRoom = false;
    } else {
      if (current === 'room' && !firstRoute) fromRoom = true;
      if (r.type === 'work') panel.showWork(r.work, lastTrigger);
      else panel.showAbout(lastTrigger);
      current = 'panel';
    }
    firstRoute = false;
  }

  function closePanel() {
    if (fromRoom) {
      history.back();          // 「戻る」と同じ。hashchange で閉じる
    } else {
      // 直接開いた場合は、履歴を足さずに部屋へ
      history.replaceState(null, '', location.pathname + location.search + '#/');
      route();
    }
  }

  window.addEventListener('hashchange', route);
  route();
}

main();
