// EIP-1193 host module — expose a chain module (+ optional txtx pipeline) as
// a standard Ethereum provider { request({method, params}) }. Runs in the
// host (not a Compartment).
const executionPermissionMethods = new Set([
  "wallet_getSupportedExecutionPermissions", "wallet_requestExecutionPermissions",
  "wallet_getGrantedExecutionPermissions", "wallet_revokeExecutionPermission",
]);
export const isExecutionPermissionMethod = (method) => executionPermissionMethods.has(method);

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
        case "eth_signTypedData_v4": {
          const [address, typedJson] = params ?? [];
          assertAddress(chain, address);
          const t = JSON.parse(typedJson);
          return chain.signTypedData(t.domain, t.types, t.message);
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
