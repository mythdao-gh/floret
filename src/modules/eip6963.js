// EIP-6963 host module — announce the EIP-1193 provider for wallet discovery.
// DOM-guarded so it no-ops outside a browser (tests, service worker shims).
export function eip6963Module({ provider, info }) {
  const detail = Object.freeze({ info, provider });
  return {
    /** Announce on the window event bus; responds to eip6963:requestProvider. */
    announce(target = globalThis) {
      const dispatch = () =>
        target.dispatchEvent?.(
          new (target.CustomEvent ?? CustomEvent)("eip6963:announceProvider", { detail }),
        );
      dispatch();
      target.addEventListener?.("eip6963:requestProvider", dispatch);
      return () => target.removeEventListener?.("eip6963:requestProvider", dispatch);
    },
    info,
  };
}
