#!/usr/bin/env node
// The first-party MCP build publishes `dist` only once a fresh build succeeded. The launchers in
// ~/.local/bin exec `dist` directly, so a rebuild that wiped it first would leave every new host
// session without a server whenever the compile failed. Runs the real npm against a fixture package
// whose build script stands in for tsc and honours the same `--outDir` flag.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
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

  // An offline/failed `npm ci` must keep the existing node_modules + launcher runnable.
  const pkgDep = path.join(pkg, "with-dep");
  const depMod = path.join(pkgDep, "node_modules", "fake-dep");
  const emptyCache = path.join(pkg, "empty-npm-cache");
  mkdirSync(path.join(pkgDep, "dist", "src"), { recursive: true });
  mkdirSync(depMod, { recursive: true });
  mkdirSync(emptyCache, { recursive: true });
  writeFileSync(path.join(depMod, "package.json"), JSON.stringify({ name: "fake-dep", version: "1.0.0", type: "module", main: "index.js" }));
  writeFileSync(path.join(depMod, "index.js"), "export const DEP_OK = 'dep:ok';\n");
  writeFileSync(path.join(pkgDep, "package.json"), JSON.stringify({
    name: "mcp-dep-fixture",
    version: "1.0.0",
    private: true,
    type: "module",
    scripts: { build: "node -e 'process.exit(0)'" },
    dependencies: { "fake-dep": "1.0.0" },
  }));
  writeFileSync(path.join(pkgDep, "package-lock.json"), JSON.stringify({
    name: "mcp-dep-fixture",
    version: "1.0.0",
    lockfileVersion: 3,
    requires: true,
    packages: {
      "": { name: "mcp-dep-fixture", version: "1.0.0", dependencies: { "fake-dep": "1.0.0" } },
      "node_modules/fake-dep": {
        version: "1.0.0",
        resolved: "https://127.0.0.1:9/fake-dep/-/fake-dep-1.0.0.tgz",
        integrity: "sha512-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==",
      },
    },
  }));
  const serverEntry = path.join(pkgDep, "dist", "src", "server.js");
  writeFileSync(serverEntry, "import { DEP_OK } from 'fake-dep'; console.log(DEP_OK);\n");

  const runServer = () => spawnSync(process.execPath, [serverEntry], { encoding: "utf8" });
  const beforeRun = runServer();
  assert.equal(beforeRun.status, 0, beforeRun.stderr);
  assert.equal(beforeRun.stdout.trim(), "dep:ok");

  const prevOffline = process.env.npm_config_offline;
  const prevCache = process.env.npm_config_cache;
  process.env.npm_config_offline = "true";
  process.env.npm_config_cache = emptyCache;
  try {
    assert.throws(() => installAndBuild(pkgDep), /npm ci failed/, "offline npm ci fails cleanly");
  } finally {
    if (prevOffline === undefined) delete process.env.npm_config_offline;
    else process.env.npm_config_offline = prevOffline;
    if (prevCache === undefined) delete process.env.npm_config_cache;
    else process.env.npm_config_cache = prevCache;
  }

  assert.equal(existsSync(path.join(pkgDep, ".npm-stage")), false, "staging dir is removed after failed npm ci");
  assert.equal(existsSync(path.join(depMod, "index.js")), true, "existing node_modules survived failed npm ci");
  const afterRun = runServer();
  assert.equal(afterRun.status, 0, `previous launcher must stay runnable after failed reinstall: ${afterRun.stderr}`);
  assert.equal(afterRun.stdout.trim(), "dep:ok");

  // If deleting retired `dist.prev` fails after `dist.next -> dist` published,
  // `node_modules` must not roll back to the old dependencies and mismatch the live new server.
  if (process.platform !== "win32" && process.getuid?.() !== 0) {
    const pkgUpgrade = path.join(pkg, "cleanup-failure");
    const depSrc = path.join(pkg, "dep-v2-src");
    mkdirSync(depSrc, { recursive: true });
    writeFileSync(path.join(depSrc, "package.json"), JSON.stringify({ name: "fixture-dep", version: "2.0.0", type: "module", main: "index.js" }));
    writeFileSync(path.join(depSrc, "index.js"), "export const NEW = 'new:2.0.0';\n");
    const pack = spawnSync("npm", ["pack", "--silent"], { cwd: depSrc, encoding: "utf8" });
    assert.equal(pack.status, 0, pack.stderr);
    const tgzName = pack.stdout.trim().split(/\r?\n/).pop();

    const oldDep = path.join(pkgUpgrade, "node_modules", "fixture-dep");
    const lockedDir = path.join(pkgUpgrade, "dist", "locked");
    mkdirSync(oldDep, { recursive: true });
    mkdirSync(path.join(pkgUpgrade, "dist", "src"), { recursive: true });
    mkdirSync(lockedDir, { recursive: true });
    writeFileSync(path.join(oldDep, "package.json"), JSON.stringify({ name: "fixture-dep", version: "1.0.0", type: "module", main: "index.js" }));
    writeFileSync(path.join(oldDep, "index.js"), "export const OLD = 'old:1.0.0';\n");
    writeFileSync(path.join(pkgUpgrade, "dist", "src", "server.js"), "import { OLD } from 'fixture-dep'; console.log(OLD);\n");
    writeFileSync(path.join(lockedDir, "keep"), "x\n");
    writeFileSync(path.join(pkgUpgrade, "build.mjs"), [
      "import { mkdirSync, writeFileSync } from 'node:fs';",
      "const outDir = process.argv[process.argv.indexOf('--outDir') + 1];",
      "mkdirSync(`${outDir}/src`, { recursive: true });",
      "writeFileSync(`${outDir}/src/server.js`, \"import { NEW } from 'fixture-dep'; console.log(NEW);\\n\");",
      "",
    ].join("\n"));
    writeFileSync(path.join(pkgUpgrade, "package.json"), JSON.stringify({
      name: "mcp-upgrade-fixture",
      version: "2.0.0",
      private: true,
      type: "module",
      scripts: { build: "node build.mjs" },
      dependencies: { "fixture-dep": `file:${path.join(depSrc, tgzName)}` },
    }));

    chmodSync(lockedDir, 0o555);
    try {
      assert.throws(() => installAndBuild(pkgUpgrade), /EACCES|EPERM|ENOTEMPTY/, "post-publish dist.prev cleanup error still surfaces");
      assert.equal(
        JSON.parse(readFileSync(path.join(pkgUpgrade, "node_modules", "fixture-dep", "package.json"), "utf8")).version,
        "2.0.0",
        "published new build keeps new 2.0.0 dependencies instead of rolling node_modules back",
      );
      const upgradedRun = spawnSync(process.execPath, [path.join(pkgUpgrade, "dist", "src", "server.js")], { encoding: "utf8" });
      assert.equal(upgradedRun.status, 0, upgradedRun.stderr);
      assert.equal(upgradedRun.stdout.trim(), "new:2.0.0");
    } finally {
      for (const candidate of [path.join(pkgUpgrade, "dist.prev", "locked"), lockedDir]) {
        if (existsSync(candidate)) chmodSync(candidate, 0o755);
      }
    }

    // Regression (F003): pre-publish cleanup failures on `dist.next` (before build or during
    // rollback after a compile error) must keep the previous 1.0.0 dependencies paired with `dist`.
    for (const scenario of ["locked-stale-output", "locked-after-compile-error"]) {
      const pkgRollback = path.join(pkg, scenario);
      const oldMod = path.join(pkgRollback, "node_modules", "fixture-dep");
      const liveEntry = path.join(pkgRollback, "dist", "src", "server.js");
      const lockedStaged = path.join(pkgRollback, "dist.next", "locked");
      mkdirSync(oldMod, { recursive: true });
      mkdirSync(path.dirname(liveEntry), { recursive: true });
      writeFileSync(path.join(oldMod, "package.json"), JSON.stringify({ name: "fixture-dep", version: "1.0.0", type: "module", main: "index.js" }));
      writeFileSync(path.join(oldMod, "index.js"), "export const OLD = 'old:1.0.0';\n");
      writeFileSync(liveEntry, "import { OLD } from 'fixture-dep'; console.log(OLD);\n");
      writeFileSync(path.join(pkgRollback, "build.mjs"), [
        "import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';",
        "mkdirSync('dist.next/locked', { recursive: true });",
        "writeFileSync('dist.next/locked/keep', 'partial');",
        scenario === "locked-after-compile-error" ? "chmodSync('dist.next/locked', 0o555);" : "",
        "process.exit(1);",
        "",
      ].join("\n"));
      writeFileSync(path.join(pkgRollback, "package.json"), JSON.stringify({
        name: `mcp-rollback-${scenario}`,
        version: "2.0.0",
        private: true,
        type: "module",
        scripts: { build: "node build.mjs" },
        dependencies: { "fixture-dep": `file:${path.join(depSrc, tgzName)}` },
      }));
      if (scenario === "locked-stale-output") {
        mkdirSync(lockedStaged, { recursive: true });
        writeFileSync(path.join(lockedStaged, "keep"), "interrupted");
        chmodSync(lockedStaged, 0o555);
      }

      try {
        assert.throws(
          () => installAndBuild(pkgRollback),
          scenario === "locked-stale-output" ? /EACCES|EPERM|ENOTEMPTY/ : /npm run build failed/,
          `${scenario}: surfaces primary error`,
        );
        assert.equal(
          JSON.parse(readFileSync(path.join(pkgRollback, "node_modules", "fixture-dep", "package.json"), "utf8")).version,
          "1.0.0",
          `${scenario}: active node_modules stays paired on 1.0.0`,
        );
        assert.equal(existsSync(path.join(pkgRollback, "node_modules.prev")), false, `${scenario}: no stranded node_modules.prev`);
        const liveRun = spawnSync(process.execPath, [liveEntry], { encoding: "utf8" });
        assert.equal(liveRun.status, 0, `${scenario}: previous server stays runnable: ${liveRun.stderr}`);
        assert.equal(liveRun.stdout.trim(), "old:1.0.0");
      } finally {
        if (existsSync(lockedStaged)) chmodSync(lockedStaged, 0o755);
      }
    }
  }
} finally {
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  rmSync(pkg, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

console.log("mcp-build: ok");
