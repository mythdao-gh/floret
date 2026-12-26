// Shared MV3 manifests. Standalone owns the wallet in its SW. Linked mode
// publishes only the content bridge: the wallet stays in the site's SW.
//
// `homepage_url` points at the project's site (mythdao-gh/websites, subpath
// `floret/`), which carries the extension downloads and the signed artifacts.
// The site is an IPFS deployment: `FLORET_SITE_URL` overrides the default at
// build time (see scripts/build-extension.mjs).
const SITE_URL = process.env.FLORET_SITE_URL ?? "https://mythdao.eth.limo/floret/";

const common = {
  manifest_version: 3,
  name: "floret",
  version: "0.0.1",
  description: "A modular, object-capability wallet.",
  permissions: [],
  homepage_url: SITE_URL,
};

export const manifests = {
  standalone: {
    ...common,
    background: { service_worker: "background.js", type: "module" },
    action: { default_popup: "popup.html", title: "floret" },
    permissions: ["storage"],
    content_scripts: [{ matches: ["<all_urls>"], js: ["content.js"], run_at: "document_start" }],
  },
  linked: {
    ...common,
    name: "floret linked bridge",
    description: "Connects floret-enabled websites to the floret wallet UI.",
    action: { default_popup: "linked-popup.html", title: "Connect floret" },
    permissions: ["activeTab", "scripting"],
  },
};
export const manifest = manifests.standalone;
