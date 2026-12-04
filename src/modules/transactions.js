// transactions interface module — build a transaction, optionally run it
// through the txtx pipeline (UserOp/Safe/ERC-8009 rewrite), then sign or send
// via the chain module.
export function transactionsModule(caps) {
  const { chain, txtx } = caps;
  return {
    interface: "transactions",
    /** Build + rewrite a tx (txtx is optional). */
    build(tx, ctx) { return txtx ? txtx.rewrite(tx, ctx) : tx; },
    /** Sign offline (returns the signed blob / the rewritten form). */
    async sign(tx, ctx) {
      const built = this.build(tx, ctx);
      if (built.kind) return built;               // a rewritten form (userop/safe/erc8009) — signed at submission
      return chain.signTransaction(built);
    },
    /** Send via the chain module's provider capability. */
    send(tx, ctx) { return chain.sendTransaction(this.build(tx, ctx)); },
  };
}
