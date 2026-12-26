// Transport-neutral floret link protocol.
// Both the MV3 service worker and a website service worker expose the same
// request handler over this protocol. Only the transport (runtime messaging
// or MessageChannel) changes.

import { activationWitness } from "./activation.js";

export const LINK_VERSION = 1;

function nextId() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

/** Expose an async request handler on a MessagePort. */
export function servePort(port, handler) {
  if (!port || typeof port.postMessage !== "function") throw new TypeError("a MessagePort is required");
  const onMessage = async (event) => {
    const msg = event.data ?? event;
    if (msg?.floret !== "link" || msg.version !== LINK_VERSION || !msg.id) return;
    try {
      const result = await handler(msg.request);
      port.postMessage({ floret: "link-response", version: LINK_VERSION, id: msg.id, ok: true, result });
    } catch (error) {
      port.postMessage({
        floret: "link-response", version: LINK_VERSION, id: msg.id, ok: false,
        error: String(error?.message ?? error), code: error?.code,
      });
    }
  };
  const removeListener = addPortListener(port, onMessage);
  port.start?.();
  return removeListener;
}

/** Create a request client over a MessagePort. */
export function linkClient(port) {
  const pending = new Map();
  const onMessage = (event) => {
    const msg = event.data ?? event;
    if (msg?.floret === "link-error") {
      for (const { reject } of pending.values()) reject(new Error(msg.error ?? "link failed"));
      pending.clear();
      return;
    }
    if (msg?.floret !== "link-response" || msg.version !== LINK_VERSION) return;
    const item = pending.get(msg.id);
    if (!item) return;
    pending.delete(msg.id);
    if (msg.ok) item.resolve(msg.result);
    else item.reject(Object.assign(new Error(msg.error), msg.code == null ? {} : { code: msg.code }));
  };
  const removeListener = addPortListener(port, onMessage);
  port.start?.();
  return {
    request(request) {
      const id = nextId();
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        try { port.postMessage({ floret: "link", version: LINK_VERSION, id, request }); }
        catch (error) { pending.delete(id); reject(error); }
      });
    },
    close() {
      for (const { reject } of pending.values()) reject(new Error("link closed"));
      pending.clear();
      removeListener();
      if (port.close) port.close();
      else port.disconnect?.();
    },
  };
}

function addPortListener(port, listener) {
  if (port.addEventListener) {
    port.addEventListener("message", listener);
    return () => port.removeEventListener("message", listener);
  }
  if (port.onMessage?.addListener) {
    const wrapped = (data) => listener({ data });
    port.onMessage.addListener(wrapped);
    return () => port.onMessage.removeListener(wrapped);
  }
  port.onmessage = listener;
  return () => { if (port.onmessage === listener) port.onmessage = null; };
}

/** Make a MessageChannel-backed EIP-1193 provider. */
export function providerFromLink(port) {
  const client = linkClient(port);
  return {
    request: async (request) => {
      // Page-edge activation witness (PLAN §4.1): built here after the dApp
      // handed the request over, so it cannot be forged by the request object.
      const envelope = { type: "provider", request: { method: request?.method, params: request?.params } };
      const witness = activationWitness();
      if (witness.activation) envelope.activation = true;
      envelope.turn = witness.turn;
      const response = await client.request(envelope);
      return response.result;
    },
    close: () => client.close(),
  };
}

/**
 * Connect a page to a same-origin service worker. The worker receives a port
 * through the initial MessageChannel transfer and remains the sole wallet
 * host. Returns the shared frontend RPC client.
 */
export async function connectServiceWorker({ navigatorLike = globalThis.navigator, timeoutMs = 2500 } = {}) {
  if (!navigatorLike?.serviceWorker) throw new Error("service workers are unavailable");
  let readyTimer;
  const registration = await Promise.race([
    navigatorLike.serviceWorker.ready,
    new Promise((_, reject) => { readyTimer = setTimeout(() => reject(new Error("service worker readiness timeout")), timeoutMs); }),
  ]).finally(() => clearTimeout(readyTimer));
  const worker = registration.active ?? navigatorLike.serviceWorker.controller;
  if (!worker) throw new Error("service worker is not controlling this page");
  const channel = new MessageChannel();
  const ready = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      channel.port1.close();
      channel.port2.close();
      reject(new Error("service worker link timeout"));
    }, timeoutMs);
    channel.port1.addEventListener("message", (event) => {
      if (event.data?.floret === "link-ready") { clearTimeout(timer); resolve(); }
      if (event.data?.floret === "link-error") { clearTimeout(timer); reject(new Error(event.data.error)); }
    });
    channel.port1.start();
  });
  try {
    worker.postMessage({ floret: "link-connect", version: LINK_VERSION }, [channel.port2]);
    await ready;
    return linkClient(channel.port1);
  } catch (error) {
    channel.port1.close();
    channel.port2.close();
    throw error;
  }
}
