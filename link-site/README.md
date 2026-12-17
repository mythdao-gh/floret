# floret website host integration

`sw.js` is the website-owned wallet host entry point. Deploy the bundled
`floret-sw.js` and `floret-client.js` from `extension/out/website/` at the
configured wallet path (defaults `/floret/floret-sw.js` and scope `/floret/`),
or set `FLORET_SERVICE_WORKER_URL` and `FLORET_SERVICE_WORKER_SCOPE` before
loading the client. Serve the worker from the same origin. It persists only the encrypted hostkey byte array in same-origin
IndexedDB. `client.js` registers the worker on first use and exposes the
MessageChannel-backed EIP-6963 shim plus `floretRequest()` for trusted wallet
UI operations (`seal`, `unlockSaved`, `status`, `ui`).

The host runs under the website origin's security boundary: serve only trusted
code, use a restrictive CSP, and do not load third-party scripts in the wallet
UI origin. A linked extension build contains no wallet host and cannot access
hostkey data; it only brokers same-origin MessagePorts.
