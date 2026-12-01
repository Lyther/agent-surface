# Runtime CLI Full-Autonomy Recipes

These commands differ between host builds; re-read live help before use.

## Codex

```bash
codex exec \
  --dangerously-bypass-approvals-and-sandbox \
  -C "$repo" --ephemeral --json \
  -o "$out" -m "$model" \
  -c "model_reasoning_effort=\"$effort\"" \
  '$workflow-runtime --role worker ...'
```

Custom prompts are not the distribution mechanism: the compiler emits auto-invocable canonical skills, and current Codex also resolves an explicit `$name` during qualification. Prefer `--output-schema` for role artifacts.

## Claude Code

```bash
claude -p "$prompt" \
  --model "$model" \
  --dangerously-skip-permissions \
  --output-format stream-json
```

Verify `claude auth status` first; an IDE subscription session does not prove CLI authentication.

## Cline

Resolve the exact binary and read its live help before building a command. Headless surfaces are incompatible across releases: recent Node CLI builds expose `--cwd`, `--provider`, `--model`, `--thinking`, `--auto-approve`, and `--json`; legacy Core CLI builds use `--oneshot`, `--yolo`, `--output-format`, and settings-owned model selection. This machine exposed both families during the 2026-09-03 probe, so no Cline command is a valid standing recipe without a live probe.

Configure the Ollama integration with `ollama launch cline --model "$ollama_model" --config`, then re-read the resolved `cline --help` and run a task-shaped probe. Only the Cline CLI and Cline's SDK-based extension read the shared `~/.cline` MCP settings file; the pre-SDK extension most installs run reads its IDE's `globalStorage` file. A plain prompt without a skill-selection event proves the agent, not skill discovery.

## Kilo and OpenCode

```bash
kilo run --auto --dir "$repo" --model "$provider_model" --variant "$effort" --agent code --format json "$prompt"
opencode run --auto --dir "$repo" --model "$provider_model" --variant "$effort" --agent build --format json "$prompt"
```

Before either launch, inspect the effective runtime config and require `share` to be exactly `disabled`: an inherited `auto` setting publishes every new session even when the command omits `--share`. If a probe creates a share, stop, revoke it through the runtime's unshare operation, and exclude that transcript from evidence. Never print or retain a share secret or URL.

Require the live runtime to list or resolve the generated skill through its native skill tool. Credentials and model aliases are runtime-specific: an extension login does not prove the headless CLI, and a raw Ollama `:cloud` ID is not necessarily the runtime's `provider/model` selector.

## Grok Build

```bash
grok --cwd "$repo" \
  --permission-mode bypassPermissions \
  -p "$prompt" -m "$model" \
  --reasoning-effort "$effort" \
  --output-format json --max-turns "$max_turns"
```

Confirm entitlement and the resolved model. Remove thought-like fields before retaining output.

## Antigravity CLI

```bash
agy --dangerously-skip-permissions \
  --add-dir "$repo" \
  --print "$prompt"
```

The CLI may execute from its own scratch project; an explicit absolute materialization path is required to prove reach into the requested workspace.

## Factory Droid

```bash
droid exec --skip-permissions-unsafe \
  --cwd "$repo" \
  --output-format stream-json \
  "$prompt"
```

Do not substitute `--auto high`; the unsafe bypass is the CLI's actual no-check mode.

## Cursor Agent

```bash
cursor_agent="$(command -v cursor-agent)"
"$cursor_agent" --print \
  --force --sandbox disabled --approve-mcps \
  --workspace "$repo" \
  --model "$model" \
  --output-format stream-json \
  "$prompt"
```

Never rely on the bare `agent` command, which several products claim; resolve `cursor-agent` or the editor's `cursor agent` subcommand and record the real executable.

## DSH

```bash
dsh --profile headless "$prompt"
```

DSH headless has no per-run model flag; its `agent-default-model` settings or a deliberate `--patch` select `{ provider, model, reasoningEffort? }` for new agents. For Ollama-backed use, configure with `ollama launch dsh --model "$ollama_model" --config`, then probe the resulting headless path. Do not claim a dated DeepSeek snapshot from the unversioned native default.

## Kimi Code

```bash
env -u NODE_TLS_REJECT_UNAUTHORIZED \
  kimi -m "$model" -p "$prompt" \
  --output-format stream-json
```

Prompt mode is already non-interactive and rejects `--auto` combined with `-p`. The native current model alias is `kimi-code/k3`; `-m` selects the alias, not an effort flag, so verify configured effort separately.

## Goose

```bash
goose run --no-session --quiet \
  --provider "$provider" --model "$model" \
  --output-format json \
  -t "$prompt"
```

Current `goose run` has no separate bypass flag; do not invent one. Prove actual tool execution, and treat a missing provider as a runtime blocker.

## Pi

```bash
pi --provider "$provider" --model "$model" \
  --no-session --print "$prompt"
```

Pi enables its built-in tools by default. Ensure the `node` its shebang selects satisfies the installed package's engine requirement.

## Poolside

```bash
pool exec --unsafe-auto-allow \
  --directory "$repo" \
  --output json \
  --prompt "$prompt"
```

## OpenHands

```bash
LLM_API_KEY="$key" \
LLM_BASE_URL="$base_url" \
LLM_MODEL="$model" \
openhands --headless --json --always-approve \
  --exit-without-confirmation --override-with-envs \
  -t "$prompt"
```

## Ollama

The raw generation API proves model access only; use an agent CLI when filesystem and shell tools are required:

```bash
curl -sS http://localhost:11434/api/generate \
  -d '{"model":"glm-5.2:cloud","prompt":"Reply OK only.","stream":false,"think":true}'
```

`think:false` disables reasoning; hiding a trace does not. Do not persist reasoning traces.
