// Build the floret extension: bundle background/popup/content with rolldown
// (no esbuild — the toolchain policy), then package chromium+firefox zips for
// sideloading via @gkgo/ext-build.
import { rolldown } from "rolldown";
import { mkdirSync, cpSync, writeFileSync, rmSync } from "node:fs";
import path from "node:path";
import { manifest } from "../extension/src/manifest.js";
import { materialize, packageTargets } from "@gkgo/ext-build";

const EXT = new URL("../extension", import.meta.url).pathname;
const DIST = path.join(EXT, "dist");
const OUT = path.join(EXT, "out");
rmSync(DIST, { recursive: true, force: true });
mkdirSync(DIST, { recursive: true });

// 1. bundle the JS entry points (background SW, popup, content script)
for (const entry of ["background.js", "popup.js", "content.js"]) {
  const build = await rolldown({ input: path.join(EXT, "src", entry), output: { file: path.join(DIST, entry), format: "esm" } });
  await build.write({ file: path.join(DIST, entry), format: "esm" });
}

// 2. static assets + manifest
cpSync(path.join(EXT, "src", "popup.html"), path.join(DIST, "popup.html"));
writeFileSync(path.join(DIST, "manifest.json"), JSON.stringify(manifest, null, 2));

// 3. materialize per-target dirs (firefox manifest rewrite) + zips
const dirs = materialize({ distDir: DIST, outDir: OUT, geckoId: "floret@gkgo.xyz" });
const zips = packageTargets({ outDir: OUT, name: "floret", version: manifest.version });
console.log("built:", dirs.join(", "));
console.log("zips:", zips.join(", "));
