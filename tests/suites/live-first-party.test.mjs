#!/usr/bin/env node
// LIVE acceptance for the two first-party MCPs, through the product's own path, in five phases:
//   1. INSTALL: agent-surface builds synapse and grimoire with their own install.mjs on this platform
//      (compile, build grimoire's index, link the launchers) and wires the host config
//   2. STARTUP: launch each wired command UNCHANGED and require a real MCP session from the
//      installed server — initialize plus tools/list
//   3. CAPABILITY: call the tools, not just list them — a disposable memory write and recall, the wired
//      Synapse hooks handing over another session's records, and a retrieval pass over the combined pack
//      corpus including near-duplicates and a non-match
//   4. REPEAT: install again; both servers are there, so neither is rebuilt and the generated config is
//      byte-identical
//   5. LIFECYCLE: install after synapse's sources changed, while a synapse session is open — the case
//      Windows makes distinct, since a running process there can hold the files an install rewrites —
//      then start again
//
// Everything runs in a disposable home.
//
// Opt-in (network: npm install for both packages): AGENT_SURFACE_LIVE_FIRST_PARTY=1. Without it
// this skips, so the default suite stays hermetic and offline.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { mcpSession, minimalLaunchEnv } from "../lib/mcp-session.mjs";

// Opt-in guard. NOT process.exit(): these suites are imported by the shared runner, so
// exiting here would silently end the whole run and report success for suites never run.
const enabled = process.env.AGENT_SURFACE_LIVE_FIRST_PARTY === "1";
if (!enabled) console.log("live-first-party: skipped (set AGENT_SURFACE_LIVE_FIRST_PARTY=1 to run the networked first-party acceptance)");

