import { test } from "node:test";
import assert from "node:assert/strict";
import { delegatedCall, rewriteDelegated, submitDelegated } from "../src/txtx/delegation.js";
import { TxTx } from "../src/txtx/index.js";
import { eip1193Module } from "../src/modules/eip1193.js";

const grant = { chainId: "0x1", from: "0x" + "11".repeat(20), to: "0x" + "22".repeat(20),
  delegationManager: "0x" + "11".repeat(20), context: "0x" + "aa".repeat(32), dependencies: [] };
const calls = [{ to: "0x" + "33".repeat(20), value: 32n }];

test("txtx builds a session-only redemption with zero outer value", () => {
  const built = new TxTx().use(() => { assert.fail("ordinary rewriters cannot run here"); })
    .rewriteDelegated(grant, calls, { kind: "direct" });
  assert.equal(built.from, grant.to);
  assert.equal(built.to, grant.delegationManager);
  assert.equal(built.value, 0n);
  assert.equal(built.data.slice(0, 10), "0xcef6d209");
  assert.throws(() => delegatedCall(grant, [{ ...calls[0], chainId: 2 }]), /identity/);
  assert.throws(() => rewriteDelegated(grant, calls, { kind: "erc8009" }), /unsupported/);
});

test("an EOA does not advertise or issue smart-account grants", async () => {
  const provider = eip1193Module({ chain: { address: grant.to }, chainId: 1 });
  assert.deepEqual(await provider.request({ method: "wallet_getSupportedExecutionPermissions" }), {});
  await assert.rejects(provider.request({ method: "wallet_requestExecutionPermissions" }), { code: 4200 });
});

test("a configured provider delegates only permission RPC to the host handler", async () => {
  const seen = [];
  const provider = eip1193Module({ chain: { address: grant.from }, chainId: 1,
    executionPermissions: async ({ method }) => { seen.push(method); return [grant]; },
  });
  assert.deepEqual(await provider.request({ method: "eth_accounts" }), [grant.from]);
  assert.deepEqual(await provider.request({ method: "wallet_getGrantedExecutionPermissions" }), [grant]);
  assert.deepEqual(seen, ["wallet_getGrantedExecutionPermissions"]);
});

test("failed verification or simulation never submits through the owner", async () => {
  const route = { kind: "safe" };
  await assert.rejects(submitDelegated(grant, calls, route, {
    supports: async () => false, simulate: () => assert.fail(), submit: () => assert.fail(),
  }), /unverified/);
  await assert.rejects(submitDelegated(grant, calls, route, {
    supports: async (plan) => plan.safe === grant.to && plan.operation === 0,
    simulate: async () => { throw new Error("revoked"); }, submit: () => assert.fail(),
  }), /revoked/);
});
