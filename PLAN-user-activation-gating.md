# PLAN: user-activation gating for signing and sending

Status: **implemented** · 2026-12-26 (decisions in §9)

Implemented as: `src/runtime/user-activation.js` (gate: chain state per
(origin, page-turn), `UserRejected`, `isUserRejection`, `ACTIVATION_REQUIRED`
4100), `src/modules/eip1193.js` (`isGatedMethod`, plus `eth_sign`,
`eth_signTransaction`, `eth_signTypedData`, `_v3`), `src/runtime/wallet-host.js`
(gate applied to gated `provider` requests; `redeemDelegation` handler gated on
`delegationForOrigin(origin).verifiedOnChain`), `src/link/activation.js`
(page-edge witness: `activation` + `turn`), stamped in `extension/src/content.js`,
`src/link/provider.js`, `src/link/index.js` (`providerFromLink`). Tests:
`tests/user-activation.test.mjs` (10) and `tests/user-activation-page.test.mjs`
(5); suite 45/45. Spec updated in `spec/SPEC-link.md` and
`spec/SPEC-module-ethereum.md`.

## 1. The idea

The extension stays permissionless — it keeps no allowlist of origins, asks the
user nothing, and has no per-site prompt to get wrong. Instead it inherits the
browser's own consent machinery: a signing or sending request is served **only
when the page has transient user activation**
(`navigator.userActivation.isActive`), and several may follow in one microtask
**only as a chain** — each one needs the previous one to have succeeded.

The browser already decided what "the user consented just now" means: pointer,
key, or touch input while the window is focused, expiring in ~5 s (Chrome).
That is a much better-honed signal than anything a wallet can invent, and it is
what gates fullscreen, clipboard, popups, and WebAuthn. A dApp that silently
signs in the background, or that drains a wallet from a `setInterval`, becomes
impossible without a gesture — and a looted click authorises exactly the run of
operations the user watched succeed, nothing after the first refusal.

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
| execution-permission request/revoke (ERC-7715) | grant or revoke a session — this is where consent is consumed |

Everything above opens or extends the §3 chain. **One exception, deliberately
not gated:** an ERC-7710 redemption under a valid, on-chain-enforced grant
(§2 carve-out) is never gated and is outside the chain (it neither opens nor
extends it).

### Not gated (free, permissionless)

