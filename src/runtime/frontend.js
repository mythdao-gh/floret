// Shared presentation shim used by both the extension popup and linked
// website. The host RPC transport is injected; the UI tree stays identical.
import { render, deserialize } from "../ui/vdom.js";

export async function mountWalletUi(root, request) {
  if (!root || typeof root.replaceChildren !== "function") throw new TypeError("a DOM root is required");
  const status = await request({ type: "status" });
  const response = await request({ type: "ui" });
  if (!response?.ui) throw new Error("wallet host returned no UI tree");
  const content = render(deserialize(response.ui));
  if (status.unlocked) {
    root.replaceChildren(content);
    return;
  }

  const document = root.ownerDocument ?? globalThis.document;
  const panel = document.createElement("section");
  const heading = document.createElement("h2");
  heading.textContent = "Unlock floret";
  const password = document.createElement("input");
  password.type = "password";
  password.autocomplete = "current-password";
  password.placeholder = "Wallet password";
  password.setAttribute("aria-label", "Wallet password");
  const unlock = document.createElement("button");
  unlock.type = "button";
  unlock.textContent = "Unlock saved wallet";
  const mnemonic = document.createElement("textarea");
  mnemonic.autocomplete = "off";
  mnemonic.placeholder = "Recovery phrase (only when importing a wallet)";
  mnemonic.setAttribute("aria-label", "Recovery phrase");
  const importWallet = document.createElement("button");
  importWallet.type = "button";
  importWallet.textContent = "Encrypt and import phrase";
  const feedback = document.createElement("p");
  feedback.setAttribute("role", "status");

  unlock.addEventListener("click", async () => {
    feedback.textContent = "";
    try {
      await request({ type: "unlockSaved", password: password.value });
      await mountWalletUi(root, request);
    } catch (error) { feedback.textContent = error.message; }
  });
  importWallet.addEventListener("click", async () => {
    feedback.textContent = "";
    try {
      await request({ type: "seal", mnemonic: mnemonic.value.trim(), password: password.value });
      await request({ type: "unlockSaved", password: password.value });
      mnemonic.value = "";
      password.value = "";
      await mountWalletUi(root, request);
    } catch (error) { feedback.textContent = error.message; }
  });
  panel.append(heading, password, unlock, mnemonic, importWallet, feedback);
  root.replaceChildren(content, panel);
}
