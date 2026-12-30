// Post-process: normalize emitted external-skill content so it loads in strict hosts
// and enforces explicit invocation policies WITHOUT editing the pinned upstream submodule.
// Applied at emit time, so it re-runs on every build/install from current upstream — no fork,
// no cherry-pick. Separate from the emit itself (which decides *which* files go where); this
// only shapes their bytes.
import path from "node:path";

const BOM = "\uFEFF";

function injectManualFrontmatter(content, skillName, format) {
  const match = content.match(/^(---\r?\n)([\s\S]*?)(\r?\n---(?:\r?\n|$))/);
  if (!match) return content;
  const [, open, body, close] = match;
  const lineEnding = open.includes("\r\n") ? "\r\n" : "\n";
  const stripRe = format === "kimi"
    ? /^(?:disable-model-invocation|disableModelInvocation|type)\s*:/i
    : /^(?:disable-model-invocation|disableModelInvocation)\s*:/i;
  const lines = body
    .split(/\r?\n/)
    .filter((line) => !stripRe.test(line));
  if (format === "kimi") {
    lines.push("type: flow", "disableModelInvocation: true");
  } else {
    lines.push("disable-model-invocation: true");
    if (format === "crush" && !/^user-invocable:/m.test(body)) lines.push("user-invocable: true");
    if (format === "openhands" && !/^triggers:/m.test(body)) lines.push(`triggers: ["/${skillName}"]`);
  }
  return `${open}${lines.join(lineEnding)}${close}${content.slice(match[0].length)}`;
}

function injectCodexExplicitPolicy(content) {
  if (/^\s*allow_implicit_invocation\s*:/m.test(content)) {
    return content.replace(/^(\s*allow_implicit_invocation\s*:\s*).*/m, "$1false");
  }
  if (/^policy:\s*$/m.test(content)) {
    return content.replace(/^(policy:\s*\r?\n)/m, "$1  allow_implicit_invocation: false\n");
  }
  const trimmed = content.replace(/\s+$/, "");
  return `${trimmed}\n\npolicy:\n  allow_implicit_invocation: false\n`;
}

// Strip a leading UTF-8 BOM, synthesize missing SKILL.md frontmatter from the skill slug,
// and for `explicitOnly` packs inject host-appropriate manual invocation flags (`disable-model-invocation`
// / Kimi `type: flow`, plus `allow_implicit_invocation: false` in `agents/openai.yaml`).
export function normalizeExternalSkillFile(relativeFile, content, skillName, options = {}) {
  const { explicitOnly = false, manualFormat } = options;
  let out = content.startsWith(BOM) ? content.slice(BOM.length) : content;
  if (path.basename(relativeFile) === "SKILL.md") {
    if (!out.startsWith("---")) {
      const description = skillName.replace(/-/g, " ");
      out = `---\nname: ${skillName}\ndescription: ${description}\n---\n\n${out}`;
    }
    if (explicitOnly) {
      out = injectManualFrontmatter(out, skillName, manualFormat);
    }
    return out;
  }
  if (explicitOnly && relativeFile.replaceAll("\\", "/") === "agents/openai.yaml") {
    return injectCodexExplicitPolicy(out);
  }
  return out;
}
