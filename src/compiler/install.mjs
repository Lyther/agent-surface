// Output materialization: `build` renders the full target set into dist/, and
// `install` plans + applies a target's outputs (with strict-sync stale removal
// and MCP/Kilo config merges) into a host root. Both drive the shared producer
// engine in targets.mjs; neither owns rendering or validation.
import { randomUUID } from "node:crypto";
import { chmod, lstat, mkdir, readdir, readFile, rename, rmdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import process from "node:process";

import { exportableCatalog, outputSourceKindError, requireKnownSourceKind } from "./check.mjs";
import { osDocumentsDir } from "./documents.mjs";
import { mergeKiloInstructionJsonc, parseJsoncResult, setJsoncRootProperty } from "./jsonc.mjs";
import { run } from "./mcp-build.mjs";
import { assertJsonPropertyType, MCP_ENV_LAUNCH_SCRIPT, mcpLauncherInvocation, mcpLauncherStub, mcpLaunchScriptCopy, mergeCodexMcpToml, mergeJsonMcpConfig, mergeYamlMcpConfig, optionalServiceMcpServers, renderMcpConfig, YAML_MCP_FORMATS } from "./merge.mjs";
import { pinnedNodePath } from "./mcp-shims.mjs";
import { planSynapseHook } from "./synapse-hook.mjs";
import { formatNotice, localDate, planNotices } from "./notices.mjs";
import { checkPrerequisites } from "./prerequisites.mjs";
import { assetCategoryAllowed, assetCategoryFor, assetCategoryNames, packageVersion, readAssetCategories, readOptionalServices, readSourceKinds, profileAssetCategories, relative, root, selectedAssetCategories } from "./registry.mjs";
import { antigravityCliStagedPlugin } from "./roots.mjs";
import { adapterMcpConfigs, kiloRuleInstructionPaths, kiloRuleInstructionRoot, mcpConfigRootProperties, mcpConfigScopeAllows, outputAppliesToCategory, outputAppliesToScope, outputRootFor, selectedMcpServiceEntries, targetAssetRoots, targetOutputs, targets, withMcpServerOverrides } from "./targets.mjs";
import { argValue, fail, hasSwitch, isPathInside, isSafeRelativePath, isSafeTargetName, readFileIfExists, removeTree, splitArgValues, uniqueStrings } from "./util.mjs";

export async function build(args) {
  const target = argValue(args, "--target") ?? "all";
  const dryRun = hasSwitch(args, "--dry-run");

  if (target !== "all") {
    if (!isSafeTargetName(target)) fail(`unsafe build target: ${target}`);
    if (!Object.hasOwn(targets, target)) fail(`unsupported build target: ${target}`);
  }

  const selected = target === "all" ? Object.keys(targets) : [target];
  const catalog = await exportableCatalog();
  const sourceKindsConfig = await readSourceKinds();
  const today = localDate();

  // Render and validate every selected target, and show its notices, before dist/ is touched.
  const rendered = [];
  for (const item of selected) {
    const outputs = await targetOutputs(targets[item], catalog, { target: item, scope: "user", mode: "build" });
    const sourceKindErrors = [];
    for (const output of outputs) {
      requireKnownSourceKind(output, sourceKindsConfig, sourceKindErrors);
    }
    if (sourceKindErrors.length > 0) fail(sourceKindErrors.join("; "));
    rendered.push({ item, outputs });
  }
  for (const { item } of rendered) {
    for (const notice of await planNotices(item)) {
      const [heading, ...details] = formatNotice(notice, today);
      console.log(`${item} notice: ${heading}`);
      for (const line of details) console.log(line);
    }
  }

  if (!dryRun) {
    await removeTree(path.join(root, "dist", target === "all" ? "" : target));
  }

  for (const { item, outputs } of rendered) {
    const adapter = targets[item];
    for (const output of outputs) {
      const targetPath = path.join(root, "dist", item, output.relativeOutput);
      if (dryRun) {
        console.log(`[dry-run] ${adapter.label}: ${output.source} -> ${relative(targetPath)}`);
        continue;
      }

      await mkdir(path.dirname(targetPath), { recursive: true });
      await writeFile(targetPath, output.content);
      // Preserve declared file modes in dist/ so executable companion scripts stay runnable.
      if (output.mode !== undefined) await applyOutputMode(targetPath, output.mode);
    }

    console.log(`${item}: ${outputs.length} outputs rendered${dryRun ? " (dry-run)" : ""}`);
  }
}

export async function install(args) {
  const allTargetsSelected = installTargetsIncludeAll(args);
  const scope = argValue(args, "--scope") ?? "project";
  const dest = argValue(args, "--dest");
  // `install --target all` is the documented default run, and its default scope is project: a host
  // with no project layout would fail the whole plan ("codex install supports --scope user only"),
  // so `all` leaves it out and says so, while naming it explicitly still fails. --dest gives it a root.
  const homeOnlyExcluded = allTargetsSelected && scope === "project" && !dest
    ? Object.keys(targets).filter((target) => targets[target].installRoot?.homeOnly === true)
    : [];
  const selectedTargets = selectedInstallTargets(args).filter((target) => !homeOnlyExcluded.includes(target));
  const dryRun = hasSwitch(args, "--dry-run");
  const allowScopeRoot = hasSwitch(args, "--allow-scope-root");
  const categoryFilter = installCategoryFilter(args);
  const fullProfile = installFullProfile(args);
  const optionalServices = optionalServiceFilter(args);
  if (fullProfile && optionalServices) fail("--category everything cannot be combined with --service; run the service install separately");
  const agentName = argValue(args, "--agent") ?? "agent";

  if (!["project", "user"].includes(scope)) fail(`unsupported install scope: ${scope}`);
  if (!isSafeTargetName(agentName)) fail(`unsafe --agent: ${agentName}`);
  if (optionalServices && !categoryFilter?.has("mcps") && selectedAssetCategories(categoryFilter).size === 0) {
    fail("--service requires --category mcps or an asset category");
  }
  if (!dryRun && !dest && !allowScopeRoot) {
    fail("live install requires explicit --dest or --allow-scope-root after reviewing --dry-run");
  }
  const noMcps = hasSwitch(args, "--no-mcps");
  if (noMcps && categoryFilter?.has("mcps") && categoryFilter.size === 1) fail("--no-mcps conflicts with --category mcps: that selection is only MCP servers, which --no-mcps excludes");
  if (noMcps && optionalServices) fail("--no-mcps conflicts with --service: a service is an MCP server, which --no-mcps excludes");

  // Render-only (--no-mcps): no config merge adds or prunes an MCP server (one the operator already
  // wired stays), no prerequisite is looked up or built, no hook follows and no launcher is written.
  // What the operator's HOME holds is never read or written.
  const selection = { scope, agentName, categoryFilter, fullProfile, optionalServices, noMcps };
  const { launchWiring, unmet } = resolveServers(await serversToWire(selectedTargets, selection), dryRun);
  const plans = await buildInstallPlans({ ...selection, selectedTargets, dest, launchWiring, excludeServices: new Set(unmet.keys()) });

  // A category-filtered install must do real work across the selection: one target without outputs
  // is informational, but a run with nothing installable anywhere is an error. When a server that
  // cannot be wired is the reason, that error stands alone.
  const runBlocker = categoryFilter && unmet.size === 0 && plans.every((plan) => plan.writes.length === 0 && plan.configMerges.length === 0)
    ? `no selected targets have installable outputs for categories: ${[...categoryFilter].sort().join(", ")}`
    : null;
  for (const target of homeOnlyExcluded) {
    console.log(`${target}: excluded from --target all at project scope (no project layout); use --scope user or --dest, or name --target ${target}`);
  }
  for (const plan of plans) {
    printInstallPlan(plan);
  }
  if (plans.length > 1) console.log(`plan total: ${formatPlanCounts(sumPlanCounts(plans.map(planCounts)))}`);
  for (const item of rootBlocks(plans)) console.log(`install blocked: ${item}`);
  for (const [id, reason] of unmet) console.log(`mcp prerequisites unmet: ${id} is not wired (an entry it already has stays): ${reason}`);
  for (const line of await packWarnings(selection)) console.log(line);
  if (runBlocker) console.log(`install blocked: ${runBlocker}`);
  // One missing server never stops the rest of the install, but the run is not a full success either.
  if (unmet.size > 0) process.exitCode = 1;
  if (runBlocker || plans.some((plan) => plan.blocked.length > 0 || plan.rootClaims.blocked.length > 0)) {
    process.exitCode = 1;
    return;
  }
  if (dryRun) return;

  // Materialize the launch wrapper BEFORE writing any config that launches through it, so a wrapped
  // server is never switched onto a launcher that does not exist yet. An install that wraps no server
  // skips this entirely, preserving existing direct launch paths untouched. On Windows, where the
  // first-party .cmd launchers are wrapped too, the wrapper is the pinned node.exe itself, so only
  // the launcher copy is written.
  if (installUsesEnvLauncher(plans)) {
    try {
      const written = await materializeMcpLauncher();
      console.log(`mcp launcher: materialized ${written.join(" and ")} (install Node pinned)`);
    } catch (error) {
      console.log(`install blocked: could not materialize the MCP launcher (${error.message}); existing config left unchanged`);
      process.exitCode = 1;
      return;
    }
  }
  if (!(await applyInstallPlans(plans))) {
    process.exitCode = 1;
    return;
  }
  const wiredServers = uniqueStrings(plans.flatMap((plan) => plan.configMerges.flatMap((merge) => merge.addMcpServers ?? [])));
  if (wiredServers.length > 0) console.log(`MCP servers wired into host configs: ${wiredServers.join(", ")}`);
}

// Build every selected target's plan, then apply cross-plan conflict + live-output protection.
// `excludeServices` drops the given MCP service ids from all config merges: a server with a missing
// prerequisite is not wired, which disturbs neither the other servers nor the entry it already has.
async function buildInstallPlans({ selectedTargets, scope, dest, ...filters }) {
  const options = { ...filters, catalog: await exportableCatalog() };
  const selection = [];
  for (const target of selectedTargets) {
    const adapter = targets[target];
    if (!adapter) fail(`unsupported install target: ${target}`);
    const installRoot = dest ? path.resolve(dest) : adapter.installRoot(scope);
    if (installRoot === path.parse(installRoot).root) fail("install root cannot be filesystem root");
    selection.push([target, adapter, installRoot]);
  }
  const participants = new Set(selection.map(([target, , installRoot]) => participantKey(installRoot, target)));
  // Claims are read once per install root and shared by every plan writing into it. A server another
  // owner records on a config route is kept there: an owner outside this run by its manifest on
  // disk, a participant by its next manifest (`participantOwners`).
  const claimsByRoot = new Map();
  const planFor = async (target, adapter, installRoot, participantOwners = []) => {
    if (!claimsByRoot.has(installRoot)) claimsByRoot.set(installRoot, await readRootClaims(installRoot));
    const rootClaims = claimsByRoot.get(installRoot);
    const rootSource = dest ? "explicit --dest" : "scope-derived root";
    const absentOwners = [...rootClaims.manifests]
      .filter(([owner]) => owner !== target && !participants.has(participantKey(installRoot, owner)));
    const heldConfigIds = configIdHolders([...absentOwners, ...participantOwners]);
    return installPlan(target, adapter, installRoot, scope, rootSource, { ...options, rootClaims, heldConfigIds });
  };
  const plans = [];
  for (const [target, adapter, installRoot] of selection) plans.push(await planFor(target, adapter, installRoot));
  // What a plan keeps for others never changes its own next manifest, so a plan that releases a server
  // another participant's next manifest records is planned once more, keeping it.
  for (const [index, [target, adapter, installRoot]] of selection.entries()) {
    const participantOwners = plans
      .filter((plan) => plan.installRoot === installRoot && plan.target !== target)
      .map((plan) => [plan.target, plan.manifest]);
    if (releasesHeldConfigIds(plans[index], configIdHolders(participantOwners))) {
      plans[index] = await planFor(target, adapter, installRoot, participantOwners);
    }
  }
  addCrossPlanInstallConflicts(plans);
  releaseSameRunHandovers(plans);
  protectCrossPlanLiveOutputs(plans);
  resolveSharedOwnership(plans);
  return plans;
}

function installTargetsIncludeAll(args) {
  return splitArgValues(args, "--target", "--runtime").includes("all");
}

function addCrossPlanInstallConflicts(plans) {
  const planned = new Map();
  for (const plan of plans) {
    const outputs = [
      ...plan.writes.map((item) => ({ output: item.output, relativeOutput: item.relativeOutput, content: item.content })),
      ...plan.configMerges.map((item) => ({ output: item.output, relativeOutput: item.relativeOutput, content: item.content ?? null })),
    ];
    for (const item of outputs) {
      const previous = planned.get(item.output);
      if (!previous) {
        planned.set(item.output, { target: plan.target, plan, relativeOutput: item.relativeOutput, content: item.content });
        continue;
      }
      if (item.content !== null && previous.content !== null && item.content === previous.content) continue;
      plan.blocked.push(`output ${item.relativeOutput} also planned by ${previous.target}`);
      previous.plan.blocked.push(`output ${previous.relativeOutput} also planned by ${plan.target}`);
    }
  }
}

// A successor taking part in this run is judged by its next manifest, like every other participant:
// a handed-over path or server ID it now records leaves the former key's record in this run, and
// the path is reported as kept for the successor rather than held.
function releaseSameRunHandovers(plans) {
  const participants = new Map(plans.map((plan) => [participantKey(plan.installRoot, plan.target), plan]));
  for (const plan of plans) {
    for (const successor of targets[plan.target]?.successors ?? []) {
      const next = participants.get(participantKey(plan.installRoot, successor.target));
      if (!next) continue;
      const released = plan.manifest.managed.filter((entry) => next.nextEntries.has(claimKey(entry.output))
        && (successor.paths ?? []).some((prefix) => isPathInside(prefix, claimKey(entry.output))));
      plan.manifest.managed = plan.manifest.managed.filter((entry) => !released.includes(entry));
      plan.nextEntries = new Map(plan.manifest.managed.map((entry) => [claimKey(entry.output), entry]));
      for (const entry of released) {
        plan.staleRemovalActions.push({ output: path.join(plan.installRoot, entry.output), relativeOutput: entry.output, action: "retain", retainedFor: [successor.target] });
      }
      plan.manifest.config_entries = releaseSuccessorIds(plan.manifest.config_entries, plan.handedRoutes, new Map([[successor.target, next.manifest]]));
    }
  }
}

function protectCrossPlanLiveOutputs(plans) {
  const live = new Map();
  for (const plan of plans) {
    for (const item of [...plan.writes, ...plan.configMerges]) {
      live.set(item.output, [...(live.get(item.output) ?? []), plan.target]);
    }
  }
  for (const plan of plans) {
    for (const item of plan.staleRemovalActions) {
      if (item.action !== "remove" || !live.has(item.output)) continue;
      item.action = "retain";
      item.retainedFor = uniqueStrings(live.get(item.output));
    }
  }
}

// A manifest records who manages a path, not a policy inside the file, so another owner's claim is
// not a veto: a co-owned file is regenerated for this selection, and a stale path is removed only
// once no other owner claims it. Owners taking part in this run are judged by their next manifests,
// every other owner by what is on disk.
function resolveSharedOwnership(plans) {
  const participants = new Map(plans.map((plan) => [participantKey(plan.installRoot, plan.target), plan]));
  for (const plan of plans) {
    for (const item of plan.staleRemovalActions) {
      if (item.action !== "remove") continue;
      const holders = uniqueStrings(otherClaims(plan, item.relativeOutput, participants));
      if (holders.length === 0) continue;
      item.action = "retain";
      item.retainedFor = holders;
    }
  }
}

// Blocks that belong to an install root rather than one plan, listed once however many plans share it.
function rootBlocks(plans) {
  return uniqueStrings(plans.flatMap((plan) => plan.rootClaims.blocked.map((item) => `${plan.installRoot}: ${item}`)));
}

function participantKey(installRoot, target) {
  return `${installRoot}\0${target}`;
}

// The servers each owner records per config route: route key -> server ID -> owners.
function configIdHolders(owners) {
  const held = new Map();
  for (const [owner, manifest] of owners) {
    for (const entry of manifestConfigEntries(manifest)) {
      const key = configEntryKey(entry.path, entry.format);
      if (!held.has(key)) held.set(key, new Map());
      const ids = held.get(key);
      for (const id of entry.ids) ids.set(id, uniqueStrings([...(ids.get(id) ?? []), owner]));
    }
  }
  return held;
}

// Whether a plan stops recording a server on a route where one of `held`'s owners records it.
function releasesHeldConfigIds(plan, held) {
  const next = new Map(plan.manifest.config_entries.map((entry) => [configEntryKey(entry.path, entry.format), new Set(entry.ids)]));
  return plan.previousConfigEntries.some((entry) => {
    const key = configEntryKey(entry.path, entry.format);
    return entry.ids.some((id) => !next.get(key)?.has(id) && held.get(key)?.has(id));
  });
}

// Splits the servers a plan releases on a route into those it deletes and those it keeps because
// another owner still records them there; the plan's own record of both ends.
function splitHeldConfigIds(held, relativeOutput, format, ids) {
  const holders = held?.get(configEntryKey(relativeOutput, format));
  return {
    deleteIds: ids.filter((id) => !holders?.has(id)),
    kept: ids.filter((id) => holders?.has(id)).map((id) => ({ id, owners: holders.get(id) })),
  };
}

// Owners other than `plan` that still claim a path once this run completes.
function otherClaims(plan, relativeOutput, participants) {
  const key = claimKey(relativeOutput);
  const owners = [];
  for (const other of participants.values()) {
    if (other.installRoot !== plan.installRoot || other.target === plan.target) continue;
    if (other.nextEntries.has(key)) owners.push(other.target);
  }
  for (const claim of plan.rootClaims.byPath.get(key) ?? []) {
    if (claim.owner === plan.target) continue;
    if (participants.has(participantKey(plan.installRoot, claim.owner))) continue;
    owners.push(claim.owner);
  }
  return owners;
}

// `--target all` selects the WHOLE set, so pairing it with a sibling is ambiguous rather than
// additive, and returning early would leave the siblings unvalidated. Require `all` alone.
function exclusiveAll(values, flag) {
  if (!values.includes("all")) return false;
  const siblings = uniqueStrings(values.filter((value) => value !== "all"));
  if (siblings.length > 0) fail(`${flag} all cannot be combined with ${siblings.join(", ")}; run them as separate installs`);
  return true;
}

function selectedInstallTargets(args) {
  const values = splitArgValues(args, "--target", "--runtime");
  if (values.length === 0) fail("missing required --target or --runtime");
  if (exclusiveAll(values, "--target")) return Object.keys(targets);
  const selected = uniqueStrings(values);
  for (const target of selected) {
    if (!isSafeTargetName(target)) fail(`unsafe install target: ${target}`);
    if (!Object.hasOwn(targets, target)) fail(`unsupported install target: ${target}`);
  }
  return selected;
}

// `everything` plans one full sync (`categoryFilter` stays null, so pruning is the general sync's)
// whose live outputs add external and every asset category. It stands alone: a sibling would be
// ambiguous between a reset and an addition.
function installFullProfile(args) {
  const values = splitArgValues(args, "--category", "--categories");
  if (!values.includes("everything")) return false;
  const siblings = uniqueStrings(values.filter((value) => value !== "everything"));
  if (siblings.length > 0) fail(`--category everything cannot be combined with ${siblings.join(", ")}; run them as separate installs`);
  return true;
}

function installCategoryFilter(args) {
  const values = splitArgValues(args, "--category", "--categories");
  if (values.length === 0) return null;
  // `all` was the general sync under a name that read like the full profile: running it after the
  // external install stripped the external packs from every target.
  if (values.includes("all")) fail("--category all is retired; omit --category for the general baseline, which removes managed opt-in assets, or use --category everything for the baseline plus external and every asset category");
  if (installFullProfile(args)) return null;
  const known = new Set([
    "commands",
    "skills",
    "rules",
    "instructions",
    "subagents",
    "ignores",
    "plugins",
    "external",
    "mcps",
    ...assetCategoryNames,
  ]);
  const selected = new Set(values);
  for (const value of selected) {
    if (!known.has(value)) fail(`unsupported install category: ${value}`);
  }
  const assetCategories = selectedAssetCategories(selected);
  if (assetCategories.size > 0 && assetCategories.size !== selected.size) {
    fail("asset categories cannot be mixed with output categories; run them as separate installs");
  }
  return selected;
}

function optionalServiceFilter(args) {
  const values = splitArgValues(args, "--service");
  return values.length > 0 ? new Set(values) : null;
}

// The registry entries of the MCP servers this install writes into at least one host config. A host
// without an MCP config, or a selection such as `--category skills`, needs no server on this machine.
async function serversToWire(selectedTargets, selection) {
  const { scope, categoryFilter } = selection;
  const entries = await selectedMcpServiceEntries(selection);
  const selectsMcps = !categoryFilter || categoryFilter.has("mcps") || selectedAssetCategories(categoryFilter).size > 0;
  const takesMcps = (target) => adapterMcpConfigs(targets[target]).some((config) => config.includeServices !== false && mcpConfigScopeAllows(config, scope));
  return selectsMcps && selectedTargets.some(takesMcps) ? entries : [];
}

// Finds what each server launches. A first-party server that is missing is built by its own script;
// a dry run only says so. Any other missing prerequisite is the operator's to install: `unmet` names
// it, and the caller leaves that one server out.
function resolveServers(entries, dryRun) {
  const launchWiring = {};
  const unmet = new Map();
  for (const [id, service] of entries) {
    let launch = checkPrerequisites(service);
    if (service.first_party && launch.missing.length > 0) {
      const script = path.join(root, "mcps", id, "install.mjs");
      if (dryRun) {
        console.log(`mcp server ${id}: not built yet; the install runs ${relative(script)} first`);
        continue;
      }
      console.log(`mcp server ${id}: building it with ${relative(script)}`);
      try {
        run(process.execPath, [script], { label: relative(script) });
      } catch (error) {
        unmet.set(id, error.message);
        continue;
      }
      launch = checkPrerequisites(service);
    }
    if (launch.missing.length > 0) unmet.set(id, `${launch.missing.map((item) => item.id).join(", ")} not found. ${service.mcp.validation_hint}`);
    else launchWiring[id] = launch;
  }
  return { launchWiring, unmet };
}

// A pack whose companion CLI or browser is missing still installs; the warning names what to add.
async function packWarnings({ categoryFilter, fullProfile, noMcps }) {
  if (!fullProfile && !categoryFilter?.has("external") && selectedAssetCategories(categoryFilter).size === 0) return [];
  const { services } = await readOptionalServices();
  const categories = await readAssetCategories();
  return Object.entries(services)
    // Grimoire serves the source packs, and --no-mcps leaves Grimoire out.
    .filter(([, service]) => service.kind === "skill-pack" || (service.kind === "source-pack" && !noMcps))
    .filter(([id]) => assetCategoryAllowed({ mode: "install", categoryFilter, fullProfile }, assetCategoryFor(categories, "services", id)))
    .flatMap(([id, service]) => checkPrerequisites(service).missing.map((item) => `warning: ${id}: ${item.id} not found (see ${service.path})`));
}

// Detect whether any wired server launches through the wrapper, so it is materialized only when it is
// needed (on POSIX, synapse and grimoire never touch it).
function installUsesEnvLauncher(plans) {
  const { command } = mcpLauncherInvocation();
  for (const plan of plans) {
    for (const merge of plan.configMerges ?? []) {
      const entries = merge.kind === "kilo" ? merge.mcpEntries : merge.entries;
      for (const [, service] of entries ?? []) {
        if (service?.mcp?.server?.command === command) return true;
      }
    }
  }
  return false;
}

const shQuote = (value) => `'${value.replaceAll("'", "'\\''")}'`;

// Materialize the MCP launch wrapper: copy mcp-env-launch.mjs into ~/.local/share/agent-surface, and on
// POSIX write ~/.local/bin/agent-surface-mcp-env pinning the validated Node binary (falling back to
// PATH's node if removed). Both files are replaced atomically on every install.
async function materializeMcpLauncher() {
  const copy = mcpLaunchScriptCopy();
  await replaceLauncherFile(copy, await readFile(MCP_ENV_LAUNCH_SCRIPT), 0o644);
  if (process.platform === "win32") return [copy];
  const target = mcpLauncherStub();
  const content = [
    "#!/bin/sh",
    "# agent-surface MCP launch wrapper — pins the Node validated at install so an IDE-launched",
    "# MCP (minimal PATH) still resolves it; PATH's node once an upgrade removes it. Regenerated on each install.",
    "# A lowercase name: npm exports NODE, and the launched server must not inherit a changed one.",
    `node_bin=${shQuote(pinnedNodePath())}`,
    'if ! command -v "$node_bin" >/dev/null 2>&1; then',
    '  echo "agent-surface-mcp-env: $node_bin is gone; using node from PATH (rerun agent-surface install)" >&2',
    "  node_bin=node",
    "fi",
    `exec "$node_bin" ${shQuote(copy)} "$@"`,
    "",
  ].join("\n");
  await replaceLauncherFile(target, content, 0o755);
  return [target, copy];
}

async function replaceLauncherFile(target, content, mode) {
  await mkdir(path.dirname(target), { recursive: true });
  await replaceFile(target, content, mode);
}

async function replaceFilePreservingMode(target, content) {
  const existing = await lstatIfExists(target);
  await replaceFile(target, content, existing ? existing.mode & 0o777 : undefined);
}

// Replaced whole through a temporary file beside it, so a crash or a full disk leaves the previous or
// the new content, never a torn file. Without a `mode` the new file gets the default one.
async function replaceFile(target, content, mode) {
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { flag: "wx", ...(mode === undefined ? {} : { mode }) });
    if (mode !== undefined) await chmod(temporary, mode).catch(() => { /* best effort on platforms without POSIX modes */ });
    await rename(temporary, target);
  } finally {
    await rm(temporary, { force: true });
  }
}

