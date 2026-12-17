// Shared presentation shim: standalone and website-linked hosts call the
// same mountWalletUi() implementation with different RPC transports.
import { linkClient } from "../../src/link/index.js";
import { mountWalletUi } from "../../src/runtime/frontend.js";

const port = chrome.runtime.connect({ name: "floret-popup" });
const client = linkClient(port);
const root = document.getElementById("root");
try {
  await mountWalletUi(root, (request) => client.request(request));
} catch (error) {
  root.textContent = `floret host unavailable: ${error.message}`;
}
