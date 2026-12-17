#!/usr/bin/env node
// Headless-Chrome smoke test for the live canvas animation modes.
//
// Serves tests/modes-smoke.html over loopback and drives it with headless Chrome. The page
// loads app/themes.js + a virtual app/modes.bundle.js (app/modes/*.js concatenated in the
// same order as sync-live.mjs), creates every canvas mode, and renders every mode under
// every theme with synthetic frames (loud, silent, scope off). This script then asserts:
//   - no uncaught exceptions / console.error calls,
//   - every mode × theme × variant was exercised,
//   - every canvas uses the high-resolution backing bitmap (≥1600 px wide),
//   - every render produced visible (non-transparent) pixels.
//
// Override the browser with CHROME_PATH (or HYPERFRAMES_BROWSER_PATH) if needed.

import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modesDir = path.join(root, "app", "modes");
const MIN_WIDTH = 1600;
const MIN_HEIGHT = 300;
const MIN_VISIBLE_PIXELS = 1000;
const VARIANTS = ["loud", "silent", "scope-off"];
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
};

function isExecutable(file) {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

function findChrome() {
  const explicit = [process.env.CHROME_PATH, process.env.HYPERFRAMES_BROWSER_PATH].filter(Boolean);
  for (const candidate of explicit) {
    if (isExecutable(candidate)) return candidate;
  }
  const names = [
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
    "chrome",
  ];
  const dirs = (process.env.PATH || "").split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const name of names) {
      const candidate = path.join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  for (const candidate of [
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/snap/bin/chromium",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  ]) {
    if (isExecutable(candidate)) return candidate;
  }
  return null;
}

function fail(message) {
  console.error(`smoke-modes: ${message}`);
  process.exit(1);
}

function buildModesBundle() {
  if (!fs.existsSync(modesDir)) return "";
  return (
    fs
      .readdirSync(modesDir)
      .filter((name) => name.endsWith(".js"))
      .sort()
      .map((name) => {
        const body = fs.readFileSync(path.join(modesDir, name), "utf8").trimEnd();
        return `/* ---- app/modes/${name} ---- */\n${body}`;
      })
      .join("\n\n") + "\n"
  );
}

const chrome = findChrome();
if (!chrome) {
  fail(
    "no Chrome/Chromium found (tried CHROME_PATH, HYPERFRAMES_BROWSER_PATH, PATH and common paths)"
  );
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    const rel = decodeURIComponent(url.pathname);
    if (rel === "/favicon.ico") {
      res.writeHead(204);
      res.end();
      return;
    }
    if (rel === "/app/modes.bundle.js") {
      res.writeHead(200, {
        "content-type": MIME[".js"],
        "cache-control": "no-store",
      });
      res.end(buildModesBundle());
      return;
    }
    const file = path.resolve(root, "." + rel);
    if (!file.startsWith(root + path.sep)) {
      res.writeHead(403);
      res.end("forbidden");
      return;
    }
    const body = fs.readFileSync(file);
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
    });
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end("not found");
  }
});

await new Promise((resolve, reject) => {
  server.once("error", reject);
  server.listen(0, "127.0.0.1", resolve);
});
const address = server.address();
if (!address || typeof address === "string") fail("could not determine local server port");
const url = `http://127.0.0.1:${address.port}/tests/modes-smoke.html`;

// Chrome must run asynchronously: this process is also the local HTTP server, so a
// blocking spawnSync would stop the event loop from serving the harness page.
function runChrome(args) {
  return new Promise((resolve) => {
    const child = spawn(chrome, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, 120000);
    child.on("error", (error) => done({ error, stdout, stderr }));
    child.on("close", (status, signal) =>
      done({
        status,
        signal,
        stdout,
        stderr,
        error: timedOut ? new Error("timed out after 120s") : undefined,
      })
    );
  });
}

