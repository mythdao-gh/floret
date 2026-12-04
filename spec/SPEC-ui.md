# SPEC-ui — the UI surface + QR scheme handler registry

Self-contained.

## Surface

A modular UI: a DOM surface (single-file web UI) and a virtual DOM
(`vnode(tag, props, ...children)`) for the extension, so the popup and the
service worker share one actual UI. Modules render via a granted capability.

## QR scheme handlers (nestable)

- `registerQrScheme(prefix, handler)` — a handler
  `(payload, route) → result | {next: prefix, payload}`.
- `routeQr(payload)` — route a scanned payload through the registry. A
  handler returning `{next, payload}` defers to a nested handler (e.g.
  `floret:` → `ethereum:`), bounded to 16 levels. Unhandled payloads
  return `{handled:false}`.
