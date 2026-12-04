// floret keybox — the core interface "get a BIP39 subkey".
// BIP39 seed → BIP32 (secp256k1) or SLIP-0010 (ed25519) derivation.
// A SubkeyHandle is an object capability: it signs/derives but never
// exposes the root mnemonic. Modules receive a subkey at their own path.
import { mnemonicToSeedSync } from "@scure/bip39";
import { HDKey } from "@scure/bip32";
import { getEd25519HDKey } from "./slip0010.js";

/** A BIP39 mnemonic held privately; only subkeys escape. */
export class Keybox {
  #seed;
  /** @param {string} mnemonic BIP39 phrase (validated by the caller). */
  constructor(mnemonic, passphrase = "") {
    this.#seed = mnemonicToSeedSync(mnemonic, passphrase);
  }

  /**
   * Derive a subkey at a BIP32/SLIP-0010 path. curve: "secp256k1" (BIP32,
   * default) or "ed25519" (SLIP-0010, e.g. Monero/Solana).
   * @returns {SubkeyHandle}
   */
  derive(path, curve = "secp256k1") {
    if (curve === "ed25519") {
      const k = getEd25519HDKey(this.#seed).derive(path);
      return new SubkeyHandle(k.privateKey, k.publicKey, path, "ed25519");
    }
    const k = HDKey.fromMasterSeed(this.#seed).derive(path);
    return new SubkeyHandle(k.privateKey, k.publicKey, path, "secp256k1");
  }
}

/** Object capability over one derived key. The root never escapes. */
export class SubkeyHandle {
  #priv;
  constructor(priv, pub, path, curve) {
    this.#priv = priv;
    this.publicKey = pub;
    this.path = path;
    this.curve = curve;
  }
  /** Sign a 32-byte digest with this subkey's scheme (module-supplied signer). */
  sign(digest, signer) {
    if (!signer) throw new Error("a curve-specific signer is required");
    return signer(this.#priv, digest);
  }
  /** Raw private key — modules need it to drive chain libraries. Cap-gated. */
  get privateKey() { return this.#priv; }
}
