// The wallet host: runs in the MV3 service worker. Owns the Loader, the
// hostkey store, and the EIP-1193 provider; serves the popup over the
// runtime message bus with serialized vnodes. SES eval is polyfilled by the
// interpreter (MV3 CSP forbids native eval/new Function).
import { Loader, Keybox, sealStore, openStore, ethereumModule, transactionsModule, eip1193Module, eip6963Module, TxTx, vnode, serialize } from "../../src/index.js";

const loader = new Loader();
let wallet = null;   // { chain, provider } — unlocked after the user enters the password

function unlock(store, password) {
  const obj = openStore(store, password);
  const keybox = new Keybox(obj.mnemonic);
  const chain = loader.load("ethereum", ethereumModule, { subkey: keybox.derive("m/44'/60'/0'/0/0") });
  const txs = loader.load("transactions", transactionsModule, { chain, txtx: new TxTx() });
  const provider = eip1193Module({ chain, chainId: 1 });
  loader.exposeApi("eip1193", "ethereum", true);
  wallet = { chain, txs, provider };
  return { address: chain.address };
}

function uiVnodes() {
  return vnode("div", { class: "floret" },
    vnode("h1", {}, "floret"),
    vnode("p", { class: "address" }, wallet ? wallet.chain.address : "locked"));
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  (async () => {
    try {
      switch (msg.type) {
        case "unlock": reply({ ok: true, ...unlock(msg.store, msg.password) }); break;
        case "seal": reply({ ok: true, store: Array.from(sealStore({ mnemonic: msg.mnemonic, modules: ["ethereum"] }, msg.password)) }); break;
        case "ui": reply({ ok: true, ui: serialize(uiVnodes()) }); break;
        case "provider": {
          if (!wallet) throw new Error("locked");
          reply({ ok: true, result: await wallet.provider.request(msg.request) });
          break;
        }
        default: reply({ ok: false, error: "unknown message" });
      }
    } catch (e) { reply({ ok: false, error: String(e.message ?? e) }); }
  })();
  return true;   // async reply
});
