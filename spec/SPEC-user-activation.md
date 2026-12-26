# SPEC-user-activation — the signing/sending gate

Self-contained: reimplement floret's user-activation gate from this doc alone.
Design rationale and decisions: `PLAN-user-activation-gating.md`.

The wallet is permissionless — no allowlist, no per-site prompt. Instead a
signing/sending request is served only with the browser's own consent signal
(transient user activation) and only as a chain of successful operations.

## Gated methods

Exactly these need consent:

```
eth_sendTransaction  eth_signTransaction  eth_sign  personal_sign
eth_signTypedData  eth_signTypedData_v3  eth_signTypedData_v4
wallet_sendCalls
wallet_requestExecutionPermissions  wallet_revokeExecutionPermission
```

Reads (`eth_accounts`, `eth_requestAccounts`, `eth_chainId`, `net_version`,
`wallet_getCapabilities`, `wallet_getSupportedExecutionPermissions`,
`wallet_getGrantedExecutionPermissions`, `eth_getBalance`, …) and the trusted
wallet-UI channel are **never** gated.

## The witness

A provider request carries two page-edge fields in its envelope:

- `activation: true` — present only when the page's
  `navigator.userActivation.isActive === true` at request time;
- `turn: number` — the page's microtask turn (a counter bumped once a microtask
  drains; all requests in one microtask share it).

Both are stamped by the **page edge** (content script or website client) after
the dApp hands the request over. They are never read from the dApp's request
object: a dApp that supplies `activation` or `turn` has them ignored.

`navigator.userActivation` is a window state, absent in workers — hence the
edge. If it is missing (old browser, worker), `activation` is absent and the
request is refused: fail closed.

## The chain

The host keeps one chain per `(origin, turn)`:

1. the **first** gated request needs `activation: true`;
2. each **later** gated request needs the previous one to have **succeeded**;
3. a **user rejection** blocks the rest of the turn (`blocked` outranks a live
   activation — a still-active window cannot revive a chain the user ended);
4. a **non-user failure** (RPC error, reverted tx) does not block, but only an
   **identical retry** (same method and params) is allowed in that turn — an
   error is never a pivot to another call;
5. the chain ends at the microtask boundary; the next turn needs activation
   again.

Refusals use code **4100** (`unauthorized`), not 4001: nothing was rejected by
the user, the request had no consent behind it.

A **user rejection** is an explicit marker (a `UserRejected` error), not a
numeric code — the Ethereum module also throws 4001 for "unknown account",
which is not a refusal and must not break a chain.

## Zero-click: ERC-7710

`redeemDelegation` is the one ungated signing path, and only when a
host-verified, on-chain-enforced grant backs it:

- the host supplies `delegationForOrigin(origin)` returning
  `{ verifiedOnChain: true, transport }` only for a grant the chain can enforce
  (the delegation manager reverts past the cap);
- with no such grant, the redemption is refused (4100) and never falls back to
  an ordinary send;
- an ungated redemption neither opens nor extends the chain.

`wallet_requestExecutionPermissions` / `wallet_revokeExecutionPermission`
(grant creation/revocation) are **gated** — that is where consent is consumed.

## Test surface

- `isGatedMethod` table (every method above, plus reads).
- first call without activation → 4100; with activation → allowed;
- a dApp-supplied `activation`/`turn` is ignored;
- chain: a second/third call in the same turn succeeds without activation after
  a success; a different turn needs activation again;
- user rejection blocks the turn (live activation cannot revive it);
- non-user error allows an identical retry, refuses a different call;
- `redeemDelegation`: refused with no verified grant, allowed with one;
- page-edge witness: `activationWitness()` reads `navigator.userActivation`,
  the provider stamps the envelope, `providerFromLink` stamps it too.
