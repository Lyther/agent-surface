import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shimFileName } from "../../src/compiler/mcp-shims.mjs";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const cli = path.join(root, "src", "cli.mjs");
export const stripAiAttributionHook = path.join(root, "src", "hooks", "strip-ai-attribution.sh");
const opsServerSkillPath = path.join(root, "skills", "ops-server", "SKILL.md");
const opsSwarmSkillPath = path.join(root, "skills", "ops-swarm", "SKILL.md");
const pentestVulnCtfSkillPath = path.join(root, "skills", "pentest-vuln-ctf", "SKILL.md");
const pentestInitCommandPath = path.join(root, "commands", "pentest-init", "SKILL.md");
const pentestReportCommandPath = path.join(root, "commands", "pentest-report", "SKILL.md");
export const hasLocalOpsServerSkill = existsSync(opsServerSkillPath);
export const hasLocalOpsSwarmSkill = existsSync(opsSwarmSkillPath);
export const hasLocalPentestVulnCtfSkill = existsSync(pentestVulnCtfSkillPath);
export const hasLocalPentestInitCommand = existsSync(pentestInitCommandPath);
export const hasLocalPentestReportCommand = existsSync(pentestReportCommandPath);
export const expectedCommandCount = 13
  + Number(hasLocalPentestInitCommand)
  + Number(hasLocalPentestReportCommand);
export const expectedSkillCount = 8
  + Number(hasLocalOpsServerSkill)
  + Number(hasLocalOpsSwarmSkill)
  + Number(hasLocalPentestVulnCtfSkill);

export function clineIdeUserDataRoot(product) {
  if (process.platform === "darwin") return path.join("Library", "Application Support", product);
  if (process.platform === "win32") return path.join("AppData", "Roaming", product);
  return path.join(".config", product);
}

// SUBSTITUTE_JUSTIFICATION
// - substitute: an empty saoudrizwan.claude-dev-<version> folder in an editor's extensions directory
// - replaces: a Cline extension installed in that editor
// - necessity: the planner's presence check reads only folder names; installing editors and Cline
//   in a test would launch editor clients and download the extension
// - real-option: the real CLI plans against a disposable root
// - proof-limit: proves which per-editor routes are planned, not that the editor loads Cline
// - real-proof: a read-only `install --target cline --scope user --dry-run` against the operator's
//   profile planned the VS Code and Cursor routes
const clineExtensionDirs = { Code: ".vscode", Cursor: ".cursor", Devin: ".devin" };
export function installClineExtension(installRoot, editors = Object.keys(clineExtensionDirs)) {
  for (const editor of editors) {
    mkdirSync(path.join(installRoot, clineExtensionDirs[editor], "extensions", "saoudrizwan.claude-dev-3.86.2"), { recursive: true });
  }
}

export const clineUserMcpRoutes = [
  path.join(".cline", "data", "settings", "cline_mcp_settings.json"),
  ...["Code", "Cursor", "Devin"].map((product) => path.join(
    clineIdeUserDataRoot(product),
    "User",
    "globalStorage",
    "saoudrizwan.claude-dev",
    "settings",
    "cline_mcp_settings.json",
  )),
].sort();

// An all-target plan against an empty root prints one line per file it would write, and npm pack
// JSON lists every packaged file; both outgrow Node's 1 MiB default capture.
export const MAX_CAPTURE_BYTES = 64 * 1024 * 1024;

// Exact creation-mode assertions need a known mask, independent of the caller's shell.
export function withUmask(mask, runSync) {
  const previous = process.umask(mask);
  try {
    return runSync();
  } finally {
    process.umask(previous);
  }
}

export function run(args, options = {}) {
  return execFileSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: MAX_CAPTURE_BYTES,
    ...options,
  });
}

export function status(args, options = {}) {
  return spawnSync(process.execPath, [cli, ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: MAX_CAPTURE_BYTES,
    ...options,
  });
}

