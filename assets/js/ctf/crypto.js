// CTF の暗号まわり。ブラウザでも Node.js でも、このファイルをそのまま使う（globalThis.crypto.subtle だけに頼る）。
//   答えの整形: NFKC → 前後の空白を削除（大文字小文字は区別する）
//   鍵: PBKDF2-HMAC-SHA-256（60万回、ソルト16バイト）で256ビット
//   暗号: AES-256-GCM（IV 12バイト、AAD は ymgt-ctf/v1/stage<番号>）
//   .enc の形式: { v, stage, kdf:{alg,iter,salt}, enc:{alg,iv}, aad, ct }（バイト列は base64url）
const subtle = globalThis.crypto.subtle;
const te = new TextEncoder();
const td = new TextDecoder();

export const ITER = 600000;
export const SALT_LEN = 16;
export const IV_LEN = 12;
export const KDF_ALG = 'PBKDF2-HMAC-SHA256';
export const ENC_ALG = 'AES-256-GCM';
export const ANSWER_FORMAT = /^YMGT\{.+\}$/;

export const aadOf = (stage) => 'ymgt-ctf/v1/stage' + stage;
export const normalizeAnswer = (s) => String(s).normalize('NFKC').trim();

export function b64uEncode(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function b64uDecode(str) {
  if (typeof str !== 'string' || !/^[A-Za-z0-9_-]*$/.test(str)) throw new Error('base64url ではありません');
  const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

// 答え → 256ビットの鍵（バイト列）。答えはここで整形する
export async function deriveKeyBytes(answer, salt, iter = ITER) {
  const base = await subtle.importKey('raw', te.encode(normalizeAnswer(answer)), 'PBKDF2', false, ['deriveBits']);
  const bits = await subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, base, 256);
  return new Uint8Array(bits);
}

const aesKey = (keyBytes, usage) => subtle.importKey('raw', keyBytes, 'AES-GCM', false, [usage]);

// 形式の検査。合わなければ例外（読み込むファイルは信用しない）
export function checkEnvelope(env, stage) {
  const ok = env && typeof env === 'object' && env.v === 1 && env.stage === stage
    && env.aad === aadOf(stage)
    && env.kdf && env.kdf.alg === KDF_ALG && env.kdf.iter === ITER && typeof env.kdf.salt === 'string'
    && env.enc && env.enc.alg === ENC_ALG && typeof env.enc.iv === 'string'
    && typeof env.ct === 'string';
  if (!ok) throw new Error('形式');
  if (b64uDecode(env.kdf.salt).length !== SALT_LEN || b64uDecode(env.enc.iv).length !== IV_LEN) throw new Error('形式');
}

export async function encryptStage(content, keyBytes, stage, salt, iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_LEN))) {
  const aad = aadOf(stage);
  const ct = await subtle.encrypt({ name: 'AES-GCM', iv, additionalData: te.encode(aad) }, await aesKey(keyBytes, 'encrypt'), te.encode(JSON.stringify(content)));
  return {
    v: 1, stage,
    kdf: { alg: KDF_ALG, iter: ITER, salt: b64uEncode(salt) },
    enc: { alg: ENC_ALG, iv: b64uEncode(iv) },
    aad, ct: b64uEncode(new Uint8Array(ct)),
  };
}

// 復号して中身（オブジェクト）を返す。鍵が違う・改ざんされている・形式が違うときは例外
export async function decryptStage(env, keyBytes, stage) {
  checkEnvelope(env, stage);
  const plain = await subtle.decrypt(
    { name: 'AES-GCM', iv: b64uDecode(env.enc.iv), additionalData: te.encode(env.aad) },
    await aesKey(keyBytes, 'decrypt'), b64uDecode(env.ct));
  const content = JSON.parse(td.decode(plain));
  if (!content || typeof content !== 'object' || content.stage !== stage) throw new Error('形式');
  return content;
}
