#!/usr/bin/env node
// Build the Tauri frontend (`live/`) from the HyperFrames composition at the project root.
//
// The root `index.html` is the single source of truth: a valid, deterministic HyperFrames
// composition (rendered offline to MP4) that also exposes a small live hook
// (`window.__AMP_LIVE__`). For the desktop build we:
//   - strip the offline-only <audio> clip and the baked FFT data (assets/viz-data.js),
//   - inject app/live.css, app/themes.js, the concatenated app/modes/*.js and
//     app/live-runtime.js (themes + real-time loop + Tauri bridge),
//   - copy fonts + local GSAP.
// The live runtime is never referenced by the root composition, so `hyperframes check`
// and `hyperframes render` only ever see deterministic code.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const appDir = path.join(root, "app");
const modesDir = path.join(appDir, "modes");
const out = path.join(root, "live");

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(path.join(out, "assets"), { recursive: true });

let html = fs.readFileSync(path.join(root, "index.html"), "utf8");
const before = html.length;

// offline-only bits: the audio clip and the baked analysis data
html = html.replace(/<audio[\s\S]*?<\/audio>\s*/, "");
html = html.replace(/<script src="\.\/assets\/viz-data\.js"><\/script>\s*/, "");

if (!html.includes("__AMP_LIVE__")) {
  console.error("[sync-live] index.html has no live hook (__AMP_LIVE__); aborting");
  process.exit(1);
}
if (html.length === before) {
  console.warn("[sync-live] warning: nothing was stripped from index.html");
}

// inject live css + themes + animation modes + runtime before </head>
const inject = `<link rel="stylesheet" href="./assets/live.css" />\n    <script src="./themes.js"></script>\n    <script src="./modes.js"></script>\n    <script src="./live-runtime.js"></script>\n  `;
if (!html.includes("</head>")) {
  console.error("[sync-live] index.html has no </head>; aborting");
  process.exit(1);
}
html = html.replace("</head>", inject + "</head>");

fs.writeFileSync(path.join(out, "index.html"), html);

// Animation modes are split per mode in app/modes/*.js and concatenated (sorted by the
// numeric filename prefix) into a single live/modes.js script.
const modeFiles = fs
  .readdirSync(modesDir)
  .filter((name) => name.endsWith(".js"))
  .sort();
if (!modeFiles.length) {
  console.error("[sync-live] app/modes/ has no .js files; aborting");
  process.exit(1);
}
const modesBundle = modeFiles
  .map((name) => {
    const body = fs.readFileSync(path.join(modesDir, name), "utf8").trimEnd();
    return `/* ---- app/modes/${name} ---- */\n${body}`;
  })
  .join("\n\n");

fs.cpSync(path.join(root, "assets", "fonts"), path.join(out, "assets", "fonts"), { recursive: true });
fs.cpSync(path.join(root, "assets", "vendor"), path.join(out, "assets", "vendor"), { recursive: true });
fs.copyFileSync(path.join(appDir, "live.css"), path.join(out, "assets", "live.css"));
fs.copyFileSync(path.join(appDir, "themes.js"), path.join(out, "themes.js"));
fs.writeFileSync(path.join(out, "modes.js"), modesBundle + "\n");
fs.copyFileSync(path.join(appDir, "live-runtime.js"), path.join(out, "live-runtime.js"));

console.log(
  `[sync-live] wrote ${path.relative(root, out)}/ (index.html ${(html.length / 1024).toFixed(1)} KB + live runtime/css + ${modeFiles.length} mode module(s) + fonts + gsap)`
);
