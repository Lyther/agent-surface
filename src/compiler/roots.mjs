// Per-target install roots + output path/naming helpers. Pure: (scope|context) -> path string.
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { fail } from "./util.mjs";

export function installRootUserOrProject(scope) {
  return scope === "user" ? os.homedir() : process.cwd();
}

// Several hosts have no project-scope layout of their own: installing them means writing into the
// home directory (or one directory under it), and a project install only makes sense via --dest.
// `homeOnly` lets `--target all` skip these at project scope without calling the root, which exits.
function homeOnlyInstallRoot(message, subdirectory = null) {
  const root = (scope) => {
    if (scope !== "user") fail(message);
    return subdirectory === null ? os.homedir() : path.join(os.homedir(), subdirectory);
  };
  root.homeOnly = true;
  return root;
}

export const installRootHomeOnly = homeOnlyInstallRoot("this target supports --scope user only unless --dest is supplied");
export const installRootCodex = homeOnlyInstallRoot("codex install supports --scope user only unless --dest is supplied");

export function installRootKimiCode(scope) {
  if (scope === "project") return process.cwd();
  return path.resolve(process.env.KIMI_CODE_HOME ?? path.join(os.homedir(), ".kimi-code"));
}

export const installRootAntigravityCli = homeOnlyInstallRoot("antigravity-cli install supports --scope user only unless --dest is supplied", ".gemini");
// Where install stages the plugin, under the install root; `agy plugin install` imports it from there.
export const antigravityCliStagedPlugin = path.join("antigravity-cli", "plugins", "agent-surface");
export const installRootVsCode = homeOnlyInstallRoot("vscode install supports --scope user only unless --dest is supplied");

// An adapter gives an output root as a path or, where it depends on the scope, as a function.
export function outputRootFor(value, context) {
  return typeof value === "function" ? value(context) : value;
}

// Common scope-aware directory layout shared by hosts whose user/project config directories hold
// skills/, agents/, an instruction document, and config files.
export function hostLayout(userRoot, projectRoot = userRoot, { userInstruction = "AGENTS.md", projectInstruction = "AGENTS.md" } = {}) {
  const rootFor = (context) => (context.scope === "user" ? outputRootFor(userRoot, context) : outputRootFor(projectRoot, context));
  return {
    root: rootFor,
    skills: (context) => path.join(rootFor(context), "skills"),
    agents: (context) => path.join(rootFor(context), "agents"),
    instruction: (context) => (context.scope === "user" ? path.join(rootFor(context), userInstruction) : projectInstruction),
    file: (...segments) => (context) => path.join(rootFor(context), ...segments),
  };
}

export const deepagentsLayout = hostLayout(
  (context) => path.join(".deepagents", context.agentName ?? "agent"),
  ".deepagents",
  { projectInstruction: path.join(".deepagents", "AGENTS.md") },
);
// Grok reads ~/.grok/AGENTS.md as global instructions, outside project trust, and a project's AGENTS.md
// files from the session directory up to the repository root.
export const grokBuildLayout = hostLayout(".grok");
export const qoderLayout = hostLayout(".qoder");
// Qwen Code loads both QWEN.md and AGENTS.md, from ~/.qwen and from every directory between the working
// directory and the project root, so a project's shared AGENTS.md already reaches it.
export const qwenCodeLayout = hostLayout(".qwen", ".qwen", { userInstruction: "QWEN.md" });
export const kiroLayout = hostLayout(".kiro");
export const auggieLayout = hostLayout(".augment", ".augment", { userInstruction: path.join("rules", "agent-surface.md") });
export const crushLayout = hostLayout(path.join(".config", "crush"), ".crush", { userInstruction: "CRUSH.md" });
export const hermesLayout = hostLayout(process.platform === "win32" ? path.join("AppData", "Local", "hermes") : ".hermes", ".hermes");
export const junieLayout = hostLayout(".junie");
export const ompLayout = hostLayout(path.join(".omp", "agent"), ".omp");
export const vibeLayout = hostLayout(".vibe");
// Pi reads a project's .pi/mcp.json only after the project is trusted.
export const piLayout = hostLayout(path.join(".pi", "agent"), ".pi");
// Poolside documents personal instructions at the default config home's AGENTS.md. Poolside honors
// XDG_CONFIG_HOME, but agent-surface does not follow it: the client's environment is not known at install time.
export const poolLayout = hostLayout(path.join(".config", "poolside"), ".poolside");
// Kimi Code loads <KIMI_CODE_HOME>/AGENTS.md, then .kimi-code/AGENTS.md and AGENTS.md in each directory
// from the git root down, so a project install shares the root AGENTS.md.
export const kimiCodeLayout = hostLayout("", ".kimi-code");
// OpenCode reads its user root under XDG_CONFIG_HOME when that is set; an install does not follow the
// installing shell's environment, and a user plan says so instead (notices.mjs).
export const opencodeLayout = hostLayout(path.join(".config", "opencode"), ".opencode");
export const opencodeSynapsePlugin = opencodeLayout.file("plugins", "agent-surface-synapse", "server.js");
export const copilotLayout = hostLayout(".copilot", ".github", {
  userInstruction: "copilot-instructions.md",
  projectInstruction: path.join(".github", "copilot-instructions.md"),
});
export const kiloLayout = hostLayout(path.join(".config", "kilo"), ".kilo");
// Trae splits by root set: the international IDE and Trae CLI 2.0 read ~/.trae, the CN IDE reads
// ~/.trae-cn, and every edition reads the project's .trae directory.
export const traeCnLayout = hostLayout(".trae-cn", ".trae");