export function files(dir) {
  const out = [];
  let entries;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      entries = readdirSync(dir, { withFileTypes: true });
      break;
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  if (!entries) return out;
  for (const name of entries) {
    const full = path.join(dir, name.name);
    if (name.isDirectory()) out.push(...files(full));
    if (name.isFile()) out.push(full);
  }
  return out;
}

// An interrupted run reaches the exit hooks that remove disposable checkouts and homes only
// through process.exit.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(signal, () => process.exit(130));
}

// A case that rewrites tracked sources runs in a disposable worktree of HEAD carrying this
// checkout's uncommitted changes, so neither the rewrite nor an interrupted run can touch the
// checkout the operator and other agents edit. check reads only gitlinks; build needs the
// populated submodules, which linkSubmodules links in rather than clones.
export function disposableCheckout({ linkSubmodules = false } = {}) {
  const parent = mkdtempSync(path.join(os.tmpdir(), "agent-surface-checkout-"));
  const dir = path.join(parent, "repo");
  const git = (args, options = {}) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: MAX_CAPTURE_BYTES, ...options });
  const links = [];
  const remove = () => {
    process.off("exit", remove);
    if (!existsSync(parent)) return;
    try {
      // Unlink first, so removing the worktree never descends into the shared checkout.
      for (const link of links) rmSync(link, { force: true });
      try {
        git(["worktree", "remove", "--force", dir]);
      } catch {
        // the directory is removed below either way
      }
      rmSync(parent, { recursive: true, force: true });
      git(["worktree", "prune"]);
    } catch {
      // best-effort cleanup during teardown
    }
  };
  process.once("exit", remove);
  // One HEAD for the worktree and the diff, even if another agent commits in between.
  const head = git(["rev-parse", "HEAD"]).trim();
  git(["worktree", "add", "--detach", "--quiet", dir, head]);
  // Submodule pointers, a staged pin bump included, carry over as index entries; a pointer change
  // cannot apply where the submodules are not initialized.
  const gitlinks = git(["ls-files", "--stage"]).split("\n").filter((line) => line.startsWith("160000 "));
  if (gitlinks.length > 0) git(["update-index", "--index-info"], { cwd: dir, input: `${gitlinks.join("\n")}\n` });
  const excludeGitlinks = gitlinks.map((line) => `:(exclude)${line.split("\t")[1]}`);
  const changes = git(
    ["diff", "--no-ext-diff", "--no-color", "--src-prefix=a/", "--dst-prefix=b/", "--binary", head, "--", ".", ...excludeGitlinks],
    { encoding: "buffer" },
  );
  if (changes.length > 0) git(["apply", "--whitespace=nowarn"], { cwd: dir, input: changes });
  for (const file of git(["ls-files", "--others", "--exclude-standard", "-z", "--", ".", ":(exclude)external"]).split("\0")) {
    // An embedded repository is listed as a directory; a file can vanish after the listing.
    if (!file || file.endsWith("/")) continue;
    const source = path.join(root, file);
    const info = lstatSync(source, { throwIfNoEntry: false });
    if (!info || !(info.isFile() || info.isSymbolicLink())) continue;
    mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    try {
      if (info.isSymbolicLink()) symlinkSync(readlinkSync(source), path.join(dir, file));
      else copyFileSync(source, path.join(dir, file));
    } catch (error) {
      if (error?.code !== "ENOENT") throw error;
    }
  }
  const link = (relative) => {
    const target = path.join(dir, relative);
    rmSync(target, { recursive: true, force: true });
    symlinkSync(path.join(root, relative), target, process.platform === "win32" ? "junction" : "dir");
    links.push(target);
  };
  link("node_modules");
  if (linkSubmodules) {
    for (const line of git(["submodule", "status"]).split("\n")) {
      const initialized = /^[ +U][0-9a-f]+ (\S+)/.exec(line);
      if (initialized) link(initialized[1]);
    }
  }
  const sandboxCli = path.join(dir, "src", "cli.mjs");
  // Installs here require a disposable HOME so that launchers never point into a deleted checkout.
  return {
    root: dir,
    run: (args, options = {}) => execFileSync(process.execPath, [sandboxCli, ...args], { cwd: dir, encoding: "utf8", maxBuffer: MAX_CAPTURE_BYTES, ...options }),
    status: (args, options = {}) => spawnSync(process.execPath, [sandboxCli, ...args], { cwd: dir, encoding: "utf8", maxBuffer: MAX_CAPTURE_BYTES, ...options }),
    remove,
  };
}

