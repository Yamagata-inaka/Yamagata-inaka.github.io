// CTF の進行・復号・仕掛け。3D版のときだけ app.js が読み込む（2D版では何も読まない）。
// 解いた段の「鍵」だけを localStorage（ymgt-ctf/v1）に保存する。答えそのものは保存しない。
// 復号した中身はプログラムとして実行しない。決まった名前の仕掛けと、決まった形の引数だけを受け付け、知らない名前は無視する。
import { ANSWER_FORMAT, b64uDecode, b64uEncode, decryptStage, deriveKeyBytes, normalizeAnswer } from './crypto.js';

const STORE_KEY = 'ymgt-ctf/v1';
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
  read() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      if (!raw) return [];
      const d = JSON.parse(raw);
      return d && d.v === 1 && Array.isArray(d.keys) && d.keys.every((k) => typeof k === 'string') ? d.keys : [];
    } catch (e) {
      return [];
    }
  },
  write(keys) {
    try { localStorage.setItem(STORE_KEY, JSON.stringify({ v: 1, keys })); } catch (e) { this.memoryOnly = true; }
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
    || !manifest.stages.every((s) => isInt(s.n) && /^stage\d+\.(json|enc)$/.test(s.file))) throw new Error('manifest');
  if (Number.isInteger(manifest.rev) && manifest.rev > 0) rev = String(manifest.rev);
  const entryOf = (n) => manifest.stages.find((s) => s.n === n);
  const totalStages = manifest.stages.length + manifest.pending.length;

  const stage1 = await getJson(entryOf(1).file);
  if (!validContent(stage1, 1)) throw new Error('stage1');

  const contents = new Map([[1, stage1]]);   // 開いている段の中身
  let keys = [];                              // keys[i] は (i+2)段目のファイルの鍵（base64url）
  let notice = null;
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
  };
  function runRoomHooks(content) {
    content.hooks.forEach((h) => {
      const f = h && Object.prototype.hasOwnProperty.call(ROOM_HOOKS, h.name) ? ROOM_HOOKS[h.name] : null;
      if (f && h.args && typeof h.args === 'object') f(h.args);   // 知らない名前は無視する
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
    const saved = store.read();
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
    if (ok < saved.length) { store.write(keys); notice = PARTIAL_NOTICE; }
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
      store.write(keys);
      runRoomHooks(next);
    }
    notice = null;
    updateGuide();
    const ar = next.arrival;
    return { status: 'ok', stage: entry.n, arrival: ar && isStr(ar.text, 200) && isStr(ar.label, 40) ? ar : null };
  }

  function doReset() {
    store.clear();
    keys = [];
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
        if (!pre.hidden) reveal(pre);
      });
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', 'ctf-star-text');
      const legend = el('p', 'ctf-legend', '★＝1　・＝0　1行が1バイト、上の行から順に読む');
      const row = el('div', 'ctf-row');
      row.append(toggle, copy);
      return section('', svg, legend, row, pre);
    },
    // 前の段のパネルへのボタン
    stageLink(a) {
      if (!isInt(a.stage) || !contents.has(a.stage) || !isStr(a.label, 60)) return null;
      return section('', button(a.label, 'ctf-btn', (e) => ctx.open('#/ctf/' + a.stage, e.currentTarget)));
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
          const to = button(r.arrival.label, 'ctf-btn ctf-go', () => ctx.replace('#/ctf/' + r.stage));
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
        const a = el('a', null, (n + 1) + '段目へ');
        a.href = '#/ctf/' + (n + 1);
        done.appendChild(a);
        box.appendChild(done);
      }
    }
    box.append(...hintNodes);
    return box;
  }

  function noticeEl() {
    if (!notice) return null;
    const p = el('p', 'ctf-notice', notice);
    p.setAttribute('role', 'status');
    return p;
  }

  function renderStage(n) {
    const c = contents.get(n);
    if (!noticed.has(n)) { noticed.add(n); updateGuide(); }
    const root = el('div', 'ctf-stage');
    const head = el('div', 'panel-head');
    head.appendChild(el('h2', 'panel-title', c.title));
    head.appendChild(el('span', 'badge badge-wip', n + '段目'));
    root.appendChild(head);
    c.body.split('\n').forEach((t) => root.appendChild(el('p', 'panel-lead', t)));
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
    root.appendChild(el('p', 'panel-lead', contents.size + ' / ' + totalStages + ' 段に進んでいます。'));
    const nt = noticeEl();
    if (nt) root.appendChild(nt);
    const ul = el('ul', 'panel-list');
    manifest.stages.forEach((s) => {
      const li = el('li');
      if (contents.has(s.n)) {
        const a = el('a', null, s.n + '段目：' + contents.get(s.n).title);
        a.href = '#/ctf/' + s.n;
        li.appendChild(a);
      } else {
        li.textContent = s.n + '段目：まだ開いていません';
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
