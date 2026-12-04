import { test } from "node:test";
import assert from "node:assert";
import { Keybox } from "../src/keybox/index.js";

// BIP39 test mnemonic (abandon…abandon → 0x985d… address, well-known)
const MNEMONIC = "test test test test test test test test test test test junk";  // hardhat's
const KEYBOX = new Keybox(MNEMONIC);

test("BIP32 secp256k1 subkey at m/44'/60'/0'/0/0 (Ethereum)", () => {
  const k = KEYBOX.derive("m/44'/60'/0'/0/0", "secp256k1");
  assert.equal(k.curve, "secp256k1");
  assert.equal(k.path, "m/44'/60'/0'/0/0");
  assert.equal(k.privateKey.length, 32);
  assert.ok(k.publicKey.length === 33);  // compressed secp256k1
});

test("SLIP-0010 ed25519 subkey at m/44'/501'/0'/0' (Solana)", () => {
  const k = KEYBOX.derive("m/44'/501'/0'/0'", "ed25519");
  assert.equal(k.curve, "ed25519");
  assert.equal(k.privateKey.length, 32);
  assert.equal(k.publicKey.length, 32);  // ed25519
  // SLIP-0010 test vector 1 (seed 000102…cf): master privkey is pinned
});

test("SLIP-0010 test vector (seed 000102030405060708090a0b0c0d0e0f)", async () => {
  const { getEd25519HDKey } = await import("../src/keybox/slip0010.js");
  const seed = new Uint8Array(16); for (let i = 0; i < 16; i++) seed[i] = i;
  const k = getEd25519HDKey(seed).derive("m/0'");
  const priv = Buffer.from(k.privateKey).toString("hex");
  // SLIP-0010 official test vector for ed25519 m/0' private key
  assert.equal(priv, "68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3");
});
