# ops-swarm model catalog

Choose a model tier for the packet, then pick an accessible provider using the routing priority below. Launch syntax and context controls are in [runtime-launch.md](runtime-launch.md).

**Context policy:** keep every harness and model at ≤ 300K tokens of context (or the model's own cap if smaller), configured via the host's general setting ([runtime-launch.md](runtime-launch.md#context-controls)).

## Routing & budget priority

Priority order: **ByteLLM (Kilo) > Native subscriptions (Claude, GPT, Gemini, Grok) > Droid > Clinepass (Cline, very low budget)**.

| Runtime / Provider | Access / Families | Notes |
|---|---|---|
| Kilo | ByteLLM, SpaceXSI | Check live catalog with `kilo models`; preferred first route via ByteLLM |
| Native subscriptions | Claude (`claude`), GPT (`codex`), Gemini (`antigravity-cli`), Grok (`grok`) | Use native CLIs before metered aggregators |
| Droid | GPT, Claude, Gemini, Grok, open-weight | Watch cost multiplier; avoid Droid's Grok models (use Grok Build) |
| Cline | Clinepass | Very low budget — fallback only |

Unavailable locally: **Cursor** (no longer used locally) and **Ollama Cloud** (not available).

## Model shortlist — BenchLM (2026-12-01)

Scores come from the filtered BenchLM general (`benchlm.ai`) and offensive-security (`temp.md`) exports, rounded to one decimal where shown. Prices are USD per million text tokens (**in / out**, API list rates; `—` means unavailable or not free). Superscripts: `†` posterior-calibrated estimated BenchLM overall row; `‡` general scores are Grok 4.6 and Security column is Grok 4.7.

| Model | Overall | Coding | Agentic | Reasoning | Price (in/out) | Security |
|---|---:|---:|---:|---:|---:|---|
| Claude Fable 5.2 | 93.2 | 92.3 | 92.7 | 93.5 | 8 / 40 | CWE-v2 75% |
| GPT-6.2 Astra | 91.7 | 90.0 | 92.9 | 92.6 | 8 / 40 | CWE-v2 66.8%, EB 100%, IP 53.5% |
| Gemini 4 Neon | 91.2 | 86.1 | 92.1 | 93.8 | 3 / 15 | CWE-v2 70.7% |
| Gemini 4 Carbon | 88.6 | 91.8 | 88.7 | 89.0 | 2 / 10 | CWE-v2 67.3%, SEC 88.2%, EG 53.5% |
| GPT-6.2 Sol † | 82.7 | 83.5 | 86.7 | 81.6 | 2 / 10 | CWE-v2 66%, SEC 88.3%, IP 50.5% |
| Claude Opus 5.5 | 82.6 | 88.2 | 87.0 | 80.6 | 4 / 20 | CWE-v2 67.1%, EG 33.3% |
| GPT-6.1 Terra | 80.8 | 80.2 | 83.1 | 81.1 | 1 / 5 | CWE-v2 60%, EB 97.1% |
| Gemini 4 Hydrogen | 78.7 | 78.0 | 81.6 | 77.4 | 1.5 / 7.5 | CWE-v2 68.1% |
| Claude Sonnet 5.5 | 77.7 | 86.5 | 81.8 | 75.0 | 2 / 10 | CWE-v2 61.4% |
| DeepSeek V4.1 Flash 1017 | 70.0 | 76.6 | 68.4 | 67.7 | 0.3 / 1.2 | CWE-v2 57.6%, CG 88.1% |
| Kimi K3.1 Pro | 69.8 | 73.4 | 71.7 | 66.1 | 2 / 10 | EG 20.7%, EB 74.7% |
| Gemini 3.8 Flash | 68.0 | 65.5 | 66.0 | 69.3 | 0.75 / 3.75 | — |
| MiniMax M3.1 Flash † | 67.3 | 77.6 | 63.8 | 61.6 | 0.15 / 0.6 | CWE-v2 49.4%, CG 82.2% |
| Qwen3.8 Max | 65.4 | 67.6 | 64.8 | 64.0 | — | CWE-v2 45.4% |
| Grok 4.6 / 4.7 ‡ | 65.2 | 67.2 | 65.8 | 63.0 | 2 / 6 | 4.7: CWE-v2 54.7% (v1 68%) |
| Claude Haiku 5.5 | 63.7 | 68.3 | 68.3 | 62.7 | 0.1 / 0.5 | — |
| GLM-5.3 | 63.5 | 63.2 | 66.1 | 60.7 | — | CWE-v2 42%, CG 84.5%, EB 54.4% |
| GPT-6 Luna | 61.3 | 61.2 | 63.7 | 56.6 | 0.1 / 0.5 | EG 11.6% |

Note: `GPT-6 Astra` (`83.7` overall, `10 / 50`) retains published `FrontierCyber 38.1%`, `ExploitGym Hardened 29.7%`, and `Web Pentesting 32%`. Shorthand: `CWE-v2` = CWE-bench v2, `SEC` = SEC-Bench Pro, `CG` = CyberGym, `EG` = ExploitGym, `EB` = ExploitBench, `IP` = ExploitBench Internal Port.

## Role tiers

| Tier | Default selection |
|---|---|
| `frontier` | Claude Fable 5.2 (coding/agentic/vuln research), GPT-6.2 Astra (agentic/exploit dev), Gemini 4 Neon (reasoning/vuln research at lower API cost) |
| `workhorse` | Gemini 4 Carbon (coding/exploit dev), GPT-6.2 Sol, Claude Opus 5.5 / Sonnet 5.5, Gemini 4 Hydrogen, GPT-6.1 Terra; DeepSeek V4.1 Flash 1017, Kimi K3.1 Pro, MiniMax M3.1 Flash, or Grok 4.7 for lower cost or diversity |
| `fast` | Claude Haiku 5.5, GPT-6 Luna, MiniMax M3.1 Flash, Gemini 3.8 Flash |
| `independent` | Different model family from the packet under review, at `workhorse` tier or above |

## Access check

- Resolve the runtime binary and check login/model availability on the exact surface used (an IDE session does not prove headless CLI access).
- Apply the routing priority above, run one bounded probe when access is unproven, and record the resolved model ID (avoid unresolved `auto`) in the run evidence rather than this file.
- Verify read-only/write controls and context caps via [runtime-launch.md](runtime-launch.md) (`workflow-runtime` for full qualification).
