import { createWalletHost } from "../src/runtime/wallet-host.js";
import { servePort } from "../src/link/index.js";
import { loadSealedStore, saveSealedStore } from "./src/storage.js";

const host = createWalletHost({ storage: { load: loadSealedStore, save: saveSealedStore } });

self.addEventListener("message", (event) => {
  const data = event.data;
  const port = event.ports?.[0];
  if (data?.floret !== "link-connect" || data.version !== 1 || !port) return;
  const origin = event.source?.url ? new URL(event.source.url).origin : null;
  if (origin !== self.location.origin) {
    port.postMessage({ floret: "link-error", error: "cross-origin host connections are not allowed" });
    port.close();
    return;
  }
  servePort(port, (request) => host(request, { origin }));
  port.postMessage({ floret: "link-ready", version: 1 });
});
