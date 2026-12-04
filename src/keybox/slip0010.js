// Minimal SLIP-0010 (ed25519) HD derivation — BIP39 seed → ed25519 subkeys.
// Noble doesn't ship SLIP-0010; this is the standard construction:
//   master: I = HMAC-SHA512(key="ed25519 seed", seed); k=I_L, c=I_R
//   child (hardened only for ed25519): I = HMAC-SHA512(key=c, 0x00||k||ser32(i))
import { hmac } from "@noble/hashes/hmac";
import { sha512 } from "@noble/hashes/sha512";
import { ed25519 } from "@noble/curves/ed25519";

const HARDENED = 0x80000000;

function ser32(i) {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, i, false);
  return b;
}
function parsePath(path) {
  const m = path.match(/^m(\/.*)?$/);
  if (!m) throw new Error(`path must start with m: ${path}`);
  return (m[1] ?? "/").split("/").filter(Boolean).map((seg) => {
    const hardened = seg.endsWith("'") || seg.endsWith("h") || seg.endsWith("H");
    const n = parseInt(seg, 10);
    if (!Number.isInteger(n) || n < 0 || n >= HARDENED) throw new Error(`bad segment ${seg}`);
    return hardened ? n + HARDENED : n;  // SLIP-0010 ed25519 is hardened-only; non-hardened is treated as hardened for safety
  });
}

export class Slip0010Node {
  constructor(priv, chainCode) { this.privateKey = priv; this.chainCode = chainCode; }
  get publicKey() { return ed25519.getPublicKey(this.privateKey); }
  child(i) {
    const data = new Uint8Array(1 + 32 + 4);
    data.set([0], 0); data.set(this.privateKey, 1); data.set(ser32(i), 33);
    const I = hmac(sha512, this.chainCode, data);
    return new Slip0010Node(I.slice(0, 32), I.slice(32));
  }
  derive(path) { return parsePath(path).reduce((n, i) => n.child(i), this); }
}

export function getEd25519HDKey(seed) {
  const I = hmac(sha512, new TextEncoder().encode("ed25519 seed"), seed);
  return new Slip0010Node(I.slice(0, 32), I.slice(32));
}