if (enabled) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
  const cli = path.join(root, "src", "cli.mjs");
  const windows = process.platform === "win32";

  const dir = mkdtempSync(path.join(os.tmpdir(), "as-live-fp-"));
  const home = path.join(dir, "home");
  const dest = path.join(dir, "project");
  const configPath = path.join(dest, ".factory", "mcp.json");

  // os.homedir() reads USERPROFILE on Windows and HOME elsewhere; both are set so the installer,
  // the launcher and the servers all agree on where the disposable home is. Strip first-party dir
  // overrides so an inherited GRIMOIRE_DIR/SYNAPSE_DB_DIR can never touch an index outside `home`.
  const installEnv = { ...process.env, HOME: home, USERPROFILE: home };
  delete installEnv.GRIMOIRE_DIR;
  delete installEnv.SYNAPSE_DB_DIR;
  const install = (label) => {
    const result = spawnSync(process.execPath, [cli, "install", "--target", "droid,opencode", "--dest", dest, "--category", "mcps", "--service", "synapse", "--service", "grimoire"], { encoding: "utf8", env: installEnv });
    console.log(result.stdout);
    assert.equal(result.status, 0, `${label} failed: ${result.stderr || result.stdout}`);
    return result.stdout;
  };

  const builds = (stdout) => [...stdout.matchAll(/^mcp server (\S+): building it with /gm)].map((match) => match[1]);

  // Launch a wired server exactly as the generated config spells it, from another working directory
  // under a minimal PATH that is never repaired here.
  const startServer = (entry, expected) => mcpSession(entry.command, entry.args ?? [], {
    cwd: os.tmpdir(),
    env: minimalLaunchEnv(home),
    timeoutMs: 120000,
  }, async ({ call, serverInfo }) => {
    const { tools } = await call("tools/list", {});
    return { serverInfo, names: tools.map((tool) => tool.name) };
  }).then((session) => {
    assert.equal(session.serverInfo.name, expected.name, `unexpected server identity: ${JSON.stringify(session.serverInfo)}`);
    for (const tool of expected.tools) assert.ok(session.names.includes(tool), `${expected.name} advertised ${tool}: ${session.names.join(", ")}`);
    return session;
  });

  // Drive real tool calls over the same wired launch command. `tools/list` proves a server answered;
  // only calling a tool proves the capability the config was wired for.
  const useServer = (entry, steps) => mcpSession(entry.command, entry.args ?? [], {
    cwd: os.tmpdir(),
    env: minimalLaunchEnv(home),
    timeoutMs: 180000,
  }, steps);
  const callTool = async (call, name, args) => {
    const result = await call("tools/call", { name, arguments: args });
    assert.ok(!result.isError, `${name} failed: ${JSON.stringify(result).slice(0, 400)}`);
    if (result.structuredContent && typeof result.structuredContent === "object") {
      return result.structuredContent;
    }
    const textParts = (result.content ?? []).filter((part) => part.type === "text").map((part) => part.text);
    for (const part of textParts) {
      try { return JSON.parse(part); } catch { /* fall through to joined scan */ }
    }
    const text = textParts.join("");
    const start = text.search(/[[{]/);
    if (start === -1) return text;
    try { return JSON.parse(text.slice(start)); } catch { return text; }
  };

  try {
    mkdirSync(home, { recursive: true });
    mkdirSync(dest, { recursive: true });

    // ---- phase 1: install through the product's own builds -------------------------------
    // POSIX non-root: an unwritable ~/.grimoire fails Grimoire's index build. The install must exit 1 and
    // wire Synapse alone, and no grimoire-server launcher may stay behind: a launcher counts as a finished
    // build, so the next install would wire a server without an index instead of building it again.
    if (!windows && process.getuid?.() !== 0) {
      const grimoireDir = path.join(home, ".grimoire");
      mkdirSync(grimoireDir, { recursive: true, mode: 0o500 });
      chmodSync(grimoireDir, 0o500);
      let partial;
      try {
        partial = spawnSync(
          process.execPath,
          [cli, "install", "--target", "droid", "--dest", dest, "--category", "mcps", "--service", "synapse", "--service", "grimoire"],
          { encoding: "utf8", env: installEnv },
        );
      } finally {
        chmodSync(grimoireDir, 0o700);
      }
      console.log(partial.stdout);
      assert.equal(partial.status, 1, `an unwritable ~/.grimoire must make the install exit 1:\n${partial.stdout}\n${partial.stderr}`);
      assert.deepEqual(builds(partial.stdout), ["grimoire", "synapse"]);
      assert.match(partial.stdout, /^mcp prerequisites unmet: grimoire is not wired .*: mcps\/grimoire\/install\.mjs failed \(exit 1\)$/m);
      assert.ok(!existsSync(path.join(home, ".local", "bin", "grimoire-server")), "a failed build leaves no launcher");
      assert.ok(!existsSync(path.join(grimoireDir, "index.sqlite")), "index.sqlite absent after unwritable failure");
      const partialServers = JSON.parse(readFileSync(configPath, "utf8")).mcpServers;
      assert.ok(Object.hasOwn(partialServers, "synapse"), "working sibling synapse was wired");
      assert.ok(!Object.hasOwn(partialServers, "grimoire"), "failed grimoire was not wired");

      assert.deepEqual(builds(install("recovery install")), ["grimoire"], "only the failed build runs again");
    } else {
      assert.deepEqual(builds(install("install")), ["grimoire", "synapse"]);
    }

    const servers = JSON.parse(readFileSync(configPath, "utf8")).mcpServers;
    for (const id of ["synapse", "grimoire"]) assert.ok(servers[id], `${id} was not wired`);
    const launchTarget = (entry) => (entry.args?.includes("--") ? entry.args[entry.args.indexOf("--") + 1] : entry.command);
    for (const id of ["synapse", "grimoire"]) {
      const target = launchTarget(servers[id]);
      assert.ok(path.isAbsolute(target) && existsSync(target), `${id}'s launch target is an absolute path that exists: ${target}`);
      // The shim is named in the platform's idiom; the registry still spells it without an extension.
      assert.match(path.basename(target), windows ? /^(synapse-bridge|grimoire-server)\.cmd$/ : /^(synapse-bridge|grimoire-server)$/, `unexpected launch target: ${target}`);
      console.log(`wired ${id}: ${servers[id].command} ${JSON.stringify(servers[id].args ?? [])}`);
    }

    // ---- phase 2: the installed servers actually start -----------------------------------
    const synapse = await startServer(servers.synapse, { name: "synapse", tools: ["memory_remember", "memory_recall", "lock_acquire"] });
    const grimoire = await startServer(servers.grimoire, { name: "grimoire", tools: ["grimoire_search", "grimoire_get"] });
    console.log(`live-first-party: started synapse ${synapse.serverInfo.version} (${synapse.names.length} tools) and grimoire ${grimoire.serverInfo.version} (${grimoire.names.length} tools)`);

    // ---- phase 3: the wired servers do their job ------------------------------------------
    // Synapse: what one session stores, a later session gets back. The record is written into the
    // disposable home and dies with it, so this never touches the operator's own memory.
    const fact = `agent-surface first-party acceptance ${path.basename(dir)} stored this disposable record`;
    await useServer(servers.synapse, async ({ call }) => {
      await callTool(call, "memory_remember", { content: fact, tags: ["agent-surface-acceptance"] });
    });
    const recalled = await useServer(servers.synapse, ({ call }) =>
      callTool(call, "memory_recall", { query: "disposable record", tags: ["agent-surface-acceptance"], mode: "full" }));
    assert.ok(JSON.stringify(recalled).includes(fact), `a fresh session did not recall what the first one stored: ${JSON.stringify(recalled).slice(0, 400)}`);
    assert.ok(existsSync(path.join(home, ".synapse")), "and it was stored inside the disposable home");

    // The wired hook commands, run through a shell as Droid runs them: a record another session stores
    // arrives after the next tool call, and one stored after that call is announced before the stop.
    const hookEvents = JSON.parse(readFileSync(path.join(dest, ".factory", "hooks.json"), "utf8"));
    const runHook = (event) => {
      const hook = spawnSync(hookEvents[event][0].hooks[0].command, {
        shell: true,
        encoding: "utf8",
        cwd: os.tmpdir(),
        env: minimalLaunchEnv(home),
        input: JSON.stringify({ session_id: path.basename(dir), cwd: os.tmpdir(), hook_event_name: event }),
      });
      assert.equal(hook.status, 0, `the wired ${event} hook failed: ${hook.stderr}`);
      return hook.stdout === "" ? null : JSON.parse(hook.stdout);
    };
    const remember = (content) => useServer(servers.synapse, ({ call }) => callTool(call, "memory_remember", { content }));
    assert.equal(runHook("PostToolUse"), null, "a session's first hook run only sets where it starts");
    await remember("stored while a tool ran");
    assert.match(runHook("PostToolUse").hookSpecificOutput.additionalContext, /stored while a tool ran/);
    await remember("stored after the last tool call");
    assert.match(runHook("Stop").reason, /^Synapse: 1 new record /);

    // Replay OpenCode 2's nested Code Mode events through the installed plugin and real launcher.
    if (!windows) {
      const { default: plugin } = await import(pathToFileURL(path.join(dest, ".opencode/plugins/agent-surface-synapse/server.js")));
      const saved = new Map(["HOME", "SYNAPSE_DB_DIR", "SYNAPSE_PROJECT", "SYNAPSE_NAMESPACE"].map((key) => [key, process.env[key]]));
      const hooks = new Map();
      const hook = (name, callback) => hooks.set(name, callback);
      const notices = [];
      try {
        for (const key of saved.keys()) delete process.env[key];
        process.env.HOME = home;
        await plugin.setup({ location: { directory: os.tmpdir() }, tool: { hook }, session: { hook, synthetic: (notice) => notices.push(notice) } });
        const after = hooks.get("execute.after");
        const idle = hooks.get("experimental.idle");
        const sessionID = path.basename(dir);
        const outer = { sessionID, status: "completed", tool: "execute", codemode: false, result: { content: [{ type: "text", text: "original" }] } };
        await after(outer);
        await remember("peer message during Code Mode");
        const output = await remember("this session's write");
        await after({ sessionID, status: "completed", tool: "synapse_memory_remember", codemode: true, result: { output } });
        await after(outer);
        assert.equal(outer.result.content[0].text, "original");
        assert.match(outer.result.content[1].text, /peer message during Code Mode/);
        assert.doesNotMatch(outer.result.content[1].text, /this session's write/);
        await remember("record text stays out of the inbox");
        await idle({ sessionID, background: [] });
        await remember("arrived during continuation");
        await idle({ sessionID, background: [] });
        assert.equal(notices.length, 1);
        assert.ok(notices[0].resume);
        assert.match(notices[0].text, /^Synapse: 1 new record .*memory_recall/);
        assert.doesNotMatch(notices[0].text, /record text stays out/);
      } finally {
        for (const [key, value] of saved) {
          if (value === undefined) delete process.env[key];
          else process.env[key] = value;
        }
      }
    }

    // Grimoire: retrieval over the combined pack corpus. A pack that failed to index would still
    // answer tools/list, so the claim worth testing is that the right skill comes back and that its
    // content is the source's — plus the two cases a naive index gets wrong.
    const knownSkill = "hack-skills:symbolic-execution-tools";
    // The same technique, written up independently by two packs. Both must survive indexing:
    // collapsing them would silently drop one pack's procedure, and neither pack outranks the other.
    const nearDuplicates = ["hack-skills:heap-exploitation", "rev-skills:re-exploit"];
    const retrieval = await useServer(servers.grimoire, async ({ call }) => ({
      known: await callTool(call, "grimoire_search", { query: "angr symbolic execution", k: 5 }),
      duplicates: await callTool(call, "grimoire_search", { query: "heap exploitation glibc tcache", k: 5 }),
      // Search matches any query word, so a query about an uncovered topic still returns its
      // nearest lexical rows. What must stay true is that nothing is padded: when no word of
      // the query occurs in any indexed skill, the answer is empty. Both of these words do
      // occur in none of them ("proofing" would not qualify: it stems to "proof").
      absent: await callTool(call, "grimoire_search", { query: "sourdough marzipan", k: 5 }),
      document: await callTool(call, "grimoire_get", { id: knownSkill }),
    }));
    assert.equal(retrieval.known.hits?.[0]?.id, knownSkill, `the distinctive query did not rank its skill first: ${JSON.stringify(retrieval.known).slice(0, 300)}`);
    // The WHOLE body, not a recognizable line of it: a truncated or stale document would still
    // carry its heading. Frontmatter is split off exactly the way the indexer splits it.
    const sourceSkill = readFileSync(path.join(root, "external", "hack-skills", "skills", "symbolic-execution-tools", "SKILL.md"), "utf8");
    const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(sourceSkill);
    assert.ok(frontmatter, "the source skill carries the frontmatter the indexer strips");
    assert.equal(retrieval.document.skill?.id, knownSkill, "the served document is the skill that was asked for");
    assert.equal(retrieval.document.skill?.body, sourceSkill.slice(frontmatter[0].length), "the served body is the packaged source, complete and unmodified");
    const duplicateIds = (retrieval.duplicates.hits ?? []).map((hit) => hit.id);
    for (const id of nearDuplicates) assert.ok(duplicateIds.includes(id), `${id} did not survive indexing alongside its near-duplicate: ${duplicateIds.join(", ")}`);
    assert.deepEqual(retrieval.absent.hits, [], `a query whose every word is absent from the index returned rows: ${JSON.stringify(retrieval.absent).slice(0, 300)}`);
    console.log(`live-first-party: recalled the disposable record, got new records from the wired hooks, ranked ${knownSkill} first and served its whole body, kept both near-duplicates, returned nothing for words absent from every pack`);

    // ---- phase 4: repeat install is idempotent -------------------------------------------
    const before = readFileSync(configPath, "utf8");
    const second = install("repeat install");
    assert.deepEqual(builds(second), [], "an installed server is not rebuilt");
    assert.equal(readFileSync(configPath, "utf8"), before, "the generated config is byte-identical on re-run");

    // ---- phase 5: update while a synapse session is open -----------------------------------
    // The interesting platform is Windows, where a running process can hold the very files an
    // install rewrites. The session stays open across the rebuild and must keep answering, and a
    // new session must start from the rebuilt files. A pull leaves a changed file with a new date.
    utimesSync(path.join(root, "mcps", "synapse", "src", "hook.ts"), new Date(), new Date());
    await useServer(servers.synapse, async ({ call }) => {
      assert.deepEqual(builds(install("update with a session open")), ["synapse"], "only the server whose sources changed is rebuilt");
      const still = await callTool(call, "memory_recall", { query: "disposable record", tags: ["agent-surface-acceptance"], mode: "full" });
      assert.ok(JSON.stringify(still).includes(fact), "the open session still answers after the rebuild");
    });
    const restarted = await startServer(servers.synapse, { name: "synapse", tools: ["memory_remember"] });
    assert.ok(restarted.names.length > 0, "synapse-bridge starts from the rebuilt files");
    console.log(`live-first-party: rebuilt with a session open, server restarted, platform=${process.platform}`);
  } finally {
    // Retry, then REPORT rather than throw: Windows keeps handles open briefly after a process
    // exits, and throwing from `finally` would replace the real failure.
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
    } catch (error) {
      console.log(`live-first-party: could not remove the temporary directory ${dir} (${error.code})`);
    }
  }

  console.log("live-first-party: ok");
}
