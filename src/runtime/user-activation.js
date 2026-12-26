// User-activation gate for signing and sending (PLAN-user-activation-gating.md).
//
// The wallet stays permissionless — no allowlist, no per-site prompt. Instead a
// signing/sending request is served only with the browser's own consent signal:
//
//   1. the first gated request in a microtask needs transient user activation
//      (a witness stamped by the page edge, never taken from the dApp's request);
//   2. each later gated request in the same microtask needs the previous one to
//      have *succeeded* — a run of signatures (e.g. bridging) is allowed, a
//      spontaneous one is not;
//   3. a user rejection blocks the rest of the turn;
//   4. a non-user failure does not block, but only an identical retry is
//      allowed (an RPC error must not be a pivot to another call);
//   5. the chain ends at the microtask boundary.
//
// A refusal is EIP-1193 code 4100 ("unauthorized"), not 4001: nothing was
// rejected by the user, the request simply had no consent behind it.

/** EIP-1193 unauthorized. Distinct from 4001 (user rejected). */
export const ACTIVATION_REQUIRED = 4100;

/** Thrown by a host/prompt when the user declines an operation. */
export class UserRejected extends Error {
  constructor(message = "user rejected") {
    super(message);
    this.name = "UserRejected";
    this.code = 4001;
    this.userRejected = true;
  }
}

/**
 * Whether an error is a user rejection. Deliberately an explicit marker, not a
 * numeric code: the Ethereum module also throws 4001 for "unknown account",
 * which is not a refusal and must not break a chain.
 */
export function isUserRejection(error) {
  return error instanceof UserRejected || error?.userRejected === true;
}

function activationError(message) {
  return Object.assign(new Error(message), { code: ACTIVATION_REQUIRED });
}

/** Canonical JSON for "is this the same operation", key-sorted. */
export function requestKey(method, params) {
  return `${method}:${canonical(params ?? null)}`;
}

function canonical(value) {
  if (typeof value === "bigint") return `"${value.toString()}n"`;
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
}

/**
 * The gate's chain state, one per (origin, turn). A turn is the microtask
 * epoch: the page edge stamps it (it can see the page's microtasks); a caller
 * that does not stamp one falls back to a host-realm microtask counter.
 */
export function createUserActivationGate() {
  const chains = new Map();

  function stateFor(originKey, turn) {
    let state = chains.get(originKey);
    if (!state || state.turn !== turn) {
      state = { turn, activationSatisfied: false, lastOutcome: null, lastKey: null, blocked: false };
      chains.set(originKey, state);
    }
    return state;
  }

  /**
   * Run one gated request under the chain rules.
   * @param {object} args
   * @param {string} args.originKey transport-derived origin (never a request field)
   * @param {number|string|undefined} args.turn page-supplied microtask epoch
   * @param {boolean|undefined} args.activation page-edge witness
   * @param {string} args.method EIP-1193 method
   * @param {unknown} args.params
   * @param {() => Promise<unknown>} args.execute the real dispatch
   */
  async function run({ originKey = "", turn, activation, method, params, execute }) {
    const epoch = turn ?? hostTurn();
    const state = stateFor(originKey, epoch);
    const key = requestKey(method, params);

    if (state.blocked) throw activationError("previous signature was rejected");
    if (!state.activationSatisfied) {
      if (activation !== true) throw activationError("user activation required");
      state.activationSatisfied = true;
    } else if (!(state.lastOutcome === "success" || (state.lastOutcome === "error" && key === state.lastKey))) {
      throw activationError("no successful previous signature in this microtask");
    }

    try {
      const result = await execute();
      state.lastOutcome = "success";
      state.lastKey = key;
      return result;
    } catch (error) {
      const rejected = isUserRejection(error);
      state.lastOutcome = rejected ? "rejected" : "error";
      state.blocked = rejected;
      state.lastKey = key;
      throw error;
    }
  }

  return { run };
}

// Host-realm microtask epoch, for callers that do not stamp a turn.
let hostEpoch = 0;
let hostEpochScheduled = false;
function hostTurn() {
  const turn = hostEpoch;
  if (!hostEpochScheduled) {
    hostEpochScheduled = true;
    const bump = () => {
      hostEpoch += 1;
      hostEpochScheduled = false;
    };
    if (typeof queueMicrotask === "function") queueMicrotask(bump);
    else Promise.resolve().then(bump);
  }
  return turn;
}

/** Reset the host-realm epoch (tests only). */
export function resetHostTurn() {
  hostEpoch = 0;
  hostEpochScheduled = false;
}
