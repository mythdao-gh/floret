import { test } from "node:test";
import assert from "node:assert/strict";
import { wotsSignerModule, encodeAccountSignature } from "../src/modules/wots-signer.js";

// A stand-in key: deterministic public keys per leaf and a trivial signature
// (the stateful module only cares about rotation + the blob shape).
function fakeKey(index) {
  return {
    publicKey: "0x" + index.toString(16).padStart(64, "0"),
    async sign(digest) {
      return {
        randomizer: "0x" + "11".repeat(16),
        // 58 distinct 16-byte values
        values: Array.from({ length: 58 }, (_, i) => "0x" + (i + 1).toString(16).padStart(2, "0").repeat(16)),
      };
    },
  };
}

test("the signer rotates its leaf index on every signature", async () => {
  const mod = wotsSignerModule({ keyAt: async (i) => fakeKey(i), leafIndex: 0 });
  assert.equal(mod.leafIndex, 0);
  const a = await mod.signDigest(new Uint8Array(32).fill(7));
  assert.equal(a.usedLeafIndex, 0);
  assert.equal(a.nextPublicKey, fakeKey(1).publicKey);
  assert.equal(mod.leafIndex, 1);
  const b = await mod.signDigest(new Uint8Array(32).fill(8));
  assert.equal(b.usedLeafIndex, 1);
  assert.equal(b.nextPublicKey, fakeKey(2).publicKey);
  assert.equal(mod.leafIndex, 2);
});

test("the account signature blob is abi.encode(uint64, bytes32, Signature)", async () => {
  const mod = wotsSignerModule({ keyAt: async (i) => fakeKey(i), leafIndex: 5 });
  const { blob } = await mod.signDigest(new Uint8Array(32).fill(1));
  const bytes = Uint8Array.from(blob.replace(/^0x/, "").match(/../g).map((x) => parseInt(x, 16)));
  // 61 words: leafIndex, nextPublicKey, randomizer, 58 values
  assert.equal(bytes.length, 61 * 32);
  // word 0: uint64 leafIndex = 5 (right aligned)
  assert.equal(bytes[31], 5);
  // word 1: nextPublicKey
  assert.equal(blob.slice(2 + 64, 2 + 128), fakeKey(6).publicKey.slice(2));
  // word 2: randomizer (bytes16: 16 data bytes then 16 zero bytes = 64 hex chars)
  assert.equal(blob.slice(2 + 128, 2 + 128 + 64), "11".repeat(16) + "00".repeat(16));
  // word 3: values[0]
  assert.equal(blob.slice(2 + 192, 2 + 192 + 64), "01".repeat(16) + "00".repeat(16));
});

test("signMessage hashes then signs and returns the same blob shape", async () => {
  const mod = wotsSignerModule({ keyAt: async (i) => fakeKey(i), leafIndex: 9 });
  const r = await mod.signMessage("hello floret");
  assert.equal(r.usedLeafIndex, 9);
  assert.equal(mod.leafIndex, 10);
  assert.equal(r.blob.length, 2 + 61 * 64);
});
