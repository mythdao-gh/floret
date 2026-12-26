// Shared wallet RPC host used by both the standalone extension SW and a
// website-owned service worker. The transports never see mnemonic material
// except on explicit seal/unlock requests; persisted data is always sealed.
import { Loader } from "../loader/index.js";
import { Keybox } from "../keybox/index.js";
import { sealStore, openStore } from "../hostkey/index.js";
import { ethereumModule } from "../modules/ethereum.js";
import { transactionsModule } from "../modules/transactions.js";
import { eip1193Module, isExecutionPermissionMethod, isGatedMethod } from "../modules/eip1193.js";
import { createUserActivationGate } from "./user-activation.js";
import { TxTx } from "../txtx/index.js";
import { submitDelegated } from "../txtx/delegation.js";
import { vnode } from "../ui/index.js";
import { serialize } from "../ui/vdom.js";

export function createWalletHost({ storage = null, executionPermissionsForOrigin, delegationForOrigin, requireActivation = true } = {}) {
  const loader = new Loader();
  const activationGate = createUserActivationGate();
  let wallet = null;

  function unlock(store, password) {
    if (!store) throw new Error("no encrypted wallet store supplied");
    const blob = store instanceof Uint8Array ? store : Uint8Array.from(store);
    const obj = openStore(blob, password);
    const keybox = new Keybox(obj.mnemonic);
    const chain = loader.load("ethereum", ethereumModule, { subkey: keybox.derive("m/44'/60'/0'/0/0") });
    const txs = loader.load("transactions", transactionsModule, { chain, txtx: new TxTx() });
    const provider = eip1193Module({ chain, chainId: 1 });
    loader.exposeApi("eip1193", "ethereum", true);
    wallet = { chain, txs, provider };
    return { address: chain.address };
  }

  function ui() {
    return serialize(vnode("div", { class: "floret" },
      vnode("h1", {}, "floret"),
      vnode("p", { class: "address" }, wallet ? wallet.chain.address : "locked")));
  }

  async function unlockRequest(request) {
    const result = unlock(request.store ?? await storage?.load?.(), request.password);
    if (request.store) await storage?.save?.(Array.from(request.store));
    return result;
  }

  return async function handle(request, { origin } = {}) {
    if (!request || typeof request.type !== "string") throw new Error("invalid request");
    const handlers = {
      unlock: () => unlockRequest(request),
      unlockSaved: async () => {
        if (!storage?.load) throw new Error("persistent wallet storage is unavailable");
        const saved = await storage.load();
        if (!saved) throw new Error("no saved wallet store");
        return unlock(saved, request.password);
      },
      seal: async () => {
        if (typeof request.mnemonic !== "string" || typeof request.password !== "string" || !request.password) {
          throw new Error("mnemonic and non-empty password are required");
        }
        const store = Array.from(sealStore({ mnemonic: request.mnemonic, modules: ["ethereum"] }, request.password));
        await storage?.save?.(store);
        return { store };
      },
      ui: () => ({ ui: ui() }),
      // ERC-7710: the one ungated signing path (PLAN §2). A redemption is
      // ungated *only* when a host-verified, on-chain-enforced grant backs it:
      // `delegationForOrigin(origin)` returns `{ verifiedOnChain: true,
      // transport }` only for a grant the chain can enforce (the delegation
      // manager reverts past the cap). With no such grant, a redemption is
      // refused without activation — it is never silently an ordinary send.
      redeemDelegation: async () => {
        if (!wallet) throw new Error("locked");
        const grantRoute = origin ? await delegationForOrigin?.(origin) : null;
        if (grantRoute?.verifiedOnChain !== true) {
          throw Object.assign(new Error("redeem requires a verified on-chain grant"), { code: 4100 });
        }
        return {
          result: await submitDelegated(request.grant, request.calls, request.route, grantRoute.transport),
        };
      },
      provider: async () => {
        if (!wallet) throw new Error("locked");
        const rpc = request.request;
        // The activation witness is stamped by the page edge (never read from
        // rpc), so a dApp cannot claim activation it does not have.
        const witness = request.activation;
        const turn = request.turn;
        const dispatch = async () => {
          if (isExecutionPermissionMethod(rpc?.method) && executionPermissionsForOrigin && origin) {
            // Origin comes from the transport, never from the request envelope.
            const handler = await executionPermissionsForOrigin(origin);
            if (handler) return await handler(rpc);
          }
          return await wallet.provider.request(rpc);
        };
        if (requireActivation && isGatedMethod(rpc?.method)) {
          const result = await activationGate.run({
            originKey: origin ?? "",
            turn,
            activation: witness,
            method: rpc.method,
            params: rpc.params,
            execute: dispatch,
          });
          return { result };
        }
        return { result: await dispatch() };
      },
      status: () => ({ unlocked: !!wallet, address: wallet?.chain.address ?? null }),
    };
    if (!Object.hasOwn(handlers, request.type)) throw new Error("unknown message");
    const run = handlers[request.type];
    return run();
  };
}
