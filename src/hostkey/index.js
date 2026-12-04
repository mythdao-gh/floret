// hostkey — the authenticated host-key manager. Mnemonics + loaded modules
// are stored encrypted under a user password (encrypt-then-MAC), so a page
// on the same origin cannot silently read or tamper. The store is a
// self-contained encrypted blob (like a pre-signed transaction) — it works
// OFFLINE, decryptable and verifiable with no server.
// Scheme: Argon2id-ish KDF (here scrypt via noble) → XChaCha20-Poly1305.
import { scrypt } from "@noble/hashes/scrypt";
import { xchacha20poly1305 } from "@noble/ciphers/chacha";
import { randomBytes } from "@noble/hashes/utils";

const SALT_LEN = 16, NONCE_LEN = 24;
const SCRYPT = { N: 2 ** 15, r: 8, p: 1, dkLen: 32 };

/** Encrypt a store object under a password. Returns a self-contained blob. */
export function sealStore(storeObj, password) {
  const salt = randomBytes(SALT_LEN);
  const key = scrypt(passwordToBytes(password), salt, SCRYPT);
  const nonce = randomBytes(NONCE_LEN);
  const plaintext = new TextEncoder().encode(JSON.stringify(storeObj));
  const ciphertext = xchacha20poly1305(key, nonce).encrypt(plaintext);
  return concat(new Uint8Array([1]), salt, nonce, ciphertext);  // v1 || salt || nonce || ct
}

/** Decrypt + verify a blob. Throws on a wrong password or any tamper. */
export function openStore(blob, password) {
  if (blob[0] !== 1) throw new Error("unsupported store version");
  const salt = blob.slice(1, 1 + SALT_LEN);
  const nonce = blob.slice(1 + SALT_LEN, 1 + SALT_LEN + NONCE_LEN);
  const ciphertext = blob.slice(1 + SALT_LEN + NONCE_LEN);
  const key = scrypt(passwordToBytes(password), salt, SCRYPT);
  const plaintext = xchacha20poly1305(key, nonce).decrypt(ciphertext);  // throws on bad MAC
  return JSON.parse(new TextDecoder().decode(plaintext));
}

/** Export the blob (user takes their data out) — base64 for portability. */
export function exportStore(blob) { return btoa(String.fromCharCode(...blob)); }
export function importStore(b64) { return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); }

function passwordToBytes(p) { return new TextEncoder().encode(p.normalize("NFKC")); }
function concat(...arrays) {
  const out = new Uint8Array(arrays.reduce((n, a) => n + a.length, 0));
  let o = 0; for (const a of arrays) { out.set(a, o); o += a.length; } return out;
}
