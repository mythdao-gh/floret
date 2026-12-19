# floret — a modular, object-capability wallet

Status: IMPLEMENTED v3 (2026-12-12) — F-1..F-6 plus L-1..L-4 link system done. Standalone + linked Chromium/Firefox artifacts are under extension/out/.

floret is a modular wallet built on **object-capability modules** running in
SES `Compartment`s. The core is deliberately tiny — BIP39/BIP32 key
derivation, a permission-exposing API surface, and noble cryptography —
so that **any** blockchain or interface is a module, loadable and
replaceable, with the whole wallet reimplementable from hydra-compartment
specs.

## Principles

1. **Tiny core, everything is a module.** The core knows BIP39/BIP32 and
   how to expose an API under a permission. Ethereum, Bitcoin, Solana,
   Monero, transactions, UserOps, Safe interactions — all modules.
2. **Object capabilities, not ambient authority.** A module gets exactly
   the capabilities the user grants (a derived subkey, a UI handle, a
   network handle) — nothing else. SES `Compartment` is the isolation
   boundary; there is no shared mutable global between modules.
3. **Reimplementable.** The module APIs are specified as hydra
   compartments (SPEC docs), so the user (or anyone) can reimplement the
   wallet and modules and swap them in interchangeably.

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│ floret-core                                             │
│  • keybox: BIP39 mnemonic → BIP32 subkeys (noble)       │
│  • hostkey: authenticated-encrypted mnemonic+module     │
│    store (user password; exportable)                    │
│  • loader: SES Compartment per module; capability       │
│    injection; permission registry                       │
│  • ui: modular UI interface (DOM / vDOM), QR emit+scan  │
├─────────────────────────────────────────────────────────┤
│ modules (SES Compartment, capability-granted)           │
│  chain modules: ethereum, bitcoin, solana, monero, ...  │
│  interface modules: transactions, userops, safe, ...    │
│  host modules: eip-1193, eip-6963, wallitify,           │
│    injected-solana, ...                                 │
└─────────────────────────────────────────────────────────┘
```

### floret-core

- **txtx** — the **transaction-to-transaction** layer: a raw chain
  transaction is rewritten into another transaction form — an ERC-4337
  `UserOp`, a Safe (multisig) call, or a wrapper that reroutes it through
  a service — before submission. A txtx rewrite is itself a module (or a
  composed pipeline of modules), so a transaction can be wrapped through
  arbitrary systems (with Safe integration where applicable). The first
  wrapper module reroutes through **ERC-8009** (https://erc8009.xyz).
- **keybox** — the core interface **"get a BIP39 subkey"**.
  `derive(path: string) → SubkeyHandle`, over noble's
  `@scure/bip39` + `@scure/bip32`. A `SubkeyHandle` is an object
  capability: it can sign/derive further but never exposes the mnemonic.
  Chain modules receive a subkey at their path (e.g. `m/44'/60'/0'/0` for
  Ethereum, `m/44'/0'/...` Bitcoin, `m/44'/501'/...` Solana,
  `m/44'/128'/...` Monero) — the module never sees the root.
- **hostkey** — the host-key manager. Mnemonics + loaded modules are
  stored encrypted under an **authenticated password** (user supplies the
  password; a PAKE or an encrypt-then-MAC scheme so the host page —
  even on a shared origin — cannot silently exfiltrate or tamper). The
  store is **exportable** (the user can take their data out). Protects
  against mischief when floret is hosted on the same origin as other
  sites.
- **loader** — instantiates each module in a SES `Compartment`, injects
  only its granted capabilities, and registers the **"expose this API
  under a permission"** interface: a module declares the API it offers;
  the core gates it behind a user permission (granted once, revocable).
- **ui** — a modular UI interface (a DOM surface and a virtual DOM for
  the extension), exposable to modules as a capability, with **QR code
  emission and scanning** and a registry of **arbitrarily nestable QR
  scheme handlers**.

### Modules

- **Chain modules** — one per blockchain. Each takes a BIP32 subkey and
  implements the chain's transaction/address semantics. Because the core
  is BIP39/BIP32, ANY chain is a module (no chain-specific code in the
  core).
- **Interface modules** — transaction building, ERC-4337 `UserOp`s, Safe
  (multisig) interactions, etc. These compose a chain module's key with
  the interface's protocol logic. Each interface module is a txtx target:
  the txtx layer rewrites a raw transaction INTO a UserOp or a Safe call
  via these modules, and wrapper modules (e.g. the ERC-8009 rerouter) can
  further transform a transaction — including composing with Safe.
