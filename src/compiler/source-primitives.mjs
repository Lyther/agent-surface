import Ajv2020 from "ajv/dist/2020.js";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parse as parseYaml } from "yaml";
import { files } from "./fs-tree.mjs";
import { assetCategoryAllowed, assetCategoryFor, readAssetCategories, relative, root } from "./registry.mjs";
import { outputRootFor } from "./roots.mjs";
import { exists } from "./util.mjs";

let ignoreSourceCache;
let subagentSourceCache;
let subagentSchemaValidator;

const subagentTargets = ["auggie", "omp", "claude-code", "codex", "deepagents", "cline", "cursor", "droid", "kilo", "kimi-code", "qoder", "qwen-code", "kiro", "copilot", "trae", "antigravity-cli", "opencode", "grok-build"];
const subagentNamePattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

// Splits a Markdown source into its YAML frontmatter and body: a skill, a command, a subagent or an
// external pack's SKILL.md. A SKILL.md is named after its folder, any other file after itself.
export function parseSource(file, text) {
  const [head, frontmatter] = /^---\n([\s\S]*?)\n---\n\s*/.exec(text) ?? ["", null];
  const frontmatterErrors = [];
  let metadata = {};
  if (frontmatter === null) {
    frontmatterErrors.push("frontmatter missing or not closed");
  } else {
    try {
      metadata = parseYaml(frontmatter) ?? {};
    } catch (error) {
      frontmatterErrors.push(`frontmatter is not valid YAML: ${error.message.split("\n", 1)[0]}`);
    }
  }
  return {
    file,
    relativePath: relative(file),
    name: path.basename(path.basename(file) === "SKILL.md" ? path.dirname(file) : file, ".md"),
    text,
    body: text.slice(head.length),
    metadata,
    frontmatterErrors,
  };
}

// Rule sources: every rules/*.md file is plain Markdown that applies to every request, named by its
// file name. Parsing only — reference validation + rendering live in the check/render layers.
export async function readRules() {
  const ruleFiles = await files("rules", [".md"]);
  const rules = [];
  for (const file of ruleFiles) {
    const text = await readFile(file, "utf8");
    rules.push({ file: relative(file), name: path.basename(file, ".md"), text });
  }
  return rules;
}

export async function ignoreValidationErrors() {
  const ignore = await readIgnores();
  const errors = [];

  if (!ignore) {
    errors.push("ignores/default.ignore is missing");
  } else if (ignore.body.trim().length === 0) {
    errors.push("ignores/default.ignore is empty");
  }

  return errors;
}

export async function checkIgnores(targets) {
  const ignore = await readIgnores();
  const emitters = Object.entries(targets)
    .filter(([, adapter]) => adapter.ignoreFilename)
    .map(([name]) => name)
    .sort();
  const errors = await ignoreValidationErrors();

  console.log(`ignores: source ${ignore ? "ok" : "missing"}, emitters ${emitters.length} (${emitters.join(", ")})`);
  if (errors.length > 0) {
    console.log("errors:");
    for (const error of errors) console.log(`  ${error}`);
    process.exitCode = 1;
    return;
  }

  console.log("ignores check: ok");
}

export async function ignoreOutputs(adapter) {
  if (!adapter.ignoreFilename) return [];
  const ignore = await readIgnores();
  if (!ignore) return [];
  return [{
    source: ignore.source,
    relativeOutput: adapter.ignoreFilename,
    content: ignore.body,
  }];
}

export async function checkSubagents() {
  const subagents = await readSubagents();
  const errors = await validateSubagents(subagents);

  console.log("subagents:");
  console.log(`  files: ${subagents.length}`);
  console.log(`  metadata: ${errors.length > 0 ? "failed" : "ok"}`);

  if (errors.length > 0) {
    console.log("errors:");
    for (const error of errors) console.log(`  ${error}`);
    process.exitCode = 1;
    return;
  }

  console.log("subagents check: ok");
}

export async function subagentValidationErrors() {
  return validateSubagents(await readSubagents());
}

