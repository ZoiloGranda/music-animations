#!/usr/bin/env node
// Single source of truth for the app version: package.json "version".
//
//   node scripts/version.mjs check [--tag vX.Y.Z]
//       Verify Cargo.toml, Cargo.lock, package-lock.json and tauri.conf.json agree with
//       package.json. With --tag, also verify a release tag matches the version.
//   node scripts/version.mjs sync
//       Copy package.json's version into the files that need a literal version.
//   node scripts/version.mjs set <version>
//       Update package.json to <version>, then sync all the other files.
//
// tauri.conf.json points at ../package.json ("version": "../package.json"), so the Tauri
// bundler reads the same source directly and never needs a duplicated literal.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = {
  packageJson: path.join(root, "package.json"),
  packageLock: path.join(root, "package-lock.json"),
  cargoToml: path.join(root, "src-tauri", "Cargo.toml"),
  cargoLock: path.join(root, "src-tauri", "Cargo.lock"),
  tauriConf: path.join(root, "src-tauri", "tauri.conf.json"),
};
const TAURI_VERSION_SOURCE = "../package.json";
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

function fail(message) {
  console.error(`[version] ${message}`);
  process.exit(1);
}

const read = (file) => fs.readFileSync(file, "utf8");

function writeIfChanged(file, before, after) {
  if (before === after) return false;
  fs.writeFileSync(file, after);
  return true;
}

function validateVersion(version, source) {
  if (typeof version !== "string" || !SEMVER.test(version)) {
    fail(`${source}: invalid semver version ${JSON.stringify(version)}`);
  }
  return version;
}

function readPackageVersion() {
  let pkg;
  try {
    pkg = JSON.parse(read(files.packageJson));
  } catch (error) {
    fail(`cannot parse package.json: ${error.message}`);
  }
  return validateVersion(pkg.version, "package.json");
}

function setPackageJsonVersion(version) {
  const raw = read(files.packageJson);
  const pattern = /^(\s*)"version"(\s*:\s*)"[^"]*"/m;
  let next;
  if (pattern.test(raw)) {
    next = raw.replace(pattern, `$1"version"$2"${version}"`);
  } else {
    // Keep the field near the top, right after "name", when adding it to an old file.
    const nameLine = /^(\s*"name"\s*:\s*"[^"]*",\s*\n)/m;
    if (!nameLine.test(raw)) fail('package.json has neither a "version" nor a "name" field');
    next = raw.replace(nameLine, `$1  "version": "${version}",\n`);
  }
  writeIfChanged(files.packageJson, raw, next);
}

function cargoField(text, field) {
  const lines = text.split("\n");
  let inPackage = false;
  for (const line of lines) {
    if (/^\s*\[/.test(line)) inPackage = line.trim() === "[package]";
    if (!inPackage) continue;
    const match = line.match(new RegExp(`^\\s*${field}\\s*=\\s*"([^"]*)"`));
    if (match) return match[1];
  }
  return null;
}

function setCargoTomlVersion(text, version) {
  const lines = text.split("\n");
  let inPackage = false;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*\[/.test(lines[i])) inPackage = lines[i].trim() === "[package]";
    if (!inPackage) continue;
    if (/^\s*version\s*=\s*"[^"]*"/.test(lines[i])) {
      lines[i] = lines[i].replace(/^(\s*version\s*=\s*)"[^"]*"/, `$1"${version}"`);
      return lines.join("\n");
    }
  }
  fail("could not find [package] version in src-tauri/Cargo.toml");
}

function cargoLockVersion(text, packageName) {
  const lines = text.split("\n");
  let inBlock = false;
  let nameMatched = false;
  for (const line of lines) {
    if (line.trim() === "[[package]]") {
      inBlock = true;
      nameMatched = false;
      continue;
    }
    if (!inBlock) continue;
    if (line.startsWith("name = ")) {
      nameMatched = line === `name = "${packageName}"`;
      continue;
    }
    if (nameMatched) {
      const match = line.match(/^version = "([^"]*)"$/);
      if (match) return match[1];
    }
  }
  return null;
}

function setCargoLockVersion(text, packageName, version) {
  const lines = text.split("\n");
  let inBlock = false;
  let nameMatched = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trim() === "[[package]]") {
      inBlock = true;
      nameMatched = false;
      continue;
    }
    if (!inBlock) continue;
    if (line.startsWith("name = ")) {
      nameMatched = line === `name = "${packageName}"`;
      continue;
    }
    if (nameMatched && /^version = "[^"]*"$/.test(line)) {
      lines[i] = `version = "${version}"`;
      return lines.join("\n");
    }
  }
  fail(`could not find [[package]] name = "${packageName}" version in src-tauri/Cargo.lock`);
}

function withVersionFirst(obj, version) {
  const out = {};
  if (obj.name !== undefined) out.name = obj.name;
  out.version = version;
  for (const [key, value] of Object.entries(obj)) {
    if (key === "name" || key === "version") continue;
    out[key] = value;
  }
  return out;
}

function setPackageLockVersion(version) {
  const raw = read(files.packageLock);
  let lock;
  try {
    lock = JSON.parse(raw);
  } catch (error) {
    fail(`cannot parse package-lock.json: ${error.message}`);
  }
  const next = withVersionFirst(lock, version);
  next.packages = { ...(lock.packages || {}) };
  next.packages[""] = withVersionFirst(lock.packages?.[""] || {}, version);
  return writeIfChanged(files.packageLock, raw, JSON.stringify(next, null, 2) + "\n");
}

