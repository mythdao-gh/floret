# PLAN: user-activation gating for signing and sending

Status: **draft for review** · 2026-12-26

## 1. The idea

The extension stays permissionless — it keeps no allowlist of origins, asks the
user nothing, and has no per-site prompt to get wrong. Instead it inherits the
browser's own consent machinery: a signing or sending request is served **only
while the requesting page has transient user activation**
(`navigator.userActivation.isActive`), and **at most once per microtask**.

The browser already decided what "the user consented just now" means: pointer,
key, or touch input while the window is focused, expiring in ~5 s (Chrome).
That is a much better-honed signal than anything a wallet can invent, and it is
what gates fullscreen, clipboard, popups, and WebAuthn. A dApp that silently
signs in the background, or that drains a wallet from a `setInterval`, becomes
impossible without a gesture — and a looted click can authorise **one**
operation, not a batch.

Nothing about the wallet's permissionless character changes: any origin may
connect, read accounts, and request signatures. The only new requirement is
that a *human is in the loop at that instant*.

## 2. What exactly is gated

### Gated (consume activation)

| Path | Calls |
| --- | --- |
| `eth_sendTransaction` | sends/relays a transaction |
| `eth_signTransaction` | produces a signed raw tx |
| `eth_sign` | raw digest signature |
| `personal_sign` | EIP-191 message signature |
| `eth_signTypedData`, `…_v3`, `…_v4` | EIP-712 signatures |
| `wallet_sendCalls` (EIP-5792) | batched sends, when implemented |
| execution-permission request/revoke | grant or revoke a session |
| ERC-7710 `redeemDelegations` submit | session-account submission |

### Not gated (free, permissionless)

