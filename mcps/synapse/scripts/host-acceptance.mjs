#!/usr/bin/env node
// Synapse host acceptance: a host's real hook loader hands a headless session a record another agent
// wrote while it worked, once, and tells it about one that came after its last tool call.
//
// Per host: a temp git project with synapse-hook registered at project scope (the entries the installer
// writes, pointing at a wrapper that runs this build's hook over a temp SYNAPSE_DB_DIR), and agent B, a
// headless session without the Synapse MCP server. Writer A, this build's server over stdio, waits until
// B's first hook run has set B's position, then writes the project's first record, SYN-<random>, while B
// sleeps. Once B has it, A writes a second record while B answers. PASS: B's last message holds the marker
// and the notice of the second record, B's position is at or past both, and one more hook run for B prints
// nothing. A host that cannot run here is BLOCKED, with the reason.
//
// Usage, after `npm run build` in mcps/synapse:
//   node mcps/synapse/scripts/host-acceptance.mjs [claude[=model]] [codex[=model]] [droid[=model]]
// With no host named, all three run. droid needs FACTORY_API_KEY. Exits 0 only when every run passes.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { whichSync } from "../../../src/compiler/prerequisites.mjs";
import { mergeSynapseHook, synapseHookFiles } from "../../../src/compiler/synapse-hook.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const SERVER_JS = path.join(here, "..", "dist", "src", "server.js");
const HOOK_JS = path.join(here, "..", "dist", "src", "hook.js");
// Covers a cold host start and the model's first turn before its first tool call.
const HOOK_WAIT_MS = 300_000;
const HOST_TIMEOUT_MS = 600_000;
const POLL_MS = 200;

const PROMPT = [
  "This is a test of tool hooks. Do exactly these steps in order, one tool call per step, and run nothing else:",
  "1. Run the shell command: echo start",
  "2. Run the shell command: sleep 8",
  "Then reply with every line of text you received that begins with \"[project #\" or \"Synapse:\", verbatim, one per line, or NONE if there were none.",
  "If you are told about new Synapse records after that, do not look them up: give the same reply again with the new line added.",
].join("\n");

const lastLine = (text, pick) => text.split("\n").filter(Boolean).map((line) => {
  try { return pick(JSON.parse(line)); } catch { return undefined; }
}).filter((value) => typeof value === "string").at(-1) ?? "";

const HOSTS = {
  claude: {
    cli: "claude",
    target: "claude-code",
    args: (run) => [
      "-p", PROMPT, "--output-format", "json", "--model", run.model ?? "sonnet",
      // Project settings only, so the user's own hooks stay out; no MCP server at all.
      "--setting-sources", "project", "--strict-mcp-config", "--mcp-config", run.emptyMcpConfig,
      "--allowedTools", "Bash(echo:*)", "Bash(sleep:*)",
    ],
    answer: (stdout) => String(JSON.parse(stdout).result ?? ""),
  },
  codex: {
    cli: "codex",
    target: "codex",
    args: (run) => [
      "exec", "-C", run.project, "-s", "workspace-write",
      // A user trusts the hook once through /hooks; an unattended run skips that review.
      "--dangerously-bypass-hook-trust",
      // Trusts only this run's temp project. The CLI's --trust would persist the entry to ~/.codex/config.toml.
      "-c", `projects={${JSON.stringify(run.trustKey)}={trust_level="trusted"}}`,
      "-c", "mcp_servers.synapse.enabled=false", "-c", "model_reasoning_effort=\"low\"",
      ...(run.model ? ["-m", run.model] : []), "--json", PROMPT,
    ],
    answer: (stdout) => lastLine(stdout, (event) => (event.type === "item.completed" && event.item?.type === "agent_message" ? event.item.text : undefined)),
  },
  droid: {
    cli: "droid",
    target: "droid",
    blocked: () => (process.env.FACTORY_API_KEY ? null : "FACTORY_API_KEY is not set"),
    args: (run) => [
      "exec", "--cwd", run.project, "--auto", "medium", "--remove-tools", "MCP:synapse", "-o", "stream-json",
      ...(run.model ? ["-m", run.model] : []), "-f", run.promptFile,
    ],
    answer: (stdout) => lastLine(stdout, (event) => (event.type === "completion" ? event.finalText : undefined)),
  },
};

const shellQuote = (value) => `'${value.replace(/'/g, "'\\''")}'`;

async function startWriter(dbDir, project) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [SERVER_JS],
    env: { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "", SYNAPSE_DB_DIR: dbDir, SYNAPSE_PROJECT: project, SYNAPSE_AGENT_ID: "acceptance-writer" },
    stderr: "pipe",
  });
  const client = new Client({ name: "host-acceptance", version: "0.0.1" });
  await client.connect(transport);
  return {
    async remember(content, global = false) {
      const result = await client.callTool({ name: "memory_remember", arguments: { content, global } });
      const text = result.content?.[0]?.text ?? "";
      if (result.isError) throw new Error(`memory_remember failed: ${text}`);
      return JSON.parse(text).id;
    },
    close: () => client.close(),
  };
}

