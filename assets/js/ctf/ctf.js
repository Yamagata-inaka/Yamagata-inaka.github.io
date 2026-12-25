// CTF の進行・復号・仕掛け。3D版のときだけ app.js が読み込む（2D版では何も読まない）。
// 解いた段の「鍵」だけを localStorage（ymgt-ctf/v1）に保存する。答えそのものは保存しない。
// 復号した中身はプログラムとして実行しない。決まった名前の仕掛けと、決まった形の引数だけを受け付け、知らない名前は無視する。
import { ANSWER_FORMAT, b64uDecode, b64uEncode, decryptStage, deriveKeyBytes, normalizeAnswer } from './crypto.js';
import { CERT_H, CERT_W, DEFAULT_NAME, NAME_MAX, certCode, drawCertificate, normalizeName } from './cert.js';

const STORE_KEY = 'ymgt-ctf/v1';
const CTF_VERSION = 2;   // このファイルの版。manifest の min がこれより大きければ、古いファイルが残っている（再読み込みを案内する）
const ROOM_API = 2;      // room3d.js 側の窓口の版（扉の仕掛けがあるのは 2 以上）
const STALE_NOTICE = '古い版のファイルが残っているようです。ページを再読み込みしてください';
const BASE = '/ctf/';
const PARTIAL_NOTICE = '進行の一部を読み直せませんでした。合言葉を入れ直してください';
const SCOPE = 'scope';   // 段の下の画面（望遠鏡の星の図）。URL は #/ctf/<段>/scope
const IMAGE_MIMES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const isStr = (v, max = 2000) => typeof v === 'string' && v.length > 0 && v.length <= max;
const isInt = (v) => Number.isInteger(v) && v >= 1 && v <= 99;
const strList = (v, maxItems, maxLen) => Array.isArray(v) && v.length > 0 && v.length <= maxItems && v.every((t) => typeof t === 'string' && t.length <= maxLen);

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}
function button(label, className, onClick) {
  const b = el('button', className, label);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
}
// 動きを減らす設定のときは、滑らかなスクロールをしない
const scrollMode = () => (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');
const reveal = (node) => node.scrollIntoView({ block: 'nearest', behavior: scrollMode() });
function section(title, ...body) {
  const s = el('section', 'panel-section');
  if (title) s.appendChild(el('h3', null, title));
  body.forEach((b) => s.appendChild(b));
  return s;
}

function loadCss() {
  return new Promise((resolve) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.href = '/assets/css/ctf.css';
    l.onload = l.onerror = resolve;
    document.head.appendChild(l);
  });
}

// ---- 進行の保存（鍵だけ）。localStorage が使えなくても遊べる（その場かぎりになる） ----
const store = {
  memoryOnly: false,
  // 保存するのは、段ごとの鍵と、最後の段を初めて開けた日（年月日だけ）
  read() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return { keys: [], cleared: null };
      const d = JSON.parse(raw);
      if (!(d && d.v === 1 && Array.isArray(d.keys) && d.keys.every((k) => typeof k === 'string'))) return { keys: [], cleared: null };
      return { keys: d.keys, cleared: typeof d.cleared === 'string' && /^\d{4}-\d\d-\d\d$/.test(d.cleared) ? d.cleared : null };
    } catch (e) {
      return { keys: [], cleared: null };
    }
  },
  write(keys, cleared) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(cleared ? { v: 1, keys, cleared } : { v: 1, keys })); } catch (e) { this.memoryOnly = true; }
  },
  clear() {
    try { localStorage.removeItem(STORE_KEY); } catch (e) { this.memoryOnly = true; }
  },
};

// 古いファイルが残らないようにする: manifest は毎回サーバーに確かめ（no-cache）、段のファイルは manifest の rev を ?r= に付けて読む
let rev = '';
const fileCache = new Map();
function getJson(file) {
  if (!fileCache.has(file)) {
    const isManifest = file === 'manifest.json';
    const p = fetch(BASE + file + (isManifest || !rev ? '' : '?r=' + rev), isManifest ? { cache: 'no-cache' } : undefined).then((r) => {
      if (!r.ok) throw new Error(file + ': ' + r.status);
      return r.json();
    });
    p.catch(() => fileCache.delete(file));   // 失敗は覚えない（あとで再試行できる）
    fileCache.set(file, p);
  }
  return fileCache.get(file);
}