function setTauriConfigVersionSource() {
  const raw = read(files.tauriConf);
  const pattern = /^(\s*)"version"(\s*:\s*)"[^"]*"/m;
  if (!pattern.test(raw)) fail('could not find "version" in src-tauri/tauri.conf.json');
  const next = raw.replace(pattern, `$1"version"$2"${TAURI_VERSION_SOURCE}"`);
  return writeIfChanged(files.tauriConf, raw, next);
}

function sync() {
  const version = readPackageVersion();

  const cargoBefore = read(files.cargoToml);
  const packageName = cargoField(cargoBefore, "name");
  if (!packageName) fail("could not find [package] name in src-tauri/Cargo.toml");
  const cargoAfter = setCargoTomlVersion(cargoBefore, version);

  const cargoLockBefore = read(files.cargoLock);
  const cargoLockAfter = setCargoLockVersion(cargoLockBefore, packageName, version);

  const changed = [];
  if (writeIfChanged(files.cargoToml, cargoBefore, cargoAfter)) changed.push("src-tauri/Cargo.toml");
  if (writeIfChanged(files.cargoLock, cargoLockBefore, cargoLockAfter)) changed.push("src-tauri/Cargo.lock");
  if (setPackageLockVersion(version)) changed.push("package-lock.json");
  if (setTauriConfigVersionSource()) changed.push("src-tauri/tauri.conf.json");

  if (changed.length) {
    console.log(`[version] synced ${version} -> ${changed.join(", ")}`);
  } else {
    console.log(`[version] all files already in sync (${version})`);
  }
}

function check(args) {
  const version = readPackageVersion();
  const problems = [];

  const cargoText = read(files.cargoToml);
  const cargoVersion = cargoField(cargoText, "version");
  if (cargoVersion !== version) {
    problems.push(`src-tauri/Cargo.toml has ${JSON.stringify(cargoVersion)}, expected ${JSON.stringify(version)}`);
  }

  const packageName = cargoField(cargoText, "name") || "hyperamp-live";
  const lockVersion = cargoLockVersion(read(files.cargoLock), packageName);
  if (lockVersion !== version) {
    problems.push(`src-tauri/Cargo.lock has ${JSON.stringify(lockVersion)}, expected ${JSON.stringify(version)}`);
  }

  let packageLock;
  try {
    packageLock = JSON.parse(read(files.packageLock));
  } catch (error) {
    problems.push(`cannot parse package-lock.json: ${error.message}`);
  }
  if (packageLock) {
    if (packageLock.version !== version) {
      problems.push(`package-lock.json has version ${JSON.stringify(packageLock.version)}, expected ${JSON.stringify(version)}`);
    }
    const rootVersion = packageLock.packages?.[""]?.version;
    if (rootVersion !== version) {
      problems.push(`package-lock.json packages[""] has version ${JSON.stringify(rootVersion)}, expected ${JSON.stringify(version)}`);
    }
  }

  let tauriConf;
  try {
    tauriConf = JSON.parse(read(files.tauriConf));
  } catch (error) {
    problems.push(`cannot parse src-tauri/tauri.conf.json: ${error.message}`);
  }
  if (tauriConf && tauriConf.version !== TAURI_VERSION_SOURCE) {
    problems.push(
      `src-tauri/tauri.conf.json version is ${JSON.stringify(tauriConf.version)}, expected ${JSON.stringify(TAURI_VERSION_SOURCE)} (the path to package.json)`
    );
  }

  let tag;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--tag") tag = args[++i];
    else if (args[i].startsWith("--tag=")) tag = args[i].slice("--tag=".length);
    else fail(`unknown check option: ${args[i]}`);
  }
  if (tag !== undefined) {
    if (!tag) fail("--tag requires a value (e.g. --tag v1.2.3)");
    const tagVersion = tag.startsWith("v") ? tag.slice(1) : tag;
    if (tagVersion !== version) {
      problems.push(`release tag ${JSON.stringify(tag)} does not match package.json version ${JSON.stringify(version)}`);
    }
  }

  if (problems.length) {
    for (const problem of problems) console.error(`[version] ${problem}`);
    console.error("[version] run `npm run version:sync` (or `npm run version:set -- <version>`) to fix");
    process.exit(1);
  }
  console.log(`[version] OK: ${version}${tag ? ` (tag ${tag})` : ""}`);
}

const [command = "check", ...args] = process.argv.slice(2);
switch (command) {
  case "sync":
    if (args.length) fail("sync takes no arguments (use `set <version>` to change the version)");
    sync();
    break;
  case "set": {
    const version = args[0];
    if (!version) fail("usage: node scripts/version.mjs set <version>");
    validateVersion(version, "set");
    setPackageJsonVersion(version);
    sync();
    break;
  }
  case "check":
    check(args);
    break;
  case "-h":
  case "--help":
    console.log("usage: node scripts/version.mjs check [--tag vX.Y.Z] | sync | set <version>");
    break;
  default:
    fail(`unknown command ${JSON.stringify(command)} (expected check, sync or set)`);
}
