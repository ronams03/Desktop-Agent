// Builds the single-file AgentDesk desktop launcher (dist/AgentDesk.exe)
// from the electron-builder "dir" output (dist/win-unpacked).
//
// The launcher is compiled with NSIS from build/portable.nsi. It extracts the
// app once per build into %LOCALAPPDATA%\AgentDesk\<buildId> and then starts
// it from there, so relaunches are instant and concurrent launches cannot
// corrupt a shared extraction directory.

const { spawnSync } = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const unpackedDir = path.join(root, "dist", "win-unpacked");
const appExe = path.join(unpackedDir, "AgentDesk.exe");
const serverDir = path.join(unpackedDir, "resources", "app-server");
const serverJs = path.join(serverDir, "server.js");
const nextEntry = path.join(serverDir, "node_modules", "next", "dist", "server", "next.js");
const iconFile = path.join(root, "build", "icon.ico");
const scriptFile = path.join(root, "build", "portable.nsi");
const outFile = path.join(root, "dist", "AgentDesk.exe");

function fail(message) {
  console.error(`build-portable: ${message}`);
  process.exit(1);
}

function findMakensis() {
  const candidates = [];
  if (process.env.MAKENSIS) candidates.push(process.env.MAKENSIS);

  const cacheRoot = path.join(
    process.env.LOCALAPPDATA || "",
    "electron-builder",
    "Cache"
  );
  if (fs.existsSync(cacheRoot)) {
    for (const entry of fs.readdirSync(cacheRoot)) {
      if (!/^nsis-\d/.test(entry)) continue;
      const nsisDir = path.join(cacheRoot, entry);
      for (const sub of fs.readdirSync(nsisDir)) {
        if (sub.endsWith(".state") || sub.endsWith(".7z")) continue;
        candidates.push(path.join(nsisDir, sub, "Bin", "makensis.exe"));
        candidates.push(path.join(nsisDir, sub, "makensis.exe"));
      }
    }
  }

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }

  // Fall back to a system-wide makensis on PATH.
  const probe = spawnSync("where", ["makensis"], { encoding: "utf8" });
  if (probe.status === 0) {
    const first = probe.stdout.split(/\r?\n/).find((line) => line.trim());
    if (first && fs.existsSync(first.trim())) return first.trim();
  }

  fail(
    "makensis.exe not found. Install NSIS or let electron-builder download its NSIS cache first."
  );
}

if (!fs.existsSync(appExe) || !fs.existsSync(serverJs)) {
  fail(
    "dist/win-unpacked is missing. Run `electron-builder --win --x64 --dir` first."
  );
}
if (!fs.existsSync(nextEntry)) {
  fail(
    `Bundled runtime modules are missing at ${path.join(serverDir, "node_modules")}. ` +
      "Run `node scripts/prepare-standalone.js` before electron-builder."
  );
}
if (!fs.existsSync(iconFile)) fail(`Missing icon: ${iconFile}`);

// Deterministic id from the package version + payload content: rebuilding the
// same payload reuses the already-extracted folder; a new build gets a new one.
function computeBuildId() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const hash = crypto.createHash("sha1");

  function walk(dir, acc) {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) walk(full, acc);
      else acc.push([path.relative(unpackedDir, full).replace(/\\/g, "/"), full]);
    }
  }

  const entries = [];
  walk(unpackedDir, entries);
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  for (const [rel, full] of entries) {
    hash.update(rel);
    hash.update("\0");
    hash.update(fs.readFileSync(full));
    hash.update("\0");
  }

  return `${pkg.version || "1.0.0"}-${hash.digest("hex").slice(0, 8)}`;
}

const started = Date.now();
console.log("build-portable: hashing payload...");
const buildId = computeBuildId();

const makensis = findMakensis();
console.log(`build-portable: makensis = ${makensis}`);

fs.rmSync(outFile, { force: true });

const result = spawnSync(
  makensis,
  [
    "/V2",
    "/NOCD",
    "/INPUTCHARSET",
    "UTF8",
    `/DAPP_DIR=${unpackedDir}`,
    `/DBUILD_ID=${buildId}`,
    `/DOUT_FILE=${outFile}`,
    `/DBUILD_ICON=${iconFile}`,
    scriptFile,
  ],
  { stdio: "inherit" }
);

if (result.error) fail(`failed to start makensis: ${result.error.message}`);
if (result.status !== 0) fail(`makensis exited with code ${result.status}`);
if (!fs.existsSync(outFile)) fail("makensis succeeded but the output exe is missing");

const sizeMb = (fs.statSync(outFile).size / 1024 / 1024).toFixed(1);
const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(
  `build-portable: wrote ${outFile} (${sizeMb} MB, build ${buildId}) in ${seconds}s`
);
