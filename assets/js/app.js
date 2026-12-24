// 入口。段階1では、土台が動いていること（JS と works.json の読み込み）だけを示す。
import { loadWorks } from './works.js';

const root = document.getElementById('app');

function addLine(text, className) {
  const p = document.createElement('p');
  p.textContent = text;
  if (className) p.className = className;
  root.appendChild(p);
}

async function main() {
  const h1 = document.createElement('h1');
  h1.textContent = 'やまがたの部屋';
  root.appendChild(h1);
  try {
    const works = await loadWorks();
    addLine('準備中です。作品データ ' + works.length + ' 件を読み込みました。', 'muted');
  } catch (e) {
    addLine('作品データを読み込めませんでした。', 'muted');
  }
}

main();
