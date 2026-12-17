# External Services

This directory holds 16 reviewed git submodules pinned by `src/registry/optional-services.json`. Run `git submodule update --init --recursive` before `build` or a category install; both fail on an uninitialized registered pack.

Source-packs marked `status: required` with `served_by: ["grimoire"]` (`hack-skills` and `rev-skills`) must be initialized before `npm run install:grimoire`. Optional Grimoire-served source-packs are indexed when initialized and skipped without error when absent.

## Pin validation

To update a submodule, advance it to the reviewed upstream commit and record the exact same SHA in `commit` inside `src/registry/optional-services.json`.

- `npm run check` (`checkExternalServicePins` in `src/compiler/check.mjs`) fails whenever a checked-out submodule or a required pack's committed gitlink disagrees with its registry pin.
- `AGENT_SURFACE_LIVE_FIRST_PARTY=1 node tests/suites/live-first-party.test.mjs` runs opt-in live acceptance for first-party MCP provisioning and Grimoire retrieval over the initialized pack corpus.

## Current submodules

| Path | Upstream | Kind & Category | Distribution / Prerequisites |
| --- | --- | --- | --- |
| `external/anthropics-skills` | <https://github.com/anthropics/skills> | `source-pack` (`development`) | Indexed by Grimoire; 4 skills via `include_skills` |
| `external/archify` | <https://github.com/tt-a1i/archify.git> | `skill-pack` (`--category external`) | Native skill copy; optional detect-only `node >= 20.12.0` and Chrome/Chromium for `finalize`/`browser-check` (warns without blocking) |
| `external/cloudflare-skills` | <https://github.com/cloudflare/skills> | `source-pack` (`development`) | Indexed by Grimoire |
| `external/diagram-design` | <https://github.com/cathrynlavery/diagram-design.git> | `source-pack` (`development`) | Indexed by Grimoire; Wardley, Sankey, and Gantt diagrams |
| `external/docker-skills` | <https://github.com/docker/skills> | `source-pack` (`development`) | Indexed by Grimoire |
| `external/getsentry-skills` | <https://github.com/getsentry/skills> | `source-pack` (`development`) | Indexed by Grimoire; 7 skills via `include_skills` |
| `external/hack-skills` | <https://github.com/yaklang/hack-skills> | `source-pack` (`cybersecurity`, required) | Indexed by Grimoire |
| `external/impeccable` | <https://github.com/pbakaus/impeccable> | `source-pack` (`development`) | Indexed by Grimoire from `plugin/skills` (`index_root`) |
| `external/no-ai-slop` | <https://github.com/petergyang/no-ai-slop.git> | `skill-pack` (`--category development`) | Native explicit-only skill copy |
| `external/open-code-review` | <https://github.com/alibaba/open-code-review.git> | `source-pack` (`development`) | Indexed by Grimoire via `include_skills: ["open-code-review-delegate"]`; optional detect-only `ocr` CLI (warns without blocking when absent) |
| `external/playwright-cli` | <https://github.com/microsoft/playwright-cli> | `source-pack` (`development`) | Indexed by Grimoire; optional detect-only `node >= 20.0.0` and `playwright-cli` CLI (warns without blocking when absent) |
| `external/rea` | <https://github.com/morluto/rea.git> | `mcp` (explicit `--category mcps --service rea`) | Build the pinned source per [docs/runbooks/rea.md](../docs/runbooks/rea.md) |
| `external/rev-skills` | <https://github.com/Lyther/rev-skills.git> | `source-pack` (`cybersecurity`, required) | Indexed by Grimoire from `.claude/skills` (`index_root`) |
| `external/sanyuan-skills` | <https://github.com/sanyuan0704/sanyuan-skills.git> | `skill-pack` (`--category external`) | Native explicit-only skill copy; `exclude_skills: ["code-review-expert"]` |
| `external/supabase-agent-skills` | <https://github.com/supabase/agent-skills> | `source-pack` (`development`) | Indexed by Grimoire |
| `external/vercel-agent-skills` | <https://github.com/vercel-labs/agent-skills> | `source-pack` (`development`) | Indexed by Grimoire; 4 MIT skills via `include_skills` |

## Security boundary

Never commit private disclosure files, secrets, local MCP credentials, or generated home-directory agent configs.
