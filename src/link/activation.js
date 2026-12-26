// Page-edge user-activation witness. Runs in the page's own window (the
// content script on a dApp page, or the website client), the only place
// `navigator.userActivation` exists — it is a window state, absent in workers.
//
// The witness is stamped into the request envelope *by this edge*, never read
// from the dApp's request object, so a dApp cannot claim activation it does not
// have.

let turn = 0;
let turnScheduled = false;

/**
 * The current microtask turn in the page realm. Every provider request issued
 * in the same microtask shares it; it bumps once the microtask drains. The host
 * keys its signature chain on this, because the host (a service worker) cannot
 * observe the page's microtasks.
 */
export function currentTurn() {
  const value = turn;
  if (!turnScheduled) {
    turnScheduled = true;
    const bump = () => {
      turn += 1;
      turnScheduled = false;
    };
    if (typeof queueMicrotask === "function") queueMicrotask(bump);
    else Promise.resolve().then(bump);
  }
  return value;
}

/** The witness for one provider request: transient activation + turn. */
export function activationWitness(navigatorLike = globalThis.navigator) {
  return {
    activation: navigatorLike?.userActivation?.isActive === true,
    turn: currentTurn(),
  };
}

/** Reset the page turn counter (tests only). */
export function resetPageTurn() {
  turn = 0;
  turnScheduled = false;
}
