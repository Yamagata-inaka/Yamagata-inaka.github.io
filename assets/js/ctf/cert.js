// クリア証の確認コードと、証の絵。ブラウザでも Node.js でも、コードを作る部分はこのファイルをそのまま使う。
//   確認コード: HMAC-SHA-256（鍵は32バイトの秘密の値）で、次の3つを改行でつないだ文字列に署名する。
//     "ymgt-ctf/v1/cert" / 日付（YYYY-MM-DD） / 名前（NFKC → 制御文字を除く → 前後の空白を取る。空なら「名無しの訪問者」）
//   先頭10バイト（80ビット）を Crockford Base32 にして、v1-XXXX-XXXX-XXXX-XXXX の形にする。
const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();

export const CERT_TAG = 'ymgt-ctf/v1/cert';
export const DEFAULT_NAME = '名無しの訪問者';
export const NAME_MAX = 20;
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

// 名前を整える（文字数の上限は NAME_MAX 文字）
export function normalizeName(name) {
  const n = Array.from(String(name).normalize('NFKC').replace(/\p{Cc}/gu, '').trim()).slice(0, NAME_MAX).join('').trim();
  return n || DEFAULT_NAME;
}

function base32(bytes) {
  let bits = 0, acc = 0, out = '';
  for (const b of bytes) {
    acc = (acc << 8) | b; bits += 8;
    while (bits >= 5) { out += CROCKFORD[(acc >> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits) out += CROCKFORD[(acc << (5 - bits)) & 31];
  return out;
}

export async function certCode(keyBytes, date, name) {
  const key = await subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const msg = [CERT_TAG, date, normalizeName(name)].join('\n');
  const mac = new Uint8Array(await subtle.sign('HMAC', key, te.encode(msg)));
  const s = base32(mac.subarray(0, 10));   // 16文字
  return 'v1-' + [0, 4, 8, 12].map((i) => s.slice(i, i + 4)).join('-');
}

// ---- 証の絵（1200×630）。部屋と同じ暗い背景に、緑の端末風 ----
export const CERT_W = 1200, CERT_H = 630;
const MONO = '"Noto Sans Mono CJK JP", "Noto Sans JP", "Hiragino Sans", "Yu Gothic", ui-monospace, Menlo, Consolas, monospace';

export function drawCertificate(canvas, { name, date, code }) {
  canvas.width = CERT_W; canvas.height = CERT_H;
  const c = canvas.getContext('2d');
  const G = '#5dff9a', DIM = '#7fae93', FG = '#d7f2e0';
  c.fillStyle = '#050805'; c.fillRect(0, 0, CERT_W, CERT_H);
  c.strokeStyle = '#1f3d2b'; c.lineWidth = 2; c.strokeRect(24, 24, CERT_W - 48, CERT_H - 48);
  // 端末の帯
  c.fillStyle = '#0d1a12'; c.fillRect(25, 25, CERT_W - 50, 52);
  ['#e0584a', '#f0c987', G].forEach((col, i) => { c.fillStyle = col; c.beginPath(); c.arc(56 + i * 28, 51, 8, 0, Math.PI * 2); c.fill(); });
  c.textBaseline = 'alphabetic';
  c.fillStyle = DIM; c.font = '22px ' + MONO; c.fillText('ymgt-ctf — certificate', 150, 59);
  c.fillStyle = G; c.font = '30px ' + MONO; c.fillText('$ ymgt-ctf certificate', 72, 140);
  c.fillStyle = G; c.font = '700 76px ' + MONO; c.fillText('全5段クリア', 72, 245);
  const row = (label, value, y, size) => {
    c.fillStyle = DIM; c.font = '28px ' + MONO; c.fillText(label, 72, y);
    c.fillStyle = FG; c.font = size + 'px ' + MONO;
    let s = size;
    while (c.measureText(value).width > CERT_W - 72 - 230 - 60 && s > 18) { s -= 2; c.font = s + 'px ' + MONO; }
    c.fillText(value, 230, y);
  };
  row('名前', name, 335, 40);
  row('日付', date, 400, 40);
  row('コード', code, 465, 40);
  c.fillStyle = G; c.font = '30px ' + MONO; c.fillText('$ _', 72, 538);
  c.fillStyle = DIM; c.font = '22px ' + MONO; c.fillText('確認コードは、最後まで開けた人が作ったことを示します', 72, 586);
}
