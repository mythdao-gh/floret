import { test } from "node:test";
import assert from "node:assert";
import { sealStore, openStore, exportStore, importStore } from "../src/hostkey/index.js";
import { Loader } from "../src/loader/index.js";
import { TxTx, toUserOp, toSafeCall, viaErc8009 } from "../src/txtx/index.js";
import { Ui } from "../src/ui/index.js";

test("hostkey: seal/open round-trip; tamper detected; wrong password rejected", () => {
  const store = { mnemonic: "test test test test test test test test test test test junk", modules: ["ethereum"] };
  const blob = sealStore(store, "hunter2");
  assert.deepEqual(openStore(blob, "hunter2"), store);
  assert.throws(() => openStore(blob, "wrong"), /invalid tag|MAC|decrypt/i);
  blob[blob.length - 1] ^= 1;  // tamper
  assert.throws(() => openStore(blob, "hunter2"), /invalid tag|MAC|decrypt/i);
  // export/import round-trip
  assert.deepEqual(openStore(importStore(exportStore(sealStore(store, "hunter2"))), "hunter2"), store);
});

test("loader: capability grant + permission-gated API", () => {
  const l = new Loader();
  const api = l.load("ethereum", (caps) => ({ address: "0x" + caps.subkey.publicKey.length.toString(16) }), { subkey: { publicKey: new Uint8Array(33) } });
  l.exposeApi("eth_accounts", "ethereum", true);
  assert.equal(l.requestApi("eth_accounts"), api);
  l.exposeApi("eth_sign", "ethereum", false);
  assert.throws(() => l.requestApi("eth_sign"), /permission not granted/);
  l.revoke("eth_accounts");
  assert.throws(() => l.requestApi("eth_accounts"), /permission not granted/);
});

test("txtx: raw tx → UserOp → ERC-8009 wrapper pipeline", () => {
  const t = new TxTx().use(toUserOp("0xENTRY", "0xSENDER")).use(viaErc8009("0xROUTER"));
  const out = t.rewrite({ to: "0xTO", data: "0xdeadbeef", gasLimit: 21000 });
  assert.equal(out.kind, "erc8009");           // the wrapper wrapped the UserOp
  assert.equal(out.router, "0xROUTER");
  assert.equal(out.inner.kind, "userop");      // the inner was rewritten to a UserOp first
  const safe = new TxTx().use(toSafeCall("0xSAFE")).rewrite({ to: "0xTO", data: "0x" });
  assert.equal(safe.kind, "safe"); assert.equal(safe.safe, "0xSAFE");
});

test("ui: nestable QR scheme handlers", async () => {
  const ui = new Ui();
  ui.registerQrScheme("ethereum:", async (p) => ({ kind: "payment", payload: p }));
  ui.registerQrScheme("floret:", async (p, route) => ({ next: "ethereum:", payload: p.replace("floret:", "ethereum:") }));
  const direct = await ui.routeQr("ethereum:0xabc");
  assert.equal(direct.result.kind, "payment");
  const nested = await ui.routeQr("floret:0xabc");  // floret: defers to ethereum:
  assert.equal(nested.result.kind, "payment");
  const unhandled = await ui.routeQr("unknown:xyz");
  assert.equal(unhandled.handled, false);
});