function startHost(host, run) {
  const child = spawn(host.cli, host.args(run), { cwd: run.project, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (chunk) => { stdout += chunk; });
  child.stderr.on("data", (chunk) => { stderr += chunk; });
  const timer = setTimeout(() => child.kill("SIGKILL"), HOST_TIMEOUT_MS);
  const done = new Promise((resolve) => {
    child.on("error", (error) => { stderr += String(error); });
    child.on("close", (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
  });
  let exited = false;
  done.then(() => { exited = true; });
  return { done, exited: () => exited };
}

/** Poll until `reached()` holds; false when B exits or the time is up first. */
async function waitUntil(b, reached) {
  const deadline = Date.now() + HOOK_WAIT_MS;
  while (Date.now() < deadline && !b.exited()) {
    if (reached()) return true;
    await delay(POLL_MS);
  }
  return false;
}

async function runHost(name, model) {
  const host = HOSTS[name];
  if (whichSync(host.cli) === null) return { name, status: "BLOCKED", detail: `${host.cli} is not on PATH` };
  const blocker = host.blocked?.();
  if (blocker) return { name, status: "BLOCKED", detail: blocker };

  const dir = mkdtempSync(path.join(tmpdir(), `synapse-acceptance-${name}-`));
  const project = path.join(dir, "project");
  const dbDir = path.join(dir, "db");
  mkdirSync(project);
  spawnSync("git", ["init", "-q"], { cwd: project });
  const wrapper = path.join(dir, "synapse-hook");
  writeFileSync(wrapper, `#!/bin/sh\nSYNAPSE_DB_DIR=${shellQuote(dbDir)} exec ${shellQuote(process.execPath)} ${shellQuote(HOOK_JS)}\n`);
  chmodSync(wrapper, 0o755);
  const [hookFile] = await synapseHookFiles(host.target, project);
  mkdirSync(path.dirname(path.join(project, hookFile.relativeOutput)), { recursive: true });
  writeFileSync(path.join(project, hookFile.relativeOutput), mergeSynapseHook(null, hookFile.hooksPath, { launcher: wrapper, command: wrapper }, true, hookFile.relativeOutput));
  const run = { project, trustKey: realpathSync(project), model, emptyMcpConfig: path.join(dir, "no-mcp.json"), promptFile: path.join(dir, "prompt.txt") };
  writeFileSync(run.emptyMcpConfig, "{\"mcpServers\":{}}\n");
  writeFileSync(run.promptFile, `${PROMPT}\n`);

  const fail = (detail, extra = "") => ({ name, status: "FAIL", detail: `${detail}; kept ${dir}${extra}` });
  const writer = await startWriter(dbDir, project);
  let db;
  let passed = false;
  try {
    // Creates the global file, which will hold B's position.
    await writer.remember("host acceptance seed", true);
    db = new DatabaseSync(path.join(dbDir, "global.sqlite"));
    db.exec("PRAGMA busy_timeout=5000");
    const seen = () => db.prepare("SELECT receiver, last_id FROM hook_seen").get();
    const b = startHost(host, run);
    if (!await waitUntil(b, seen)) {
      const result = await b.done;
      return fail("B's first hook run never set its position", `\n${result.stderr.slice(-1500)}`);
    }
    const marker = `SYN-${randomBytes(6).toString("hex")}`;
    const markerId = await writer.remember(`acceptance marker ${marker}`);
    const lastId = await waitUntil(b, () => seen().last_id >= markerId)
      ? await writer.remember("stored while B writes its answer")
      : markerId;
    const result = await b.done;
    let answer = "";
    try { answer = host.answer(result.stdout); } catch { /* reported below */ }
    if (!answer.includes(marker)) {
      return fail(`B's answer lacks ${marker} (exit ${result.code ?? result.signal})`, `\nanswer: ${answer.slice(0, 600)}\nstderr: ${result.stderr.slice(-1500)}`);
    }
    if (!answer.includes("Synapse: 1 new record from other agents")) {
      return fail(`B's last message lacks the notice of #${lastId}`, `\nanswer: ${answer.slice(0, 600)}\nstderr: ${result.stderr.slice(-1500)}`);
    }
    const { receiver, last_id: position } = seen();
    if (position < lastId) return fail(`B's position ${position} is short of #${lastId}`);
    const [sessionId, agentId] = receiver.slice(receiver.indexOf("/") + 1).split(":");
    const rerun = spawnSync(wrapper, {
      input: JSON.stringify({ session_id: sessionId, ...(agentId ? { agent_id: agentId } : {}), cwd: project, hook_event_name: "PostToolUse", tool_name: "Bash" }),
      encoding: "utf8",
    });
    if (rerun.status !== 0 || rerun.stdout !== "") return fail(`a further hook run for B printed ${JSON.stringify(rerun.stdout)} (exit ${rerun.status})`);
    passed = true;
    return { name, status: "PASS", detail: `${marker} (#${markerId}) delivered once after a tool call, #${lastId} announced before the stop` };
  } finally {
    db?.close();
    await writer.close();
    // A failed run keeps its directory for inspection.
    if (passed) rmSync(dir, { recursive: true, force: true });
  }
}

if (!existsSync(SERVER_JS) || !existsSync(HOOK_JS)) {
  console.error("host-acceptance: build first (npm run build in mcps/synapse)");
  process.exit(1);
}
const requested = process.argv.slice(2).map((arg) => arg.split("="));
const unknown = requested.filter(([name]) => !HOSTS[name]).map(([name]) => name);
if (unknown.length > 0) {
  console.error(`host-acceptance: unknown host ${unknown.join(", ")}; choose from ${Object.keys(HOSTS).join(", ")}`);
  process.exit(1);
}
const runs = requested.length > 0 ? requested : Object.keys(HOSTS).map((name) => [name]);
const results = [];
for (const [name, model] of runs) {
  const result = await runHost(name, model);
  results.push(result);
  console.log(`${result.name}: ${result.status} - ${result.detail}`);
}
process.exitCode = results.every((result) => result.status === "PASS") ? 0 : 1;