// 復号した（または平文の）段の中身が、決まった形か
function validContent(c, n) {
  return c && typeof c === 'object' && c.stage === n && typeof c.title === 'string' && typeof c.body === 'string'
    && Array.isArray(c.hooks) && c.assets && typeof c.assets === 'object'
    && (c.next === null || (c.next && isInt(c.next.stage)));
}

export async function mountCtf({ room, ctx }) {
  await loadCss();
  const manifest = await getJson('manifest.json');
  if (!manifest || manifest.v !== 1 || !Array.isArray(manifest.stages) || !Array.isArray(manifest.pending)
    || !manifest.stages.every((s) => isInt(s.n) && /^stage\d+\.(json|enc)$/.test(s.file) && (s.final === undefined || s.final === true))) throw new Error('manifest');
  if (Number.isInteger(manifest.rev) && manifest.rev > 0) rev = String(manifest.rev);
  const entryOf = (n) => manifest.stages.find((s) => s.n === n);
  const finalN = (manifest.stages.find((s) => s.final) || {}).n || null;   // 最後の段（扉の先）。段の数には数えない
  const totalStages = manifest.stages.filter((s) => !s.final).length + manifest.pending.length;
  // 古いファイルが残っているか: manifest が求める版に届いていない、または部屋側（room3d.js）が古い
  const stale = (Number.isInteger(manifest.min) && manifest.min > CTF_VERSION) || !(room.api >= ROOM_API) || typeof ctx.close !== 'function';
  const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

  const stage1 = await getJson(entryOf(1).file);
  if (!validContent(stage1, 1)) throw new Error('stage1');

  const contents = new Map([[1, stage1]]);   // 開いている段の中身
  let keys = [];                              // keys[i] は (i+2)段目のファイルの鍵（base64url）
  let notice = null;
  let cleared = null;                         // 最後の段を初めて開けた日（YYYY-MM-DD）
  const hintCount = new Map();               // 段ごとに、開いたヒントの数（ページを開いている間だけ）
  let workExtras = [];                        // attachToWork で足した、作品紹介の末尾
  const noticed = new Set();                  // パネルを開いた段（ページを開いている間だけ覚える。保存しない）

  // ---- 仕掛け（部屋に作用するもの） ----
  const ROOM_HOOKS = {
    enableObject(a) {
      if (isStr(a.id, 40) && isStr(a.thing, 40) && isStr(a.title, 40) && isInt(a.stage)) room.enableObject(a.id, { thing: a.thing, title: a.title, stage: a.stage });
    },
    attachToWork(a) {
      // id と note は任意。付けると、その物（作品につながった物）を、パネルを開くまで光らせて案内を出す
      // sub は、段の下の画面（今は 'scope' だけ）。付けると、ボタンはその画面（#/ctf/<段>/scope）を開く
      if (isStr(a.work, 60) && isStr(a.text, 300) && isStr(a.label, 60) && isInt(a.stage)) workExtras.push({ work: a.work, text: a.text, label: a.label, stage: a.stage, sub: a.sub === SCOPE ? SCOPE : null });
    },
    surfaceText(a) {
      if (isStr(a.id, 40) && strList(a.lines, 12, 120)) room.surfaceText(a.id, { lines: a.lines });
    },
    // 扉を開ける。live（いま解いた）なら、パネルを閉じたときに1回だけ動かす。開き直したとき（live でない）は、動かさず開いた状態にする
    openDoor(a, live) {
      if (isStr(a.id, 40) && typeof room.openDoor === 'function') room.openDoor(a.id, { play: !!live });
    },
  };
  function runRoomHooks(content, live) {
    content.hooks.forEach((h) => {
      const f = h && Object.prototype.hasOwnProperty.call(ROOM_HOOKS, h.name) ? ROOM_HOOKS[h.name] : null;
      if (f && h.args && typeof h.args === 'object') f(h.args, !!live);   // 知らない名前は無視する
    });
  }
  // いちばん新しく開いた段の入口（その段で押せる物にした物、または作品につなげた物）に、まだパネルを開いていなければ、光らせて名札を出し、一覧の横に案内を出す。
  // 案内の文は仕掛けの note（1段目は note なしなので下の文）。それより後ろの段が開いている（保存した進行から戻した）ときは、その段の入口だけを見る。
  // 入口が複数あるときは、書いてある順に、まだ開いていないものを1つだけ光らせる（sub 付きの入口は、その下の画面を開くまで）
  const FIRST_NOTE = 'ホワイトボードに書き置きがあります';
  const seenKey = (n, h) => (h.args.sub === SCOPE ? n + '/' + SCOPE : n);
  function updateGuide() {
    const n = Math.max(...contents.keys());
    const h = contents.get(n).hooks.find((x) => x && (x.name === 'enableObject' || x.name === 'attachToWork') && x.args && isStr(x.args.id, 40) && !noticed.has(seenKey(n, x)));
    const need = !!h;
    room.pin(need ? h.args.id : null);
    room.setNote(need ? (isStr(h.args.note, 60) ? h.args.note : FIRST_NOTE) : null);
  }
  function applyRoom() {
    room.reset();
    workExtras = [];
    [...contents.keys()].sort((x, y) => x - y).forEach((n) => runRoomHooks(contents.get(n)));
    updateGuide();
  }

  // ---- 開き直したら、順に復号して部屋を戻す。合わない段から後ろは捨てる ----
  async function restore() {
    const { keys: saved, cleared: savedDate } = store.read();
    cleared = savedDate;
    let ok = 0;
    for (let i = 0; i < saved.length; i++) {
      const n = i + 2, entry = entryOf(n);
      if (!entry) break;
      try {
        const keyBytes = b64uDecode(saved[i]);
        if (keyBytes.length !== 32) break;
        const c = await decryptStage(await getJson(entry.file), keyBytes, n);
        if (!validContent(c, n)) break;
        contents.set(n, c);
        ok++;
      } catch (e) {
        break;
      }
    }
    keys = saved.slice(0, ok);
    if (!finalN || !contents.has(finalN)) cleared = null;   // 最後の段が開いていなければ、日付は意味がない
    else if (!cleared) cleared = today();
    if (ok < saved.length || cleared !== savedDate) store.write(keys, cleared);
    if (ok < saved.length) notice = PARTIAL_NOTICE;
  }
  await restore();
  applyRoom();

  // ---- 答えを確かめる。n 段目の答えは、n+1 段目のファイルを開ける ----
  async function trySolve(n, answer) {
    const c = contents.get(n);
    const entry = c && c.next ? entryOf(c.next.stage) : null;
    if (!entry) return { status: 'pending' };
    const env = await getJson(entry.file);
    let keyBytes, next;
    try {
      keyBytes = await deriveKeyBytes(answer, b64uDecode(env.kdf.salt), env.kdf.iter);
      next = await decryptStage(env, keyBytes, entry.n);
    } catch (e) {
      return { status: 'wrong' };
    }
    if (!validContent(next, entry.n)) return { status: 'wrong' };
    if (!contents.has(entry.n)) {
      contents.set(entry.n, next);
      keys = keys.slice(0, entry.n - 2);
      keys.push(b64uEncode(keyBytes));
      if (entry.n === finalN && !cleared) cleared = today();
      store.write(keys, cleared);
      runRoomHooks(next, true);
    }
    notice = null;
    updateGuide();
    const ar = next.arrival;
    return { status: 'ok', stage: entry.n, arrival: ar && isStr(ar.text, 200) && isStr(ar.label, 40) ? { text: ar.text, label: ar.label, action: ar.action === 'room' ? 'room' : null } : null };
  }

  function doReset() {
    store.clear();
    keys = [];
    cleared = null;
    notice = null;
    hintCount.clear();
    noticed.clear();
    [...contents.keys()].filter((n) => n !== 1).forEach((n) => contents.delete(n));
    applyRoom();
  }

  // ---- 画面の部品 ----
  function resetControl() {
    const box = el('div', 'ctf-reset');
    const show = () => {
      const b = button('進行を消す', 'ctf-btn', () => {
        const yes = button('消す', 'ctf-btn ctf-danger', () => { doReset(); ctx.refresh(); });
        const no = button('やめる', 'ctf-btn', show);
        const q = el('p', null, '本当に消しますか');
        q.setAttribute('role', 'alert');
        box.replaceChildren(q, el('div', 'ctf-row'));
        box.lastChild.append(yes, no);
        no.focus();
      });
      box.replaceChildren(b);
    };
    show();
    return box;
  }

  const assetOf = (c, name) => {
    const a = c.assets[name];
    return a && typeof a.mime === 'string' && typeof a.data === 'string' && a.data.length <= 700000 ? a : null;
  };

  const certHeadings = [];   // クリア証の見出し（目次から飛ぶ先）
  const BLOCKS = {
    monoBlock(a) {
      const text = isStr(a.text, 4000) ? a.text : strList(a.lines, 60, 200) ? a.lines.join('\n') : null;
      if (text === null) return null;
      const pre = el('pre', 'ctf-mono', text);
      pre.tabIndex = 0;
      const copy = button('コピー', 'ctf-btn', async () => {
        try { await navigator.clipboard.writeText(text); copy.textContent = 'コピーしました'; } catch (e) { copy.textContent = 'コピーできませんでした'; }
        setTimeout(() => { copy.textContent = 'コピー'; }, 2000);
      });
      return section(isStr(a.label, 60) ? a.label : '', pre, copy);
    },
    // パネルを開くたびにコンソールへ一文を出し、「もう一度出す」ボタンも置く（開発者ツールを後から開いた人向け）
    consoleLog(a) {
      if (!isStr(a.text, 300)) return null;
      console.log(a.text);
      if (!isStr(a.label, 60)) return null;
      const again = button(a.label, 'ctf-btn', () => {
        console.log(a.text);
        again.textContent = '出しました';
        setTimeout(() => { again.textContent = a.label; }, 2000);
      });
      return section('', again);
    },
    // 開けない写真の代わりに出す枠（画像は出さない）
    brokenFrame(a) {
      if (!isStr(a.text, 120)) return null;
      const f = el('p', 'ctf-broken', a.text);
      f.setAttribute('role', 'img');
      f.setAttribute('aria-label', a.text);
      return section('', f);
    },
    image(a, c) {
      const asset = isStr(a.asset, 40) ? assetOf(c, a.asset) : null;
      if (!asset || !IMAGE_MIMES.includes(asset.mime)) return null;
      const img = el('img', 'ctf-image');
      const std = asset.data.replace(/-/g, '+').replace(/_/g, '/');
      img.src = 'data:' + asset.mime + ';base64,' + std + '='.repeat((4 - std.length % 4) % 4);
      img.alt = typeof a.alt === 'string' ? a.alt.slice(0, 200) : '';
      return section('', img);
    },
    download(a, c) {
      const asset = isStr(a.asset, 40) ? assetOf(c, a.asset) : null;
      if (!asset || !/^[a-z]+\/[a-z0-9.+-]+$/.test(asset.mime) || !/^[A-Za-z0-9._-]{1,64}$/.test(a.filename || '')) return null;
      const label = isStr(a.label, 60) ? a.label : '保存';
      return section('', button(label, 'ctf-btn', () => {
        const bytes = b64uDecode(asset.data);
        const link = document.createElement('a');
        link.download = a.filename;
        link.href = URL.createObjectURL(new Blob([bytes], { type: asset.mime }));
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 10000);
      }));
    },
    // 星の図。rows は 1行8文字の '0'/'1'。1 は塗りつぶした大きい星、0 は小さい白抜きの丸（色だけに頼らない）。SVG なので拡大しても崩れない
    starView(a) {
      if (!Array.isArray(a.rows) || a.rows.length < 1 || a.rows.length > 40 || !a.rows.every((r) => /^[01]{8}$/.test(r))) return null;
      const rows = a.rows, W = 8, U = 24, LX = 34, TY = 26, NS = 'http://www.w3.org/2000/svg';
      const width = LX + W * U + 6, height = TY + rows.length * U + 6;
      const svg = document.createElementNS(NS, 'svg');
      svg.setAttribute('viewBox', '0 0 ' + width + ' ' + height);
      svg.setAttribute('class', 'ctf-stars');
      svg.setAttribute('role', 'img');
      svg.setAttribute('aria-label', '星の図。' + rows.length + '行、1行8列。同じ内容を、下の「文字で見る」で文字として読めます');
      const add = (tag, attrs, text) => { const e = document.createElementNS(NS, tag); Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, v)); if (text !== undefined) e.textContent = text; svg.appendChild(e); };
      add('rect', { width, height, fill: '#050805' });
      [128, 64, 32, 16, 8, 4, 2, 1].forEach((w, x) => add('text', { x: LX + x * U + U / 2, y: 17, 'text-anchor': 'middle', 'class': 'ctf-star-label' }, String(w)));
      const star = (cx, cy) => Array.from({ length: 10 }, (_, k) => {
        const ang = -Math.PI / 2 + k * Math.PI / 5, r = k % 2 ? 4.2 : 10;
        return (cx + r * Math.cos(ang)).toFixed(2) + ',' + (cy + r * Math.sin(ang)).toFixed(2);
      }).join(' ');
      rows.forEach((row, y) => {
        const cy = TY + y * U + U / 2;
        if (y % 2) add('rect', { x: LX, y: TY + y * U, width: W * U, height: U, fill: '#0b130d' });
        add('text', { x: LX - 6, y: cy + 3.5, 'text-anchor': 'end', 'class': 'ctf-star-label' }, String(y + 1).padStart(2, '0'));
        [...row].forEach((ch, x) => {
          const cx = LX + x * U + U / 2;
          if (ch === '1') add('polygon', { points: star(cx, cy), fill: '#e8efd0' });
          else add('circle', { cx, cy, r: 2.8, fill: 'none', stroke: '#e8efd0', 'stroke-width': 1.2 });
        });
      });
      const text = rows.map((r, i) => String(i + 1).padStart(2, '0') + ': ' + r.replace(/1/g, '★').replace(/0/g, '・')).join('\n');
      const pre = el('pre', 'ctf-mono', text);
      pre.tabIndex = 0;
      pre.id = 'ctf-star-text';
      pre.setAttribute('aria-label', '星の図を文字にしたもの。★は1、・は0');
      pre.hidden = true;
      const copy = button('コピー', 'ctf-btn', async () => {
        try { await navigator.clipboard.writeText(text); copy.textContent = 'コピーしました'; } catch (e) { copy.textContent = 'コピーできませんでした'; }
        setTimeout(() => { copy.textContent = 'コピー'; }, 2000);
      });
      copy.hidden = true;
      const toggle = button('文字で見る', 'ctf-btn', () => {
        pre.hidden = !pre.hidden;
        copy.hidden = pre.hidden;
        toggle.textContent = pre.hidden ? '文字で見る' : '文字を閉じる';
        toggle.setAttribute('aria-expanded', String(!pre.hidden));
      });
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', 'ctf-star-text');
      const legend = el('p', 'ctf-legend', '★＝1　・＝0　1行が1バイト、上の行から順に読む');
      const row = el('div', 'ctf-row');
      row.append(toggle, copy);
      return section('', row, legend, pre, svg);   // 「文字で見る」は図の上（開いたとき、スクロールなしで見える位置）
    },
    // 解説。見出しと段落のデータだけを受け取り、textContent で出す。先頭に目次を付ける（クリア証があれば、それも目次に入れる）
    guideDoc(a, c) {
      if (!Array.isArray(a.sections) || a.sections.length < 1 || a.sections.length > 14 || !a.sections.every((x) => x && isStr(x.h, 80)
        && (x.p === undefined || strList(x.p, 8, 1500)) && (x.ul === undefined || strList(x.ul, 10, 800)))) return null;
      const box = el('div', 'ctf-guide');
      const heads = [];
      const body = el('div');
      a.sections.forEach((x) => {
        const sec = el('section', 'panel-section');
        const h = el('h3', null, x.h);
        h.tabIndex = -1;
        sec.appendChild(h);
        (x.p || []).forEach((t) => sec.appendChild(el('p', null, t)));
        if (x.ul) { const ul = el('ul', 'panel-list'); x.ul.forEach((t) => ul.appendChild(el('li', null, t))); sec.appendChild(ul); }
        body.appendChild(sec);
        heads.push(h);
      });
      certHeadings.length = 0;
      const toc = el('nav', 'panel-section ctf-toc');
      toc.setAttribute('aria-label', '目次');
      toc.appendChild(el('h3', null, '目次'));
      const ol = el('ul', 'panel-list ctf-toc-list');
      const go = (h) => { h.scrollIntoView({ block: 'start', behavior: scrollMode() }); h.focus({ preventScroll: true }); };
      const addToc = (label, getHead) => { const li = el('li'); li.appendChild(button(label, 'ctf-link', () => go(getHead()))); ol.appendChild(li); };
      heads.forEach((h, i) => addToc(a.sections[i].h, () => h));
      if (c.hooks.some((x) => x && x.name === 'certificate')) addToc('クリア証', () => certHeadings[0]);
      toc.appendChild(ol);
      box.append(toc, body);
      return box;
    },
    // クリア証。ニックネームを入れると、証（Canvas）と確認コードが変わる。名前は保存も送信もしない
    certificate(a) {
      let keyBytes = null;
      try { keyBytes = isStr(a.key, 100) ? b64uDecode(a.key) : null; } catch (e) { keyBytes = null; }
      if (!keyBytes || keyBytes.length !== 32) return null;
      const date = cleared || today();
      const sec = el('section', 'panel-section ctf-cert-sec');
      const h = el('h3', null, 'クリア証');
      h.tabIndex = -1;
      certHeadings.push(h);
      const id = 'ctf-cert-name';
      const label = el('label', null, 'ニックネーム（20文字まで。空なら「' + DEFAULT_NAME + '」。保存も送信もしません）');
      label.htmlFor = id;
      const input = el('input');
      input.id = id; input.type = 'text'; input.name = 'ctf-cert-nick'; input.maxLength = NAME_MAX;
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('autocorrect', 'off');
      input.spellcheck = false;
      const form = el('div', 'ctf-form');
      form.append(label, input);
      const canvas = el('canvas', 'ctf-cert');
      canvas.width = CERT_W; canvas.height = CERT_H;
      canvas.setAttribute('role', 'img');
      const codeLine = el('p', 'ctf-cert-code');
      const note = el('p', 'muted', '確認コードは、最後まで開けた人が作ったことを示します');
      let seq = 0;
      const draw = async () => {
        const my = ++seq;
        const name = normalizeName(input.value);
        const code = await certCode(keyBytes, date, name);
        if (my !== seq) return;   // 入力が進んだら、古い描画は捨てる
        drawCertificate(canvas, { name, date, code });
        canvas.setAttribute('aria-label', 'クリア証。全5段クリア。名前 ' + name + '、日付 ' + date + '、確認コード ' + code);
        codeLine.textContent = '確認コード: ' + code;
      };
      input.addEventListener('input', draw);
      const save = button('画像で保存', 'ctf-btn ctf-go', () => {
        canvas.toBlob((blob) => {
          if (!blob) return;
          const link = document.createElement('a');
          link.download = 'ymgt-ctf-cert.png';
          link.href = URL.createObjectURL(blob);
          document.body.appendChild(link);
          link.click();
          link.remove();
          setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        }, 'image/png');
      });
      const row = el('div', 'ctf-row');
      row.appendChild(save);
      sec.append(h, form, canvas, codeLine, note, row);
      draw();
      return sec;
    },
    // 前の段のパネルへのボタン
    stageLink(a) {
      if (!isInt(a.stage) || !contents.has(a.stage) || !isStr(a.label, 60)) return null;
      const sub = a.sub === SCOPE && scopeArgs(contents.get(a.stage)) ? '/' + SCOPE : '';   // sub があれば、その段の下の画面（星の図）へ
      return section('', button(a.label, 'ctf-btn', (e) => ctx.open('#/ctf/' + a.stage + sub, e.currentTarget)));
    },
  };

  // ヒントを1つずつ開く部分と、答え欄
  function answerArea(n, c, args) {
    const box = el('div', 'ctf-answer');
    let hintNodes = [], focusInput = null;
    const hints = strList(args.hints, 6, 400) ? args.hints : [];
    if (hints.length) {
      const list = el('ol', 'panel-list ctf-hints');
      const more = button('', 'ctf-btn', () => {
        hintCount.set(n, (hintCount.get(n) || 0) + 1);
        drawHints();
        const k = hintCount.get(n);
        if (k >= hints.length && focusInput) focusInput(); else more.focus();   // 最後のヒントを開いたら、消えるボタンの代わりに入力欄へ
        reveal(list.lastElementChild);
      });
      const sec = section('ヒント', list);
      list.setAttribute('aria-live', 'polite');   // 開いたヒントを読み上げる
      const drawHints = () => {
        const k = hintCount.get(n) || 0;
        sec.hidden = k === 0;   // 1つも開いていないうちは見出しも出さない
        list.replaceChildren(...hints.slice(0, k).map((t) => el('li', null, t)));
        more.textContent = 'ヒントを見る（' + (k + 1) + '/' + hints.length + '）';
        more.hidden = k >= hints.length;
      };
      drawHints();
      hintNodes = [sec, more];   // 入力欄より下に置く（ヒントが増えても入力欄の位置が動かない）
    }
    if (c.next) {
      const form = el('form', 'ctf-form');
      form.setAttribute('autocomplete', 'off');
      const id = 'ctf-answer-' + n;
      const label = el('label', null, '合言葉');
      label.htmlFor = id;
      const input = el('input');
      input.id = id; input.type = 'text'; input.name = 'ctf-answer-' + n; input.maxLength = 200;
      input.setAttribute('autocomplete', 'off');
      input.setAttribute('autocapitalize', 'off');
      input.setAttribute('autocorrect', 'off');
      input.spellcheck = false;
      const go = el('button', 'ctf-btn ctf-go', '開ける');
      go.type = 'submit';
      const msg = el('p', 'ctf-msg');
      msg.setAttribute('role', 'status');
      const arrive = el('div', 'ctf-row');
      const result = el('div', 'ctf-result');   // 結果の表示と次へのボタン。答えのあと必ず画面内に入れる
      result.append(msg, arrive);
      focusInput = () => { input.focus(); reveal(form); };
      form.append(label, input, go);
      let busy = false;
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        if (busy) return;
        const answer = normalizeAnswer(input.value);
        if (!ANSWER_FORMAT.test(answer)) { msg.textContent = '合言葉は YMGT{…} の形です'; reveal(result); return; }   // 形違いは計算しない
        busy = true; go.disabled = true; msg.textContent = '確かめています';
        let r;
        try { r = await trySolve(n, answer); } catch (err) { r = { status: 'error' }; }
        busy = false; go.disabled = false;
        if (r.status === 'ok' && r.arrival) {
          // 次の段の入口を知らせ、ボタンで次の段のパネルへ進む
          msg.textContent = r.arrival.text;
          // action が room のボタンは、パネルを閉じて部屋に戻る（扉が動くのは、閉じたとき）
          const to = button(r.arrival.label, 'ctf-btn ctf-go', () => (r.arrival.action === 'room' && typeof ctx.close === 'function' ? ctx.close() : ctx.replace('#/ctf/' + r.stage)));
          if (arrive.firstChild) arrive.replaceChildren();
          arrive.appendChild(to);
          to.focus({ preventScroll: true });
          reveal(result);
        } else if (r.status === 'ok') ctx.replace('#/ctf/' + r.stage);
        else if (r.status === 'wrong') msg.textContent = '違うようです';
        else if (r.status === 'pending') msg.textContent = 'この先はまだ準備中です';
        else msg.textContent = '確かめられませんでした。通信を確認してもう一度試してください';
        if (r.status !== 'ok') reveal(result);
      });
      box.append(form, result);
      if (contents.has(n + 1)) {
        const done = el('p', 'ctf-done', 'この段は解けています。');
        const a = el('a', null, n + 1 === finalN ? '扉の先へ' : (n + 1) + '段目へ');
        a.href = '#/ctf/' + (n + 1);
        done.appendChild(a);
        box.appendChild(done);
      }
    }
    box.append(...hintNodes);
    return box;
  }

  function noticeEl() {
    const texts = [stale ? STALE_NOTICE : null, notice].filter(Boolean);
    if (!texts.length) return null;
    const box = el('div', 'ctf-notices');
    texts.forEach((t) => { const p = el('p', 'ctf-notice', t); p.setAttribute('role', 'status'); box.appendChild(p); });
    return box;
  }

  function renderStage(n) {
    const c = contents.get(n);
    if (!noticed.has(n)) { noticed.add(n); updateGuide(); }
    const root = el('div', 'ctf-stage');
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', 'panel-title', c.title));
    if (n !== finalN) head.appendChild(el('span', 'badge badge-wip', n + '段目'));
    root.appendChild(head);
    if (n === finalN) root.classList.add('ctf-doc');
    c.body.split('\n').filter(Boolean).forEach((t) => root.appendChild(el('p', 'panel-lead', t)));
    const nt = noticeEl();
    if (nt) root.appendChild(nt);
    c.hooks.forEach((h) => {
      const f = h && Object.prototype.hasOwnProperty.call(BLOCKS, h.name) ? BLOCKS[h.name] : null;
      const node = f && h.args && typeof h.args === 'object' ? f(h.args, c) : null;
      if (node) root.appendChild(node);
    });
    const sp = c.hooks.find((h) => h && h.name === 'stagePanel');
    if (sp) root.appendChild(answerArea(n, c, sp.args && typeof sp.args === 'object' ? sp.args : {}));
    const nav = el('p', 'ctf-nav');
    const back = el('a', null, 'CTFの進み具合');
    back.href = '#/ctf';
    nav.appendChild(back);
    root.append(nav, resetControl());
    return root;
  }

  // 段の下の画面（望遠鏡の星の図）。内容は、その段の scopeView から取る
  const scopeArgs = (c) => {
    const h = c && c.hooks.find((x) => x && x.name === 'scopeView');
    const a = h && h.args && typeof h.args === 'object' ? h.args : null;
    return a && isStr(a.title, 40) && isStr(a.body, 200) && BLOCKS.starView(a) ? a : null;
  };
  function renderScope(n) {
    const a = scopeArgs(contents.get(n));
    noticed.add(n + '/' + SCOPE);
    updateGuide();
    const root = el('div', 'ctf-stage');
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', 'panel-title', a.title));
    head.appendChild(el('span', 'badge badge-wip', n + '段目'));
    root.appendChild(head);
    root.appendChild(el('p', 'panel-lead', a.body));
    root.appendChild(BLOCKS.starView(a));
    const nav = el('p', 'ctf-nav');
    const back = el('a', null, n + '段目へ戻る');
    back.href = '#/ctf/' + n;
    nav.appendChild(back);
    root.appendChild(nav);
    return root;
  }

  function renderProgress() {
    const root = el('div', 'ctf-stage');
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', 'panel-title', 'CTF'));
    root.appendChild(head);
    root.appendChild(el('p', 'panel-lead', [...contents.keys()].filter((n) => n !== finalN).length + ' / ' + totalStages + ' 段に進んでいます。'));
    const nt = noticeEl();
    if (nt) root.appendChild(nt);
    const ul = el('ul', 'panel-list');
    manifest.stages.forEach((s) => {
      const li = el('li');
      if (contents.has(s.n)) {
        const a = el('a', null, s.final ? contents.get(s.n).title : s.n + '段目：' + contents.get(s.n).title);
        a.href = '#/ctf/' + s.n;
        li.appendChild(a);
      } else {
        li.textContent = (s.final ? '扉の先' : s.n + '段目') + '：まだ開いていません';
      }
      ul.appendChild(li);
    });
    manifest.pending.forEach((n) => ul.appendChild(el('li', 'muted', n + '段目：準備中')));
    root.appendChild(section('進み具合', ul));
    if (store.memoryOnly) root.appendChild(el('p', 'muted', 'この環境では進行を保存できません。ページを開き直すと最初からになります。'));
    root.appendChild(resetControl());
    return root;
  }

  return {
    isUnlocked: (n) => contents.has(n),
    // 部屋の画面に戻ったとき（パネルを閉じたとき。Esc も同じ）。いま解いて待っている扉の動きがあれば、1回だけ動かす
    onRoom() { if (typeof room.playDoor === 'function') room.playDoor(); },
    hasSub: (n, sub) => sub === SCOPE && contents.has(n) && !!scopeArgs(contents.get(n)),
    render: (n, sub) => (n && sub === SCOPE ? renderScope(n) : n ? renderStage(n) : renderProgress()),
    // 作品紹介の末尾に足す一文と、段へのボタン（なければ null）
    workExtras(work) {
      const items = workExtras.filter((x) => x.work === work.id);
      if (!items.length) return null;
      const box = el('div');
      items.forEach((x) => {
        const sec = section('', el('p', null, x.text));
        sec.appendChild(button(x.label, 'ctf-btn', (e) => ctx.open('#/ctf/' + x.stage + (x.sub ? '/' + x.sub : ''), e.currentTarget)));
        box.appendChild(sec);
      });
      return box;
    },
  };
}
