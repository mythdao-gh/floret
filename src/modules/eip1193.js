// EIP-1193 host module — expose a chain module (+ optional txtx pipeline) as
// a standard Ethereum provider { request({method, params}) }. Runs in the
// host (not a Compartment).
const executionPermissionMethods = new Set([
  "wallet_getSupportedExecutionPermissions", "wallet_requestExecutionPermissions",
  "wallet_getGrantedExecutionPermissions", "wallet_revokeExecutionPermission",
]);
export const isExecutionPermissionMethod = (method) => executionPermissionMethods.has(method);

// Methods that need user consent (PLAN-user-activation-gating.md §2). Every one
// of these is gated by the host: the first in a microtask needs transient user
// activation, each later one needs the previous to have succeeded. Reads are
// never in this set; neither is an ERC-7710 redemption under a valid, on-chain
// enforced grant (the carve-out), which is resolved by the host before the gate.
const gatedMethods = new Set([
  "eth_sendTransaction",
  "eth_signTransaction",
  "eth_sign",
  "personal_sign",
  "eth_signTypedData",
  "eth_signTypedData_v3",
  "eth_signTypedData_v4",
  "wallet_sendCalls",
  "wallet_requestExecutionPermissions",
  "wallet_revokeExecutionPermission",
]);
export const isGatedMethod = (method) => gatedMethods.has(method);

export function eip1193Module({ chain, chainId, txtx, executionPermissions }) {
  const hexChainId = `0x${chainId.toString(16)}`;
  return {
    async request({ method, params }) {
      if (isExecutionPermissionMethod(method) && executionPermissions) return executionPermissions({ method, params });
      switch (method) {
        case "wallet_getSupportedExecutionPermissions": return {};
        case "wallet_getGrantedExecutionPermissions": return [];
        case "eth_accounts":
        case "eth_requestAccounts":
          return [chain.address];
        case "eth_chainId":
          return hexChainId;
        case "net_version":
          return String(chainId);
        case "personal_sign": {
          const [data, address] = params ?? [];
          assertAddress(chain, address);
          return chain.signMessage(data);
        }
        case "eth_signTypedData": {
          // The legacy (non-_v4) form takes the address first and a JSON string
          // or object; normalise onto the same typed-data signer.
          const [address, typed] = params ?? [];
          assertAddress(chain, address);
          const t = typeof typed === "string" ? JSON.parse(typed) : typed;
          return chain.signTypedData(t.domain, t.types, t.message);
        }
        case "eth_signTypedData_v3":
        case "eth_signTypedData_v4": {
          const [address, typedJson] = params ?? [];
          assertAddress(chain, address);
          const t = JSON.parse(typedJson);
          return chain.signTypedData(t.domain, t.types, t.message);
        }
        case "eth_sign": {
          // Raw 32-byte digest signature (no EIP-191 prefix): [address, digest].
          const [address, digest] = params ?? [];
          assertAddress(chain, address);
          if (typeof digest !== "string" || !/^0x[0-9a-fA-F]{64}$/.test(digest)) {
            throw Object.assign(new Error("eth_sign requires a 32-byte digest"), { code: -32602 });
          }
          return chain.signDigest(digest);
        }
        case "eth_signTransaction": {
          const [tx] = params ?? [];
          const built = txtx ? txtx.rewrite(tx) : tx;
          return chain.signTransaction(built);
        }
        case "eth_sendTransaction": {
          const [tx] = params ?? [];
          const built = txtx ? txtx.rewrite(tx) : tx;
          return chain.sendTransaction(built);
        }
        default:
          throw Object.assign(new Error(`unsupported method: ${method}`), { code: 4200 });
      }
    },
    on() {},       // event shim (accountsChanged/chainChanged wired by the host)
    removeListener() {},
  };
}
function assertAddress(chain, address) {
  if (address && address.toLowerCase() !== chain.address.toLowerCase())
    throw Object.assign(new Error("unknown account"), { code: 4001 });
}
