# floret — a modular, object-capability wallet

SES `Compartment` modules over a tiny core (BIP39/BIP32/SLIP-0010 + a
permission-exposed API + noble crypto). Any chain is a module; the txtx
layer rewrites transactions (UserOp, Safe, ERC-8009 wrapper); the UI is
modular (DOM/vDOM + QR); the extension runs in the service worker (MV3,
chromium+firefox, sideload).

- `PLAN.md` — the design + milestones.
- `spec/` — hydra-compartment SPECs (reimplement the wallet/modules from
  these alone; they're interchangeable with this implementation).
- `src/` — keybox, hostkey, loader, txtx, ui, modules.
- `npm test`.