// SUBSTITUTE_JUSTIFICATION
// - substitute: an optional credentialed service in an isolated registry
// - replaces: a dependency on an operator-installed third-party application
// - necessity: the shipped registry has no credentialed MCP
// - real-option: the CLI runs a local shim installation recipe and resolves it off PATH
// - proof-limit: no third-party package manager or remote provider is exercised
// - real-proof: live-provision starts the built Grimoire server via the generated command
export function credentialServiceCheckout() {
  const sandbox = disposableCheckout();
  const file = path.join(sandbox.root, "src", "registry", "optional-services.json");
  const registry = JSON.parse(readFileSync(file, "utf8"));
  const recipe = {
    run: [process.execPath, path.join(root, "tests", "fixtures", "install-demo.mjs")],
    source: "local demo launcher",
  };
  registry.services.demo = {
    status: "optional", kind: "mcp", optional: true,
    source_url: "https://github.com/Lyther/agent-surface",
    notes: ["Test-only launcher for the checkout's Grimoire server."],
    mcp: {
      server: { type: "stdio", command: "surface-demo", args: [] },
      validation_hint: "Start the generated command and verify Grimoire's tools/list response.",
    },
    credentials: { optional: [{ name: "DEMO_LABEL" }] },
    provisioning: { prerequisites: [
      {
        id: "surface-demo", kind: "launch-binary",
        detect: { paths: ["~/.local/bin/surface-demo", "~/.local/bin/surface-demo.cmd"] },
        recipes: { darwin: [recipe], linux: [recipe], win32: [recipe] },
      },
      { id: "demo-extra", kind: "tool", optional: true, detect: { files: ["~/.demo-extra"] } },
    ] },
  };
  writeFileSync(file, JSON.stringify(registry));
  return sandbox;
}

// A suite keeps every fixture path under one temporary root that only this run owns. A fixed path
// such as /tmp/agent-surface-evidence is shared by every checkout and every TMPDIR, so concurrent runs
// deleted each other's fixtures. The root is removed when the run exits; the call returns a path maker.
export function ownTempRoot(suite) {
  const dir = mkdtempSync(path.join(os.tmpdir(), `agent-surface-${suite}-`));
  process.once("exit", () => rmSync(dir, { recursive: true, force: true }));
  return (...parts) => path.join(dir, ...parts);
}