// Reconcile only the execute bits of an installed file with a declared mode. Read and write bits are
// the operator's (a 0600 document stays private under their umask), so a declared executable gets
// execute wherever read is granted and a declared non-executable loses execute, nothing more. Owner-only
// loss (0655) is repaired too, since the owner then cannot run the helper.
export function reconcileExecuteBits(existing, declared) {
  const current = existing & 0o777;
  if ((declared & 0o111) !== 0) return current | ((current & 0o444) >> 2);
  return current & ~0o111;
}

async function applyOutputMode(target, mode) {
  await chmod(target, mode).catch(() => { /* best effort on platforms without POSIX modes */ });
}

// Checked on the effective selection only, so an unselected oversized document never blocks.
export function outputLimitError({ relativeOutput, content, byteLimit }) {
  if (byteLimit === undefined) return null;
  const bytes = Buffer.byteLength(content);
  if (bytes <= byteLimit) return null;
  return `OUTPUT_LIMIT_EXCEEDED: ${relativeOutput} is ${bytes} bytes and its host reads at most ${byteLimit} bytes; narrow the selection until this file fits or is left out, for example with --category skills`;
}

async function installPlan(target, adapter, installRoot, scope, rootSource, options) {
  const { agentName, categoryFilter, fullProfile, optionalServices, excludeServices, launchWiring, noMcps, catalog, rootClaims, heldConfigIds } = options;
  const sourceKindsConfig = await readSourceKinds();
  const version = await packageVersion();
  const generatedAt = new Date().toISOString();
  const manifestPath = path.join(installRoot, ".agent-surface", `${target}-manifest.json`);
  // Blocks on the install root itself (an unreadable manifest) are reported once for the run, not per plan.
  const blocked = [];
  const manifestRouteError = await installPathError(installRoot, manifestPath, "manifest path");
  if (manifestRouteError) blocked.push(manifestRouteError);
  const previousManifest = manifestRouteError ? null : rootClaims.manifests.get(target) ?? null;
  const documentsDir = adapter.userDocumentsOutputs && scope === "user" ? osDocumentsDir() : null;
  const warnings = [];
  const relativeDocuments = documentsDir ? path.relative(os.homedir(), documentsDir) : "";
  if (documentsDir && relativeDocuments !== "" && !isSafeRelativePath(relativeDocuments)) {
    warnings.push(`DOCUMENTS_OUTSIDE_HOME: the OS Documents folder ${documentsDir} is outside the home, so ${target}'s user workflows and rules stay under ~/Documents only; the editor extensions that read the OS folder will not see them`);
  }
  const outputContext = {
    target,
    scope,
    mode: "install",
    agentName,
    categoryFilter,
    fullProfile,
    optionalServices,
    excludeServices,
    launchWiring,
    noMcps,
    documentsDir,
  };
  const outputs = (await targetOutputs(adapter, catalog, outputContext)).filter((output) => outputAppliesToCategory(output, categoryFilter));
  const assetRoots = uniqueStrings(targetAssetRoots(adapter, outputContext).map((assetRoot) => path.resolve(installRoot, assetRoot)))
    .filter((assetRoot) => assetRoot !== installRoot && isPathInside(installRoot, assetRoot));
  const writes = [];
  const managed = [];
  const nonApplicable = [];

  for (const item of outputs) {
    const sourceKindError = outputSourceKindError(item, sourceKindsConfig);
    if (sourceKindError) {
      blocked.push(sourceKindError);
      continue;
    }
    if (!outputAppliesToScope(item, scope, sourceKindsConfig)) {
      nonApplicable.push(item.relativeOutput);
      continue;
    }
    const output = path.join(installRoot, item.relativeOutput);
    const relativeOutput = path.relative(installRoot, output);
    if (!isSafeRelativePath(relativeOutput)) {
      blocked.push(`unsafe output path: ${relativeOutput}`);
      continue;
    }

    writes.push({ source: item.source, output, relativeOutput, content: item.content, mode: item.mode, byteLimit: item.byteLimit });
    managed.push({
      target,
      source: item.source,
      output: relativeOutput,
      version,
      asset_category: item.assetCategory ?? undefined,
    });
  }

  for (const item of writes) {
    const limitError = outputLimitError(item);
    if (limitError) {
      blocked.push(limitError);
      item.action = "blocked";
      continue;
    }
    const routeError = await installPathError(installRoot, item.output, `managed output ${item.relativeOutput}`);
    if (routeError) {
      blocked.push(routeError);
      item.action = "blocked";
      continue;
    }
    const read = await readDestination(item.output, `managed output ${item.relativeOutput}`);
    if (read.error) {
      blocked.push(read.error);
      item.action = "blocked";
      continue;
    }
    const current = read.content;
    if (current === null) {
      item.action = "write";
      continue;
    }

    // An existing file nobody claims is the operator's, identical bytes included: never overwrite
    // or adopt it. With an unreadable manifest in the root the claim set is incomplete, so the root
    // block stands alone rather than beside false unowned reports.
    item.existed = true;
    const claimed = rootClaims.blocked.length > 0
      || rootClaims.byPath.has(claimKey(item.relativeOutput));
    if (!claimed) {
      blocked.push(`UNOWNED_DESTINATION: ${item.relativeOutput} exists and no agent-surface manifest in this install root claims it; move or remove it, then rerun`);
      item.action = "blocked";
      continue;
    }

    // A declared mode is part of the output: a helper restored non-executable must be repaired, or the
    // plan says "unchanged" while the host's enabled copy stays unrunnable. Only execute bits are
    // reconciled, from the file's own mode, and a pure permission drift never rewrites the bytes.
    if (item.mode !== undefined && process.platform !== "win32") {
      item.fromMode = (await stat(item.output)).mode & 0o777;
      const reconciled = reconcileExecuteBits(item.fromMode, item.mode);
      if (reconciled !== item.fromMode) item.toMode = reconciled;
    }
    const sameBytes = current.toString("utf8") === item.content;
    item.action = !sameBytes ? "write" : item.toMode === undefined ? "skip" : "permissions";
  }

  const partialInstall = categoryFilter !== null || optionalServices !== null;
  const liveOutputs = new Set(managed.map((item) => item.output));
  const previousFileEntries = manifestFileEntries(previousManifest, target);
  const selectedCategories = profileAssetCategories({ categoryFilter, fullProfile });
  // A moved document keeps its identity: once a selection plans the new route, the owned old route
  // is retired with it, so a client that reads both never loads two copies. An output the adapter
  // relocates between installs, such as Cline's when the OS Documents folder moves, is a moved route too.
  const movedRoutes = [
    ...(adapter.movedRoutes ?? []).flatMap((route) => {
      const from = route.from({ scope });
      return from ? [{ from: claimKey(from), to: claimKey(route.to({ scope })) }] : [];
    }),
    ...(adapter.relocatedRoutes?.(previousFileEntries.map((item) => item.output), [...liveOutputs]) ?? [])
      .map((route) => ({ from: claimKey(route.from), to: claimKey(route.to) })),
  ];
  const staleExternalManaged = categoryFilter?.has("external")
    ? previousFileEntries.filter(
      (item) => item.asset_category === undefined
        && /^external[\\/]/.test(item.source)
        && !liveOutputs.has(item.output),
    )
    : [];
  const staleCategoryManaged = selectedCategories.size > 0
    ? previousFileEntries.filter(
      (item) => selectedCategories.has(item.asset_category) && !liveOutputs.has(item.output),
    )
    : [];
  const plannedOutputs = new Set([...liveOutputs].map(claimKey));
  const retiredRoutes = new Set(movedRoutes.filter((route) => plannedOutputs.has(route.to)).map((route) => route.from));
  const staleMovedRoutes = previousFileEntries.filter((item) => retiredRoutes.has(claimKey(item.output)));
  const partialStaleManaged = [...new Map(
    [...staleExternalManaged, ...staleCategoryManaged, ...staleMovedRoutes].map((item) => [item.output, item]),
  ).values()];
  // A split key keeps what it wrote for a successor claimed and untouched until the successor's own
  // manifest in this root claims it. A path the successor claims is then ordinary stale output,
  // kept while the successor holds it; a server ID the successor records on a handed-over config
  // route leaves this key's record unpruned (releaseSuccessorIds).
  const successors = adapter.successors ?? [];
  const isHeld = (output) => successors.some((item) => (item.paths ?? []).some((prefix) => isPathInside(prefix, claimKey(output)))
    && !(rootClaims.byPath.get(claimKey(output)) ?? []).some((claim) => claim.owner === item.target));
  const staleManaged = (!partialInstall
    ? previousFileEntries.filter((item) => !liveOutputs.has(item.output))
    : partialStaleManaged)
    .filter((item) => !isHeld(item.output))
    .sort((left, right) => left.output.localeCompare(right.output));
  const staleManagedOutputs = new Set(staleManaged.map((item) => item.output));
  const staleRemovalActions = [];
  const configMerges = [];
  const previousConfigEntries = manifestConfigEntries(previousManifest);
  const previousHookEntries = manifestHookEntries(previousManifest);
  const categoryRegistry = await readAssetCategories();
  const pruneMcpCategories = mcpPruneCategories(categoryFilter, optionalServices);
  const liveConfigRoutes = new Set();
  const skippedConfigRoutes = [];
  const configRouteContext = {
    target,
    scope,
    mode: "install",
    agentName,
    relocateExternalRoutes: rootSource === "explicit --dest",
    categoryFilter,
    fullProfile,
    optionalServices,
    excludeServices,
    launchWiring,
    noMcps,
  };
  // Only exact adapter-declared paths and formats for this scope authorize config cleanup.
  const allowExternalUserRoots = scope === "user" && rootSource !== "explicit --dest";
  const declaredConfigRoutes = [
    ...adapterMcpConfigs(adapter),
    ...(adapter.cleanupConfigRoutes ?? []),
  ]
    .filter((mcpConfig) => mcpConfigScopeAllows(mcpConfig, scope))
    .map((mcpConfig) => ({
      relativeOutput: outputRootFor(mcpConfig.relativeOutput, configRouteContext),
      format: mcpConfig.format,
    }))
    .filter((route) => route.relativeOutput);
  const categorySelectsMcp = selectedCategories.size > 0 && (
    (await selectedMcpServiceEntries(configRouteContext)).length > 0
    || previousConfigEntries.some((entry) => entry.ids.some(
      (id) => selectedCategories.has(configEntryAssetCategory(entry, id, categoryRegistry)),
    ))
  );
  // Every asset-category selection writes the rules, so it lists them in kilo.jsonc too.
  const selectsRules = !categoryFilter || categoryFilter.has("rules") || selectedCategories.size > 0;
  if (target === "kilo" && (selectsRules || categoryFilter.has("mcps") || categorySelectsMcp)) {
    const merge = await kiloConfigMerge(installRoot, scope, {
      ...configRouteContext,
      includeInstructions: selectsRules,
      includeMcp: !categoryFilter || categoryFilter.has("mcps") || categorySelectsMcp,
      includeRootProperties: !categoryFilter,
    });
    liveConfigRoutes.add(configEntryKey(merge.relativeOutput, merge.format));
    declaredConfigRoutes.push(merge);
    const prepared = await prepareKiloConfigMerge(merge, previousConfigEntries, pruneMcpCategories, categoryRegistry, heldConfigIds);
    if (!isEmptyConfigNoop(prepared)) configMerges.push(prepared);
  } else if (!categoryFilter || categoryFilter.has("mcps") || categorySelectsMcp) {
    for (const mcpConfig of adapterMcpConfigs(adapter).filter((item) => mcpConfigScopeAllows(item, scope))) {
      const merge = await mcpConfigMerge(mcpConfig, installRoot, scope, {
        ...configRouteContext,
      });
      if (merge.noMcps && merge.entries.length === 0 && Object.keys(merge.rootProperties ?? {}).length === 0) {
        liveConfigRoutes.add(configEntryKey(merge.relativeOutput, merge.format));
        continue;
      }
      const absence = await routeAbsence(mcpConfig, merge, installRoot, scope);
      if (absence?.error) {
        blocked.push(absence.error);
        // Its state is unknown, so the route is neither merged nor pruned as obsolete.
        liveConfigRoutes.add(configEntryKey(merge.relativeOutput, merge.format));
        continue;
      }
      if (absence) {
        skippedConfigRoutes.push(`${merge.relativeOutput}: ${absence.reason}`);
        continue;
      }
      liveConfigRoutes.add(configEntryKey(merge.relativeOutput, merge.format));
      declaredConfigRoutes.push(merge);
      const prepared = await prepareMcpConfigMerge(merge, previousConfigEntries, pruneMcpCategories, categoryRegistry, heldConfigIds);
      if (!isEmptyConfigNoop(prepared)) configMerges.push(prepared);
    }
  }

  const handedRoutes = new Map(successors.flatMap((item) => (item.configRoutes ?? []).map((route) => [
    configEntryKey(outputRootFor(route.relativeOutput, configRouteContext), route.format),
    item.target,
  ])));
  const keptConfigRoutes = new Set([...liveConfigRoutes, ...handedRoutes.keys()]);
  const pruneObsoleteConfigRoutes = !partialInstall && !noMcps;
  if (pruneObsoleteConfigRoutes) {
    await addObsoleteConfigRouteMerges(
      configMerges,
      previousConfigEntries,
      keptConfigRoutes,
      declaredConfigRoutes,
      installRoot,
      heldConfigIds,
      allowExternalUserRoots,
    );
  }

  for (const item of configMerges) {
    if (item.action === "blocked") blocked.push(item.error);
  }

  // The Synapse hook follows the synapse server this plan wires or prunes (synapse-hook.mjs).
  const hookMerges = [];
  try {
    const hook = await planSynapseHook({
      target,
      installRoot,
      configMerges,
      previousLaunchers: previousHookEntries.map((entry) => entry.launcher),
      previousConfigEntries,
    });
    const routeError = hook && await installPathError(installRoot, hook.output, `hook config ${hook.relativeOutput}`);
    if (routeError) blocked.push(routeError);
    else if (hook) hookMerges.push(hook);
  } catch (error) {
    blocked.push(`synapse hook: ${error.message}`);
  }

  for (const item of staleManaged) {
    if (!isSafeRelativePath(item.output)) {
      blocked.push(`unsafe stale managed path: ${item.output}`);
      continue;
    }

    const output = path.join(installRoot, item.output);
    const routeError = await installPathError(installRoot, output, `stale managed output ${item.output}`);
    if (routeError) {
      blocked.push(routeError);
      continue;
    }
    const read = await readDestination(output, `stale managed output ${item.output}`);
    if (read.error) {
      blocked.push(read.error);
      continue;
    }
    const current = read.content;
    if (current === null) {
      staleRemovalActions.push({ output, relativeOutput: item.output, action: "missing" });
      continue;
    }

    staleRemovalActions.push({ output, relativeOutput: item.output, action: "remove" });
  }

  // Per-target: record non-applicability as informational. Whether the *run* fails is decided
  // at the call site (a run with no installable outputs anywhere is the error, not one target).
  let notApplicableCategories = null;
  if (categoryFilter && writes.length === 0 && configMerges.length === 0 && nonApplicable.length === 0) {
    notApplicableCategories = `no installable outputs for categories: ${[...categoryFilter].sort().join(", ")}`;
  }

  const retainedManaged = previousFileEntries.filter((item) => !liveOutputs.has(item.output)
    && (isHeld(item.output) || (partialInstall && !staleManagedOutputs.has(item.output))));
  const manifestManaged = [...retainedManaged, ...managed].sort((left, right) => left.output.localeCompare(right.output));
  const nextConfigEntries = releaseSuccessorIds(mergedManifestConfigEntries(
    previousConfigEntries,
    configMerges,
    pruneObsoleteConfigRoutes ? keptConfigRoutes : null,
  ), handedRoutes, rootClaims.manifests);
  const nextHookEntries = hookMerges.length === 0
    ? previousHookEntries
    : unionHookEntries([], hookMerges.flatMap((hook) => (hook.change === "add" ? [{ path: hook.relativeOutput, launcher: hook.launcher }] : [])));
  const manifest = {
    target,
    scope,
    generated_at: generatedAt,
    managed: manifestManaged,
    config_entries: nextConfigEntries,
    ...(nextHookEntries.length > 0 ? { hook_entries: nextHookEntries } : {}),
  };

  return {
    target,
    scope,
    rootSource,
    installRoot,
    manifestPath,
    generatedAt,
    categories: fullProfile ? ["everything"] : categoryFilter ? [...categoryFilter].sort() : null,
    services: optionalServices ? [...optionalServices].sort() : null,
    writes,
    staleRemovalActions,
    assetRoots,
    configMerges,
    hookMerges,
    blocked,
    notApplicableCategories,
    nonApplicable: nonApplicable.sort((left, right) => left.localeCompare(right)),
    notices: await planNotices(target, writes, installRoot, configMerges),
    warnings,
    skippedConfigRoutes,
    manifest,
    // Inputs to the cross-plan ownership decisions and to the pending manifest.
    rootClaims,
    previousFileEntries,
    previousConfigEntries,
    previousHookEntries,
    handedRoutes,
    nextEntries: new Map(manifestManaged.map((entry) => [claimKey(entry.output), entry])),
  };
}

