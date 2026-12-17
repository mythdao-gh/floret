import { test } from "node:test";
import assert from "node:assert/strict";
import { MessageChannel } from "node:worker_threads";
import { LINK_VERSION, connectServiceWorker, linkClient, servePort } from "../src/link/index.js";
import { createWalletHost } from "../src/runtime/wallet-host.js";

test("link MessageChannel request/response supports concurrency and preserves errors", async () => {
  const { port1, port2 } = new MessageChannel();
  servePort(port1, async ({ value, fail }) => {
    if (fail) throw Object.assign(new Error("denied"), { code: 4001 });
    await new Promise((resolve) => setTimeout(resolve, value === 1 ? 10 : 0));
    return value * 2;
  });
  const client = linkClient(port2);
  assert.deepEqual(await Promise.all([
    client.request({ value: 1 }),
    client.request({ value: 2 }),
  ]), [2, 4]);
  await assert.rejects(client.request({ fail: true }), (error) => error.message === "denied" && error.code === 4001);
  client.close();
  port1.close();
});

test("same RPC envelope works over extension runtime ports", async () => {
  function pair() {
    const leftSet = new Set(), rightSet = new Set();
    const left = {
      onMessage: { addListener: (fn) => leftSet.add(fn), removeListener: (fn) => leftSet.delete(fn) },
      postMessage: (message) => { for (const fn of rightSet) fn(message); },
    };
    const right = {
      onMessage: { addListener: (fn) => rightSet.add(fn), removeListener: (fn) => rightSet.delete(fn) },
      postMessage: (message) => { for (const fn of leftSet) fn(message); },
    };
    return [left, right];
  }
  const [hostPort, clientPort] = pair();
  servePort(hostPort, async (request) => ({ echoed: request.type }));
  const client = linkClient(clientPort);
  assert.deepEqual(await client.request({ type: "status" }), { echoed: "status" });
  client.close();
});

test("page connects to the active service worker through a transferred MessagePort", async () => {
  const worker = {
    postMessage(message, ports) {
      assert.deepEqual(message, { floret: "link-connect", version: LINK_VERSION });
      servePort(ports[0], async (request) => ({ echoed: request.type }));
      ports[0].postMessage({ floret: "link-ready", version: LINK_VERSION });
    },
  };
  const client = await connectServiceWorker({
    navigatorLike: { serviceWorker: { ready: Promise.resolve({ active: worker }) } },
  });
  assert.deepEqual(await client.request({ type: "status" }), { echoed: "status" });
  client.close();
});

test("same wallet host handles shared frontend RPC and persistent encrypted store", async () => {
  let saved = null;
  const storage = { async load() { return saved; }, async save(value) { saved = value; } };
  const host = createWalletHost({ storage });
  assert.deepEqual(await host({ type: "status" }), { unlocked: false, address: null });
  const sealed = await host({
    type: "seal", password: "offline-test-password",
    mnemonic: "test test test test test test test test test test test junk",
  });
  assert.ok(Array.isArray(sealed.store));
  assert.deepEqual(saved, sealed.store);
  const unlocked = await host({ type: "unlockSaved", password: "offline-test-password" });
  assert.match(unlocked.address, /^0x[0-9a-fA-F]{40}$/);
  assert.deepEqual(await host({ type: "status" }), { unlocked: true, address: unlocked.address });
  const accounts = await host({ type: "provider", request: { method: "eth_accounts" } });
  assert.deepEqual(accounts.result, [unlocked.address]);
  await assert.rejects(host({ type: "unlockSaved", password: "wrong" }), /invalid tag|decrypt/i);
});

test("host fails clearly for absent saved storage and validates seal inputs", async () => {
  const host = createWalletHost({ storage: { async load() { return null; }, async save() {} } });
  await assert.rejects(host({ type: "unlockSaved", password: "pw" }), /no saved wallet store/);
  await assert.rejects(host({ type: "seal", mnemonic: "", password: "" }), /required/);
});

test("execution permission RPC uses the transport origin, not a request field", async () => {
  const seen = [];
  const host = createWalletHost({ executionPermissionsForOrigin(origin) {
    seen.push(origin);
    return async ({ method }) => method;
  } });
  const password = "test-only-password";
  const { store } = await host({ type: "seal", mnemonic: "test test test test test test test test test test test junk", password });
  await host({ type: "unlock", store, password });
  const method = "wallet_getSupportedExecutionPermissions";
  const message = { type: "provider", request: { method }, origin: "https://spoof.example" };
  assert.deepEqual(await host(message), { result: {} });
  const { port1, port2 } = new MessageChannel();
  servePort(port1, (request) => host(request, { origin: "https://wallet.example" }));
  const client = linkClient(port2);
  try {
    assert.deepEqual(await client.request(message), { result: method });
    assert.deepEqual(seen, ["https://wallet.example"]);
  } finally {
    client.close();
    port1.close();
  }
});

test("link protocol has stable version", () => assert.equal(LINK_VERSION, 1));