const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hyperamp-smoke-"));
let run;
try {
  run = await runChrome([
    "--headless=new",
    "--no-sandbox",
    "--disable-gpu",
    "--disable-dev-shm-usage",
    "--disable-extensions",
    "--disable-background-networking",
    "--hide-scrollbars",
    "--mute-audio",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profile}`,
    "--virtual-time-budget=10000",
    "--dump-dom",
    url,
  ]);
} finally {
  server.close();
  fs.rmSync(profile, { recursive: true, force: true });
}

if (run.error) fail(`could not run ${chrome}: ${run.error.message}`);
if (run.status !== 0) {
  fail(
    `${chrome} exited with status ${run.status}${run.signal ? ` (${run.signal})` : ""}\n${(run.stderr || "").trim().slice(-2000)}`
  );
}

const match = run.stdout.match(/<pre id="results">([\s\S]*?)<\/pre>/);
if (!match) {
  fail(
    `no results block in Chrome output\nstdout: ${(run.stdout || "").slice(0, 1000)}\nstderr: ${(run.stderr || "").slice(-1000)}`
  );
}
const raw = match[1].trim();
if (raw === "PENDING") {
  fail(`harness did not finish\nstderr: ${(run.stderr || "").trim().slice(-2000)}`);
}

let results;
try {
  results = JSON.parse(decodeURIComponent(raw));
} catch (err) {
  fail(`could not parse harness results: ${err.message}`);
}

const failures = [];
for (const message of results.errors || []) failures.push(`error: ${message}`);

if (!Array.isArray(results.themes) || results.themes.length === 0) {
  failures.push("no themes registered");
}
if (!Array.isArray(results.modes) || results.modes.length === 0) {
  failures.push("no animation modes registered");
}
const modes = results.modes || [];
const themes = results.themes || [];
const cases = results.cases || [];

for (const mode of modes) {
  if (!mode.id || !mode.label) failures.push(`mode missing id/label: ${JSON.stringify(mode)}`);
}
if (!modes.some((m) => m.id === "spectrum" && !m.canvas)) {
  failures.push("default spectrum (DOM, no canvas) mode is missing from the registry");
}
const canvasModes = modes.filter((m) => m.canvas);
if (!canvasModes.length) failures.push("no canvas modes registered");

// Build a lookup and require every (mode, theme, variant) combination to be present.
const seen = new Map();
for (const c of cases) {
  const key = `${c.mode}|${c.theme}|${c.variant}`;
  if (seen.has(key)) failures.push(`duplicate case ${key}`);
  seen.set(key, c);
  if (c.error) {
    failures.push(`${c.mode} [${c.theme}/${c.variant}]: ${c.error}`);
    continue;
  }
  if (!(c.width >= MIN_WIDTH && c.height >= MIN_HEIGHT)) {
    failures.push(
      `${c.mode} [${c.theme}/${c.variant}]: unexpected canvas size ${c.width}x${c.height} (min ${MIN_WIDTH}x${MIN_HEIGHT})`
    );
  }
  if (!(c.visible >= MIN_VISIBLE_PIXELS)) {
    failures.push(
      `${c.mode} [${c.theme}/${c.variant}]: canvas looks blank (${c.visible} visible pixels, min ${MIN_VISIBLE_PIXELS})`
    );
  }
}

for (const theme of themes) {
  for (const mode of canvasModes) {
    for (const variant of VARIANTS) {
      const key = `${mode.id}|${theme.id}|${variant}`;
      if (!seen.has(key)) failures.push(`missing case ${key.replaceAll("|", " / ")}`);
    }
  }
}

if (failures.length) {
  const shown = failures.slice(0, 50);
  for (const message of shown) console.error(`FAIL ${message}`);
  if (failures.length > shown.length) {
    console.error(`... and ${failures.length - shown.length} more failure(s)`);
  }
  console.error(
    `smoke-modes: ${failures.length} failure(s) across ${cases.length} render case(s)`
  );
  process.exit(1);
}

console.log(
  `Mode smoke OK: ${canvasModes.length} canvas mode(s) × ${themes.length} theme(s) × ${VARIANTS.length} variants = ${cases.length} renders`
);
console.log(`  modes:  ${modes.map((m) => m.id).join(", ")}`);
console.log(`  themes: ${themes.map((t) => t.id).join(", ")}`);
console.log(
  `  every render returned no exception, used the high-res backing canvas (≥${MIN_WIDTH}×${MIN_HEIGHT}), and drew ≥${MIN_VISIBLE_PIXELS} visible pixels`
);