export async function subagentOutputs(adapter, context = {}) {
  if (!adapter.subagentOutputRoot) return [];
  const subagents = await readSubagents();
  const errors = await validateSubagents(subagents);
  if (errors.length > 0) {
    throw new Error(`subagent metadata invalid:\n${errors.join("\n")}`);
  }

  const outputs = [];
  const categories = await readAssetCategories();
  const outputRoot = outputRootFor(adapter.subagentOutputRoot, context);
  for (const subagent of subagents) {
    const assetCategory = assetCategoryFor(categories, "subagents", subagent.metadata.name);
    if (!assetCategoryAllowed(context, assetCategory)) continue;
    if ((subagent.metadata.exclude_targets ?? []).includes(adapter.subagentTarget)) continue;
    const extension = adapter.subagentOutputExtension ?? ".md";
    const outputName = adapter.subagentOutputName ? adapter.subagentOutputName(subagent) : `${subagent.metadata.name}${extension}`;
    outputs.push({
      source: subagent.relativePath,
      relativeOutput: path.join(outputRoot, outputName),
      content: adapter.renderSubagent(subagent),
      assetCategory,
    });
  }
  return outputs;
}

async function readIgnores() {
  if (ignoreSourceCache !== undefined) return ignoreSourceCache;
  const file = path.join(root, "ignores", "default.ignore");
  ignoreSourceCache = await exists(file) ? { source: relative(file), body: await readFile(file, "utf8") } : null;
  return ignoreSourceCache;
}

export async function readSubagents() {
  if (subagentSourceCache !== undefined) return subagentSourceCache;
  const sourceFiles = await files("subagents", [".md"]);
  subagentSourceCache = await Promise.all(sourceFiles.map(async (file) => parseSource(file, await readFile(file, "utf8"))));
  return subagentSourceCache;
}

async function validateSubagents(subagents) {
  const errors = [];
  const names = new Map();
  const validateSchema = await readSubagentSchemaValidator();
  for (const subagent of subagents) {
    const metadata = subagent.metadata;
    const prefix = subagent.relativePath;
    errors.push(...subagent.frontmatterErrors.map((error) => `${prefix}: ${error}`));

    if (!validateSchema(metadata)) {
      errors.push(...formatAjvErrors(prefix, validateSchema.errors));
    }
    if (metadata.name === undefined) errors.push(`${prefix}: missing required field name`);
    if (typeof metadata.name === "string" && !subagentNamePattern.test(metadata.name)) errors.push(`${prefix}: name must be lowercase kebab-case`);
    if (metadata.name !== undefined && metadata.name !== subagent.name) {
      errors.push(`${prefix}: filename stem must equal name (${subagent.name} != ${metadata.name})`);
    }
    if (metadata.description === undefined) errors.push(`${prefix}: missing required field description`);
    if (typeof metadata.description === "string" && metadata.description.trim() === "") {
      errors.push(`${prefix}: description must not be empty`);
    }
    if (metadata.exclude_targets !== undefined) {
      if (!Array.isArray(metadata.exclude_targets)) {
        errors.push(`${prefix}: exclude_targets must be an array`);
      } else {
        for (const target of metadata.exclude_targets) {
          if (!subagentTargets.includes(target)) errors.push(`${prefix}: unknown excluded target ${target}`);
        }
      }
    }
    if (!subagent.body || subagent.body.trim() === "") {
      errors.push(`${prefix}: body must not be empty`);
    }

    if (typeof metadata.name === "string") {
      if (names.has(metadata.name)) {
        errors.push(`${prefix}: duplicate subagent name ${metadata.name}; first seen at ${names.get(metadata.name)}`);
      } else {
        names.set(metadata.name, prefix);
      }
    }
  }
  return errors;
}

async function readSubagentSchemaValidator() {
  if (subagentSchemaValidator) return subagentSchemaValidator;
  const schema = JSON.parse(await readFile(path.join(root, "src", "schemas", "subagent.schema.json"), "utf8"));
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  subagentSchemaValidator = ajv.compile(schema);
  return subagentSchemaValidator;
}

function formatAjvErrors(prefix, errors) {
  return (errors ?? []).map((error) => `${prefix}: ${error.instancePath || "/"} ${error.message}`);
}