// An install that wires a wrapped MCP server writes the shared env launcher into $HOME/.local/bin
// and its launcher module into $HOME/.local/share/agent-surface. A suite that runs such installs calls this
// first: HOME points at a disposable home with the operator's provisioned binaries
// linked in, so prerequisite detection finds the real tools while the launcher lands
// in the disposable home and the operator's is never rewritten.
export function useDisposableHome() {
  const operatorHome = os.homedir();
  const home = mkdtempSync(path.join(os.tmpdir(), "agent-surface-home-"));
  const links = [];
  const link = (target, source) => {
    mkdirSync(path.dirname(target), { recursive: true });
    symlinkSync(source, target);
    links.push(target);
  };
  const operatorBin = path.join(operatorHome, ".local", "bin");
  for (const name of existsSync(operatorBin) ? readdirSync(operatorBin) : []) {
    if (name !== "agent-surface-mcp-env") link(path.join(home, ".local", "bin", name), path.join(operatorBin, name));
  }
  // Grimoire requires its built index beside the launcher so failed/missing index builds are caught.
  // Resolve from the operator's effective GRIMOIRE_DIR before stripping overrides in the disposable env.
  const operatorGrimoireDir = process.env.GRIMOIRE_DIR ?? path.join(operatorHome, ".grimoire");
  const grimoireIndex = path.resolve(operatorGrimoireDir, "index.sqlite");
  if (existsSync(grimoireIndex)) link(path.join(home, ".grimoire", "index.sqlite"), grimoireIndex);
  const saved = {
    HOME: process.env.HOME,
    USERPROFILE: process.env.USERPROFILE,
    XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
    GRIMOIRE_DIR: process.env.GRIMOIRE_DIR,
    SYNAPSE_DB_DIR: process.env.SYNAPSE_DB_DIR,
  };
  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere.
  process.env.HOME = home;
  process.env.USERPROFILE = home;
  process.env.XDG_CONFIG_HOME = path.join(home, ".config");
  delete process.env.GRIMOIRE_DIR;
  delete process.env.SYNAPSE_DB_DIR;
  let restored = false;
  const restore = () => {
    if (restored) return;
    process.off("exit", restore);
    restored = true;
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    try {
      // Unlink first, so removing the home never descends into the operator's.
      for (const target of links) rmSync(target, { force: true });
      rmSync(home, { recursive: true, force: true });
    } catch {
      // best-effort cleanup during teardown
    }
  };
  process.once("exit", restore);
  return { home, restore };
}

const TOML_PYTHONS = ["python3", "python3.13", "python3.12", "python3.11"];

function assertTomlParses(dir) {
  const script = `
import pathlib
import sys
import tomllib
bad = []
for p in pathlib.Path(sys.argv[1]).rglob("*.toml"):
    try:
        tomllib.loads(p.read_text())
    except Exception as exc:
        bad.append(f"{p}: {exc}")
if bad:
    raise SystemExit("\\n".join(bad))
`;
  // tomllib (Python 3.11+) is the independent TOML oracle. macOS ships 3.9 as /usr/bin/python3, so
  // try the versioned names too and fail with the requirement instead of a bare ImportError.
  const interpreter = TOML_PYTHONS.find((name) => spawnSync(name, ["-c", "import tomllib"], { stdio: "ignore" }).status === 0);
  if (!interpreter) {
    throw new Error(`TOML check needs Python >= 3.11 (tomllib): none of ${TOML_PYTHONS.join(", ")} on PATH provides it; put a newer python3 first on PATH`);
  }
  execFileSync(interpreter, ["-c", script, dir], {
    cwd: root,
    encoding: "utf8",
  });
}

export function assertCodexAgentTomlParses() {
  assertTomlParses(path.join(root, "dist", "codex", ".codex", "agents"));
}

// A home whose first-party launchers exist. Headless without -y an install wires no MCP entry while a
// prerequisite is missing, and the dry run previews exactly that, so a test that reads planned MCP
// routes needs a home where nothing is missing. Plain files, not substitutes: detection reads them
// and nothing runs them.
// Names follow the production shim naming (`.cmd` on Windows, where an extensionless file is not
// executable); `platform` lets a test check the Windows fixture from any host.
export function writeFirstPartyLaunchers(home, platform = process.platform) {
  const bin = path.join(home, ".local", "bin");
  mkdirSync(bin, { recursive: true });
  mkdirSync(path.join(home, ".grimoire"), { recursive: true });
  writeFileSync(path.join(home, ".grimoire", "index.sqlite"), "");
  for (const launcher of ["synapse-bridge", "synapse-hook", "grimoire-server"]) {
    writeFileSync(path.join(bin, shimFileName(launcher, platform)), "#!/usr/bin/env node\n", { mode: 0o755 });
  }
}
