// Standalone wallet host. It uses the same RPC handler as the website SW;
// only the transport adapter differs.
import { createWalletHost } from "../../src/runtime/wallet-host.js";
import { servePort } from "../../src/link/index.js";

const storage = {
  async load() {
    const data = await chrome.storage.local.get("floret.encryptedStore");
    return data["floret.encryptedStore"] ?? null;
  },
  async save(store) {
    await chrome.storage.local.set({ "floret.encryptedStore": store });
  },
};
const host = createWalletHost({ storage });
const isPopup = (sender) => sender?.id === chrome.runtime.id && sender.url === chrome.runtime.getURL("popup.html");
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const origin = /^(https?:\/\/)/.test(sender.origin ?? "") ? sender.origin : undefined;
  // A dApp origin may use provider requests and the ERC-7710 redemption path
  // (whose grant is verified by the host, PLAN §2). Everything else is UI-only.
  const fromOrigin = msg?.type === "provider" || msg?.type === "redeemDelegation";
  if (!isPopup(sender) && (!origin || !fromOrigin)) {
    reply({ ok: false, error: "operation is restricted to the wallet UI", code: 4100 });
    return false;
  }
  host(msg, { origin }).then((result) => reply({ ok: true, ...result }))
    .catch((error) => reply({ ok: false, error: String(error?.message ?? error), code: error?.code }));
  return true;
});
chrome.runtime.onConnect.addListener((port) => {
  if (port.name !== "floret-popup" || !isPopup(port.sender)) return;
  servePort(port, host);
});
