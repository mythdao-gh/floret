// Build standalone and linked extension variants. Both use ext-build for
// Chromium/Firefox sideload and store-ready archives; linked mode has no
// extension background and pairs with the separately deployed website host.
import { rolldown } from "rolldown";
import { mkdirSync, cpSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { manifests } from "../extension/src/manifest.js";
import { materialize, packageTargets } from "@mythdao/ext-build";

const EXT = new URL("../extension", import.meta.url).pathname;
const SITE = new URL("../link-site", import.meta.url).pathname;
const DIST = path.join(EXT, "dist");
const OUT = path.join(EXT, "out");
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

async function bundle(entry, output) {
  const build = await rolldown({ input: path.join(EXT, "src", entry), output: { file: path.join(output, path.basename(entry)), format: "esm" } });
  await build.write({ file: path.join(output, path.basename(entry)), format: "esm" });
}

for (const variant of ["standalone", "linked"]) {
  const dist = path.join(DIST, variant);
  mkdirSync(dist, { recursive: true });
  if (variant === "standalone") {
    for (const entry of ["background.js", "popup.js", "content.js"]) await bundle(entry, dist);
    cpSync(path.join(EXT, "src", "popup.html"), path.join(dist, "popup.html"));
  } else {
    await bundle("linked-content.js", dist);
    await bundle("linked-popup.js", dist);
    cpSync(path.join(EXT, "src", "linked-popup.html"), path.join(dist, "linked-popup.html"));
  }
  writeFileSync(path.join(dist, "manifest.json"), JSON.stringify(manifests[variant], null, 2));
  const variantOut = path.join(OUT, variant);
  const dirs = materialize({ distDir: dist, outDir: variantOut, geckoId: `floret-${variant}@gkgo.xyz` });
  const zips = packageTargets({ outDir: variantOut, name: `floret-${variant}`, version: manifests[variant].version });
  console.log(`${variant}:`, dirs.join(", "));
  console.log(`${variant} zips:`, zips.join(", "));
}

// Preserve the original standalone dist paths for existing local sideload
// workflows; the versioned artifacts also live under dist/standalone/.
for (const file of ["background.js", "popup.js", "popup.html", "content.js", "manifest.json"]) {
  cpSync(path.join(DIST, "standalone", file), path.join(DIST, file));
}
// Keep the original artifact paths as aliases of the standalone distribution.
materialize({ distDir: path.join(DIST, "standalone"), outDir: OUT, geckoId: "floret@gkgo.xyz" });
const legacyZips = packageTargets({ outDir: OUT, name: "floret", version: manifests.standalone.version });
console.log("standalone compatibility zips:", legacyZips.join(", "));

// Bundle the website client and worker into self-contained deployable files.
// The client registers the worker at /floret-sw.js by default; both can be
// copied to the site's root (or the URL can be overridden by the integrator).
const siteOut = path.join(OUT, "website");
rmSync(siteOut, { recursive: true, force: true });
mkdirSync(siteOut, { recursive: true });
for (const [entry, output] of [[path.join(SITE, "sw.js"), "floret-sw.js"], [path.join(SITE, "client.js"), "floret-client.js"]]) {
  const build = await rolldown({ input: entry, output: { file: path.join(siteOut, output), format: "esm" } });
  await build.write({ file: path.join(siteOut, output), format: "esm" });
}
cpSync(path.join(SITE, "README.md"), path.join(siteOut, "README.md"));
console.log("website integration:", siteOut);
