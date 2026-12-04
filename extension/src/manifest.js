// Shared MV3 manifest (ext-build firefoxifies it for the firefox target).
export const manifest = {
  manifest_version: 3,
  name: "floret",
  version: "0.0.1",
  description: "A modular, object-capability wallet.",
  background: { service_worker: "background.js", type: "module" },
  action: { default_popup: "popup.html", title: "floret" },
  content_scripts: [{ matches: ["<all_urls>"], js: ["content.js"], run_at: "document_start" }],
  permissions: ["storage"],
};