// Server IDs a successor's manifest records on a config route handed over to it leave the former
// key's record; the former key never prunes that route.
function releaseSuccessorIds(entries, handedRoutes, manifests) {
  return entries.flatMap((entry) => {
    const key = configEntryKey(entry.path, entry.format);
    const successor = handedRoutes.get(key);
    if (!successor) return [entry];
    const taken = new Set(manifestConfigEntries(manifests.get(successor))
      .filter((item) => configEntryKey(item.path, item.format) === key)
      .flatMap((item) => item.ids));
    const ids = entry.ids.filter((id) => !taken.has(id));
    if (ids.length === 0) return [];
    const categories = Object.fromEntries(Object.entries(entry.asset_categories ?? {}).filter(([id]) => ids.includes(id)));
    return [{ path: entry.path, format: entry.format, ids, ...(Object.keys(categories).length > 0 ? { asset_categories: categories } : {}) }];
  });
}

// Ownership claims on one install root: every <id>-manifest.json directly in its .agent-surface/
// (retired and unknown IDs included; other files there are not manifests). A claim grants ownership
// and cleanup retention; removal stays with a target's own manifest. A manifest that cannot be read
// or parsed, or a manifest directory that cannot be listed or searched, blocks every plan in the root.
const MANIFEST_FILE = /^(.+)-manifest\.json$/;

