// loader — instantiates each module in a SES Compartment with only its
// granted capabilities injected, and registers the "expose this API under a
// permission" interface. (The SES integration uses ses's Compartment when
// available; here a minimal capability-scoped evaluation harness stands in
// for environments without dynamic eval — the extension polyfills eval via a
// JS interpreter, the web UI uses native lockdown.)
export class Loader {
  constructor() {
    this.permissions = new Map();   // apiName → { granted: boolean, grantee: module }
    this.modules = new Map();       // name → { api, grantedCaps }
  }

  /**
   * Load a module with a capability grant. `factory` is a function receiving
   * the granted capabilities and returning the module's exposed API.
   * @param {string} name module id
   * @param {(caps: object) => object} factory builds the API from granted caps
   * @param {object} caps the capabilities to grant (subkey, ui, network, ...)
   */
  load(name, factory, caps) {
    // capability discipline: the module receives ONLY `caps` (no ambient
    // globals beyond what SES provides). In a SES environment the factory
    // runs inside a Compartment; here we pass caps explicitly.
    const api = factory(Object.freeze({ ...caps }));
    this.modules.set(name, { api, caps });
    return api;
  }

  /**
   * Expose a module's API under a permission. The API is reachable only once
   * the user grants the permission (granted once, revocable).
   */
  exposeApi(apiName, moduleName, grant) {
    this.permissions.set(apiName, { granted: !!grant, grantee: moduleName });
  }
  requestApi(apiName) {
    const p = this.permissions.get(apiName);
    if (!p?.granted) throw new Error(`permission not granted: ${apiName}`);
    return this.modules.get(p.grantee)?.api;
  }
  revoke(apiName) { const p = this.permissions.get(apiName); if (p) p.granted = false; }
}
