# SPEC-link — floret host transport and linked extension

Version 1. Self-contained wire contract for connecting a floret frontend to a
wallet host. Standalone extension and linked website builds MUST use this same
RPC envelope and request schema.

## Security boundary

- A host owns the wallet, decrypted mnemonic, keybox, and provider. A linked
  extension is a transport bridge only; it MUST NOT receive the encrypted
  store, password, mnemonic, or private keys.
- The linked website's same-origin service worker is the preferred host. It
  stores only the hostkey-encrypted blob in IndexedDB. Plaintext wallet state
  exists only while that worker is handling requests/unlocked.
- A website deployment MUST serve the service worker from its own origin and
  restrict it to the floret app's path scope. Registration is best-effort;
  the frontend MUST clearly report no-host rather than claiming an unlock or
  signing succeeded.
- The page-to-content-script bridge accepts only same-window, same-origin
  messages and uses transferred MessagePorts. The linked bridge forwards only
  `provider` requests (method must be a string), never frontend control RPC.
  The website service worker accepts only clients from its own origin. All
  signing/provider requests still require an unlocked wallet and chain-module
  validation.

## MessagePort framing

Request:

```json
{"floret":"link","version":1,"id":"opaque-request-id","request":{"type":"status"}}
```

Success:

```json
{"floret":"link-response","version":1,"id":"opaque-request-id","ok":true,"result":{}}
```

Failure:

```json
{"floret":"link-response","version":1,"id":"opaque-request-id","ok":false,"error":"locked","code":4001}
```

Unknown versions, missing ids, and malformed envelopes are ignored. Requests
may be concurrent and responses may arrive in any order; clients match by id.
Closing a port rejects pending local requests. A host never logs request
payloads, passwords, or key material.

## Host RPC

- `{"type":"status"}` -> `{unlocked:boolean,address:string|null}`
- `{"type":"unlock","store":number[],"password":string}` -> `{address}`;
  `store` may be omitted only when the host has persistent storage.
- `{"type":"unlockSaved","password":string}` -> `{address}`; loads the
  persisted encrypted blob and fails if none exists. Password must be
  non-empty.
- `{"type":"seal","mnemonic":string,"password":string}` ->
  `{store:number[]}`; both fields must be non-empty strings. The host persists
  the encrypted blob when persistent storage is configured.
- `{"type":"ui"}` -> `{ui:SerializedVNode}`. The shared frontend asks
  `status`; when locked it offers password unlock for an existing saved blob
  and import via a recovery phrase (seal then unlock). The phrase field is
  cleared immediately after successful import.
- `{"type":"provider","request":{"method":string,"params":[]},"activation"?:true,"turn"?:number}`
  -> `{result:any}`; errors preserve an optional numeric `code` such as EIP-1193
  4001/4100/4200.

### User-activation gate (signing and sending)

The wallet stays permissionless — no allowlist, no per-site prompt — and inherits
the browser's consent signal instead (PLAN-user-activation-gating.md).

- Gated methods: `eth_sendTransaction`, `eth_signTransaction`, `eth_sign`,
  `personal_sign`, `eth_signTypedData`, `eth_signTypedData_v3`,
  `eth_signTypedData_v4`, `wallet_sendCalls`,
  `wallet_requestExecutionPermissions`, `wallet_revokeExecutionPermission`.
  Reads and the trusted wallet-UI channel are never gated.
- `activation` and `turn` are stamped by the **page edge** (the content script
  or the website client), after the dApp hands the request over. They are never
  read from the dApp's request object; a dApp that supplies either is ignored.
  `activation` is true only when `navigator.userActivation.isActive === true`;
  `turn` is a counter bumped once the page microtask drains.
- The host keeps one **signature chain** per (origin, turn):
  1. the first gated request needs `activation:true`;
  2. each later gated request needs the previous one to have **succeeded**;
  3. a **user rejection** blocks the rest of the turn (`blocked` outranks a live
     activation — a still-active window cannot revive a chain the user ended);
  4. a **non-user failure** (RPC error, reverted tx) allows only an identical
     retry (same method and params) in the same turn, never a pivot;
  5. the chain ends at the microtask boundary; the next turn needs activation
     again.
- Refusals use code **4100** (`unauthorized`), not 4001: nothing was rejected by
  the user, the request had no consent behind it. `activation:false` and a
  missing witness both refuse.
- **ERC-7710 is the one zero-click path.** `{"type":"redeemDelegation",...}`
  is ungated only when a host-verified, on-chain-enforced grant backs it; with
  no such grant it is refused (4100) and never falls back to an ordinary send.
  Ungated redemptions neither open nor extend the chain.

Only `provider.request` is exposed to dApps. `seal`, `unlock`, `unlockSaved`,
`status`, and `ui` are frontend-control operations, never forwarded from an
untrusted dApp's injected-provider interface.

## Connection topology

### Standalone extension

The MV3 service worker creates the shared wallet host. Popup/content-script
clients connect through browser extension runtime ports/messages. The wallet
host implementation is identical to website mode. Its storage adapter keeps
only the encrypted hostkey byte array in `chrome.storage.local`.

### Linked extension + website

1. The website page tries `navigator.serviceWorker.register('/floret-sw.js',
   {type:'module'})`, then waits for control/readiness. This same-origin worker
   owns the wallet host and IndexedDB adapter.
2. The page creates a `MessageChannel`, transfers one port to the active
   service worker with `{floret:'link-connect',version:1}`, and receives
   `{floret:'link-ready',version:1}` on the other port.
3. If the page client is not available, the linked extension content script
   may broker a page MessagePort to the website's service worker. The broker
   forwards bytes only; it cannot inspect/alter wallet state. If no website
   service worker controls the page, it reports `link-error`.
4. Website UI controls use the same RPC and frontend shim. EIP-6963 announces
   the same minimal provider shim. The website worker is preferred so it can
   keep state and continue permitted background tasks; the extension is not
   an alternate wallet host in linked mode.

The standalone and linked artifacts coexist as separate build variants and
both are packageable as Chromium/Firefox store zips and sideload directories.
The linked extension requests only `activeTab` and `scripting`; its popup
injects the bridge into the user-selected HTTP(S) tab only after an explicit
button click. It MUST NOT request all-sites host permissions or declare an
always-on content script. A user should not install both provider-announcing
builds for the same origin.

## Persistence and lifecycle

The persisted value is the opaque encrypted hostkey blob (byte array), never
an unlocked key. IndexedDB is scoped to the website origin. Service worker
termination may discard unlocked state; clients must tolerate reconnect and
locked status. Sites needing longer unlock persistence must explicitly add a
secure user-approved mechanism; the protocol does not persist passwords or
plaintext keys.

## Compatibility

The integer `version` is a breaking-wire-version gate. Additive optional
request fields may be introduced within v1; changed semantics or response
shape requires a new version. Implementations MUST test both standalone
runtime-port and browser `MessageChannel` transports against identical host
RPC vectors.

## Website service-worker deployment

The default bundled client registers `/floret/floret-sw.js` with scope
`/floret/`. Deploy the website UI, client bundle, and worker under that path.
An embedder may set `globalThis.FLORET_SERVICE_WORKER_URL` and
`globalThis.FLORET_SERVICE_WORKER_SCOPE` before importing the client, provided
the worker remains same-origin and its scope is permitted by the server's
`Service-Worker-Allowed` policy. On first registration, the worker may not
control the current document; the client waits briefly for `controllerchange`
and retries. A reload may be required by browser lifecycle rules.
