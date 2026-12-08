# External Services

This directory contains git submodules wired into local agents and IDEs around `agent-surface`. Run `git submodule update --init --recursive` before `build` or a category install: both fail on an uninitialized registered pack.

Source-packs with `status: required` and `served_by: ["grimoire"]` in the registry (currently `codex-redteam-mode`, `hack-skills`, and `rev-skills`) must be initialized for `npm run install:grimoire`. Optional Grimoire-served source-packs are indexed the same way when their submodules are present and skipped without error when absent. Other externals remain optional.

The authoritative optional-service inventory is `registry/optional-services.json`.

## Current Submodules

Every submodule backs an entry in `registry/optional-services.json` and follows its distribution and indexing rules. To update a pack, move its submodule to the new upstream commit and set the same commit as the entry's `commit`; `check` fails while a pack's checked-out submodule, or a required pack's staged gitlink, differs from its pin.

| Path | Upstream | Role |
| --- | --- | --- |
| `external/archify` | <https://github.com/tt-a1i/archify.git> | `archify`: skill-pack (opt-in) |
| `external/codex-redteam-mode` | <https://github.com/chAng-L19/codex-redteam-mode.git> | `codex-redteam-mode`: source-pack, indexed by Grimoire |
| `external/diagram-design` | <https://github.com/cathrynlavery/diagram-design.git> | `diagram-design`: source-pack (opt-in), Wardley/Sankey/Gantt diagrams complementing archify, indexed by Grimoire |
| `external/hack-skills` | <https://github.com/yaklang/hack-skills> | `hack-skills`: source-pack, indexed by Grimoire |
| `external/no-ai-slop` | <https://github.com/petergyang/no-ai-slop.git> | `no-ai-slop`: source-pack (opt-in), copy-editing that preserves voice/meaning, indexed by Grimoire |
| `external/open-code-review` | <https://github.com/alibaba/open-code-review.git> | `open-code-review`: source-pack (opt-in), only open-code-review-delegate distributed; delegate needs the `ocr` CLI |
| `external/rea` | <https://github.com/morluto/rea.git> | `rea`: opt-in MCP; build the pinned source using the [REA setup guide](../docs/runbooks/rea.md) |
| `external/rev-skills` | <https://github.com/Lyther/rev-skills.git> | `rev-skills`: source-pack, indexed by Grimoire |
| `external/sanyuan-skills` | <https://github.com/sanyuan0704/sanyuan-skills.git> | `sanyuan-skills`: source-pack (opt-in), indexed by Grimoire |

## Security Notes

- Do not commit private disclosure files, secrets, local MCP credentials, or generated agent config files from home-directory installs.
