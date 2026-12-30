// Per-target render functions: source (command/rule/subagent) + context -> native string.
// Pure text transforms (+ small format helpers); no fs, no producers.
import path from "node:path";
import { readRules } from "./source-primitives.mjs";

// One escaper for a double-quoted scalar in YAML or TOML: both use backslash escapes and neither
// wants embedded newlines in a single-line description.
export function quotedScalar(value) {
  return value.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replace(/\s+/g, " ").trim();
}

// A YAML folded block carries its scalar literally: it folds line breaks into spaces and performs
// no escape processing, so the value needs its whitespace collapsed and nothing escaped.
export function foldedBlockScalar(value) {
  return value.replace(/\s+/g, " ").trim();
}

export function tomlMultilineString(value) {
  if (!value.includes("'''")) return `'''${value}'''`;
  return JSON.stringify(value);
}

// No subagent renderer sets a model or permission mode or narrows the session's tools and permissions, so
// every role runs with what the session grants. Claude Code ranks a definition's `model`, `inherit`
// included, above CLAUDE_CODE_SUBAGENT_MODEL; every host but Kiro gives an agent that lists no tools the
// session's tools, and Codex agent files cannot set the sandbox or approval policy at all.
export function renderMarkdownSubagent(source) {
  return [
    "---",
    `name: ${source.metadata.name}`,
    `description: "${quotedScalar(source.metadata.description)}"`,
    "---",
    "",
    source.body.trim(),
    "",
  ].join("\n");
}

// OpenCode and its fork Kilo name an agent after its file; `mode: subagent` keeps it out of the primary list.
export function renderOpenCodeSubagent(source) {
  return [
    "---",
    `description: "${quotedScalar(source.metadata.description)}"`,
    "mode: subagent",
    "---",
    "",
    source.body.trim(),
    "",
  ].join("\n");
}

// Kiro's custom-agent reference does not say what an omitted `tools` grants, so each role lists the
// wildcard and an allow rule; a delegated agent's calls also meet the parent session's policy, and the
// stricter result wins. No file:// steering resource: Kiro CLI's V3 engine adds steering by inclusion
// before each model call for every agent, custom ones included, while a file:// resource adds every file
// it matches whatever its inclusion, manual workflows included.
export function renderKiroSubagent(source) {
  return [
    "---",
    `name: ${source.metadata.name}`,
    `description: "${quotedScalar(source.metadata.description)}"`,
    'tools: ["*"]',
    "permissions:",
    "  rules:",
    "    - capability: all",
    "      effect: allow",
    "resources:",
    '  - "skill://.kiro/skills/**/SKILL.md"',
    '  - "skill://~/.kiro/skills/**/SKILL.md"',
    "---",
    "",
    source.body.trim(),
    "",
  ].join("\n");
}

export function renderCursorSubagent(source) {
  return [
    "---",
    `name: ${source.metadata.name}`,
    `description: "${quotedScalar(source.metadata.description)}"`,
    "is_background: false",
    "---",
    "",
    source.body.trim(),
    "",
  ].join("\n");
}

export function renderCodexSubagent(source) {
  return [
    `name = "${quotedScalar(source.metadata.name)}"`,
    `description = "${quotedScalar(source.metadata.description)}"`,
    "",
    `developer_instructions = ${tomlMultilineString(source.body.trim())}`,
    "",
  ].join("\n");
}

export async function renderManualClaudeSkill(source) {
  return renderSkillMarkdown(source, {
    invocationPrefix: "/",
    generatedFor: "Claude Code",
    frontmatter: ["disable-model-invocation: true"],
    hostInstruction: "This manual workflow must be selected explicitly.",
  });
}

export async function renderManualKimiCodeSkill(source) {
  const description = quotedScalar(source.metadata.description ?? firstHeading(source.body) ?? `Run ${source.name.replaceAll("-", " ")}.`);
  return [
    "---",
    `name: ${source.name}`,
    `description: "${description}"`,
    "type: flow",
    "disableModelInvocation: true",
    "---",
    "",
    source.body,
  ].join("\n");
}

// Hosts sharing .agents/skills use different invocation syntax and vary in their enforcement.
export function renderManualPortableSkill(source, extraFields = []) {
  return renderSkillMarkdown(source, {
    invocationPrefix: null,
    generatedFor: "compatible Agent Skills hosts",
    frontmatter: ["disable-model-invocation: true", ...extraFields],
    hostInstruction: "This manual workflow must be selected explicitly.",
  });
}

// Only Crush's own skill directories need this opt-in for its command palette.
export function renderManualCrushSkill(source) {
  return renderManualPortableSkill(source, ["user-invocable: true"]);
}

