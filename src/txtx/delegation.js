// ERC-7710 is a distinct submission route: the grantor's signer is never used.
import { AbiCoder, Interface, getAddress, isHexString, solidityPacked } from "ethers";

const abi = new Interface(["function redeemDelegations(bytes[],bytes32[],bytes[])"]);
const coder = AbiCoder.defaultAbiCoder();
const mode = (prefix) => `0x${prefix}${"00".repeat(31)}`;

/** Construct the call the authorized session account must make. The manager enforces the grant. */
export function delegatedCall(grant, calls) {
  if (!Array.isArray(grant.dependencies) || grant.dependencies.length !== 0) throw new Error("deploy and verify dependencies first");
  if (!isHexString(grant.context, true) || grant.context === "0x" || !Array.isArray(calls) || !calls.length) {
    throw new Error("invalid redemption");
  }
  const chainId = BigInt(grant.chainId);
  const session = getAddress(grant.to), grantor = getAddress(grant.from), manager = getAddress(grant.delegationManager);
  if (chainId <= 0n || session === grantor || [session, grantor, manager].some((a) => BigInt(a) === 0n)) {
    throw new Error("invalid delegation identity");
  }
  const tuples = calls.map(({ to, value = 0n, data = "0x", from, chainId: callChain, kind }) => {
    if (kind !== undefined || (from !== undefined && getAddress(from) !== grantor) ||
        (callChain !== undefined && BigInt(callChain) !== chainId)) throw new Error("invalid delegated action identity");
    return [getAddress(to), BigInt(value), data];
  });
  const execution = tuples.length === 1
    ? solidityPacked(["address", "uint256", "bytes"], tuples[0])
    : coder.encode(["tuple(address,uint256,bytes)[]"], [tuples]);
  const data = abi.encodeFunctionData("redeemDelegations", [[grant.context], [mode(tuples.length === 1 ? "00" : "01")], [execution]]);
  return Object.freeze({ kind: "erc7710", chainId, session, grantor, to: manager, data, value: 0n });
}

/** Only known CALL wrappers are available on this path, not the generic rewrite pipeline. */
export function rewriteDelegated(grant, calls, route) {
  const call = delegatedCall(grant, calls);
  switch (route.kind) {
    case "direct": return Object.freeze({ ...call, from: call.session });
    case "userop": {
      const entryPoint = getAddress(route.entryPoint);
      if (BigInt(entryPoint) === 0n) throw new Error("invalid EntryPoint");
      // The verified session account must implement this specific execute ABI.
      const sessionAbi = new Interface(["function execute(address,uint256,bytes)"]);
      return Object.freeze({ ...call, kind: "userop", entryPoint, sender: call.session,
        callData: sessionAbi.encodeFunctionData("execute", [call.to, call.value, call.data]) });
    }
    case "safe": return Object.freeze({ ...call, kind: "safe", safe: call.session, operation: 0 });
    default: throw new Error("unsupported delegated route");
  }
}

/** The host supplies a verified, session-only transport; never retry through the grantor. */
export async function submitDelegated(grant, calls, route, transport) {
  const built = rewriteDelegated(grant, calls, route);
  if (await transport.supports(built) !== true) throw new Error("unverified delegated transport");
  await transport.simulate(built);
  return transport.submit(built);
}
