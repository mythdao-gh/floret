# SPEC-txtx — the transaction-to-transaction rewrite interface

Self-contained.

## Model

A raw chain transaction is rewritten into another form before submission.
A rewrite is a module; the layer composes a pipeline:

- `TxTx.use(fn)` — register a rewriter `(tx, ctx) → tx'` (`null` = pass).
- `TxTx.rewrite(tx, ctx)` — reduce the pipeline over the tx.

## Built-in rewrites

- `toUserOp(entryPoint, sender)` → `{kind:"userop", entryPoint, sender, callData, callGasLimit, ...tx}`.
- `toSafeCall(safeAddress)` → `{kind:"safe", safe, to, value, data, operation:0}`.
- `viaErc8009(routerAddress)` → `{kind:"erc8009", router, inner: tx, to: router, data: encodeReroute(tx)}` — the wrapper CARRIES the (possibly already-rewritten) inner tx for the ERC-8009 router, so a UserOp or Safe call can be rerouted.

## Delegated execution

`TxTx.rewriteDelegated(grant, calls, route)` is separate from ordinary signing. It uses the ERC-7715
response and builds ERC-7710 calldata with zero outer value. The session account, not the grantor,
executes the call directly, through a verified ERC-4337 SimpleAccount-style executor, or through a
Safe CALL. Dependencies must already be deployed and verified. A trusted session transport must
verify and simulate the plan before submitting. No ERC-8009 or arbitrary wrapper runs on this path.
Failure never retries with the grantor signer.

## Composition

Rewrites compose: e.g. TxTx().use(toUserOp(...)).use(viaErc8009(...)) rewrites a raw tx to a UserOp then wraps it for ERC-8009.