`eth_accounts`, `eth_requestAccounts`, `eth_chainId`, `net_version`,
`wallet_getCapabilities`, `wallet_getSupportedExecutionPermissions`,
`wallet_getGrantedExecutionPermissions`, every read RPC a provider forwards,
and the **trusted wallet-UI channel** (the popup / the site's own UI), which is
user-driven by construction — typing a password there is not a dApp request.

### The one carve-out: an already-granted, already-capped session

The point of ERC-7715 execution permissions and ERC-7710 delegations is that
the user authorised a **policy** (spend cap, target, expiry) once, at grant
time. Re-prompting for every redemption defeats the mechanism. So a redemption
under a grant that is still valid is allowed **without** activation, because
the user's consent was consumed when the grant was created, and the grant
itself bounds the damage.

This only holds if the grant is enforced on chain (the delegation manager reverts
past the cap), not merely by the wallet's own bookkeeping. The plan therefore
requires: activation-gated `grant`, ungated `redeem` **only** for grants whose
enforcement is on chain, and a documented check that a grant reached the chain.

## 3. Why "once per microtask"

`isActive` stays true for the whole transient-activation window — seconds, not
milliseconds. A malicious dApp handed one click could loop
`for (;;) await provider.request({method:'eth_sendTransaction', …})` and drain
the wallet for the entire window.

The invariant: **one activation-gated operation per microtask turn.** A request
that arrives in the same microtask as an already-served request is refused
(`code 4100`), even though `isActive` is still true. Legitimate dApps call once
per gesture; a loop yields to the event loop, and the next turn finds the
"consumed" flag still set for the *same* activation epoch.

Two candidate implementations:

1. **Microtask epoch** (preferred): at check time, record `epoch = currentMicrotaskId`
   — a counter bumped in a `queueMicrotask` scheduled when the request is served.
   Refuse if a request was already served in this epoch.
   Cheap, no timers, and exactly matches "one per turn".
2. **Activation epoch by timestamp**: record `performance.now()` of the served
   request and refuse a second within the same task, detected by
   `await Promise.resolve()` boundaries. Less precise — a `setTimeout(0)` loop
   would pass.

Go with (1); document (2) as the fallback for hosts without `queueMicrotask`
(none in practice).

Note this makes the **transient activation itself single-use per turn** rather
than per window. The result is closer to "one gesture = one signature" than the
browser's own rules, deliberately.

## 4. Where the check lives

The activation state is **per window**. It does not exist in workers (MDN,
Chromium #368730565), and a `MessageChannel`/runtime-port hop loses it. So the
single place it can be read is the page's own window — the content script, the
page client, or website UI script.

Current chain:

```
page (dApp)  ──window.postMessage / EIP-6963──▶  content.js  ──runtime msg──▶  SW host
website page ──MessageChannel────────────────▶  floret-sw.js (site's SW host)
linked ext.  ──brokered MessageChannel───────▶  floret-sw.js (site's SW host)
```

Design: **read activation at the page edge, enforce at the host, fail closed at
both.**

### 4.1 The page edge stamps the request

`content.js` (standalone extension) and `floret-client.js` (website) wrap every
outgoing gated request with a fresh activation witness:

```js
// page edge, per request
const activation = navigator.userActivation?.isActive === true;
chrome.runtime.sendMessage({ type: "provider", request: rpc, activation });
```

The witness is **injected by the edge, never accepted from the dApp's request
object**. `content.js` builds the envelope itself from `(method, params)`, so a
dApp cannot set `activation: true` by smuggling a field.

### 4.2 The `linked` bridge must not be able to lie

In linked mode the page talks to the site's service worker through a
`MessageChannel`, and the linked extension may broker it. The broker is a
transport; it cannot see activation and must not claim it. Two rules:

- The **brokering content script forwards bytes only**, exactly as today, and the
  `activation` field is set by the page client (`floret-client.js`), which runs
  in the page window and *can* read `navigator.userActivation`.
- A missing `activation` field on a gated request is a **refusal**, not an
  allow. That is the fail-closed rule that stops a future third transport from
  silently bypassing the gate.

### 4.3 The host enforces

`createWalletHost`'s `provider` handler gains one check before dispatch:

```js
if (isGatedMethod(rpc.method) && !activation) throw Object.assign(new Error("user activation required"), { code: 4100 });
if (isGatedMethod(rpc.method)) consumeMicrotaskEpoch();   // throw 4100 on the second in one turn
```

`eip1193.js` keeps its dispatch table unchanged but exports
`isGatedMethod(method)` (the table above), and `wallet-host.js` applies it. This
keeps the module list declarative and puts enforcement in the one place both the
standalone and website hosts share.

The **trusted wallet UI channel** (popup port, `servePort`) bypasses the gate:
`ui`, `status`, `unlock`, `unlockSaved`, `seal` are not dApp requests.
`provider` requests arriving over the trusted channel *are* gated — a compromised
UI is not the user.

## 5. Browsers, fallbacks, and honesty

- `navigator.userActivation` — Chrome 72+, Firefox 120+, Safari 16.4+; window
  only, not workers. Baseline since Nov 2023.
- Transient activation is ~5 s in Chrome (extended from 1 s in 2019), scoped to
  the whole tab; same-origin iframes share it, cross-origin iframes do not.
- **A cross-origin dApp iframe cannot produce activation for the top page.** A
  dApp embedded cross-origin that wants to sign needs a click inside its own
  iframe (which does set activation in *its* window, and the content script in
  that frame can read it). This is a behaviour change for iframe dApps and must
  be documented; the alternative — an opt-in "allow background signing for this
  site" — is a user-visible prompt, which is exactly what this design exists to
  avoid.
- **Missing API** (old browser, or a host that is somehow a worker): the
  witness is `undefined` → gated requests are refused. Fail closed, with a clear
  `4100` message naming the browser limitation. No "assume active" fallback.
- If a browser later exposes activation to a worker context, the host-side check
  can tighten to require **both** witnesses; the envelope already carries a
  boolean rather than a truthy, so that is additive.

## 6. What this does *not* protect against

- A dApp that lures the user into clicking and **socially engineers** the
  payload — the click is real; only the transaction simulation/decoding helps,
  and that is a separate milestone.
- A malicious extension the user installed alongside (they are peers).
- The wallet's own host being compromised (linked mode: the site served the
  worker).
- Multiple *separate* gestures — a dApp that shows "click to continue" and
  signs one thing per click. That is the intended, unavoidable cost.
- Session keys with on-chain caps — deliberately ungated (§2), bounded on chain.

## 7. Milestones

- **UA-1 — gate table + host enforcement.** `isGatedMethod` in `eip1193.js`;
  enforce in `wallet-host.js`; microtask-epoch consumption; unit tests for
  allowed/denied per method.
- **UA-2 — page-edge witness.** `content.js` and `floret-client.js` stamp
  `activation` from `navigator.userActivation?.isActive === true`; a dApp
  cannot inject it; missing field = refusal. Tests with a fake `navigator`.
- **UA-3 — linked mode.** Confirm the brokered `MessageChannel` path carries the
  page-set witness; the broker stays byte-only; spec update to `SPEC-link.md`
  (the envelope gains an optional `activation` boolean on `provider`).
- **UA-4 — session carve-out.** Gate `grant`, leave `redeem` ungated only when
  the grant is on-chain-enforced; add the enforcement check and a test that an
  unenforced grant is refused without activation.
- **UA-5 — UX + docs.** A `4100` refusal that the frontend can render as "click
  the page to confirm"; docs in `README.md`, `spec/SPEC-link.md`, and a note in
  the website's `download.html`/connector copy that signing needs a recent
  click.
- **UA-6 — review the honest failure list.** Re-read §5's iframe case against
  the real floret dApps; if an important integration breaks, record it here
  rather than adding a bypass.

## 8. Test plan

- Unit: `isGatedMethod` table (every method in §2, plus a few reads).
- Unit: host refuses a gated request with no witness; allows with `true`;
  refuses the **second** gated request in one microtask even when `true`.
- Unit: `activation: false` and `activation: undefined` both refuse.
- Unit: a dApp-supplied `activation: true` on the *request* object is ignored
  (only the envelope field counts).
- Integration (jsdom): a fake `navigator.userActivation` toggled around a
  `request()` call, through `content.js`'s real wrapper.
- Integration: linked mode — page client stamps, broker forwards, site SW
  enforces.
- Regression: the existing 30 floret tests (link, ethereum, delegation) still
  pass; the wallet-UI channel is unaffected.
- Manual: Chrome + Firefox, click-to-sign works, background loop is refused
  after one signature.

## 9. Open questions for the user

1. **Carve-out boundary** (§2): is an on-chain-capped ERC-7715/7710 session
   allowed to redeem with no activation at all, or should it require activation
   but allow *unlimited* redemptions within the window (one click = the window)?
2. **Zero-click flows.** Any dApp that must sign with no gesture (a
   server-driven automation, a bot) has no path through this gate. Confirm those
   are meant to use a capped session (the carve-out) rather than an "allow
   always" toggle.
3. **The "next transaction directly after the current one"** phrasing in the
   brief: I read it as *the same activation window may cover a chained
   operation* (e.g. an approval + a swap in one gesture). The microtask rule
   above refuses that unless the dApp batches it — EIP-5792 `wallet_sendCalls`
   is the batch path. Confirm batches count as **one** operation (preferred) or
   one per call.