`eth_accounts`, `eth_requestAccounts`, `eth_chainId`, `net_version`,
`wallet_getCapabilities`, `wallet_getSupportedExecutionPermissions`,
`wallet_getGrantedExecutionPermissions`, every read RPC a provider forwards,
and the **trusted wallet-UI channel** (the popup / the site's own UI), which is
user-driven by construction — typing a password there is not a dApp request.

### The one carve-out: ERC-7710 is the zero-click path

**Decision (confirmed): ERC-7710 is the only route for zero-click work.** An
origin that must sign with no gesture uses a delegated session, not a bypass
toggle. There is no "allow always" setting and no per-site background-signing
permission — this is deliberate, because a user-visible prompt asking to disable
the safety net is exactly the thing the browser's own consent UI should own.

The point of ERC-7715 execution permissions and ERC-7710 delegations is that
the user authorised a **policy** (spend cap, target, expiry) once, at grant
time; re-prompting for every redemption defeats the mechanism. So a redemption
under a grant that is still valid is allowed **without** activation: consent was
consumed when the grant was created, and the grant bounds the damage.

This only holds if the grant is enforced on chain (the delegation manager reverts
past the cap), not merely by the wallet's own bookkeeping. Requirements:

- `grant` (ERC-7715 request/revoke) is **activation-gated** — it is the moment
  consent is consumed.
- `redeem` (ERC-7710) is ungated **only** when the grant is on-chain-enforced,
  and the host records the submission route that proved it. A grant the host
  cannot confirm reached the chain is refused without activation.
- Nothing else is ungated. In particular there is no capability that turns
  `eth_sendTransaction` into a zero-click method.

## 3. The signature chain: one activation, a linked run of signatures

`isActive` stays true for the whole transient-activation window — seconds, not
milliseconds. A malicious dApp handed one click could loop
`for (;;) await provider.request({method:'eth_sendTransaction', …})` and drain
the wallet for the entire window. So activation alone is not enough.

**Decision (confirmed): a run of signatures is allowed inside one microtask,
but only as a chain.** The rules:

1. The **first** signature in a microtask requires a live activation
   (`isActive === true`).
2. The **n**th signature requires that signature **n-1 succeeded** in the same
   microtask. No success, no continuation.
3. A **user rejection** (any `4100`/`4001`-class refusal from the wallet, a
   cancelled prompt, a failed simulation) **breaks the chain**: the operation
   that was refused fails, and so does every subsequent one in that microtask.
4. A **failure that is not the user's** — an RPC error, a dropped connection, a
   reverted transaction — is *not* a rejection. It does not block, but it does
   not extend either: only an **identical retry** (same method, same params) is
   allowed in that microtask, because it is the same bytes the user already
   approved. Any *different* operation needs a fresh successful predecessor, so
   an RPC error cannot be used to pivot to another call.
5. The chain ends at the microtask boundary. The next turn needs a fresh
   signature **and** still needs live activation for its first member.

This is what makes **bridging** work: an approval and the bridge deposit in one
`click → sign → sign` sequence carry through, because each step saw the previous
step succeed. It is what a drain loop cannot survive: the first call that the
user refuses stops the loop, and the loop cannot start at all without a gesture.

### Why not "one per microtask", and why not "activation only"

- Activation-only lets a dApp spend the whole 5 s window: unbounded.
- Strict one-per-turn breaks legitimate multi-step flows (bridge, approve+swap,
  UserOp bundling by hand) that the user does want in one gesture.
- The chain gives exactly the missing bound: **n signatures cost n-1 successful
  signatures plus the one gesture**, so a dApp can only extend by doing work the
  user already approved, and any refusal is a hard stop.

The sequence therefore tracks, per microtask, a small state machine —
`idle → unlocked-by-gesture → chained(n)` — where only `success` advances it, a
user refusal moves it to `blocked` for the rest of the turn, and a non-user
error freezes it in place (identical retries only).

### Implementation

Per microtask epoch, keep `{ activationSatisfied, lastOutcome, lastKey, blocked }`:

```
state = { epoch, activationSatisfied, lastOutcome, lastKey, blocked }
key   = hash(method, params)          # identifies "the same operation"

onGatedRequest(method, params):
  epoch = currentMicrotaskId          # counter bumped in queueMicrotask
  if epoch != state.epoch: state = { epoch, activationSatisfied:false,
                                     lastOutcome:null, lastKey:null, blocked:false }
  if state.blocked: refuse(4100, "previous signature was rejected")

  if !state.activationSatisfied:
      if !witness.isActive: refuse(4100, "user activation required")
      state.activationSatisfied = true
  else if !(state.lastOutcome == "success"
            || (state.lastOutcome == "error" && key == state.lastKey)):
      refuse(4100, "no successful previous signature")

  try { result = await wallet.provider.request({method, params}) }
  catch (e) {
      state.lastOutcome = isUserRejection(e) ? "rejected" : "error"
      state.blocked     = state.lastOutcome == "rejected"
      state.lastKey     = key
      throw e
  }
  state.lastOutcome = "success"; state.lastKey = key
  return result
```

`epoch` is a counter bumped by a `queueMicrotask` scheduled when a gated request
is served, so "same microtask" needs no timers and no clock. The witness is the
page-edge boolean (§4.1); it is only consulted to open the chain, never to
extend it — extension is earned by success, not by staying active.

A `blocked` state refuses fast with the same `4100` code, so a looping dApp burns
nothing after its first refusal — and `blocked` outranks a live activation: a
still-active window cannot revive a chain the user ended.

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
// activationSatisfied opens the chain for this microtask; success extends it;
// a user refusal blocks the rest of the turn.
if (isGatedMethod(rpc.method)) {
  const state = chainStateForCurrentMicrotask();
  if (!state.activationSatisfied) {
    if (!activation) throw refused(4100, "user activation required");
    state.activationSatisfied = true;
  } else if (state.lastOutcome !== "success") {
    throw refused(4100, "previous signature did not succeed");
  }
  // dispatch, then record: success | blocked (user rejection) | unconfirmed (rpc error)
  result = await wallet.provider.request(rpc);
  state.lastOutcome = isUserRejection(result) ? "blocked" : "success";
}
```

Note the chain is advanced **only by success**: an activation that is still live
cannot extend it, and a refusal ends it.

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
- A dApp that gets **one** real gesture and then only makes operations the user
  individually approves: the chain allows a run of approvals, and that is the
  intent (bridging). What it cannot do is get a run past one refusal, or start
  without the gesture.
- Session keys with on-chain caps — deliberately ungated (§2), bounded on chain;
  ERC-7710 is the confirmed zero-click path.

## 7. Milestones

- **UA-1 — gate table + host enforcement.** `isGatedMethod` in `eip1193.js`;
  enforce in `wallet-host.js`; the microtask **signature chain** (activation
  opens, success extends, user refusal blocks); unit tests for allowed/denied
  per method and for the chain transitions.
- **UA-2 — page-edge witness.** `content.js` and `floret-client.js` stamp
  `activation` from `navigator.userActivation?.isActive === true`; a dApp
  cannot inject it; missing field = refusal. Tests with a fake `navigator`.
- **UA-3 — linked mode.** Confirm the brokered `MessageChannel` path carries the
  page-set witness; the broker stays byte-only; spec update to `SPEC-link.md`
  (the envelope gains an optional `activation` boolean on `provider`).
- **UA-4 — ERC-7710 zero-click path.** Gate `grant`; leave `redeem` ungated only
  when the grant is on-chain-enforced; add the enforcement check and a test
  that an unenforced grant is refused without activation. Ungated redemptions
  are outside the chain entirely (they neither open nor extend it). Record in
  the docs that ERC-7710 is the *only* zero-click route (no "allow always").
- **UA-5 — UX + docs.** A `4100` refusal that the frontend can render as "click
  the page to confirm"; docs in `README.md`, `spec/SPEC-link.md`, and a note in
  the website's `download.html`/connector copy that signing needs a recent
  click.
- **UA-6 — confirm the two epochs align.** The chain lives in the host realm
  (the SW); the witness is read in the page realm. A chain that spans an `await`
  across the message hop must be tested live in Chrome and Firefox. If the two
  epochs diverge, key the chain off a **per-turn nonce the page edge supplies**
  instead of a host-side counter (additive envelope field, no wire break).
- **UA-7 — review the honest failure list.** Re-read §5's iframe case and §6
  against the real floret dApps; if an important integration breaks, record it
  here rather than adding a bypass.

## 8. Test plan

- Unit: `isGatedMethod` table (every method in §2, plus a few reads).
- Unit: host refuses a gated request with no witness; allows with `true`.
- Unit: the **chain** — after a successful gated call, a second call in the same
  microtask is allowed even with `activation: false` (the chain, not the
  witness, extends it); a **user rejection** blocks the rest of the microtask
  (and a still-live activation cannot revive it); a non-user RPC error allows
  only an **identical retry** (same method+params) and refuses a *different*
  operation; a new microtask resets and again requires activation.
- Unit: chain length — three successes in one turn all pass (bridging shape:
  approve → deposit → verify), and a refusal at step 2 refuses step 3.
- Unit: `activation: false` and `activation: undefined` both refuse the **first**
  call (so a stale or missing witness cannot open a chain).
- Unit: a dApp-supplied `activation: true` on the *request* object is ignored
  (only the envelope field counts).
- Integration (jsdom): a fake `navigator.userActivation` toggled around a
  `request()` call, through `content.js`'s real wrapper.
- Integration: linked mode — page client stamps, broker forwards, site SW
  enforces.
- Regression: the existing 30 floret tests (link, ethereum, delegation) still
  pass; the wallet-UI channel is unaffected.
- Manual: Chrome + Firefox — click-to-sign works; a `for(;;)` send loop is
  refused after one signature; a click → approve → bridge sequence completes;
  the same sequence with the second prompt declined stops at the decline.

## 9. Decisions (settled 2026-12-26)

1. **ERC-7710 is the zero-click path.** Confirmed for both open questions 1 and
   2: a valid, on-chain-enforced ERC-7715/7710 session redeems **with no
   activation at all**, and there is no "allow always" toggle — an origin that
   must sign unattended uses a delegated session, nothing else. See §2.
2. **Multiple signatures per activation, chained by success.** A dApp may sign
   several times in one microtask (bridging, approve+swap) only if each
   signature has a previous **successful** signature in the same microtask; a
   user rejection denies the rest of the chain, and the chain cannot open
   without a live activation. See §3. This supersedes "one per microtask".
3. **Batching.** A `wallet_sendCalls` batch counts as **one** operation for the
   chain (it is one user decision, one round-trip); whether its member calls
   were individually approved is the batch's own concern. EIP-5792 stays the
   preferred way to do several things at once, but is no longer the only way —
   a step-by-step chain is legal by rule 2.

## 10. Open follow-ups (deferred, not blocking)

- What counts as a "user rejection" in the host's error taxonomy, method by
  method (EIP-1193 `4001`, our `4100`, an aborted prompt) — must be pinned
  before UA-1 so `blocked` vs `unconfirmed` is deterministic. Proposal: a
  dedicated error class `UserRejected` set by the host at the point of refusal,
  not inferred from a code.
- Whether a chain may span an `await` boundary inside the extension's own
  message handling (the SW is a different realm than the page; the microtask
  epoch belongs to the host realm). The page edge returns its promise in one
  turn; the host re-derives its own epoch. Confirm the two epochs align in a
  live test.
