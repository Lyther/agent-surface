"""Host images and the rendered arms an attempt starts from.

One image per host holds the pinned base and the host CLI at its pinned version, nothing else. An arm is a
tarball rendered by the production installer (`evals/arms.py`); each attempt uploads and extracts it into the
container's HOME before the agent starts, so HOME is pristine and the arm is data, not an image.

Usage:
  python -m evals.images build --out OUT [--hosts opencode,droid] [--proxy URL]
  python -m evals.images arms --src SRC --out OUT [--hosts ...] [--profiles dev,full,...] [--desc-texts desc.json]
  python -m evals.images scenarios --host-images hosts.json --scenario DIR [--scenario DIR ...] --hosts droid [--proxy URL]
  python -m evals.images bench --host-images hosts.json [--host droid|codex] --task DIR [--task DIR ...] [--proxy URL]
  python -m evals.images offline [--proxy URL]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import tomllib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from evals.arms import BUILD_DIR, HOST_CLI, PROFILES, STAMP, check_arms, check_desc_arms, check_rules_arms, load_desc_texts, prepare_all

EVALS_DIR = Path(__file__).resolve().parent
# The base every host image and every scenario with its own environment starts from (pinned by digest).
HOST_BASE = "node:22-bookworm@sha256:e13726ca604184d7a91fcacab1fc09eefd642dc28e79ac34e85540dd93b78cfb"
BUILD_CPUS = "2"
BUILD_MEMORY = "3g"
BUILD_CONCURRENCY = 2
TAG_PREFIX = "sq-host"
APT_DEPS = "inotify-tools procps"
# Minimal benchmark task images (e.g. dna-assembly, torch-tensor-parallelism) may omit system CA bundles required by static musl CLIs.
BENCH_APT_DEPS = f"ca-certificates {APT_DEPS}"
DROID_URL = "https://downloads.factory.ai/factory-cli/releases/{v}/linux/x64"
# Hosts installed with npm, and the command each provides.
NPM_CLIS = {"opencode": "opencode", "claude-code": "claude", "codex": "codex"}
# Codex's npm package holds a Node launcher (`bin/codex.js`) and the native binary with its resources. The launcher sets these two
# variables and execs the binary, so a benchmark image gets the package and a shell wrapper that does the same, without needing Node.
CODEX_PACKAGE = "/usr/local/lib/node_modules/@openai/codex"
CODEX_BINARY = f"{CODEX_PACKAGE}/node_modules/@openai/codex-linux-x64/vendor/x86_64-unknown-linux-musl/bin/codex"
CODEX_WRAPPER = f'#!/bin/sh\nexport CODEX_MANAGED_PACKAGE_ROOT={CODEX_PACKAGE} CODEX_MANAGED_BY_NPM=1\nexec {CODEX_BINARY} "$@"\n'
# Hosts whose CLI can be layered on a benchmark task's own image.
BENCH_HOSTS = ("droid", "codex")
# The image whose iptables sets an attempt container's egress rules from a second container sharing its network namespace (`evals/agents.py`).
OFFLINE_TAG = f"{TAG_PREFIX}/offline:1"


def docker(*args: str, check: bool = True) -> str:
    done = subprocess.run(["docker", *args], capture_output=True, text=True)
    if check and done.returncode != 0:
        raise RuntimeError(f"docker {args[0]} failed ({done.returncode}): {done.stderr.strip()[-800:]}")
    return done.stdout.strip()


def image_id(tag: str) -> str:
    return docker("image", "inspect", "--format", "{{.Id}}", tag)


def proxy_env(proxy: str | None) -> dict[str, str]:
    """Proxy variables for a build; the lab network may reach the internet only through a relay."""
    if not proxy:
        return {}
    no_proxy = os.environ.get("LAB_NO_PROXY", "localhost,127.0.0.1")  # hosts that must not use the relay
    return {"HTTP_PROXY": proxy, "HTTPS_PROXY": proxy, "http_proxy": proxy, "https_proxy": proxy,
            "NO_PROXY": no_proxy, "no_proxy": no_proxy}


def host_tag(host: str) -> str:
    return f"{TAG_PREFIX}/{host}:{HOST_CLI[host][1]}"


def build_script(host: str) -> str:
    """Shell run once in the build container: the detector's tools and the host CLI at its pinned version."""
    package, version = HOST_CLI[host]
    if host in NPM_CLIS:
        cli = [f"npm i -g {package}@{version} >/dev/null 2>&1", f"{NPM_CLIS[host]} --version"]
    else:
        url = DROID_URL.format(v=version)
        cli = [
            f"curl -fsSL -o /usr/local/bin/droid {url}/droid && curl -fsSL -o /tmp/droid.sha256 {url}/droid.sha256",
            '[ "$(sha256sum /usr/local/bin/droid | cut -d" " -f1)" = "$(cut -d" " -f1 /tmp/droid.sha256)" ] && chmod +x /usr/local/bin/droid',
            "droid --version",
        ]
    return "\n".join([
        "set -e",
        # Build-only proxy settings (not secrets); they are sourced, not baked into the image environment.
        "[ -f /mnt/sq-build/proxy.sh ] && . /mnt/sq-build/proxy.sh",
        f"apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends {APT_DEPS} >/dev/null",
        *cli,
        f"mkdir -p {BUILD_DIR} && cp /mnt/sq-build/stamp.py {STAMP}",
        "rm -rf /var/lib/apt/lists/* /root/.npm /root/.cache /tmp/droid.sha256",
    ])


