// Content script: announce the wallet's EIP-1193 provider to dApps via
// EIP-6963 (proxied to the service worker).
//
// The activation witness (PLAN-user-activation-gating.md §4.1) is stamped
// HERE, in the page's own window — the only place navigator.userActivation
// exists. It is built from (method, params) after the dApp has handed the
// request over, so a dApp cannot set `activation` or `turn` on it.

import { activationWitness } from "../../src/link/activation.js";

const provider = {
  request: (req) => {
    const method = req?.method;
    const params = req?.params;
    // Build the envelope ourselves: the dApp's own fields (including any
    // `activation` or `turn` it tries to smuggle) are discarded.
    const envelope = { type: "provider", request: { method, params } };
    const witness = activationWitness();
    if (witness.activation) envelope.activation = true;
    envelope.turn = witness.turn;
    return chrome.runtime.sendMessage(envelope).then((r) => {
      if (!r.ok) throw Object.assign(new Error(r.error), r.code == null ? {} : { code: r.code });
      return r.result;
    });
  },
  on() {}, removeListener() {},
};
const info = { uuid: "floret-6963", name: "floret", icon: "data:image/svg+xml,<svg/>", rdns: "xyz.floret" };
const detail = Object.freeze({ info, provider });
function announce() { window.dispatchEvent(new CustomEvent("eip6963:announceProvider", { detail })); }
window.addEventListener("eip6963:requestProvider", announce);
announce();
