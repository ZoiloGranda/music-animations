#!/usr/bin/env node
// Syntax-check the live frontend scripts (app/**/*.js, including app/modes/*.js) and Node
// tooling scripts (scripts/*.mjs) with `node --check`, matching the CI job and catching
// parse errors without executing code.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function collectJs(dir) {
  const abs = path.join(root, dir);
  if (!fs.existsSync(abs)) return [];
  const files = [];
  for (const entry of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...collectJs(rel));
    else if (entry.name.endsWith(".js")) files.push(rel);
  }
  return files;
}

const files = [...collectJs("app")];
const scriptsDir = path.join(root, "scripts");
if (fs.existsSync(scriptsDir)) {
  for (const name of fs.readdirSync(scriptsDir).sort()) {
    if (name.endsWith(".mjs")) files.push(path.join("scripts", name));
  }
}

if (!files.length) {
  console.error("check-js: no files matched app/**/*.js or scripts/*.mjs");
  process.exit(1);
}

let failed = 0;
for (const rel of files) {
  const res = spawnSync(process.execPath, ["--check", path.join(root, rel)], {
    encoding: "utf8",
  });
  if (res.status === 0) {
    console.log(`ok   node --check ${rel}`);
  } else {
    failed++;
    console.error(`FAIL node --check ${rel}`);
    if (res.stdout) process.stderr.write(res.stdout);
    if (res.stderr) process.stderr.write(res.stderr);
  }
}

if (failed) {
  console.error(`check-js: ${failed} of ${files.length} file(s) failed node --check`);
  process.exit(1);
}
console.log(`Syntax OK: ${files.length} file(s) passed node --check`);