def build_host_image(host: str, out: Path, proxy: str | None = None) -> dict:
    script = build_script(host)
    tag = host_tag(host)
    name = f"sq-build-{host}"
    log_dir = out / "build-logs"
    log_dir.mkdir(parents=True, exist_ok=True)
    docker("rm", "-f", name, check=False)
    with tempfile.TemporaryDirectory(prefix="sq-build-") as tmp:
        shutil.copy(EVALS_DIR / "stamp.py", Path(tmp) / "stamp.py")
        (Path(tmp) / "build.sh").write_text(script)
        (Path(tmp) / "proxy.sh").write_text("".join(f"export {k}={v}\n" for k, v in proxy_env(proxy).items()))
        done = subprocess.run(
            ["docker", "run", "--name", name, "--cpus", BUILD_CPUS, "--memory", BUILD_MEMORY, "-v", f"{tmp}:/mnt/sq-build:ro",
             HOST_BASE, "bash", "/mnt/sq-build/build.sh"],
            capture_output=True, text=True,
        )
    (log_dir / f"{host}.log").write_text(done.stdout + done.stderr)
    if done.returncode != 0:
        docker("rm", "-f", name, check=False)
        raise RuntimeError(f"{host} build failed ({done.returncode}); see {log_dir / f'{host}.log'}")
    labels = {"sq.host": host, "sq.cli": HOST_CLI[host][1], "sq.base": HOST_BASE, "sq.script_sha256": hashlib.sha256(script.encode()).hexdigest()}
    docker("commit", *[arg for k, v in labels.items() for arg in ("--change", f"LABEL {k}={v}")], name, tag)
    docker("rm", "-f", name)
    return {"host": host, "tag": tag, "image_id": image_id(tag), "base": HOST_BASE, "cli_version": HOST_CLI[host][1], "script_sha256": labels["sq.script_sha256"][:16]}


def scenario_tag(template: Path, host: str) -> str:
    """Tag of a scenario's own environment layered on a host image, e.g. `sq-scn/qa-f10-launcher-exec-bit:droid`."""
    return f"sq-scn/{template.name}:{host}"


DOCKER_IMAGE_LINE = re.compile(r"^docker_image[ \t]*=.*$", flags=re.M)
TABLE_HEADER = re.compile(r"^[ \t]*\[", flags=re.M)