// Codex reads CODEX_HOME/AGENTS.md and a project's AGENTS.md files from the repository root down,
// never a project's .codex/AGENTS.md.
export function codexInstructionPath(context) {
  return context.scope === "user" ? path.join(".codex", "AGENTS.md") : "AGENTS.md";
}

export function droidInstructionPath(context) {
  return context.scope === "user" ? path.join(".factory", "AGENTS.md") : "AGENTS.md";
}

// Claude Code reads this through an @import in .claude/CLAUDE.md.
export const claudeRulesDocument = path.join(".claude", "agent-surface", "rules.md");

export function claudeMcpPath(context) {
  return context.scope === "user" ? ".claude.json" : ".mcp.json";
}

export function claudeSettingsPath() {
  return path.join(".claude", "settings.json");
}

export function deepagentsSubagentOutputName(source) {
  return path.join(source.metadata.name, "AGENTS.md");
}

export function deepagentsMcpPath() {
  return path.join(".deepagents", ".mcp.json");
}

export function clineRuleRoot(context) {
  return context.scope === "user" ? path.join("Documents", "Cline", "Rules") : ".clinerules";
}

export function clineMcpPath() {
  return path.join(".cline", "data", "settings", "cline_mcp_settings.json");
}

// The Cline extension keeps one settings file per host IDE, under that IDE's user-data root.
function clineExtensionMcpPath(product) {
  return (context) => path.join(ideUserDataRoot(product, context), "User", "globalStorage", "saoudrizwan.claude-dev", "settings", "cline_mcp_settings.json");
}

export const clineVsCodeExtensionMcpPath = clineExtensionMcpPath("Code");
export const clineCursorExtensionMcpPath = clineExtensionMcpPath("Cursor");
// Cleanup-only route so user manifests written before Windsurf removal retire cleanly instead of blocking upgrades.
export const clineWindsurfExtensionMcpPath = clineExtensionMcpPath("Windsurf");
// Devin Desktop, the renamed Windsurf, keeps its own user data under Devin/ and extensions under ~/.devin.
export const clineDevinExtensionMcpPath = clineExtensionMcpPath("Devin");

export function ideUserDataRoot(product, context = {}) {
  const platform = context.platform ?? process.platform;
  if (platform === "darwin") return path.join("Library", "Application Support", product);
  if (platform === "win32") {
    const appData = context.appData ?? process.env.APPDATA;
    if (!context.relocateExternalRoutes && appData) return path.win32.join(appData, product);
    return windowsRoamingPath(product);
  }
  return path.join(".config", product);
}

// The roaming AppData directory resolved from the profile home, as the VS Code root is: a
// redirected %APPDATA% is not followed.
function windowsRoamingPath(...segments) {
  return path.win32.join("AppData", "Roaming", ...segments);
}

// Goose keeps config.yaml in the config home on macOS and Linux and in the roaming AppData
// directory on Windows. Goose resolves that config home from XDG_CONFIG_HOME when it is set, which
// agent-surface does not follow: the client's environment is not known at install time. A plan whose
// written route such a Goose would not read carries the GOOSE_XDG_CONFIG_HOME_SET notice.
export function gooseMcpPath(context) {
  return (context.platform ?? process.platform) === "win32"
    ? windowsRoamingPath("Block", "goose", "config", "config.yaml")
    : path.join(".config", "goose", "config.yaml");
}

export function kiloConfigPath(context) {
  const scope = typeof context === "string" ? context : context?.scope;
  return scope === "user" ? path.join(".config", "kilo", "kilo.jsonc") : "kilo.jsonc";
}

// Per-rule project rules every edition reads, and the CN IDE's user rules folder.
export function traeRuleRoot(context) {
  return context.scope === "user" ? path.join(".trae-cn", "user_rules") : traeRuleFolder();
}

// The per-rule folder every edition reads in a project; Trae CLI also reads it under the home directory.
export function traeRuleFolder() {
  return path.join(".trae", "rules");
}

// Each IDE edition reads user MCP servers from mcp.json beside its per-OS User settings; a project
// keeps .trae/mcp.json.
export function traeMcpPath(product) {
  return (context) => context.scope === "user"
    ? path.join(ideUserDataRoot(product, context), "User", "mcp.json")
    : path.join(".trae", "mcp.json");
}

export function traeCliConfigPath() {
  return path.join(".trae", "traecli.toml");
}

export function copilotMcpPath(context) {
  return context.scope === "user" ? path.join(".copilot", "mcp-config.json") : ".mcp.json";
}

// The cross-host skill root several hosts read natively.
export function sharedAgentSkillRoot() {
  return path.join(".agents", "skills");
}

export function vsCodeUserRoot(product, context = {}) {
  const platform = context.platform ?? process.platform;
  const pathApi = platform === "win32" ? path.win32 : path;
  return pathApi.join(ideUserDataRoot(product, { ...context, relocateExternalRoutes: true }), "User");
}

export function zedInstructionPath(context) {
  return context.scope === "user" ? zedConfigPath(context, "AGENTS.md") : "AGENTS.md";
}

// Zed's config directory is ~/.config/zed on macOS and Linux (Linux Zed also honors XDG_CONFIG_HOME,
// which is not followed here) and the roaming AppData directory on Windows.
export function zedConfigRoot(context) {
  if (context.scope !== "user") return ".zed";
  return (context.platform ?? process.platform) === "win32" ? windowsRoamingPath("Zed") : path.join(".config", "zed");
}

export function zedMcpPath(context) {
  return zedConfigPath(context, "settings.json");
}

function zedConfigPath(context, name) {
  const pathApi = (context.platform ?? process.platform) === "win32" ? path.win32 : path;
  return pathApi.join(zedConfigRoot(context), name);
}