async function readRootClaims(installRoot) {
  const claims = { manifests: new Map(), byPath: new Map(), blocked: [] };
  const directory = path.join(installRoot, ".agent-surface");
  const directoryError = await installPathError(installRoot, directory, "manifest directory");
  if (directoryError) {
    claims.blocked.push(directoryError);
    return claims;
  }
  let entries;
  try {
    entries = await readDirectoryIfExists(directory);
  } catch (error) {
    claims.blocked.push(`MANIFEST_UNREADABLE: ${path.relative(installRoot, directory)} cannot be listed (${error.code ?? error.message}); repair its permissions, then rerun`);
    return claims;
  }
  // Listing needs only read permission. Reading a manifest there, or writing this run's, also needs
  // search permission, which a listing without a manifest never exercises; resolving "<dir>/."
  // checks it without depending on an entry.
  const searchError = await lstat(`${directory}${path.sep}.`).then(() => null, (error) => error);
  if (searchError && searchError.code !== "ENOENT" && searchError.code !== "ENOTDIR") {
    claims.blocked.push(`MANIFEST_UNREADABLE: ${path.relative(installRoot, directory)} cannot be searched (${searchError.code ?? searchError.message}); repair its permissions, then rerun`);
    return claims;
  }
  for (const entry of entries) {
    const owner = MANIFEST_FILE.exec(entry.name)?.[1];
    if (!owner) continue;
    const manifest = await readClaimManifest(installRoot, path.join(directory, entry.name), entry, claims.blocked);
    if (!manifest) continue;
    claims.manifests.set(owner, manifest);
    for (const item of manifest.managed) {
      if (usableOutput(item)) addClaim(claims, normalizeManifestPath(item.output), { owner });
    }
  }
  return claims;
}

// An entry claims only a safe relative path; normalizing `generated/../AGENTS.md` would otherwise
// claim a file the manifest never wrote.
function usableOutput(item) {
  return typeof item?.output === "string" && isSafeRelativePath(item.output);
}

