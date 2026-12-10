#!/usr/bin/env node
// The first-party MCP build publishes `dist` only once a fresh build succeeded. The launchers in
// ~/.local/bin exec `dist` directly, so a rebuild that wiped it first would leave every new host
// session without a server whenever the compile failed. Runs the real npm against a fixture package
// whose build script stands in for tsc and honours the same `--outDir` flag.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { installAndBuild } from "../../src/compiler/mcp-build.mjs";

const pkg = mkdtempSync(path.join(os.tmpdir(), "agent-surface-mcp-build-"));
// No dependencies to fetch, so keep npm from reaching the registry for its audit or notices. Keys
// are set and restored one by one: replacing process.env with a plain object would detach it from
// the real environment that os.homedir() reads, breaking every suite that runs after this one.
const quietNpm = { npm_config_audit: "false", npm_config_fund: "false", npm_config_update_notifier: "false" };
const savedEnv = Object.fromEntries(Object.keys(quietNpm).map((key) => [key, process.env[key]]));
Object.assign(process.env, quietNpm);

const read = (rel) => readFileSync(path.join(pkg, rel), "utf8");
const setVersion = (version) => writeFileSync(path.join(pkg, "version.txt"), version);

try {
  writeFileSync(path.join(pkg, "package.json"), JSON.stringify({
    name: "mcp-build-fixture",
    version: "0.0.0",
    private: true,
    scripts: { build: "node build.mjs" },
  }));
  writeFileSync(path.join(pkg, "build.mjs"), [
    "import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';",
    "const outDir = process.argv[process.argv.indexOf('--outDir') + 1];",
    "if (!outDir || outDir.startsWith('--')) throw new Error('build ran without --outDir');",
    "const version = readFileSync('version.txt', 'utf8');",
    "mkdirSync(outDir + '/src', { recursive: true });",
    "writeFileSync(outDir + '/src/server.js', version);",
    "if (version === 'broken') process.exit(1);",
    "",
  ].join("\n"));

  setVersion("v1");
  installAndBuild(pkg);
  assert.equal(read("dist/src/server.js"), "v1", "a first build publishes dist");

  writeFileSync(path.join(pkg, "dist", "src", "stale.js"), "no source produces this any more");
  mkdirSync(path.join(pkg, "dist.next", "src"), { recursive: true });
  writeFileSync(path.join(pkg, "dist.next", "src", "crashed.js"), "left by an interrupted build");
  setVersion("v2");
  installAndBuild(pkg);
  assert.equal(read("dist/src/server.js"), "v2", "a rebuild publishes the new output");
  assert.equal(existsSync(path.join(pkg, "dist", "src", "stale.js")), false, "a rebuild drops files no source produces");
  assert.equal(existsSync(path.join(pkg, "dist", "src", "crashed.js")), false, "an interrupted build's output never reaches dist");
  assert.equal(existsSync(path.join(pkg, "dist.prev")), false, "the replaced build is removed after publishing");
  assert.equal(existsSync(path.join(pkg, "dist.next")), false, "the staged build is what became dist");

  setVersion("broken");
  assert.throws(() => installAndBuild(pkg), /npm run build failed/, "a failing compile fails the install");
  assert.equal(read("dist/src/server.js"), "v2", "a failing compile leaves the previous build serving");
  assert.equal(existsSync(path.join(pkg, "dist.next")), false, "a failing compile removes the partial staged build");
} finally {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(pkg, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

console.log("mcp-build: ok");