def with_agent_timeout(config: str, timeout: float, path: Path) -> str:
    """`config` with `[agent].timeout_sec` set to `timeout`, independent of comments, indentation, or numeric format."""
    value = float(timeout)
    if not math.isfinite(value) or value <= 0:
        raise ValueError(f"{path} invalid timeout_sec value: {timeout}")
    try:
        before = tomllib.loads(config)
    except tomllib.TOMLDecodeError as err:
        raise ValueError(f"{path} contains invalid TOML: {err}") from err
    if not isinstance(before.get("agent"), dict) or "timeout_sec" not in before["agent"]:
        raise ValueError(f"{path} declares no [agent] timeout_sec to set")
    header = re.search(r"^[ \t]*\[agent\][ \t]*(?:#[^\r\n]*)?\r?\n", config, flags=re.M)
    if header is None:
        raise ValueError(f"{path} declares no [agent] timeout_sec to set")
    after = TABLE_HEADER.search(config, header.end())
    end = after.start() if after else len(config)
    table, changed = re.subn(
        r"^([ \t]*timeout_sec[ \t]*=[ \t]*)([^#\r\n]*?)([ \t]*(?:#[^\r\n]*)?\r?)$",
        rf"\g<1>{value}\g<3>",
        config[header.end():end],
        count=1,
        flags=re.M,
    )
    if not changed:
        raise ValueError(f"{path} declares no [agent] timeout_sec to set")
    updated = config[:header.end()] + table + config[end:]
    try:
        parsed = tomllib.loads(updated)
    except tomllib.TOMLDecodeError as err:
        raise ValueError(f"{path} rewritten timeout_sec produced invalid TOML: {err}") from err
    if parsed.get("agent", {}).get("timeout_sec") != value:
        raise ValueError(f"{path} [agent].timeout_sec did not parse back as {value}")
    return updated


def named_image(config: str) -> str | None:
    """The image a task.toml's `[environment]` names, if any. Another table's `docker_image`, such as `[verifier.environment]`'s, is not it."""
    return tomllib.loads(config).get("environment", {}).get("docker_image")


def with_environment_image(config: str, image: str) -> str:
    """`config` with `image` as its `[environment]` table's docker_image and every other table as it was."""
    header = re.search(r"^\[environment\][ \t]*(?:#[^\r\n]*)?\r?\n", config, flags=re.M)
    if header is None:
        raise ValueError("task.toml has no [environment] table to name its image in")
    after = TABLE_HEADER.search(config, header.end())
    end = after.start() if after else len(config)
    table, line = config[header.end():end], f'docker_image = "{image}"'
    named = DOCKER_IMAGE_LINE.search(table)
    table = table[:named.start()] + line + table[named.end():] if named else f"{line}\n{table}"
    return config[:header.end()] + table + config[end:]


def is_bench_task(template: Path) -> bool:
    """True when `template` brings a benchmark environment (published image or non-shared-base Dockerfile) that only `images bench` can layer."""
    if named_image((template / "task.toml").read_text()):
        return True
    dockerfile = template / "environment" / "Dockerfile"
    if not dockerfile.exists():
        return False
    first, _, _ = dockerfile.read_text().partition("\n")
    return first.strip() != f"FROM {HOST_BASE}"


def task_image(template: Path, host: str) -> str | None:
    """The scenario image a task runs on when it brings its own environment, else None for the host image.

    A task brings one with an `environment/Dockerfile` or a `docker_image` it names, the two cases `write_task` refuses without their image.
    A benchmark environment (published `docker_image`, or a Dockerfile not starting from `HOST_BASE`) can only be layered for `BENCH_HOSTS`.
    """
    bench = is_bench_task(template)
    if bench and host not in BENCH_HOSTS:
        raise ValueError(
            f"{template} is a benchmark task whose environment can only be layered for {', '.join(BENCH_HOSTS)} (got {host})"
        )
    own = bench or (template / "environment" / "Dockerfile").exists()
    return scenario_tag(template, host) if own else None


def classic_build(context: Path, tag: str, proxy: str | None, labels: dict[str, str]) -> float:
    """Build `context` as `tag` and return the seconds it took.

    The classic builder is used because only it applies `--memory` and `--cpu-quota` to the build's RUN containers (BuildKit ignores both).
    Proxy variables go in as build arguments, never into the image's environment.
    """
    build_args = [arg for k, v in proxy_env(proxy).items() for arg in ("--build-arg", f"{k}={v}")]
    label_args = [arg for k, v in labels.items() for arg in ("--label", f"{k}={v}")]
    started = time.monotonic()
    done = subprocess.run(
        ["docker", "build", "--memory", BUILD_MEMORY, "--cpu-period", "100000", "--cpu-quota", str(int(BUILD_CPUS) * 100000),
         *label_args, *build_args, "-t", tag, str(context)],
        capture_output=True, text=True, env={**os.environ, "DOCKER_BUILDKIT": "0"},
    )
    if done.returncode != 0:
        raise RuntimeError(f"{tag} build failed ({done.returncode}): {(done.stdout + done.stderr)[-1500:]}")
    return round(time.monotonic() - started, 1)


