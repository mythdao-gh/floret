import { connectServiceWorker } from "../src/link/index.js";
import { mountWalletUi } from "../src/runtime/frontend.js";
import { installEip6963Provider, connectContentBridge } from "../src/link/provider.js";

let transport;
async function connectHost() {
  if (transport) return transport;
  if (!navigator.serviceWorker) throw new Error("service workers are unavailable");
  const swUrl = globalThis.FLORET_SERVICE_WORKER_URL ?? "/floret/floret-sw.js";
  const scope = globalThis.FLORET_SERVICE_WORKER_SCOPE ?? "/floret/";
  try { await navigator.serviceWorker.register(swUrl, { type: "module", scope }); } catch { /* optional; existing SW or extension may host */ }
  try { transport = await connectServiceWorker(); return transport; } catch (firstError) {
    // A newly registered service worker does not control the first load until
    // navigation. Reconnect after controlchange instead of failing eagerly.
    await new Promise((resolve) => {
      const timer = setTimeout(resolve, 1200);
      navigator.serviceWorker.addEventListener("controllerchange", () => { clearTimeout(timer); resolve(); }, { once: true });
    });
    try { transport = await connectServiceWorker(); return transport; } catch { /* try linked-extension broker below */ }
    // The linked extension may broker to this site's SW if the page has not
    // yet gained control. On first visit the page should reload after install.
    try {
      transport = await connectContentBridge();
      return transport;
    } catch { throw firstError; }
  }
}

const linked = installEip6963Provider({ connect: connectHost });

// Trusted website wallet UI calls this. Do not pass it to dApps.
export async function floretRequest(request) {
  const host = await connectHost();
  return host.request(request);
}

export async function mountFloret(root) {
  const host = await connectHost();
  return mountWalletUi(root, (request) => host.request(request));
}
export { linked as floretProvider };
