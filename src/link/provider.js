// Page-facing EIP-6963 adapter. The connector is supplied by the host so
// linked extensions and the website build share the exact same provider shim.
import { linkClient } from "./index.js";
export function installEip6963Provider({ connect, name = "floret", uuid = "floret-wallet", rdns = "xyz.floret" }) {
  let clientPromise;
  const client = () => clientPromise ??= Promise.resolve().then(connect);
  const provider = {
    request: async (request) => {
      const transport = await client();
      return transport.request({ type: "provider", request }).then((response) => {
        if (response && Object.hasOwn(response, "result")) return response.result;
        return response;
      });
    },
    on() {},
    removeListener() {},
  };
  const info = { uuid, name, icon: "data:image/svg+xml,<svg/>", rdns };
  const detail = Object.freeze({ info, provider });
  const announce = () => window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail }));
  window.addEventListener("eip6963:requestProvider", announce);
  announce();
  return { provider, close() { clientPromise?.then((transport) => transport.close?.()).catch(() => {}); } };
}

/** Connect a page provider to a MessagePort offered by the isolated content script. */
export function connectContentBridge({ windowLike = globalThis.window, timeoutMs = 3000 } = {}) {
  if (!windowLike || typeof MessageChannel === "undefined") throw new Error("MessageChannel is unavailable");
  const channel = new MessageChannel();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      channel.port1.close();
      channel.port2.close();
      reject(new Error("extension link timeout"));
    }, timeoutMs);
    channel.port1.addEventListener("message", (event) => {
      if (event.data?.floret === "link-ready") {
        clearTimeout(timer);
        resolve({ port: channel.port1 });
      } else if (event.data?.floret === "link-error") {
        clearTimeout(timer);
        channel.port1.close();
        reject(new Error(event.data.error ?? "extension link failed"));
      }
    });
    channel.port1.start();
    try { windowLike.postMessage({ source: "floret-page", type: "connect", version: 1 }, windowLike.location.origin, [channel.port2]); }
    catch (error) { clearTimeout(timer); channel.port1.close(); channel.port2.close(); reject(error); }
  }).then(({ port }) => linkClient(port));
}