function claimKey(relativeOutput) {
  return path.normalize(normalizeManifestPath(relativeOutput));
}

function addClaim(claims, output, claim) {
  if (typeof output !== "string") return;
  const key = claimKey(output);
  const list = claims.byPath.get(key);
  if (list) list.push(claim);
  else claims.byPath.set(key, [claim]);
}

async function readClaimManifest(installRoot, file, info, blocked) {
  const unreadable = (problem) => {
    blocked.push(`MANIFEST_UNREADABLE: ${path.relative(installRoot, file)} ${problem}; repair it, or remove it together with the files it recorded, then rerun`);
    return null;
  };
  if (!info.isFile()) return unreadable("is not a regular file");
  let text;
  try {
    text = await readFile(file, "utf8");
  } catch (error) {
    return unreadable(`cannot be read (${error.message})`);
  }
  // The parser's message quotes the file's text, which may hold anything; report the fact only.
  let manifest;
  try {
    manifest = JSON.parse(text);
  } catch {
    return unreadable("is not valid JSON");
  }
  const shapeError = manifestShapeError(manifest);
  return shapeError ? unreadable(shapeError) : manifest;
}

// Entries without a usable output, path or ids are skipped where they are read.
function manifestShapeError(manifest) {
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) return "is not a JSON object";
  return Array.isArray(manifest.managed) ? null : "has no managed array";
}

async function lstatIfExists(file) {
  try {
    return await lstat(file);
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return null;
    throw error;
  }
}

async function readDirectoryIfExists(directory) {
  try {
    return await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === "ENOENT" || error?.code === "ENOTDIR") return [];
    throw error;
  }
}

// Why a declared per-app route is not live on this machine, or null when it is. An absent route is
// not live: a full install prunes entries this target owns there as an obsolete route, which stays
// declared for that cleanup.
async function routeAbsence(mcpConfig, merge, installRoot, scope) {
  if (mcpConfig.editorExtension) {
    const presence = await editorExtensionPresence(mcpConfig.editorExtension, installRoot);
    if (presence.error) return presence;
    if (!presence.present) return { reason: presence.reason };
  }
  // An IDE's per-OS user MCP file is written only once the IDE has created its User directory, so an
  // install never creates user data for an IDE that is not installed.
  if (mcpConfig.ideUserData && scope === "user") {
    const userDirectory = path.dirname(merge.output);
    const found = await probePresence(() => stat(userDirectory), userDirectory, "IDE user data folder");
    if (found.error) return found;
    if (!found.value?.isDirectory()) return { reason: `${path.dirname(merge.relativeOutput)} does not exist yet; start the IDE once, then rerun` };
  }
  return null;
}

// A per-editor extension file is read only by that editor's copy of the extension, so its route is
// live only where the editor's extensions folder holds the extension. Extension storage is not a
// signal, because editors keep it after an uninstall. The folder is looked up under the install
// root, so a --dest install sees only its destination. A folder that cannot be read blocks the plan.
async function editorExtensionPresence({ extensionsDir, extensionId }, installRoot) {
  const extensions = path.join(installRoot, extensionsDir, "extensions");
  const listed = await probePresence(() => readdir(extensions), extensions);
  if (listed.error) return listed;
  const versioned = new RegExp(`^${extensionId.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}-\\d`, "i");
  if ((listed.value ?? []).some((name) => versioned.test(name))) return { present: true };
  return { present: false, reason: `no ${extensionId} extension folder under ${path.join(extensionsDir, "extensions")}` };
}

// One rule for every presence probe: a missing path, or a file or directory where the other belongs,
// means absent (value null); anything else cannot be inspected safely and blocks.
async function probePresence(read, location, label = "editor extension location") {
  try {
    return { value: await read() };
  } catch (error) {
    if (["ENOENT", "ENOTDIR", "EISDIR"].includes(error?.code)) return { value: null };
    return { error: `${label} cannot be inspected safely: ${location}: ${error.message}` };
  }
}

function normalizeManifestPath(filePath) {
  if (typeof filePath !== "string" || filePath.length === 0) return filePath;
  if (path.win32.isAbsolute(filePath) || path.posix.isAbsolute(filePath)) return filePath;
  return filePath.split(/[\\/]+/).join(path.sep);
}

function manifestFileEntries(manifest, target) {
  if (!Array.isArray(manifest?.managed)) return [];
  return manifest.managed
    .filter((item) => typeof item?.output === "string")
    .filter((item) => item.target === undefined || item.target === target)
    .map((item) => ({
      target,
      source: typeof item.source === "string" ? item.source : "",
      output: normalizeManifestPath(item.output),
      version: typeof item.version === "string" ? item.version : undefined,
      asset_category: typeof item.asset_category === "string" ? item.asset_category : undefined,
    }));
}

function manifestHookEntries(manifest) {
  if (!Array.isArray(manifest?.hook_entries)) return [];
  return manifest.hook_entries
    .filter((item) => typeof item?.path === "string" && typeof item?.launcher === "string" && item.launcher.length > 0)
    .map((item) => ({ path: normalizeManifestPath(item.path), launcher: item.launcher }));
}

