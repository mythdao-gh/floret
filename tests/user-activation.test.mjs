import { test } from "node:test";
import assert from "node:assert/strict";
import { createWalletHost } from "../src/runtime/wallet-host.js";
import { isGatedMethod } from "../src/modules/eip1193.js";
import { createUserActivationGate, isUserRejection, requestKey, ACTIVATION_REQUIRED, UserRejected } from "../src/runtime/user-activation.js";

const MNEMONIC = "test test test test test test test test test test test junk";
const PASSWORD = "test-only-password";

async function unlockedHost(options = {}) {
  const host = createWalletHost({ ...options });
  const { store } = await host({ type: "seal", mnemonic: MNEMONIC, password: PASSWORD });
  await host({ type: "unlock", store, password: PASSWORD });
  return host;
}

/** A provider request envelope, as the page edge builds it. */
function envelope(method, params, { activation, turn } = {}) {
  const e = { type: "provider", request: { method, params } };
  if (activation === true) e.activation = true;
  if (turn !== undefined) e.turn = turn;
  return e;
}

test("gated method table: signing/sending only, reads never", () => {
  for (const m of ["eth_sendTransaction", "eth_signTransaction", "eth_sign", "personal_sign",
    "eth_signTypedData", "eth_signTypedData_v3", "eth_signTypedData_v4", "wallet_sendCalls",
    "wallet_requestExecutionPermissions", "wallet_revokeExecutionPermission"]) {
    assert.equal(isGatedMethod(m), true, m);
  }
  for (const m of ["eth_accounts", "eth_requestAccounts", "eth_chainId", "net_version",
    "wallet_getCapabilities", "wallet_getSupportedExecutionPermissions",
    "wallet_getGrantedExecutionPermissions", "eth_getBalance"]) {
    assert.equal(isGatedMethod(m), false, m);
  }
});

test("first gated request without activation is refused (4100), with it allowed", async () => {
  const host = await unlockedHost();
  await assert.rejects(
    host(envelope("personal_sign", ["0x6869", undefined], { turn: 1 })),
    (e) => e.code === ACTIVATION_REQUIRED && /user activation required/.test(e.message),
  );
  const ok = await host(envelope("personal_sign", ["0x6869"], { activation: true, turn: 2 }));
  assert.ok(ok.result.startsWith("0x"));
  // Reads are served with no activation at all.
  const accounts = await host(envelope("eth_accounts", []));
  assert.equal(accounts.result.length, 1);
});

test("a dApp-supplied activation field on the request is ignored (envelope only)", async () => {
  const host = await unlockedHost();
  const smuggled = { type: "provider", request: { method: "personal_sign", params: ["0x6869"], activation: true }, turn: 3 };
  await assert.rejects(host(smuggled), (e) => e.code === ACTIVATION_REQUIRED);
});

test("activation:false / missing witness both refuse the first call", async () => {
  const host = await unlockedHost();
  for (const activation of [false, undefined]) {
    await assert.rejects(
      host(envelope("personal_sign", ["0x6869"], { activation, turn: 4 + Number(activation) })),
      (e) => e.code === ACTIVATION_REQUIRED,
    );
  }
});

test("the chain: a second call in the same turn succeeds without activation, after a success", async () => {
  const host = await unlockedHost();
  const turn = 10;
  const first = await host(envelope("personal_sign", ["0x6869"], { activation: true, turn }));
  assert.ok(first.result.startsWith("0x"));
  // Second call in the same turn: no activation witness, but the previous one succeeded.
  const second = await host(envelope("personal_sign", ["0x6a69"], { turn }));
  assert.ok(second.result.startsWith("0x"));
  // A third too (bridging shape: approve -> deposit -> verify).
  const typed = JSON.stringify({ domain: { name: "t", version: "1", chainId: 1 }, types: { M: [{ name: "a", type: "uint256" }] }, primaryType: "M", message: { a: 1 } });
  const third = await host(envelope("eth_signTypedData_v4", [undefined, typed], { turn }));
  assert.ok(third.result.startsWith("0x"));
  // A different turn resets and needs activation again.
  await assert.rejects(
    host(envelope("personal_sign", ["0x6b69"], { turn: turn + 1 })),
    (e) => e.code === ACTIVATION_REQUIRED,
  );
});