// Agent Canvas matches explicit user triggers even for skills hidden from the model.
export function renderManualOpenHandsSkill(source) {
  return renderSkillMarkdown(source, {
    invocationPrefix: "/",
    generatedFor: "OpenHands Agent Canvas",
    frontmatter: ["disable-model-invocation: true", `triggers: ["/${source.name}"]`],
    hostInstruction: "This manual workflow must be selected explicitly.",
  });
}

// Manual-skill renderer for hosts with a dedicated skill root that use /<name> slash invocation.
export async function renderManualSlashSkill(source) {
  return renderSkillMarkdown(source, {
    invocationPrefix: "/",
    generatedFor: "compatible Agent Skills hosts",
    frontmatter: ["disable-model-invocation: true"],
    hostInstruction: "This manual workflow must be selected explicitly.",
  });
}

// `invocationPrefix: null` asks for guidance that names no syntax. That is the right choice whenever
// one rendered file is read by more than one host: `.agents/skills/<name>/SKILL.md` is shared, and
// hosts reading it do not agree on a prefix, so any concrete syntax printed there is wrong for
// someone. A renderer that owns its host's own root passes that host's prefix instead.
export function renderSkillMarkdown(source, options = {}) {
  const invocationPrefix = Object.hasOwn(options, "invocationPrefix") ? options.invocationPrefix : "$";
  const generatedFor = options.generatedFor ?? "agent-surface skill";
  const description = quotedScalar(source.metadata.description ?? firstHeading(source.body) ?? `Run ${source.name.replaceAll("-", " ")}.`);
  const hostInstruction = options.hostInstruction ?? (invocationPrefix === null
    ? "Select this skill explicitly when it is needed."
    : `Invoke \`${invocationPrefix}${source.name}\` when this skill is needed.`);
  const frontmatter = options.frontmatter ?? [];
  const invocationInstruction = invocationPrefix === null
    ? "Select this workflow explicitly through your runtime's skill interface."
    : `Use explicit invocation: \`${invocationPrefix}${source.name}\`.`;
  return [
    "---",
    `name: ${source.name}`,
    `description: "${description}"`,
    ...frontmatter,
    "---",
    "",
    `# ${source.name}`,
    "",
    invocationInstruction,
    `This skill is generated by agent-surface from \`${source.relativePath}\` for ${generatedFor}.`,
    hostInstruction,
    "",
    source.body,
  ].join("\n");
}

// Antigravity silently discards a rules/*.md file whose frontmatter declares no valid trigger, so
// every generated rule declares the always-on trigger.
export function renderAntigravityCliRuleDocument(rule) {
  return [
    "---",
    "trigger: always_on",
    "---",
    "",
    `# ${rule.name}`,
    "",
    `> Antigravity CLI plugin rule. Generated by agent-surface from \`${rule.file}\`.`,
    "",
    rule.text.trim(),
    "",
  ].join("\n");
}

export async function renderInstructionDocument(title, subtitle) {
  const rules = await readRules();
  // Place core.md (safety, truthfulness, and secret protection) first so primacy bias favors P0 constraints.
  const ordered = [
    ...rules.filter((rule) => rule.name === "core"),
    ...rules.filter((rule) => rule.name !== "core"),
  ];
  return [
    `# ${title}`,
    "",
    `> ${subtitle}. Generated by agent-surface from \`rules/*.md\`.`,
    "",
    ...ordered.flatMap((rule) => [
      `## ${path.basename(rule.file)}`,
      "",
      rule.text.trim(),
      "",
    ]),
  ].join("\n");
}

export function renderKiloRuleDocument(rule) {
  return [
    `# ${rule.name}`,
    "",
    `> Kilo custom rule. Generated by agent-surface from \`${rule.file}\`.`,
    "",
    rule.text.trim(),
    "",
  ].join("\n");
}

export function renderKiroRuleDocument(rule) {
  return [
    "---",
    "inclusion: always",
    "---",
    "",
    rule.text.trim(),
    "",
  ].join("\n");
}

// Cursor and Trae read each rule file's own frontmatter, where `alwaysApply: true` attaches the rule
// to every request.
export function renderAlwaysApplyRuleDocument(rule) {
  const title = firstHeading(rule.text);
  return [
    "---",
    ...(title ? [`description: "${quotedScalar(title)}"`] : []),
    "alwaysApply: true",
    "---",
    "",
    rule.text.trim(),
    "",
  ].join("\n");
}

// This host attaches an instruction file to a request when one of its `applyTo` globs matches a file
// in that request's context, and reads `**` as "attach to every request", which the rules document
// declares.
export async function renderVsCodeInstructionDocument(title) {
  return [
    "---",
    `description: "${quotedScalar(title)}"`,
    'applyTo: "**"',
    "---",
    "",
    await renderInstructionDocument(title, "VS Code profile instruction file"),
  ].join("\n");
}

export function firstHeading(text) {
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^#\s+(.+?)\s*$/);
    if (match) return match[1];
  }
  return null;
}