def build_scenario_image(template: Path, host: dict, proxy: str | None) -> dict:
    """Layer a scenario's `environment/Dockerfile` on the host image and tag it once, so an attempt starts from a ready image.

    The Dockerfile must start from the shared base; its `FROM` is replaced by the host image.
    """
    dockerfile = template / "environment" / "Dockerfile"
    first, _, rest = dockerfile.read_text().partition("\n")
    if first.strip() != f"FROM {HOST_BASE}":
        raise ValueError(f"{dockerfile} must start from the shared base to be layered on a host image")
    tag = scenario_tag(template, host["host"])
    with tempfile.TemporaryDirectory() as tmp:
        context = Path(tmp) / "ctx"
        shutil.copytree(template / "environment", context)
        (context / "Dockerfile").write_text(f"FROM {host['tag']}\n{rest}")
        seconds = classic_build(context, tag, proxy, {"sq.host_image": host["image_id"]})
    return {"scenario": template.name, "host": host["host"], "tag": tag, "image_id": image_id(tag), "host_image_id": host["image_id"], "build_seconds": seconds}


def bench_base(template: Path, proxy: str | None) -> str:
    """The image a benchmark task runs on as published: the `docker_image` its task.toml names (pulled when missing), else its own
    `environment/Dockerfile` built as it is."""
    if ref := named_image((template / "task.toml").read_text()):
        if not docker("image", "inspect", "--format", "{{.Id}}", ref, check=False):
            docker("pull", "-q", ref)
        return ref
    tag = f"sq-bench/{template.name}:base"
    classic_build(template / "environment", tag, proxy, {})
    return tag


ROOT_USERS = {"", "0", "root", "0:0", "root:root", "0:root", "root:0"}


def image_user(ref: str) -> str:
    """The USER configured on `ref` (empty string when unset / default root)."""
    return docker("image", "inspect", "--format", "{{.Config.User}}", ref).strip()


def bench_layer(base: str, host: dict, user: str = "") -> str:
    """The layer that puts the host CLI and the skill-open watcher's tools on a benchmark task's own image.

    Droid is one binary. Codex is its npm package copied from the host image, started by `CODEX_WRAPPER` instead of the package's Node launcher.
    Nothing else of the task's image changes: its user, workdir and entrypoint stay, apt lists are removed again when the image had none,
    and python3 is not added. Without the task's own python3 the watcher (`stamp.py`) stops at its first event, so loads are read from
    the host's own record alone. When the base image sets a non-root USER, switch to root for apt/chmod and restore that USER afterward.
    """
    name = host["host"]
    if name not in BENCH_HOSTS:
        raise ValueError(f"{name} cannot be layered on a benchmark image; one of {', '.join(BENCH_HOSTS)}")
    user = user.strip()
    switch_root = ["USER root"] if user not in ROOT_USERS else []
    restore_user = [f"USER {user}"] if user not in ROOT_USERS else []
    package = [f"COPY --from={host['tag']} {CODEX_PACKAGE} {CODEX_PACKAGE}"] if name == "codex" else []
    return "\n".join([
        f"FROM {base}",
        *switch_root,
        *package,
        f"COPY {name} /usr/local/bin/{name}",
        f"COPY stamp.py {STAMP}",
        f"RUN set -e; chmod 755 /usr/local/bin/{name}; had=$(ls /var/lib/apt/lists 2>/dev/null | grep -v -x -e lock -e partial | head -1); "
        f"apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends {BENCH_APT_DEPS} >/dev/null; "
        f'[ -n "$had" ] || rm -rf /var/lib/apt/lists/*; for c in bash inotifywait pgrep {name}; do command -v $c >/dev/null; done; {name} --version',
        *restore_user,
        "",
    ])


def host_cli_file(host: dict, dest: Path) -> Path:
    """The file a benchmark image gets as /usr/local/bin/<host>: droid copied out of its host image (the binary whose checksum the host build
    verified), or Codex's wrapper."""
    if host["host"] == "codex":
        dest.write_text(CODEX_WRAPPER)
        return dest
    name = f"sq-bench-cli-{os.getpid()}"
    docker("create", "--name", name, host["tag"])
    try:
        docker("cp", f"{name}:/usr/local/bin/droid", str(dest))
    finally:
        docker("rm", "-f", name, check=False)
    return dest


