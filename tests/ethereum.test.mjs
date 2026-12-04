import { test } from "node:test";
import assert from "node:assert";
import { Keybox, ethereumModule, transactionsModule, eip1193Module, eip6963Module, TxTx, toUserOp, viaErc8009 } from "../src/index.js";
import { verifyMessage } from "ethers";

const MNEMONIC = "test test test test test test test test test test test junk";  // hardhat's
const chain = ethereumModule({ subkey: new Keybox(MNEMONIC).derive("m/44'/60'/0'/0/0") });

test("ethereum module: address is hardhat account 0", () => {
  assert.equal(chain.address, "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266");
});

test("ethereum module: personal_sign round-trips", async () => {
  const sig = await chain.signMessage("hello floret");
  assert.equal(verifyMessage("hello floret", sig), chain.address);
});

test("transactions module: txtx rewrite applies; sign is offline", async () => {
  const txtx = new TxTx().use(toUserOp("0xENTRY", chain.address));
  const txModule = transactionsModule({ chain, txtx });
  const built = txModule.build({ to: "0xTO", data: "0xdead" });
  assert.equal(built.kind, "userop");
  const signed = await txModule.sign({ to: "0xTO", data: "0xdead" });
  assert.equal(signed.kind, "userop");   // rewritten form signed at submission
  // no txtx: a plain tx signs offline into a serialized blob
  const plain = transactionsModule({ chain });
  const blob = await plain.sign({ to: chain.address, data: "0x", nonce: 0, gasLimit: 21000, gasPrice: 1n, chainId: 31337 });
  assert.ok(String(blob).startsWith("0x02") || String(blob).startsWith("0xf8") || String(blob).startsWith("0x"));
});

test("eip1193: accounts, chainId, personal_sign, txtx-aware sendTransaction", async () => {
  const sent = [];
  const mockChain = { ...chain, sendTransaction: (tx) => { sent.push(tx); return "0xhash"; } };
  const p = eip1193Module({ chain: mockChain, chainId: 31337, txtx: new TxTx().use(viaErc8009("0xROUTER")) });
  assert.deepEqual(await p.request({ method: "eth_accounts" }), [mockChain.address]);
  assert.equal(await p.request({ method: "eth_chainId" }), "0x7a69");
  const sig = await p.request({ method: "personal_sign", params: ["0x6869", mockChain.address] });
  assert.ok(sig.startsWith("0x"));
  await p.request({ method: "eth_sendTransaction", params: [{ to: "0xTO", data: "0x" }] });
  assert.equal(sent[0].kind, "erc8009");   // the txtx wrapper applied before send
  await assert.rejects(p.request({ method: "eth_unsupported" }), /unsupported method/);
});

test("eip6963: announces and answers requests", () => {
  const events = [];
  const target = {
    dispatchEvent: (e) => events.push(e.type),
    addEventListener: (t, fn) => target._l = fn,
    removeEventListener: () => {},
  };
  target.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };
  const m = eip6963Module({ provider: {}, info: { uuid: "floret", name: "floret", icon: "", rdns: "xyz.floret" } });
  const stop = m.announce(target);
  assert.deepEqual(events, ["eip6963:announceProvider"]);
  target._l();   // a dApp requests providers
  assert.equal(events.length, 2);
  stop();
});
