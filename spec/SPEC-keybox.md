# SPEC-keybox — the subkey interface

Self-contained: reimplement a floret keybox from this doc alone.

## Interface

```
Keybox(mnemonic: string, passphrase?: string)
Keybox.derive(path: string, curve: "secp256k1" | "ed25519") → SubkeyHandle
```

- `mnemonic` is a BIP39 phrase. The keybox derives the BIP39 seed
  (`mnemonicToSeed`, PBKDF2-HMAC-SHA512, 2048 rounds, salt
  `"mnemonic" + passphrase`).
- `derive(path, curve)`:
  - `"secp256k1"` (default): BIP32 derivation per BIP32 (HMAC-SHA512,
    key `"Bitcoin seed"`). `path` is `m/…` with `'` for hardened.
  - `"ed25519"`: SLIP-0010 derivation (HMAC-SHA512, key `"ed25519 seed"`,
    hardened-only children `I = HMAC-SHA512(chainCode, 0x00‖k‖ser32(i))`).
- The root mnemonic and seed MUST NOT escape; only `SubkeyHandle`s do.

## SubkeyHandle (object capability)

Fields: `publicKey` (33B compressed secp256k1, or 32B ed25519), `path`,
`curve`, `privateKey` (32B — cap-gated; modules need it to drive chain
libraries). Method: `sign(digest, signer)` — `signer` is a
curve-specific signing function supplied by the module; the handle does
not carry a chain-specific signer itself.

## Reference vectors

- BIP32: hardhat mnemonic `test…junk`, path `m/44'/60'/0'/0/0` → 32B
  privkey, 33B compressed pubkey.
- SLIP-0010 test vector (seed `00 01 … 0f`): `m/0'` privkey =
  `68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3`.
