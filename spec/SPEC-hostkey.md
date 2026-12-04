# SPEC-hostkey — the store format + password authentication

Self-contained. The store is an OFFLINE encrypted blob (encrypt-then-MAC).

## Format

`v1 || salt || nonce || ciphertext`, where:
- `v1` = 0x01 (version byte).
- `salt` = 16 random bytes.
- `nonce` = 24 random bytes (XChaCha20).
- `key` = scrypt(password.normalize("NFKC"), salt, {N: 2^15, r: 8, p: 1, dkLen: 32}).
- `ciphertext` = XChaCha20-Poly1305(key, nonce).encrypt(JSON-encode(store)).
- The Poly1305 tag authenticates: any tamper or a wrong password fails
  decryption ("invalid tag").

## Store object

`{ mnemonic: string, modules: string[] }` (extensible). Works OFFLINE —
decryption and verification need no server.

## API

- `sealStore(storeObj, password) → Uint8Array blob`
- `openStore(blob, password) → storeObj` (throws on wrong pw / tamper)
- `exportStore(blob) → base64`; `importStore(base64) → Uint8Array`