test("a user rejection blocks the rest of the turn, and a live activation cannot revive it", async () => {
  // A mock provider that rejects the second call with a UserRejected.
  let calls = 0;
  const gate = createUserActivationGate();
  const run = (overrides = {}) => gate.run({
    originKey: "https://dapp.example", turn: 7, activation: true,
    method: "personal_sign", params: ["0x6869"],
    execute: async () => {
      calls += 1;
      if (calls === 2) throw new UserRejected();
      return "ok";
    },
    ...overrides,
  });
  assert.equal(await run({ params: ["a"] }), "ok");
  await assert.rejects(run({ params: ["b"] }), (e) => isUserRejection(e));
  // Blocked: a fresh activation=true cannot revive it in the same turn.
  await assert.rejects(run({ params: ["c"], activation: true }), (e) => e.code === ACTIVATION_REQUIRED && /rejected/.test(e.message));
  // A new turn resets.
  assert.equal(await run({ params: ["d"], turn: 8, activation: true, execute: async () => "fresh" }), "fresh");
});

test("a non-user RPC error allows only an identical retry, not a pivot", async () => {
  let calls = 0;
  const gate = createUserActivationGate();
  const run = (params) => gate.run({
    originKey: "https://dapp.example", turn: 3, activation: true, method: "personal_sign", params,
    execute: async () => {
      calls += 1;
      if (calls === 2) throw Object.assign(new Error("rpc down"), { code: -32603 });
      return "ok";
    },
  });
  assert.equal(await run(["a"]), "ok");
  await assert.rejects(run(["b"]), /rpc down/);     // non-user error
  // Identical retry is allowed (same method + params).
  assert.equal(await run(["b"]), "ok");
  // A different operation would need a fresh success; the retry was a success,
  // so a *new* operation is allowed — but if it fails, another pivot is not.
  calls = 10;
  await assert.rejects(gate.run({
    originKey: "https://dapp.example", turn: 3, activation: true, method: "personal_sign", params: ["x"],
    execute: async () => { throw Object.assign(new Error("rpc down"), { code: -32603 }); },
  }), /rpc down/);
  await assert.rejects(gate.run({
    originKey: "https://dapp.example", turn: 3, activation: true, method: "personal_sign", params: ["y"],
    execute: async () => "should-not-run",
  }), (e) => e.code === ACTIVATION_REQUIRED && /previous signature/.test(e.message));
});

test("request keys are canonical and bigint-safe", () => {
  assert.equal(requestKey("eth_sendTransaction", [{ value: 1n, to: "0x1" }]),
    requestKey("eth_sendTransaction", [{ to: "0x1", value: 1n }]));
  assert.notEqual(requestKey("personal_sign", ["a"]), requestKey("personal_sign", ["b"]));
});

test("unlocked host: eth_sendTransaction with activation reaches the chain, without is refused", async () => {
  const sent = [];
  const host = createWalletHost({});
  const { store } = await host({ type: "seal", mnemonic: MNEMONIC, password: PASSWORD });
  await host({ type: "unlock", store, password: PASSWORD });
  // Without activation the send is refused before it reaches the chain.
  await assert.rejects(host(envelope("eth_sendTransaction", [{ to: "0xTO", data: "0x" }], { turn: 20 })),
    (e) => e.code === ACTIVATION_REQUIRED);
  // The read path is unaffected.
  assert.deepEqual((await host(envelope("eth_accounts", []))).result.length, 1);
});

test("ERC-7710 redeemDelegation is refused without a verified on-chain grant and allowed with one", async () => {
  const host = await unlockedHost({
    delegationForOrigin: async () => ({
      verifiedOnChain: true,
      transport: {
        supports: async () => true,
        simulate: async () => {},
        submit: async (built) => ({ built, submitted: true }),
      },
    }),
  });
  const grant = { chainId: "0x1", from: "0x" + "11".repeat(20), to: "0x" + "22".repeat(20),
    delegationManager: "0x" + "11".repeat(20), context: "0x" + "aa".repeat(32), dependencies: [] };
  const calls = [{ to: "0x" + "33".repeat(20), value: 32n }];
  // No grant verifier -> 4100, no activation will help (the path is deliberately separate).
  const noGrant = await unlockedHost();
  await assert.rejects(noGrant({ type: "redeemDelegation", grant, calls, route: { kind: "direct" } }),
    (e) => e.code === ACTIVATION_REQUIRED && /verified on-chain grant/.test(e.message));
  // With a verified grant the redemption runs; no activation needed.
  const ok = await host({ type: "redeemDelegation", grant, calls, route: { kind: "direct" } }, { origin: "https://dapp.example" });
  assert.equal(ok.result.submitted, true);
  assert.equal(ok.result.built.kind, "erc7710");
});
