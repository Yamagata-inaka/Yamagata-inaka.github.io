// 入口。URL の # で、部屋（#/）・作品パネル（#/works/<id>）・自己紹介（#/about）を切り替える。
// 段階3: 普段は2D版。?view=3d のときだけ3D版（Three.js は3D版のときだけ読む）。
// 3D/2D の自動判定と切替ボタンは後の段階。
import { loadWorks } from './works.js';
import { createPanel } from './panel.js';

const root = document.getElementById('app');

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

  const panel = createPanel({ onRequestClose: closePanel });
  const is3d = new URLSearchParams(location.search).get('view') === '3d';
  const ctx = { open(hash, trigger) { lastTrigger = trigger; location.hash = hash; } };
  const flat = is3d
    ? (await import('./room3d/room3d.js')).mountRoom3d(root, works, ctx)
    : (await import('./flat2d/flat.js')).mountFlat(root, works, ctx);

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
