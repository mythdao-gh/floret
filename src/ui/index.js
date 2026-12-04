// ui — the modular UI interface (a DOM surface + a virtual DOM for the
// extension), exposable to modules as a capability, with QR emit/scan and an
// arbitrarily nestable scheme-handler registry.
export class Ui {
  constructor() {
    this.qrHandlers = new Map();  // scheme prefix → handler
  }

  /** Render a module's view into the shared surface (DOM or vDOM node). */
  mount(node, render) { /* host-provided; the capability is the surface */ }

  // --- QR emission + scanning, with nestable scheme handlers ---

  /** Register a QR scheme handler. `handler(payload, route)` where `route`
   *  lets a handler defer to a nested handler for a sub-scheme. */
  registerQrScheme(prefix, handler) { this.qrHandlers.set(prefix, handler); return this; }

  /** Route a scanned QR payload through the handler registry. Handlers may
   *  nest: a handler returns { next: "subscheme", payload } to defer deeper. */
  async routeQr(payload) {
    let current = payload; let depth = 0;
    while (depth++ < 16) {  // bounded nesting
      const handler = this.#match(current);
      if (!handler) return { handled: false, payload: current };
      const out = await handler(current, (p) => this.routeQr(p));  // nested route capability
      if (!out?.next) return { handled: true, result: out };
      current = out.payload ?? current;
    }
    return { handled: false, error: "max nesting" };
  }
  #match(payload) {
    for (const [prefix, h] of this.qrHandlers) if (payload.startsWith(prefix)) return h;
    return null;
  }
}

/** A minimal virtual DOM node shared between the popup and the service worker. */
export function vnode(tag, props, ...children) { return { tag, props: props ?? {}, children }; }
