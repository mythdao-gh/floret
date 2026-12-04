# SPEC-loader — module manifest, capability injection, permission-exposed API

Self-contained.

## Model

A module runs in a SES `Compartment` with ONLY its granted capabilities
(no ambient authority). The loader:

- `load(name, factory, caps)` — run `factory(caps)` (frozen caps) in the
  compartment; the returned object is the module's exposed API.
- `exposeApi(apiName, moduleName, grant)` — register the module's API
  behind a permission; reachable only when granted (granted once,
  revocable).
- `requestApi(apiName) → api` — throws "permission not granted" unless
  granted. `revoke(apiName)` removes access.

## Capability discipline

A module receives exactly the caps it was granted (a SubkeyHandle, a UI
surface, a network handle). It cannot reach other modules' caps or the
host globals beyond the SES primordials. In the MV3 extension, SES's
`eval`/`new Function` need is met by a JS interpreter; on the web UI,
native SES lockdown is used.
