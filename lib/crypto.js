'use strict';
// Orrery crypto: scrypt key derivation, AES-256-GCM authenticated encryption,
// Brotli compression before encryption, envelope keys (password -> KEK wraps a random DEK).
const crypto = require('crypto');
const zlib = require('zlib');

const VERSION = 1;
const KDF_DEFAULT = { N: 1 << 17, r: 8, p: 1 }; // ~128 MiB memory-hard
const MAXMEM = 512 * 1024 * 1024;

function deriveKey(password, salt, kdf = KDF_DEFAULT) {
  return new Promise((resolve, reject) => {
    crypto.scrypt(String(password).normalize('NFKC'), salt, 32,
      { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: MAXMEM },
      (err, key) => (err ? reject(err) : resolve(key)));
  });
}

// Layout: [1 byte version][12 byte IV][16 byte tag][ciphertext]
function seal(key, plain, aad) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  if (aad) c.setAAD(Buffer.from(aad, 'utf8'));
  const ct = Buffer.concat([c.update(plain), c.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, c.getAuthTag(), ct]);
}

function open(key, buf, aad) {
  if (!Buffer.isBuffer(buf) || buf.length < 29 || buf[0] !== VERSION) throw new Error('Bad ciphertext');
  const iv = buf.subarray(1, 13), tag = buf.subarray(13, 29), ct = buf.subarray(29);
  const d = crypto.createDecipheriv('aes-256-gcm', key, iv);
  if (aad) d.setAAD(Buffer.from(aad, 'utf8'));
  d.setAuthTag(tag);
  return Buffer.concat([d.update(ct), d.final()]);
}

const brotliOpts = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } };
// The index is rewritten on every save; quality 5 is ~2x faster for ~3% more bytes.
const brotliFast = { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5 } };
function sealJSON(key, obj, aad) {
  return seal(key, zlib.brotliCompressSync(Buffer.from(JSON.stringify(obj), 'utf8'), brotliFast), aad);
}
function openJSON(key, buf, aad) {
  return JSON.parse(zlib.brotliDecompressSync(open(key, buf, aad)).toString('utf8'));
}
function sealText(key, text, aad) {
  return seal(key, zlib.brotliCompressSync(Buffer.from(text, 'utf8'), brotliOpts), aad);
}
function openText(key, buf, aad) {
  return zlib.brotliDecompressSync(open(key, buf, aad)).toString('utf8');
}

function randomId(bytes = 12) { return crypto.randomBytes(bytes).toString('base64url'); }
function wipe(buf) { if (Buffer.isBuffer(buf)) buf.fill(0); }
function safeEqual(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

module.exports = { KDF_DEFAULT, deriveKey, seal, open, sealJSON, openJSON, sealText, openText, randomId, wipe, safeEqual };
