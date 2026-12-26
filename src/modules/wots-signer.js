// WOTS+C stateful signer module for floret.
//
// A WOTS+C key signs exactly once, which the on-chain `WotsCAccount` turns
// into a rotating key: each signature pins the next public key. This module is
// the off-chain half: it derives the current leaf's key from floret's keybox,
// signs a 32-byte digest, and returns the account signature blob plus the next
// public key (which the account stores for the following signature).
//
// The user-activation gate applies unchanged: this is *how* a permitted
// signature is made, not a way around the gate.

import { keccak_256 } from "@noble/hashes/sha3.js";

const hex2 = (n) => n.toString(16).padStart(2, "0");
const decodeHex = (h) => Uint8Array.from(h.replace(/^0x/, "").match(/../g).map((x) => parseInt(x, 16)));
const toHex = (bytes) => "0x" + [...bytes].map(hex2).join("");

/**
 * Encode the `WotsCAccount` signature blob, byte-exact with Solidity's
 * `abi.encode(uint64, bytes32, (bytes16, bytes16[58]))`.
 *
 * `Signature` is a static tuple: `bytes16` is a fixed-size value padded to a
 * 32-byte word, and `bytes16[58]` is a static array of them. So the whole
 * encoding is 61 words, no offsets:
 *   word 0   uint64 leafIndex
 *   word 1   bytes32 nextPublicKey
 *   word 2   bytes16 randomizer (left-aligned, zero-padded)
 *   words 3..60  bytes16 values[0..57] (each left-aligned, zero-padded)
 */
export function encodeAccountSignature({ leafIndex, nextPublicKey, signature }) {
  const out = new Uint8Array(61 * 32);
  const put = (wordIndex, hexString) => {
    const bytes = decodeHex(hexString);
    out.set(bytes, wordIndex * 32);
  };
  // word 0: uint64 leafIndex (right-aligned in its 32-byte word)
  const li = BigInt(leafIndex);
  for (let i = 0; i < 8; i++) out[31 - i] = Number((li >> BigInt(8 * i)) & 0xffn);
  // word 1: bytes32 nextPublicKey
  put(1, nextPublicKey);
  // word 2: bytes16 randomizer
  put(2, signature.randomizer);
  // words 3..: bytes16 values[i]
  for (let i = 0; i < 58; i++) put(3 + i, signature.values[i]);
  return toHex(out);
}

/**
 * @param {object} deps
 * @param {(index: number) => Promise<{publicKey: string, sign: (digest: Uint8Array) => Promise<{randomizer: string, values: string[]}>}>} deps.keyAt
 *        derive the WOTS+C key at a leaf index (from floret's keybox)
 * @param {number} deps.leafIndex the current leaf index (monotonic)
 */
export function wotsSignerModule({ keyAt, leafIndex }) {
  let current = leafIndex;

  return {
    /** The current leaf index — the one the next signature will use. */
    get leafIndex() {
      return current;
    },

    /**
     * Sign a 32-byte digest with the current key and return the account
     * signature blob plus the next public key the signature pins.
     */
    async signDigest(digest) {
      const key = await keyAt(current);
      const next = await keyAt(current + 1);
      const sig = await key.sign(new Uint8Array(digest));
      const blob = encodeAccountSignature({ leafIndex: current, nextPublicKey: next.publicKey, signature: sig });
      const usedLeafIndex = current;
      current += 1;
      return { blob, nextPublicKey: next.publicKey, usedLeafIndex };
    },

    /** Sign a message: keccak256 it to a 32-byte digest first, then sign. */
    async signMessage(message) {
      const bytes = typeof message === "string" ? new TextEncoder().encode(message) : message;
      return this.signDigest(keccak_256(bytes));
    },
  };
}

export default wotsSignerModule;
