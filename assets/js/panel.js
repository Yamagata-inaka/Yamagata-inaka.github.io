// 紹介パネル。3D版と2D版で共用する。
// works.json の文は必ず textContent で入れ、HTML として解釈させない。
const STATUS_LABEL = { public: '公開中', private: '非公開', wip: '制作中' };

// 「やまがたについて」の内容（works.json には入れない）
const ABOUT = {
  title: 'やまがたについて',
  lead: 'ハンドル名は「やまがた」。ここは、作ったものを置いている部屋です。',
  how: [
    '何を作るか、どう見せるか、何を公開するかといった設計と判断は、やまがたが行っています。実装は AI（Claude Code）が行っています。',
    'ビルドも CDN も使わず、静的なファイルだけで動いています。3D 表示には Three.js（0.185.1）を同梱しています。',
  ],
  links: [{ label: 'GitHub（やまがた）', url: 'https://github.com/Yamagata-inaka' }],
};

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function section(title, ...body) {
  const s = el('section', 'panel-section');
  s.appendChild(el('h3', null, title));
  body.forEach((b) => s.appendChild(b));
  return s;
}

function list(items) {
  const ul = el('ul', 'panel-list');
  items.forEach((t) => ul.appendChild(el('li', null, t)));
  return ul;
}

// 安全な URL だけ通す（同じサイト内の /…、または https）
function safeUrl(url) {
  return typeof url === 'string' && (/^\/(?!\/)/.test(url) || /^https:\/\//.test(url));
}

function linkList(links) {
  const ul = el('ul', 'panel-list');
  links.filter((l) => safeUrl(l.url)).forEach((l) => {
    const li = el('li');
    const a = el('a', null, l.label);
    a.href = l.url;
    if (/^https:/.test(l.url)) a.rel = 'noopener noreferrer';
    li.appendChild(a);
    ul.appendChild(li);
  });
  return ul;
}

function buildWork(w) {
  const frag = document.createDocumentFragment();
  const head = el('div', 'panel-head');
  head.appendChild(el('h2', 'panel-title', w.title));
  head.appendChild(el('span', 'badge badge-' + w.status, STATUS_LABEL[w.status] || w.status));
  frag.appendChild(head);
  frag.appendChild(el('p', 'panel-lead', w.summary));
  if (w.what && w.what.length) frag.appendChild(section('何をするものか', list(w.what)));
  if (w.points && w.points.length) frag.appendChild(section('工夫した点', list(w.points)));
  if (w.tech && w.tech.length) frag.appendChild(section('使った技術', el('p', null, w.tech.join('、'))));
  if (w.howBuilt) frag.appendChild(section('作り方', el('p', null, w.howBuilt)));
  if (w.links && w.links.length) {
    frag.appendChild(section('リンク', linkList(w.links)));
  } else if (w.privateReason) {
    frag.appendChild(section('公開していない理由', el('p', null, w.privateReason)));
  }
  // 画像は今は空。空なら何も出さない
  const imgs = (w.images || []).filter((i) => i && typeof i.src === 'string' && i.src.startsWith('/assets/img/works/'));
  if (imgs.length) {
    const box = el('div', 'panel-images');
    imgs.forEach((i) => {
      const img = el('img');
      img.src = i.src;
      img.alt = i.alt || '';
      img.loading = 'lazy';
      box.appendChild(img);
    });
    frag.appendChild(section('画像', box));
  }
  return frag;
}

function buildAbout(note) {   // note: 文字列、または { text, label, href }
  const frag = document.createDocumentFragment();
  const head = el('div', 'panel-head');
  head.appendChild(el('h2', 'panel-title', ABOUT.title));
  frag.appendChild(head);
  frag.appendChild(el('p', 'panel-lead', ABOUT.lead));
  frag.appendChild(section('作り方', ...ABOUT.how.map((t) => el('p', null, t))));
  frag.appendChild(section('リンク', linkList(ABOUT.links)));
  if (note) {
    const p = el('p', 'panel-note', typeof note === 'string' ? note : note.text + ' ');
    if (note.href) { const a = el('a', null, note.label); a.href = note.href; p.appendChild(a); }
    frag.appendChild(p);
  }
  return frag;
}

// onRequestClose: 閉じたいと言われたとき（×ボタン、Esc）に呼ぶ。閉じる処理そのものは呼び出し側が行う。
// barExtra: 上の帯の左に置く要素（2D/3D切替ボタン。パネルが開いている間は裏のページに触れないため）
// aboutNote: 自己紹介の末尾に足す一文を返す関数（なければ null）。workExtras: 作品紹介の末尾に足す要素を返す関数（なければ null）。
//   どちらも CTF 用の足しもの。指定がなければ、紹介の中身は何も変わらない。
export function createPanel({ onRequestClose, barExtra, aboutNote, workExtras }) {
  const dialog = el('dialog', 'panel');
  dialog.setAttribute('aria-labelledby', 'panel-heading');
  const bar = el('div', 'panel-bar');
  const closeBtn = el('button', 'panel-close', '閉じる');
  closeBtn.type = 'button';
  if (barExtra) bar.appendChild(barExtra);
  bar.appendChild(closeBtn);
  const body = el('div', 'panel-body');
  dialog.append(bar, body);
  document.body.appendChild(dialog);

  closeBtn.addEventListener('click', () => onRequestClose());
  // Esc は標準の閉じ方に任せず、URL を戻す処理に通す
  dialog.addEventListener('cancel', (e) => { e.preventDefault(); onRequestClose(); });

  let opener = null;

  function fill(content) {
    body.replaceChildren(content);
    const h = body.querySelector('.panel-title');
    if (h) h.id = 'panel-heading';
    dialog.scrollTop = 0;
    body.scrollTop = 0;
  }

  return {
    showWork(work, trigger) {
      const content = buildWork(work);
      const extra = workExtras && workExtras(work);
      if (extra) content.appendChild(extra);
      this._show(content, trigger);
    },
    showAbout(trigger) { this._show(buildAbout(aboutNote && aboutNote()), trigger); },
    // 任意の要素を出す（CTF の画面）。題名は .panel-title にしておく
    showNode(node, trigger) { this._show(node, trigger); },
    showNotice(title, text, trigger, extra) {
      const frag = document.createDocumentFragment();
      const head = el('div', 'panel-head');
      head.appendChild(el('h2', 'panel-title', title));
      frag.appendChild(head);
      (Array.isArray(text) ? text : [text]).forEach((t) => frag.appendChild(el('p', 'panel-lead', t)));
      if (extra) frag.appendChild(extra);
      this._show(frag, trigger);
    },
    _show(content, trigger) {
      if (!dialog.open) {
        opener = trigger || document.activeElement;
        fill(content);
        dialog.showModal();
      } else {
        fill(content);
      }
      closeBtn.focus();
    },
    hide(fallback) {
      if (!dialog.open) return;
      dialog.close();
      const t = opener && opener.isConnected ? opener : fallback;
      opener = null;
      if (t && t.focus) t.focus();
    },
  };
}
