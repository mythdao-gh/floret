# floret — a modular, object-capability wallet

SES `Compartment` modules over a tiny core (BIP39/BIP32/SLIP-0010 + a
permission-exposed API + noble crypto). Any chain is a module; the txtx
layer rewrites transactions (UserOp, Safe, ERC-8009 wrapper); the UI is
modular (DOM/vDOM + QR). Both standalone and linked extension variants
are built from the same host RPC and frontend shim. In linked mode the wallet
lives in a same-origin website service worker and the extension is only a
MessageChannel bridge. Deploy `extension/out/website/` with the site, making
its service-worker entry available at `/floret/floret-sw.js` (or configure
`FLORET_SERVICE_WORKER_URL` and `FLORET_SERVICE_WORKER_SCOPE` before loading
the client).

- `PLAN.md` — the design + milestones.
- `spec/` — hydra-compartment SPECs (reimplement the wallet/modules from
  these alone; they're interchangeable with this implementation).
- `src/` — keybox, hostkey, loader, txtx, ui, modules, and transport-neutral link runtime.
- `link-site/` — website service-worker host, IndexedDB encrypted-store adapter, and page client.
- `spec/SPEC-user-activation.md` — the signing/sending gate (chained
  signatures per activation; ERC-7710 as the zero-click path).
- `spec/SPEC-link.md` — v1 MessageChannel/RPC and linked-build contract
  (including the user-activation gate for signing and sending).
- `PLAN-user-activation-gating.md` — the user-activation gate design and
  decisions (chained signatures per activation; ERC-7710 as the zero-click path).
- `npm test` / `npm run build:extension`.
