# DSH

Target for DeepSeek Harness (DSH) Developer Preview at user (`~`) and project (`.`) scopes, limited to native Agent Skills while profile and MCP contracts remain unstable. See [docs/reference/targets.md](../../reference/targets.md) for category selection and shared external-pack rules.

## Outputs

- **Skills** (canonical and reviewed external skills only): `~/.dsh/skills/<name>/SKILL.md` (user), `.dsh/skills/<name>/SKILL.md` (project)
- Manual commands, Cordis profiles, subagents, and MCP are intentionally not generated.

## Runtime notes

- **Security (`DSH_REQUALIFY_AFTER_SECURITY_UPDATE`)**: [CVE-2026-82533](https://cveawg.mitre.org/api/cve/CVE-2026-82533) (critical) affects builds before `0.1.2-alpha.1`. Check the installed package version without launching the client and upgrade any affected build before use. Install and build plans print this notice without inspecting the installed binary.

## Qualification & references

- This adapter has not been requalified on fixed builds (`0.1.2-alpha.1` or newer).
- [DSH skills](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/skills.md) · [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [Workspace MCP discussion](https://github.com/deepseek-ai/deepseek-harness/discussions/941)