- **Host modules** — run in the host, not a Compartment: EIP-1193
  provider, EIP-6963 wallet announcement, wallitify bridge, injected
  Solana provider. These let floret act as a wallet to dApps.

### The UI

A modular interface: a DOM surface (the single-file web UI) and a
**virtual DOM** (the extension, so the popup and the service worker share
one actual UI). Modules may render into it via a granted capability. QR
emission and scanning support arbitrary nested schemes (a handler
registry: a QR payload routes through registered scheme handlers, which
may themselves defer to nested handlers).

### The chrome/firefox extension

- Hosts the wallet in the **service worker**; a **JS interpreter
  polyfills `eval`/`new Function`** (MV3 CSP bans dynamic eval, which SES
  needs — the interpreter is the SES-compatible evaluator).
- The **virtual DOM** lets the popup interact with the service worker
  while sharing the actual UI across both.
- MV3, Chromium **and** Firefox (via @mythdao/ext-build's manifest
  firefoxify). Because arbitrary modules can be loaded, standard store
  publishing is not viable — **sideloading** is the distribution.

## Hydra-compartment specs (the interchangeability guarantee)

The module APIs are specified as **hydra compartments** (self-contained
SPEC docs sufficient to reimplement without reading this repo's source):

- `SPEC-keybox.md` — the subkey interface (BIP32 + SLIP-0010).
- `SPEC-hostkey.md` — the store format + the password authentication.
- `SPEC-loader.md` — the module manifest, capability injection, and the
  permission-exposed API.
- `SPEC-txtx.md` — the transaction-to-transaction rewrite interface
  (raw tx → UserOp / Safe call / wrapper).
- `SPEC-ui.md` — the UI surface + QR scheme handler registry.
- `SPEC-module-ethereum.md` (and per-chain/interface modules as built) —
  each module's API.

The wallet and every module are interchangeable with the user's own
reimplementation built from these specs.

## Milestones

- [x] **F-1** floret-core: keybox (BIP39/BIP32 subkey via noble), the
  SES-Compartment loader with capability injection + permission registry.
- [x] **F-2** hostkey: the authenticated-encrypted mnemonic+module store
  (password, export), with a same-origin tamper test.
- [x] **F-3** the Ethereum chain module + a transactions interface module
  + the EIP-1193/EIP-6963 host modules (the first usable slice).
- [x] **F-3a** the txtx layer + the first rewrite modules: UserOp, Safe
  call, and the **ERC-8009 rerouting wrapper** (incl. Safe composition).
- [x] **F-4** the modular UI (DOM + vDOM) + QR emit/scan + the nested
  scheme handler registry.
- [x] **F-5** the extension (service-worker host, eval interpreter, vDOM
  popup, MV3, chromium+firefox, sideload zips via @mythdao/ext-build).
- [x] **F-6** the hydra-compartment SPEC docs (keybox, hostkey, loader,
  txtx, ui, + SPEC-module-ethereum for the built Ethereum slice).

## Link system (implemented)

- [x] **L-1** transport-neutral versioned MessagePort request/response client and server.
- [x] **L-2** shared wallet host RPC used by standalone extension SW and website SW.
- [x] **L-3** linked extension package with no wallet service worker, click-to-connect `activeTab` bridge, plus website-owned SW and IndexedDB storage of encrypted hostkey blobs only.
- [x] **L-4** Shared frontend shim (same popup/site UI, password unlock/import), EIP-6963 linked provider shim, SPEC-link.md, concurrent/error transport tests, dual-variant Chromium/Firefox builds and publishable zip artifacts.

## Open questions — RESOLVED

1. SES evaluator — CONFIRMED: native SES lockdown for the single-file web
   UI; the eval interpreter is extension-only (MV3 CSP).
2. Password authentication — RESOLVED: **encrypt-then-MAC** (Argon2id →
   XChaCha20-Poly1305). Chosen because it must work **offline** — the
   store is a self-contained encrypted blob (like a pre-signed
   transaction), decryptable and verifiable with no network/server.
3. Derivation — RESOLVED: the core supports **BIP32 (secp256k1) AND
   SLIP-0010 (ed25519)**, so Monero (ed25519) is a first-class chain
   module; the BIP39 seed feeds both derivations.

## Coordination

- wallitify: the wallitify host module bridges floret to wallitify's
  approval/flow machinery.
- @mythdao/ext-build (utils/extbuild): the chromium+firefox packaging.
- The user's own reimplementation is built from the SPEC docs (F-6) —
  interchangeability is a first-class requirement.