def build_bench_image(template: Path, host: dict, proxy: str | None, cli: Path) -> dict:
    """Layer the host CLI on a benchmark task's own image and tag it as the task's scenario image (`scenario_tag`), the image `write_task` names."""
    base = bench_base(template, proxy)
    tag = scenario_tag(template, host["host"])
    with tempfile.TemporaryDirectory() as tmp:
        context = Path(tmp)
        shutil.copy2(cli, context / host["host"])
        shutil.copy(EVALS_DIR / "stamp.py", context / "stamp.py")
        (context / "Dockerfile").write_text(bench_layer(base, host, user=image_user(base)))
        seconds = classic_build(context, tag, proxy, {"sq.host_image": host["image_id"], "sq.bench_base": base})
    python3 = docker("run", "--rm", "--entrypoint", "sh", tag, "-c", "command -v python3 || true")
    return {"scenario": template.name, "host": host["host"], "tag": tag, "image_id": image_id(tag), "base": base, "base_id": image_id(base),
            "host_image_id": host["image_id"], "python3": bool(python3), "build_seconds": seconds}


def write_task(template: Path, host: dict, dest: Path, subs: dict[str, str] | None = None, image: str | None = None, agent_timeout: float | None = None) -> Path:
    """Copy a Harbor task onto a prebuilt image, fill `{name}` slots in its instruction and, when given, set its agent time limit.

    `image` is the task's own image with the host CLI in it (`build_scenario_image`, or `build_bench_image` for a benchmark task); a task
    that has an `environment/Dockerfile` or names a `docker_image` needs it, and replaces that name with it. Any other task runs on the host image.
    """
    if dest.exists():
        shutil.rmtree(dest)
    shutil.copytree(template, dest)
    dockerfile = dest / "environment" / "Dockerfile"
    config = dest / "task.toml"
    text = config.read_text()
    if (dockerfile.exists() or named_image(text)) and not image:
        raise ValueError(f"{template} has its own environment; build it with the host CLI first (`images scenarios` or `images bench`)")
    if dockerfile.exists():
        shutil.rmtree(dest / "environment")
    text = with_environment_image(text, image or host["tag"])
    if agent_timeout is not None:
        text = with_agent_timeout(text, agent_timeout, config)
    config.write_text(text)
    instruction = dest / "instruction.md"
    text = instruction.read_text()
    for name, value in (subs or {}).items():
        text = text.replace("{" + name + "}", value)
    instruction.write_text(text)
    return dest


def cmd_build(args) -> None:
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    ledger = out / "hosts.json"
    existing = json.loads(ledger.read_text()) if ledger.exists() else {}

    def one(host):
        try:
            return host, build_host_image(host, out, args.proxy)
        except RuntimeError as error:
            return host, str(error)

    failed = 0
    with ThreadPoolExecutor(BUILD_CONCURRENCY) as pool:
        for host, row in pool.map(one, args.hosts.split(",")):
            if isinstance(row, str):  # one image failing must not discard the others
                failed += 1
                print(host, "FAILED", row)
                continue
            existing[host] = row
            ledger.write_text(json.dumps(existing, indent=2) + "\n")
            print(host, row["image_id"][:19])
    sys.exit(1 if failed else 0)


def cmd_scenarios(args) -> None:
    """Layer each scenario's own environment on each host image; one JSON row per image, with its build seconds."""
    images = json.loads(args.host_images.read_text())
    failed = 0
    for host in args.hosts.split(","):
        for template in args.scenario:
            try:
                print(json.dumps(build_scenario_image(template, images[host], args.proxy)))
            except (RuntimeError, ValueError) as error:
                failed += 1
                print(template.name, host, "FAILED", error)
    sys.exit(1 if failed else 0)


def build_offline_image(proxy: str | None) -> dict:
    """Build `OFFLINE_TAG`: the shared base with iptables, which also has the curl the offline proof uses."""
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "Dockerfile").write_text(
            f"FROM {HOST_BASE}\nRUN set -e; apt-get update -qq && DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends iptables >/dev/null; "
            "rm -rf /var/lib/apt/lists/*; iptables --version; ip6tables --version; curl --version | head -1\n")
        seconds = classic_build(Path(tmp), OFFLINE_TAG, proxy, {"sq.base": HOST_BASE})
    return {"tag": OFFLINE_TAG, "image_id": image_id(OFFLINE_TAG), "base": HOST_BASE, "build_seconds": seconds}


