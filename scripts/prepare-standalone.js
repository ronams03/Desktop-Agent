// Copies Next.js standalone runtime assets into .next/standalone so the
// packaged Electron app can serve the full UI offline.
const fs = require("node:fs");
const path = require("node:path");

const root = path.join(__dirname, "..");
const standalone = path.join(root, ".next", "standalone");

if (!fs.existsSync(standalone)) {
  console.error("Missing .next/standalone — run `next build` first.");
  process.exit(1);
}

function copyDir(from, to) {
  if (!fs.existsSync(from)) return false;
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true });
  return true;
}

copyDir(path.join(root, ".next", "static"), path.join(standalone, ".next", "static"));
copyDir(path.join(root, "public"), path.join(standalone, "public"));

// The standalone runtime `node_modules` is shipped as a second extraResources
// entry directly into `resources/app-server/node_modules` (electron-builder
// skips a root-level `node_modules` folder when copying a directory, but not
// when that folder is the source itself). No runtime renaming/copying is needed.
const nm = path.join(standalone, "node_modules");
if (!fs.existsSync(path.join(nm, "next"))) {
  console.error(`Missing ${nm} — run \`next build\` first.`);
  process.exit(1);
}

// Next's output-file tracing can pick up build output folders from the project
// root (e.g. a previous `dist/` with the packaged app), recursively bloating the
// standalone runtime and the exe. Never ship those.
fs.rmSync(path.join(standalone, "dist"), { recursive: true, force: true });

// Drop any local .env files from the bundle; runtime env is set by Electron.
for (const name of [".env", ".env.production", ".env.local", ".env.production.local"]) {
  fs.rmSync(path.join(standalone, name), { force: true });
}

const serverJs = path.join(standalone, "server.js");
if (!fs.existsSync(serverJs)) {
  console.error(`Standalone server missing at ${serverJs}`);
  process.exit(1);
}
console.log(`Standalone app prepared at ${standalone}`);