function unionHookEntries(previousEntries, nextEntries) {
  const seen = new Set();
  const out = [];
  for (const entry of [...previousEntries, ...nextEntries]) {
    const key = `${entry.path}\0${entry.launcher}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push(entry);
    }
  }
  return out.sort((left, right) => left.path.localeCompare(right.path) || left.launcher.localeCompare(right.launcher));
}

function manifestConfigEntries(manifest) {
  if (!Array.isArray(manifest?.config_entries)) return [];
  return manifest.config_entries
    .filter((item) => typeof item?.path === "string" && typeof item?.format === "string" && Array.isArray(item?.ids))
    .map((item) => {
      const ids = uniqueStrings(item.ids.filter((id) => typeof id === "string"));
      const assetCategories = Object.fromEntries(
        Object.entries(item.asset_categories ?? {}).filter(
          ([id, category]) => ids.includes(id) && typeof category === "string",
        ),
      );
      return {
        path: normalizeManifestPath(item.path),
        format: item.format,
        ids,
        ...(Object.keys(assetCategories).length > 0 ? { asset_categories: assetCategories } : {}),
      };
    })
    .filter((item) => item.ids.length > 0);
}

function mcpPruneCategories(categoryFilter, optionalServices) {
  if (optionalServices !== null) return new Set();
  if (categoryFilter === null) return null;
  if (categoryFilter.has("mcps")) return new Set([null]);
  return selectedAssetCategories(categoryFilter);
}

function mcpEntryAssetCategories(entries, categories) {
  return Object.fromEntries(entries.flatMap(([id]) => {
    const category = assetCategoryFor(categories, "services", id);
    return category === null ? [] : [[id, category]];
  }));
}

function configEntryAssetCategory(entry, id, categories) {
  return entry.asset_categories?.[id] ?? assetCategoryFor(categories, "services", id);
}

function previousConfigIds(entries, relativeOutput, format, pruneCategories, categories) {
  return uniqueStrings(
    entries
      .filter((entry) => entry.path === relativeOutput && entry.format === format)
      .flatMap((entry) => entry.ids.filter(
        (id) => pruneCategories === null
          || pruneCategories.has(configEntryAssetCategory(entry, id, categories)),
      )),
  );
}

function groupedConfigEntries(entries) {
  const grouped = new Map();
  for (const entry of entries) {
    const key = configEntryKey(entry.path, entry.format);
    const current = grouped.get(key);
    if (current) {
      current.ids = uniqueStrings([...current.ids, ...entry.ids]);
      current.asset_categories = { ...current.asset_categories, ...entry.asset_categories };
    } else {
      grouped.set(key, {
        ...entry,
        ids: [...entry.ids],
        ...(entry.asset_categories ? { asset_categories: { ...entry.asset_categories } } : {}),
      });
    }
  }
  return [...grouped.values()].sort((left, right) => configEntryKey(left.path, left.format).localeCompare(configEntryKey(right.path, right.format)));
}

async function addObsoleteConfigRouteMerges(
  configMerges,
  ownedConfigEntries,
  liveConfigRoutes,
  declaredConfigRoutes,
  installRoot,
  heldConfigIds,
  allowExternalUserRoots = false,
) {
  const mergeIndexesByPath = new Map(configMerges.map((merge, index) => [merge.relativeOutput, index]));
  const obsoleteRoutes = groupedConfigEntries(ownedConfigEntries)
    .filter((entry) => !liveConfigRoutes.has(configEntryKey(entry.path, entry.format)));
  const declaredRouteKeys = new Set(declaredConfigRoutes.map((route) => configEntryKey(route.relativeOutput, route.format)));

  for (const entry of obsoleteRoutes) {
    const liveIdsAtPath = new Set(configMerges
      .filter((merge) => merge.relativeOutput === entry.path)
      .flatMap((merge) => (merge.kind === "kilo" ? merge.mcpEntries : merge.entries) ?? [])
      .map(([id]) => id));
    const staleEntry = { ...entry, ids: entry.ids.filter((id) => !liveIdsAtPath.has(id)) };
    if (staleEntry.ids.length === 0) continue;
    const routeKey = configEntryKey(entry.path, entry.format);
    const cleanupDeclared = declaredRouteKeys.has(routeKey);
    const existingIndex = mergeIndexesByPath.get(entry.path);
    if (existingIndex !== undefined) {
      const liveMerge = configMerges[existingIndex];
      configMerges[existingIndex] = mergeObsoleteConfigRoute(
        liveMerge,
        staleEntry,
        staleEntry.format === liveMerge.format || cleanupDeclared,
        heldConfigIds,
      );
      continue;
    }

    const safetyRoot = configRouteSafetyRoot(entry.path, path.isAbsolute(entry.path), installRoot, allowExternalUserRoots);
    const output = path.isAbsolute(entry.path) ? path.normalize(entry.path) : path.join(installRoot, entry.path);
    let info;
    try {
      info = await lstat(output);
    } catch (error) {
      // A missing file, or a file where a directory on its path belongs, holds nothing to prune: the
      // claim simply ends. Anything else cannot be inspected safely.
      if (error?.code === "ENOENT" || error?.code === "ENOTDIR") continue;
      configMerges.push({
        kind: "mcp",
        action: "blocked",
        relativeOutput: entry.path,
        error: `obsolete MCP config route cannot be inspected safely: ${entry.path}: ${error.message}`,
      });
      continue;
    }
    if (!info.isFile()) {
      configMerges.push({
        kind: "mcp",
        action: "blocked",
        relativeOutput: entry.path,
        error: `obsolete MCP config route is not a regular file: ${entry.path}`,
      });
      continue;
    }
    if (!cleanupDeclared) {
      configMerges.push({
        kind: "mcp",
        action: "blocked",
        relativeOutput: entry.path,
        error: `obsolete MCP config route is not declared for cleanup: ${entry.path} (${entry.format})`,
      });
      continue;
    }
    const prepared = await prepareMcpConfigMerge({
      kind: "mcp",
      output,
      relativeOutput: entry.path,
      format: staleEntry.format,
      entries: [],
      allowAbsoluteOutput: path.isAbsolute(entry.path),
      safetyRoot,
    }, [staleEntry], null, {}, heldConfigIds);
    if (isEmptyConfigNoop(prepared)) continue;
    mergeIndexesByPath.set(entry.path, configMerges.length);
    configMerges.push(prepared);
  }
}

function mergeObsoleteConfigRoute(merge, entry, editContent, heldConfigIds) {
  if (merge.action === "blocked") return merge;
  const { deleteIds, kept } = splitHeldConfigIds(heldConfigIds, entry.path, entry.format, entry.ids);
  let content = merge.content;
  try {
    if (editContent) content = mergeMcpConfigContent(content, entry.format, [], deleteIds);
  } catch (error) {
    return { ...merge, action: "blocked", error: `${entry.path}: ${error.message}` };
  }

  const changed = content !== merge.content;
  return {
    ...merge,
    action: changed && merge.action === "skip" ? "merge" : merge.action,
    removeMcpServers: changed
      ? uniqueStrings([...(merge.removeMcpServers ?? []), ...deleteIds])
      : (merge.removeMcpServers ?? []),
    keptMcpServers: [...(merge.keptMcpServers ?? []), ...kept],
    removeIds: uniqueStrings([...(merge.removeIds ?? []), ...entry.ids]),
    content,
  };
}

function mergedManifestConfigEntries(previousEntries, configMerges, liveConfigRoutes = null) {
  const next = new Map(previousEntries.map((entry) => [configEntryKey(entry.path, entry.format), {
    ...entry,
    ids: [...entry.ids],
    ...(entry.asset_categories ? { asset_categories: { ...entry.asset_categories } } : {}),
  }]));
  if (liveConfigRoutes) {
    for (const key of next.keys()) {
      if (!liveConfigRoutes.has(key)) next.delete(key);
    }
  }
  for (const merge of configMerges) {
    const entry = manifestConfigEntryFromMerge(merge);
    if (!entry) continue;
    const key = configEntryKey(entry.path, entry.format);
    const previous = next.get(key) ?? { ids: [] };
    const removed = new Set(merge.removeIds ?? []);
    const ids = uniqueStrings([
      ...previous.ids.filter((id) => !removed.has(id)),
      ...entry.ids,
    ]).sort();
    const assetCategories = { ...(previous.asset_categories ?? {}) };
    for (const id of removed) delete assetCategories[id];
    for (const id of entry.ids) {
      if (entry.asset_categories?.[id]) assetCategories[id] = entry.asset_categories[id];
      else delete assetCategories[id];
    }
    if (ids.length === 0) {
      next.delete(key);
    } else {
      next.set(key, {
        path: entry.path,
        format: entry.format,
        ids,
        ...(Object.keys(assetCategories).length > 0 ? { asset_categories: assetCategories } : {}),
      });
    }
  }
  return [...next.values()].sort((left, right) => configEntryKey(left.path, left.format).localeCompare(configEntryKey(right.path, right.format)));
}

function manifestConfigEntryFromMerge(merge) {
  if (!["mcp", "kilo"].includes(merge.kind) || typeof merge.format !== "string") return null;
  const entries = merge.kind === "kilo" ? merge.mcpEntries : merge.entries;
  const ids = uniqueStrings((entries ?? []).map(([id]) => id));
  const assetCategories = Object.fromEntries(ids.flatMap((id) => (
    typeof merge.assetCategories?.[id] === "string" ? [[id, merge.assetCategories[id]]] : []
  )));
  return {
    path: merge.relativeOutput,
    format: merge.format,
    ids,
    ...(Object.keys(assetCategories).length > 0 ? { asset_categories: assetCategories } : {}),
  };
}

function configEntryKey(relativeOutput, format) {
  return `${relativeOutput}\0${format}`;
}

function isEmptyConfigNoop(merge) {
  if (!merge || merge.action === "blocked") return false;
  if (merge.kind === "mcp") {
    return merge.entries.length === 0
      && (merge.removeIds ?? []).length === 0
      && Object.keys(merge.rootProperties ?? {}).length === 0;
  }
  if (merge.kind === "kilo") {
    return merge.instructions.length === 0
      && merge.legacyInstructions.length === 0
      && merge.mcpEntries.length === 0
      && (merge.removeIds ?? []).length === 0;
  }
  return false;
}

function printInstallPlan(plan) {
  console.log(`target: ${plan.target}`);
  console.log(`scope: ${plan.scope}`);
  if (plan.categories) console.log(`categories: ${plan.categories.join(", ")}`);
  if (plan.services) console.log(`services: ${plan.services.join(", ")}`);
  console.log(`root source: ${plan.rootSource}`);
  console.log(`root: ${plan.installRoot}`);
  if (plan.notices.length > 0) {
    const today = localDate();
    console.log("notices:");
    for (const notice of plan.notices) {
      for (const line of formatNotice(notice, today)) console.log(`  ${line}`);
    }
  }
  if (plan.warnings.length > 0) {
    console.log("warnings:");
    for (const item of plan.warnings) console.log(`  ${item}`);
  }
  console.log(`counts: ${formatPlanCounts(planCounts(plan))}`);
  // Print only changed outputs and list unchanged counts compactly.
  console.log("planned writes:");
  const octal = (mode) => mode.toString(8).padStart(4, "0");
  for (const item of plan.writes.filter((write) => write.action === "write" || write.action === "permissions")) {
    const relativeOutput = path.relative(plan.installRoot, item.output);
    const change = item.toMode === undefined ? "" : `${octal(item.fromMode)} -> ${octal(item.toMode)}`;
    if (item.action === "permissions") console.log(`  ${relativeOutput} permissions ${change} (bytes unchanged)`);
    else console.log(`  ${relativeOutput} <- ${item.source}${change === "" ? "" : ` (permissions ${change})`}`);
  }
  console.log(`  unchanged: ${plan.writes.filter((write) => write.action === "skip").length} (not listed)`);
  const removes = plan.staleRemovalActions
    .filter((item) => item.action === "remove" || item.action === "missing")
    .map((item) => item.relativeOutput);
  console.log("planned stale managed removals:");
  if (removes.length === 0) {
    console.log("  none");
  } else {
    for (const item of removes) console.log(`  ${item}`);
  }
  const retained = plan.staleRemovalActions
    .filter((item) => item.action === "retain")
    .map((item) => `${item.relativeOutput} (claimed by ${(item.retainedFor ?? []).join(", ")})`);
  console.log("planned stale managed paths retained for other owners:");
  if (retained.length === 0) {
    console.log("  none");
  } else {
    for (const item of retained) console.log(`  ${item}`);
  }
  console.log("planned manifest:");
  console.log(`  ${path.relative(plan.installRoot, plan.manifestPath)}`);
  console.log("planned config merges:");
  if (plan.configMerges.length === 0) {
    console.log("  none");
  } else {
    for (const item of plan.configMerges) {
      if (item.kind === "mcp") {
        const addServers = item.addMcpServers ?? [];
        const removeServers = item.removeMcpServers ?? [];
        if (addServers.length > 0) console.log(`  ${item.relativeOutput} MCP += ${addServers.join(", ")}`);
        if (removeServers.length > 0) console.log(`  ${item.relativeOutput} MCP -= ${removeServers.join(", ")}`);
        printKeptMcpServers(item);
        for (const [property, value] of Object.entries(item.rootProperties ?? {})) {
          console.log(`  ${item.relativeOutput} ${property} := ${JSON.stringify(value)}`);
        }
        if (addServers.length === 0 && removeServers.length === 0 && (item.keptMcpServers ?? []).length === 0
          && Object.keys(item.rootProperties ?? {}).length === 0) {
          console.log(`  ${item.relativeOutput} MCP unchanged`);
        }
        continue;
      }
      const addInstructions = item.addInstructions ?? item.instructions;
      const removeInstructions = item.removeInstructions ?? [];
      const addMcpServers = item.addMcpServers ?? [];
      const removeMcpServers = item.removeMcpServers ?? [];
      if (addInstructions.length > 0) {
        console.log(`  ${item.relativeOutput} instructions += ${addInstructions.join(", ")}`);
      }
      if (removeInstructions.length > 0) {
        console.log(`  ${item.relativeOutput} instructions -= ${removeInstructions.join(", ")}`);
      }
      if (addMcpServers.length > 0) {
        console.log(`  ${item.relativeOutput} MCP += ${addMcpServers.join(", ")}`);
      }
      if (removeMcpServers.length > 0) {
        console.log(`  ${item.relativeOutput} MCP -= ${removeMcpServers.join(", ")}`);
      }
      printKeptMcpServers(item);
      for (const [property, value] of Object.entries(item.rootProperties ?? {})) {
        console.log(`  ${item.relativeOutput} ${property} := ${JSON.stringify(value)}`);
      }
      if (addInstructions.length === 0
        && removeInstructions.length === 0
        && addMcpServers.length === 0
        && removeMcpServers.length === 0
        && Object.keys(item.rootProperties ?? {}).length === 0) {
        console.log(`  ${item.relativeOutput} config unchanged`);
      }
    }
  }
  if (plan.hookMerges.length > 0) {
    console.log("planned hook merges:");
    for (const item of plan.hookMerges) {
      const verb = item.change === "add" ? "+=" : "-=";
      console.log(`  ${item.relativeOutput} PostToolUse ${verb} synapse-hook${item.action === "skip" ? " (unchanged)" : ""}`);
    }
  }
  if (plan.skippedConfigRoutes.length > 0) {
    console.log("skipped config routes:");
    for (const item of plan.skippedConfigRoutes) console.log(`  ${item}`);
  }
  if (plan.nonApplicable && plan.nonApplicable.length > 0) {
    console.log("non-applicable at this scope:");
    for (const item of plan.nonApplicable) console.log(`  ${item} (project-scope only)`);
  }
  if (plan.notApplicableCategories) {
    console.log(`not applicable: ${plan.notApplicableCategories}`);
  }
  console.log("blocked:");
  const rootBlocked = plan.rootClaims.blocked.length > 0 ? ["this install root is blocked; see install blocked below"] : [];
  if (plan.blocked.length + rootBlocked.length === 0) {
    console.log("  none");
  } else {
    for (const item of [...plan.blocked, ...rootBlocked]) console.log(`  ${item}`);
  }
}

const PLAN_COUNT_LABELS = [["write", "write"], ["permissionChanges", "permission changes"], ["unchanged", "unchanged"], ["remove", "remove"], ["alreadyGone", "already gone"], ["retain", "retain"], ["configMerges", "config merges"], ["blocked", "blocked"]];

function planCounts(plan) {
  const staleCount = (...actions) => plan.staleRemovalActions.filter((item) => actions.includes(item.action)).length;
  return {
    write: plan.writes.filter((item) => item.action === "write").length,
    permissionChanges: plan.writes.filter((item) => item.toMode !== undefined).length,
    unchanged: plan.writes.filter((item) => item.action === "skip").length,
    remove: staleCount("remove"),
    alreadyGone: staleCount("missing"),
    retain: staleCount("retain"),
    configMerges: plan.configMerges.filter((item) => item.action === "write" || item.action === "merge").length
      + plan.hookMerges.filter((item) => item.action !== "skip").length,
    blocked: plan.blocked.length + (plan.rootClaims.blocked.length > 0 ? 1 : 0),
  };
}

function sumPlanCounts(counts) {
  return Object.fromEntries(PLAN_COUNT_LABELS.map(([key]) => [key, counts.reduce((sum, item) => sum + item[key], 0)]));
}

function formatPlanCounts(counts) {
  return PLAN_COUNT_LABELS.map(([key, label]) => `${label} ${counts[key]}`).join(", ");
}

function printKeptMcpServers(merge) {
  const kept = merge.keptMcpServers ?? [];
  if (kept.length === 0) return;
  console.log(`  ${merge.relativeOutput} MCP kept for other owners: ${kept.map(({ id, owners }) => `${id} (claimed by ${owners.join(", ")})`).join(", ")}`);
}

// Every participant's pending manifest lands before the run's first write, removal or config merge,
// so a path one target releases and another newly claims stays claimed throughout. There is no
// multi-file transaction: a late failure is reported, never rolled back, and the pending manifests
// let the same install be rerun to finish.
async function applyInstallPlans(plans) {
  let current = null;
  try {
    for (const plan of plans) {
      current = plan;
      await writeManifestFile(plan, pendingManifest(plan));
    }
    for (const plan of plans) {
      current = plan;
      await applyInstallPlan(plan);
    }
    return true;
  } catch (error) {
    console.log(`install interrupted: ${current.target}: ${error.message}`);
    console.log("  nothing was rolled back; the pending manifests still claim every planned path, so rerun the same install to finish");
    return false;
  }
}

// The union of what the plan held and what it will hold: a path in both keeps its next entry, and a
// config entry keeps the IDs of both, so every planned write and removal stays claimed.
function pendingManifest(plan) {
  const managed = new Map(plan.previousFileEntries.map((entry) => [claimKey(entry.output), entry]));
  for (const entry of plan.manifest.managed) managed.set(claimKey(entry.output), entry);
  const retiredHookEntries = (plan.hookMerges ?? []).flatMap((hook) =>
    (hook.retiredLaunchers ?? []).map((launcher) => ({ path: hook.relativeOutput, launcher })));
  const hookEntries = unionHookEntries(
    unionHookEntries(plan.previousHookEntries ?? [], retiredHookEntries),
    plan.manifest.hook_entries ?? [],
  );
  return {
    ...plan.manifest,
    managed: [...managed.values()].sort((left, right) => left.output.localeCompare(right.output)),
    config_entries: unionConfigEntries(plan.previousConfigEntries, plan.manifest.config_entries),
    ...(hookEntries.length > 0 ? { hook_entries: hookEntries } : {}),
  };
}

function unionConfigEntries(previousEntries, nextEntries) {
  const union = new Map(previousEntries.map((entry) => [configEntryKey(entry.path, entry.format), entry]));
  for (const entry of nextEntries) {
    const key = configEntryKey(entry.path, entry.format);
    const earlier = union.get(key);
    if (!earlier) {
      union.set(key, entry);
      continue;
    }
    const assetCategories = { ...earlier.asset_categories, ...entry.asset_categories };
    union.set(key, {
      path: entry.path,
      format: entry.format,
      ids: uniqueStrings([...earlier.ids, ...entry.ids]).sort(),
      ...(Object.keys(assetCategories).length > 0 ? { asset_categories: assetCategories } : {}),
    });
  }
  return [...union.values()].sort(
    (left, right) => configEntryKey(left.path, left.format).localeCompare(configEntryKey(right.path, right.format)),
  );
}

async function applyInstallPlan(plan) {
  let written = 0;
  let skipped = 0;
  let removed = 0;
  let configMerges = 0;
  let permissionChanges = 0;

  await mkdir(plan.installRoot, { recursive: true });

  for (const item of plan.writes) {
    if (item.action === "skip") {
      skipped += 1;
      continue;
    }
    await assertInstallPath(plan.installRoot, item.output, `managed output ${item.relativeOutput}`);
    if (item.action === "permissions") {
      // chmod follows links, so only a regular file this plan saw is touched; the bytes stay as they are.
      const info = await lstat(item.output);
      if (!info.isFile()) throw new Error(`managed output ${item.relativeOutput} is not a regular file; its permissions are left as they are`);
      await chmod(item.output, item.toMode);
      permissionChanges += 1;
      continue;
    }
    await mkdir(path.dirname(item.output), { recursive: true });
    await assertInstallPath(plan.installRoot, item.output, `managed output ${item.relativeOutput}`);
    // A new file is created with the declared kind of mode so the operator's umask applies at creation.
    const creationMode = item.mode === undefined || process.platform === "win32" ? undefined : (item.mode & 0o111) !== 0 ? 0o777 : 0o666;
    await writeFile(item.output, item.content, creationMode === undefined ? undefined : { mode: creationMode });
    if (item.toMode !== undefined) {
      await chmod(item.output, item.toMode);
      permissionChanges += 1;
    } else if (item.fromMode === undefined && item.mode !== undefined && (item.mode & 0o111) !== 0 && process.platform !== "win32") {
      // Under umasks that leave read bits but strip execute bits (e.g. 0177 or 0037), apply the same
      // effective execute-bit rule on creation/restoration so Run 1 and Run 2 agree without extra drift.
      const created = (await lstat(item.output)).mode & 0o777;
      const reconciled = reconcileExecuteBits(created, item.mode);
      if (reconciled !== created) await chmod(item.output, reconciled);
    }
    written += 1;
  }

  for (const item of plan.staleRemovalActions) {
    if (item.action !== "remove") continue;
    await assertInstallPath(plan.installRoot, item.output, `stale managed output ${item.relativeOutput}`);
    await rm(item.output, { force: true });
    await removeEmptiedDirs(plan.assetRoots, item.output);
    removed += 1;
  }

  for (const item of plan.configMerges) {
    const result = await applyConfigMerge(item);
    configMerges += result.changed ? 1 : 0;
  }

  for (const item of plan.hookMerges) {
    if (item.action === "skip") continue;
    await assertInstallPath(plan.installRoot, item.output, `hook config ${item.relativeOutput}`);
    await mkdir(path.dirname(item.output), { recursive: true });
    await assertInstallPath(plan.installRoot, item.output, `hook config ${item.relativeOutput}`);
    await replaceFilePreservingMode(item.output, item.content);
    configMerges += 1;
  }

  await writeManifestFile(plan, plan.manifest);

  console.log("installed:");
  console.log(`  wrote: ${written}`);
  console.log(`  permission changes: ${permissionChanges}`);
  console.log(`  skipped unchanged: ${skipped}`);
  console.log(`  removed stale: ${removed}`);
  console.log(`  config merges: ${configMerges}`);
  // Codex runs a hook only after the user trusts it once via /hooks.
  if (plan.target === "codex" && plan.hookMerges.some((item) => item.change === "add" && item.action === "write")) {
    console.log(`NOTE: Codex runs the Synapse hook in ${plan.hookMerges[0].relativeOutput} only after you trust it: open codex and review it once with /hooks`);
  }
  // Antigravity runs the copy `agy plugin install` imported, so a change to the staged plugin reaches it
  // only through another import.
  if (plan.target === "antigravity-cli" && written + permissionChanges + removed + configMerges > 0) {
    const plugin = path.join(plan.installRoot, antigravityCliStagedPlugin);
    console.log(`NOTE: Antigravity runs its imported copy of this plugin, not these files; import them with: agy plugin install "${plugin}"`);
  }
}

// Replaced atomically, so a crash leaves the previous or the new manifest, never a torn one.
async function writeManifestFile(plan, manifest) {
  await assertInstallPath(plan.installRoot, plan.manifestPath, "manifest path");
  await mkdir(path.dirname(plan.manifestPath), { recursive: true });
  await assertInstallPath(plan.installRoot, plan.manifestPath, "manifest path");
  await replaceFilePreservingMode(plan.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

// A pruned file can leave directories empty. Only directories beneath the deepest asset root that holds
// the file are removed, so the root and everything above it stay. The file is already gone, so a
// directory that cannot be removed is reported and the install goes on; rmdir removes only empty
// directories, so a directory with entries is left as it is.
async function removeEmptiedDirs(assetRoots, file) {
  const assetRoot = assetRoots
    .filter((candidate) => candidate !== file && isPathInside(candidate, file))
    .sort((left, right) => right.length - left.length)[0];
  if (assetRoot === undefined) return;
  let dir = path.dirname(file);
  while (dir !== assetRoot && isPathInside(assetRoot, dir)) {
    try {
      await rmdir(dir);
    } catch (error) {
      if (error?.code === "ENOTEMPTY" || error?.code === "EEXIST") return;
      if (error?.code !== "ENOENT") {
        console.error(`warning: empty directory ${dir} was not removed (${error?.code ?? error?.message})`);
        return;
      }
    }
    dir = path.dirname(dir);
  }
}

async function assertInstallPath(safetyRoot, candidate, label) {
  const routeError = await installPathError(safetyRoot, candidate, label);
  if (routeError) throw new Error(routeError);
}

async function mcpConfigMerge(mcpConfig, installRoot, scope, context) {
  const includeServices = mcpConfig.includeServices !== false;
  const entries = !includeServices
    ? []
    : withMcpServerOverrides(await selectedMcpServiceEntries(context), mcpConfig, { ...context, scope, installRoot });
  const relativeOutput = outputRootFor(mcpConfig.relativeOutput, { ...context, scope });
  const absoluteOutput = path.isAbsolute(relativeOutput);
  const allowExternalUserRoots = scope === "user" && !context.relocateExternalRoutes;
  const safetyRoot = configRouteSafetyRoot(relativeOutput, mcpConfig.allowAbsoluteOutput === true, installRoot, allowExternalUserRoots);
  return {
    kind: "mcp",
    output: absoluteOutput ? path.normalize(relativeOutput) : path.join(installRoot, relativeOutput),
    relativeOutput,
    format: mcpConfig.format,
    includeServices,
    entries,
    assetCategories: mcpEntryAssetCategories(entries, await readAssetCategories()),
    rootProperties: context.categoryFilter ? {} : mcpConfigRootProperties(mcpConfig),
    allowAbsoluteOutput: mcpConfig.allowAbsoluteOutput === true,
    excludeServices: context.excludeServices ?? null,
    noMcps: Boolean(context.noMcps),
    safetyRoot,
  };
}

async function prepareMcpConfigMerge(merge, previousConfigEntries, pruneCategories, categories, heldConfigIds) {
  const currentIds = merge.entries.map(([id]) => id).sort();
  const previousIds = previousConfigIds(previousConfigEntries, merge.relativeOutput, merge.format, pruneCategories, categories);
  // A service excluded for a missing prerequisite, or any server under --no-mcps, is a pure no-op:
  // not added and never pruned, so existing config survives untouched.
  const removeIds = merge.noMcps ? [] : previousIds.filter((id) => !currentIds.includes(id) && !merge.excludeServices?.has(id));
  const { deleteIds, kept: keptMcpServers } = splitHeldConfigIds(heldConfigIds, merge.relativeOutput, merge.format, removeIds);
  if (merge.entries.length === 0 && deleteIds.length === 0 && Object.keys(merge.rootProperties ?? {}).length === 0) {
    return { ...merge, action: "skip", addMcpServers: [], removeMcpServers: [], keptMcpServers, removeIds, content: "" };
  }
  if (!merge.safetyRoot) {
    return { ...merge, action: "blocked", error: `unsafe MCP config path: ${merge.relativeOutput}` };
  }
  const routeError = await installPathError(merge.safetyRoot, merge.output, `MCP config ${merge.relativeOutput}`);
  if (routeError) return { ...merge, action: "blocked", error: routeError };
  const read = await readDestination(merge.output, `MCP config ${merge.relativeOutput}`);
  if (read.error) return { ...merge, action: "blocked", error: read.error };
  const existing = read.content;
  const addMcpServers = currentIds;
  const removeMcpServers = deleteIds;
  if (existing === null) {
    if (merge.entries.length === 0 && Object.keys(merge.rootProperties ?? {}).length === 0) {
      return { ...merge, action: "skip", addMcpServers: [], removeMcpServers, keptMcpServers, removeIds, content: "" };
    }
    const content = renderMcpConfig(merge.format, merge.entries, merge.rootProperties);
    return {
      ...merge,
      action: "write",
      addMcpServers,
      removeMcpServers,
      keptMcpServers,
      removeIds,
      content,
    };
  }

  const text = existing.toString("utf8");
  let content;
  try {
    content = mergeMcpConfigContent(
      text,
      merge.format,
      merge.entries,
      deleteIds,
      merge.rootProperties,
      { includeServices: merge.includeServices !== false },
    );
  } catch (error) {
    const priorFormats = uniqueStrings(previousConfigEntries
      .filter((entry) => entry.path === merge.relativeOutput && entry.format !== merge.format)
      .map((entry) => entry.format))
      .sort();
    if (priorFormats.length > 0) {
      return {
        ...merge,
        action: "blocked",
        error: `config format migration required for ${merge.relativeOutput}: ${priorFormats.join(", ")} -> ${merge.format}; existing file is incompatible with the current format (${error.message})`,
      };
    }
    return { ...merge, action: "blocked", error: `${merge.relativeOutput}: ${error.message}` };
  }
  if (content === text) return { ...merge, action: "skip", addMcpServers: [], removeMcpServers: [], keptMcpServers, removeIds, previousContent: text, content };
  return { ...merge, action: "merge", addMcpServers, removeMcpServers, keptMcpServers, removeIds, previousContent: text, content };
}

function configRouteSafetyRoot(configPath, allowAbsoluteOutput, installRoot, allowExternalUserRoots = false) {
  if (!path.isAbsolute(configPath)) return isSafeRelativePath(configPath) ? installRoot : null;
  if (!allowAbsoluteOutput || !allowExternalUserRoots) return null;
  const trustedRoots = uniqueStrings([
    os.homedir(),
    process.env.APPDATA,
  ].filter((value) => typeof value === "string" && value.length > 0).map((value) => path.resolve(value)));
  const normalized = path.resolve(configPath);
  return trustedRoots.find((trustedRoot) => isPathInside(trustedRoot, normalized)) ?? null;
}

// A destination the planner cannot read blocks with a named line, as an unparsable config does,
// instead of ending the plan with a bare filesystem error. Nothing is written either way.
async function readDestination(file, label) {
  try {
    return { content: await readFileIfExists(file) };
  } catch (error) {
    return { error: `${label} cannot be read (${error.code ?? error.message})` };
  }
}

async function installPathError(safetyRoot, candidate, label) {
  const normalizedRoot = path.resolve(safetyRoot);
  const normalizedCandidate = path.resolve(candidate);
  if (!isPathInside(normalizedRoot, normalizedCandidate)) {
    return `${label} escapes its install root: ${candidate}`;
  }

  const relativePath = path.relative(normalizedRoot, normalizedCandidate);
  const components = relativePath === "" ? [] : relativePath.split(path.sep);
  const paths = [normalizedRoot];
  let current = normalizedRoot;
  for (const component of components) {
    current = path.join(current, component);
    paths.push(current);
  }

  for (const [index, item] of paths.entries()) {
    let info;
    try {
      // The root is the operator's chosen boundary and is followed like the directories above it, so
      // a home directory reached through a symbolic link still installs; a link below it is refused.
      info = index === 0 ? await stat(item) : await lstat(item);
    } catch (error) {
      if (error?.code !== "ENOENT") return `${label} cannot be inspected safely: ${error.message}`;
      // A root link whose target is gone would otherwise pass as a root not created yet.
      if (index === 0 && (await lstatIfExists(item))?.isSymbolicLink()) return `${label} root is a dangling symbolic link: ${item}`;
      return null;
    }
    if (info.isSymbolicLink()) {
      return `${label} traverses symbolic link: ${item}`;
    }
    if (index < paths.length - 1 && !info.isDirectory()) {
      return `${label} has a non-directory ancestor: ${item}`;
    }
  }
  return null;
}

function mergeMcpConfigContent(
  text,
  format,
  entries,
  removeIds,
  rootProperties = {},
  options = {},
) {
  if (format === "codex-toml") return mergeCodexMcpToml(text, entries, removeIds, rootProperties, options);
  if (YAML_MCP_FORMATS.has(format)) return mergeYamlMcpConfig(text, format, entries, removeIds);
  return mergeJsonMcpConfig(text, format, entries, removeIds, rootProperties, options);
}

async function kiloConfigMerge(installRoot, scope, options = {}) {
  const relativeOutput = scope === "user" ? path.join(".config", "kilo", "kilo.jsonc") : "kilo.jsonc";
  const includeInstructions = options.includeInstructions !== false;
  const includeMcp = options.includeMcp === true;
  const includeRootProperties = options.includeRootProperties === true;
  const instructions = includeInstructions ? await kiloRuleInstructionPaths(scope) : [];
  const ruleRoot = kiloRuleInstructionRoot(scope);
  // The always-on rules the plain-Markdown rules replaced. Installs wrote each of them in the
  // current form, so an entry naming one in that form is this installer's.
  const replacedAlwaysOnRules = [
    "00-precedence-and-safety",
    "01-response-style",
    "02-agent-workflow",
    "03-project-defaults",
    "05-tooling",
    "06-test-policy",
  ];
  const retiredRuleNames = [
    "agent-surface",
    "00-core",
    ...replacedAlwaysOnRules,
    "04-cybersecurity",
    "10-python",
    "11-rust",
    "12-go",
    "13-typescript",
    "14-shell",
    "10-lang-python",
    "11-lang-rust",
    "12-lang-go",
    "13-lang-typescript",
    "14-lang-shell",
  ];
  // Earlier user-scope installs wrote `./rules/<rule>.md`, which Kilo resolves against the project
  // directory instead of ~/.config/kilo, so those entries never loaded the installed rules. No
  // install wrote a scoped rule in the home form, or a current rule in the `./rules/` form, so an
  // entry like that is the operator's.
  const legacyInstructions = scope === "user"
    ? [
      ...retiredRuleNames.map((name) => `./rules/${name}.md`),
      ...replacedAlwaysOnRules.map((name) => `${ruleRoot}/${name}.md`),
    ]
    : retiredRuleNames.map((name) => `${ruleRoot}/${name}.md`);
  const mcpEntries = includeMcp ? await selectedMcpServiceEntries(options) : [];
  return {
    kind: "kilo",
    output: path.join(installRoot, relativeOutput),
    relativeOutput,
    format: "local-command-map",
    instructions,
    legacyInstructions: includeInstructions ? legacyInstructions : [],
    rootProperties: includeRootProperties
      ? { share: "disabled" }
      : {},
    mcpEntries,
    excludeServices: options.excludeServices ?? null,
    noMcps: Boolean(options.noMcps),
    assetCategories: mcpEntryAssetCategories(mcpEntries, await readAssetCategories()),
    safetyRoot: installRoot,
  };
}

async function applyConfigMerge(merge) {
  if (merge.action === "skip") return { changed: false };
  if (merge.action === "blocked") throw new Error(merge.error);
  await assertInstallPath(merge.safetyRoot, merge.output, `config ${merge.relativeOutput}`);
  await mkdir(path.dirname(merge.output), { recursive: true });
  await assertInstallPath(merge.safetyRoot, merge.output, `config ${merge.relativeOutput}`);
  // A torn host config would block the rerun that finishes the install, so it is replaced whole, and
  // it keeps its mode: a private ~/.claude.json stays private.
  await replaceFilePreservingMode(merge.output, merge.content);
  return { changed: true };
}

async function prepareKiloConfigMerge(merge, previousConfigEntries, pruneCategories, categories, heldConfigIds) {
  const currentMcpIds = merge.mcpEntries.map(([id]) => id).sort();
  const previousMcpIds = previousConfigIds(previousConfigEntries, merge.relativeOutput, merge.format, pruneCategories, categories);
  // Never prune a service excluded for a missing prerequisite or under --no-mcps.
  const removeMcpIds = merge.noMcps ? [] : previousMcpIds.filter((id) => !currentMcpIds.includes(id) && !merge.excludeServices?.has(id));
  const { deleteIds, kept: keptMcpServers } = splitHeldConfigIds(heldConfigIds, merge.relativeOutput, merge.format, removeMcpIds);
  if (merge.instructions.length === 0
    && merge.legacyInstructions.length === 0
    && merge.mcpEntries.length === 0
    && deleteIds.length === 0
    && Object.keys(merge.rootProperties ?? {}).length === 0) {
    return {
      ...merge,
      action: "skip",
      addInstructions: [],
      removeInstructions: [],
      addMcpServers: [],
      removeMcpServers: [],
      keptMcpServers,
      removeIds: removeMcpIds,
    };
  }
  if (!isSafeRelativePath(merge.relativeOutput)) {
    return { ...merge, action: "blocked", error: `unsafe Kilo config path: ${merge.relativeOutput}` };
  }
  const routeError = await installPathError(merge.safetyRoot, merge.output, `Kilo config ${merge.relativeOutput}`);
  if (routeError) return { ...merge, action: "blocked", error: routeError };
  const read = await readDestination(merge.output, `Kilo config ${merge.relativeOutput}`);
  if (read.error) return { ...merge, action: "blocked", error: read.error };
  const existing = read.content;
  if (existing === null) {
    const content = {
      $schema: "https://app.kilo.ai/config.json",
      ...merge.rootProperties,
    };
    if (merge.instructions.length > 0) content.instructions = merge.instructions;
    if (merge.mcpEntries.length > 0) content.mcp = optionalServiceMcpServers(merge.mcpEntries, "local-command-map");
    return {
      ...merge,
      action: "write",
      addInstructions: merge.instructions,
      removeInstructions: [],
      addMcpServers: currentMcpIds,
      removeMcpServers: deleteIds,
      keptMcpServers,
      removeIds: removeMcpIds,
      content: `${JSON.stringify(content, null, 2)}\n`,
    };
  }

  const text = existing.toString("utf8");
  const parsed = parseJsoncResult(text);
  if (!parsed.ok) {
    return { ...merge, action: "blocked", error: `${merge.relativeOutput}: invalid JSONC: ${parsed.error.message}` };
  }
  if (parsed.value === null || typeof parsed.value !== "object" || Array.isArray(parsed.value)) {
    return { ...merge, action: "blocked", error: `${merge.relativeOutput}: config must be an object` };
  }
  try {
    for (const [property, value] of Object.entries(merge.rootProperties)) {
      if (Object.hasOwn(parsed.value, property)) assertJsonPropertyType(property, parsed.value[property], value);
    }
  } catch (error) {
    return { ...merge, action: "blocked", error: `${merge.relativeOutput}: ${error.message}` };
  }

  let content = text;
  let missing = [];
  let remove = [];
  if (merge.instructions.length > 0) {
    const instructions = Object.hasOwn(parsed.value, "instructions") ? parsed.value.instructions : [];
    if (!Array.isArray(instructions)) {
      return { ...merge, action: "blocked", error: `${merge.relativeOutput}: instructions must be an array` };
    }
    if (!instructions.every((item) => typeof item === "string")) {
      return { ...merge, action: "blocked", error: `${merge.relativeOutput}: instructions must contain only strings` };
    }
    missing = merge.instructions.filter((item) => !instructions.includes(item));
    remove = merge.legacyInstructions.filter((item) => instructions.includes(item));
    if (missing.length > 0 || remove.length > 0) {
      content = mergeKiloInstructionJsonc(content, missing, remove);
    }
  }

  const addMcpServers = merge.mcpEntries
    .map(([id]) => id)
    .filter((id) => parsed.value.mcp?.[id] === undefined);
  if (merge.mcpEntries.length > 0 || deleteIds.length > 0) {
    try {
      content = mergeJsonMcpConfig(content, merge.format, merge.mcpEntries, deleteIds);
    } catch (error) {
      return { ...merge, action: "blocked", error: `${merge.relativeOutput}: ${error.message}` };
    }
  }
  try {
    for (const [property, value] of Object.entries(merge.rootProperties)) {
      content = setJsoncRootProperty(content, property, value);
    }
  } catch (error) {
    return { ...merge, action: "blocked", error: `${merge.relativeOutput}: ${error.message}` };
  }

  if (content === text) {
    return { ...merge, action: "skip", addInstructions: [], removeInstructions: [], addMcpServers: [], removeMcpServers: [], keptMcpServers, removeIds: removeMcpIds };
  }

  return { ...merge, action: "merge", addInstructions: missing, removeInstructions: remove, addMcpServers, removeMcpServers: deleteIds, keptMcpServers, removeIds: removeMcpIds, content };
}
