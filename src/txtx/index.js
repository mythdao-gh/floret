// txtx — the transaction-to-transaction layer. A raw chain transaction is
// rewritten into another form (an ERC-4337 UserOp, a Safe call, or a wrapper
// rerouting through a service) before submission. A rewrite is a module; the
// layer composes a pipeline of rewrites.
import { rewriteDelegated } from "./delegation.js";
export { delegatedCall, rewriteDelegated, submitDelegated } from "./delegation.js";

export class TxTx {
  constructor() { this.rewriters = []; }
  /** Register a rewrite module: (tx, ctx) → tx' (a new tx shape) or null to pass. */
  use(fn) { this.rewriters.push(fn); return this; }
  /** Run the pipeline: each rewriter transforms the tx. */
  rewrite(tx, ctx = {}) {
    return this.rewriters.reduce((t, fn) => fn(t, ctx) ?? t, tx);
  }
  /** Delegation never enters the ordinary owner-signing pipeline. */
  rewriteDelegated(grant, calls, route) { return rewriteDelegated(grant, calls, route); }
}

/** Rewrite a raw Ethereum tx into an ERC-4337 UserOp-shaped object. */
export function toUserOp(entryPoint, sender) {
  return (tx) => ({
    kind: "userop", entryPoint, sender,
    callData: tx.data ?? "0x", callGasLimit: tx.gasLimit, // simplified UserOp shape
    ...tx,
  });
}

/** Rewrite a raw tx into a Safe (multisig) execTransaction call. */
export function toSafeCall(safeAddress) {
  return (tx) => ({
    kind: "safe", safe: safeAddress,
    to: tx.to, value: tx.value ?? 0, data: tx.data ?? "0x",
    operation: 0,  // CALL
  });
}

/** The first wrapper module: reroute a transaction through ERC-8009. */
export function viaErc8009(routerAddress) {
  return (tx) => ({
    kind: "erc8009", router: routerAddress,
    inner: tx,  // the original tx, carried for the router
    to: routerAddress, data: encodeErc8009Reroute(tx),
  });
}
function encodeErc8009Reroute(tx) {
  // ERC-8009 reroute envelope (v1 placeholder — the router's actual ABI is
  // bound in the module from SPEC-txtx). Marker + inner tx fields.
  return `0x8009${(tx.to ?? "").replace(/^0x/, "")}${(tx.data ?? "").replace(/^0x/, "")}`;
}
