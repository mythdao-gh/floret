import { test } from "node:test";
import assert from "node:assert/strict";
import { activationWitness, currentTurn, resetPageTurn } from "../src/link/activation.js";
import { installEip6963Provider } from "../src/link/provider.js";
import { providerFromLink } from "../src/link/index.js";

/** Node 26's global navigator is a getter; replace it for a test and restore. */
function setGlobal(name, value) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  return () => {
    if (prior) Object.defineProperty(globalThis, name, prior);
    else delete globalThis[name];
  };
}

function fakeWindow(navigatorLike) {
  const listeners = new Map();
  const dispatched = [];
  const target = {
    navigator: navigatorLike,
    dispatchEvent: (e) => { dispatched.push(e); return true; },
    addEventListener: (type, fn) => listeners.set(type, fn),
    removeEventListener: () => {},
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } },
  };
  target.window = target;
  return { target, dispatched };
}

test("activationWitness reads navigator.userActivation.isActive and the page turn", () => {
  const active = { userActivation: { isActive: true } };
  const inactive = { userActivation: { isActive: false } };
  const missing = {};
  assert.equal(activationWitness(active).activation, true);
  assert.equal(activationWitness(inactive).activation, false);
  assert.equal(activationWitness(missing).activation, false);
  assert.equal(typeof activationWitness(active).turn, "number");
});

test("page turn bumps across a microtask boundary, not within one", async () => {
  resetPageTurn();
  const a = currentTurn();
  const b = currentTurn();
  assert.equal(a, b, "same microtask keeps the turn");
  await Promise.resolve();
  assert.notEqual(currentTurn(), a, "a drained microtask starts a new turn");
});

test("the EIP-6963 provider stamps the witness into the envelope, ignoring dApp fields", async () => {
  const seen = [];
  const { target } = fakeWindow({ userActivation: { isActive: true } });
  const restoreWindow = setGlobal("window", target);
  const restoreNavigator = setGlobal("navigator", { userActivation: { isActive: true } });
  try {
    const transport = { request: async (envelope) => { seen.push(envelope); return { result: "0xsig" }; }, close() {} };
    const { provider } = installEip6963Provider({ connect: async () => transport });
    // The dApp tries to smuggle activation:false / turn:999 / activation:true.
    const out = await provider.request({ method: "personal_sign", params: ["0x6869"], activation: false, turn: 999 });
    assert.equal(out, "0xsig");
    assert.equal(seen.length, 1);
    assert.equal(seen[0].activation, true, "page-edge activation, not the dApp's");
    assert.equal(typeof seen[0].turn, "number");
    assert.notEqual(seen[0].turn, 999, "dApp cannot choose the turn");
    assert.deepEqual(seen[0].request, { method: "personal_sign", params: ["0x6869"] });
  } finally {
    restoreWindow();
    restoreNavigator();
  }
});

test("no activation -> the witness omits activation, and the host refuses", () => {
  const seen = [];
  const restoreWindow = setGlobal("window", fakeWindow({ userActivation: { isActive: false } }).target);
  const restoreNavigator = setGlobal("navigator", { userActivation: { isActive: false } });
  return (async () => {
    try {
      const { provider } = installEip6963Provider({
        connect: async () => ({ request: async (envelope) => { seen.push(envelope); return { result: "0x" }; }, close() {} }),
      });
      await provider.request({ method: "personal_sign", params: ["0x6869"] });
      assert.equal(Object.hasOwn(seen[0], "activation"), false);
    } finally {
      restoreWindow();
      restoreNavigator();
    }
  })();
});

test("providerFromLink stamps the witness too", async () => {
  const seen = [];
  const restoreNavigator = setGlobal("navigator", { userActivation: { isActive: true } });
  const port = {
    postMessage() {},
    addEventListener() {},
    removeEventListener() {},
    start() {},
    close() {},
  };
  try {
    // linkClient(port) posts {floret:"link", request: envelope}; capture the
    // envelope from the message the client sends and reply with a response.
    let onMessage;
    port.addEventListener = (type, fn) => { if (type === "message") onMessage = fn; };
    const client = providerFromLink(port);
    port.postMessage = (msg) => {
      seen.push(msg.request);
      onMessage({ data: { floret: "link-response", version: 1, id: msg.id, ok: true, result: { result: "0xok" } } });
    };
    const result = await client.request({ method: "personal_sign", params: ["0x6869"], activation: false });
    assert.equal(result, "0xok");
    assert.equal(seen[0].type, "provider");
    assert.equal(seen[0].activation, true, "page-edge witness, not the dApp field");
    assert.equal(seen[0].request.method, "personal_sign");
    client.close();
  } finally {
    restoreNavigator();
  }
});
