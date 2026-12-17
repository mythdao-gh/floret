// Content script: announce the wallet's EIP-1193 provider to dApps via
// EIP-6963 (proxied to the service worker).
const provider = {
  request: (req) => chrome.runtime.sendMessage({ type: "provider", request: req }).then((r) => {
    if (!r.ok) throw Object.assign(new Error(r.error), r.code == null ? {} : { code: r.code });
    return r.result;
  }),
  on() {}, removeListener() {},
};
const info = { uuid: "floret-6963", name: "floret", icon: "data:image/svg+xml,<svg/>", rdns: "xyz.floret" };
const detail = Object.freeze({ info, provider });
function announce() { window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail })); }
window.addEventListener("eip6963:requestProvider", announce);
announce();