def cmd_offline(args) -> None:
    print(json.dumps(build_offline_image(args.proxy)))


def cmd_bench(args) -> None:
    """Layer the host CLI on each benchmark task's own image; one JSON row per image."""
    host = json.loads(args.host_images.read_text())[args.host]
    if image_id(host["tag"]) != host["image_id"]:  # Codex's package is copied from the tag, so it must still name the recorded image
        sys.exit(f"{host['tag']} no longer names the image {args.host_images} records ({host['image_id'][:19]})")
    failed = 0
    with tempfile.TemporaryDirectory() as tmp:
        cli = host_cli_file(host, Path(tmp) / args.host)

        def one(template):
            try:
                return template, build_bench_image(template, host, args.proxy, cli)
            except (RuntimeError, ValueError) as error:
                return template, str(error)

        with ThreadPoolExecutor(BUILD_CONCURRENCY) as pool:
            for template, row in pool.map(one, args.task):
                if isinstance(row, str):  # one image failing must not discard the others
                    failed += 1
                    print(template.name, "FAILED", row, flush=True)
                else:
                    print(json.dumps(row), flush=True)
    sys.exit(1 if failed else 0)


def cmd_arms(args) -> None:
    """Render and pack every host-and-profile arm, then check `dev-fix` presence and the profile relations."""
    texts = load_desc_texts(args.desc_texts) if args.desc_texts else None
    # The description profiles are rendered only when their texts are given, and the rules-only profile (one host so far) only when named.
    default = [n for n, p in PROFILES.items() if (texts or p.desc_arm == "A") and not p.rules_only]
    profiles = args.profiles.split(",") if args.profiles else default
    arms = prepare_all(args.src, args.hosts.split(","), profiles, args.out, texts)
    (args.out / "arms.json").write_text(json.dumps(arms, indent=2) + "\n")
    for key, arm in sorted(arms.items()):
        print(json.dumps({"arm": key, "skills": len(arm["skills"]), "dev_fix": "dev-fix" in arm["skills"], "sha256": arm["arm_sha256"][:16]}))
    problems = check_arms(arms) + check_rules_arms(arms, args.out) + (check_desc_arms(arms, args.out, texts) if texts else [])
    for problem in problems:
        print("PROBLEM", problem)
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    b = sub.add_parser("build")
    b.add_argument("--out", type=Path, required=True)
    b.add_argument("--hosts", default="opencode,droid,claude-code,codex")
    b.add_argument("--proxy", default=os.environ.get("LAB_BUILD_PROXY"), help="HTTP(S) proxy URL for builds (not a secret)")
    b.set_defaults(fn=cmd_build)
    c = sub.add_parser("scenarios")
    c.add_argument("--host-images", type=Path, required=True)
    c.add_argument("--scenario", type=Path, action="append", required=True)
    c.add_argument("--hosts", default="opencode,droid,claude-code,codex")
    c.add_argument("--proxy", default=os.environ.get("LAB_BUILD_PROXY"), help="HTTP(S) proxy URL for builds (not a secret)")
    c.set_defaults(fn=cmd_scenarios)
    s = sub.add_parser("bench")
    s.add_argument("--host-images", type=Path, required=True)
    s.add_argument("--host", choices=BENCH_HOSTS, default="droid")
    s.add_argument("--task", type=Path, action="append", required=True)
    s.add_argument("--proxy", default=os.environ.get("LAB_BUILD_PROXY"), help="HTTP(S) proxy URL for builds (not a secret)")
    s.set_defaults(fn=cmd_bench)
    o = sub.add_parser("offline")
    o.add_argument("--proxy", default=os.environ.get("LAB_BUILD_PROXY"), help="HTTP(S) proxy URL for builds (not a secret)")
    o.set_defaults(fn=cmd_offline)
    r = sub.add_parser("arms")
    r.add_argument("--src", type=Path, required=True)
    r.add_argument("--out", type=Path, required=True)
    r.add_argument("--hosts", default="opencode,droid,claude-code,codex")
    r.add_argument("--profiles", help="default: every profile, the description profiles only with --desc-texts, the rules-only profile only when named")
    r.add_argument("--desc-texts", type=Path, help='JSON {"B": {skill: text}, "C": {...}} for the dev-fix, verify-test and qa-review descriptions')
    r.set_defaults(fn=cmd_arms)
    parsed = ap.parse_args()
    parsed.fn(parsed)
