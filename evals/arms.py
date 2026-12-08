"""Arms: the profile an attempt starts from, rendered by agent-surface's own installer into a directory.

A profile is the installer run for one host (general first, then each category) with `--no-mcps`, which renders
every non-MCP output into `--dest` and builds, wires and writes nothing else. The `none` profile runs no installer:
its directory stays empty, the arm without agent-surface. The rendered directory holds no
absolute path (`render` is run at two paths and the results compared in `evals/tests`), so it is packed once into
a tarball and extracted into the attempt container's HOME before the agent starts. The sources checkout is never
edited: a profile without a skill renders from a hard-linked copy with that skill and its registry entries removed,
and a profile without a rule renders from a copy without that rule file. A rules-only profile keeps the host's
rules document from the general sync and nothing else: no skill, agent or config file.
"""

from __future__ import annotations

import gzip
import hashlib
import io
import json
import os
import re
import shutil
import subprocess
import tarfile
from dataclasses import dataclass
from pathlib import Path

LOGS = "/logs/agent"
# Records inside host images.
BUILD_DIR = "/opt/sq"
STAMP = f"{BUILD_DIR}/stamp.py"
# Where each host reads installed skills, relative to HOME.
SKILL_DIRS = {
    "opencode": [".config/opencode/skills", ".agents/skills"],
    "droid": [".agents/skills", ".factory/skills"],
    "claude-code": [".claude/skills"],
    "codex": [".agents/skills"],
}
HOST_CLI = {
    "opencode": ("opencode-ai", "1.19.6"),
    "droid": ("droid", "0.244.0"),
    "claude-code": ("@anthropic-ai/claude-code", "2.1.330"),
    "codex": ("@openai/codex", "0.171.0"),
}
# Source directories no profile edits; a dropped-skill copy symlinks them (hard-linking their many files takes minutes).
LINKED_DIRS = ("external", "node_modules", "mcps")
# Fixed modification time of every packed file (2026-01-01), so the same arm packs to the same bytes. Epoch 0 made
# OpenCode and Claude Code rescan the whole skills directory during the run.
PACK_MTIME = 1767225600
# The skills whose description differs between description arms B and C and the committed arm A.
DESC_SKILLS = ("dev-fix", "verify-test", "qa-review")
# At most this many characters, so the text is listed whole on every host (Droid shortens at 200).
DESC_MAX_CHARS = 200


@dataclass(frozen=True)
class Profile:
    name: str
    # One installer run per entry, each a --category value; the general sync runs first.
    installs: tuple[str, ...]
    drop_skills: tuple[str, ...] = ()
    # "A" is the descriptions as committed; "B" and "C" replace the description line of DESC_SKILLS with texts from an input file.
    desc_arm: str = "A"
    # False runs no installer at all, not even the general sync, and adds no operator file.
    installed: bool = True
    # Files under rules/ left out of the copied sources, so the rules document renders without them.
    drop_rules: tuple[str, ...] = ()
    # True keeps only the host's rules document from the render, with a manifest that lists only it.
    rules_only: bool = False


FULL_INSTALLS = ("external", "development,cybersecurity,private")
PROFILES = {
    "none": Profile("none", (), installed=False),
    "dev-minus-dev-fix": Profile("dev-minus-dev-fix", ("development",), ("dev-fix",)),
    "dev": Profile("dev", ("development",)),
    "full": Profile("full", FULL_INSTALLS),
    "full-minus-dev-fix": Profile("full-minus-dev-fix", FULL_INSTALLS, ("dev-fix",)),
    "full-descB": Profile("full-descB", FULL_INSTALLS, desc_arm="B"),
    "full-descC": Profile("full-descC", FULL_INSTALLS, desc_arm="C"),
    # tool.md is the rule that points the agent at skills, MCP servers and agents, none of which this arm installs.
    "rules": Profile("rules", (), drop_rules=("tool.md",), rules_only=True),
}
# The rules document a rules-only arm keeps, relative to HOME, for each host it is rendered for.
RULES_DOCS = {"codex": ".codex/AGENTS.md"}


def load_desc_texts(path: Path) -> dict[str, dict[str, str]]:
    """Description texts by arm and skill from a JSON file `{"B": {"dev-fix": "...", ...}, "C": {...}}`.

    The texts are operator-approved data kept outside the code; each must be one line of at most DESC_MAX_CHARS.
    """
    texts = json.loads(path.read_text(encoding="utf-8"))
    for arm in ("B", "C"):
        if set(texts.get(arm) or {}) != set(DESC_SKILLS):
            raise ValueError(f"{path}: arm {arm} must give exactly {', '.join(DESC_SKILLS)}")
        for skill, text in texts[arm].items():
            if not isinstance(text, str) or not text.strip() or not text.isprintable() or len(text) > DESC_MAX_CHARS or '"' in text or "\\" in text:
                # The installer reads front matter by stripping the outer quotes, without unescaping, so a quote or backslash would reach hosts differently.
                raise ValueError(f"{path}: {arm}/{skill} must be one printable line of at most {DESC_MAX_CHARS} characters without quotes or backslashes")
    return {arm: texts[arm] for arm in ("B", "C")}


def description_line(text: str) -> str:
    return f'description: "{text}"'


def set_description(skill_file: Path, text: str) -> None:
    """Replace the one `description:` line of the SKILL.md front matter; nothing else in the file changes."""
    lines = skill_file.read_text(encoding="utf-8").split("\n")
    end = lines.index("---", 1) if lines[0] == "---" and "---" in lines[1:] else 0
    found = [i for i in range(1, end) if lines[i].startswith("description:")]
    if len(found) != 1:
        raise ValueError(f"{skill_file}: expected one description line in the front matter, found {len(found)}")
    lines[found[0]] = description_line(text)
    skill_file.unlink()  # the copy shares inodes with the sources
    skill_file.write_text("\n".join(lines), encoding="utf-8")


def strip_registry(src: Path, drop: set[str]) -> dict[str, bytes]:
    """Registry files with the dropped skills removed from every skill list."""
    out: dict[str, bytes] = {}
    for path in sorted((src / "src" / "registry").glob("*.json")):
        data = json.loads(path.read_text(encoding="utf-8"))
        changed = False

        def walk(node):
            nonlocal changed
            if isinstance(node, dict):
                for key, value in node.items():
                    if key == "skills" and isinstance(value, list):
                        kept = [s for s in value if s not in drop]
                        changed |= len(kept) != len(value)
                        node[key] = kept
                    else:
                        walk(value)
            elif isinstance(node, list):
                for item in node:
                    walk(item)

        walk(data)
        if changed:
            out[f"src/registry/{path.name}"] = (json.dumps(data, indent=2) + "\n").encode()
    return out



def prepare_source(src: Path, drop: tuple[str, ...], dest: Path, descriptions: dict[str, str] | None = None,
                   drop_rules: tuple[str, ...] = ()) -> Path:
    """A hard-linked copy of the sources without the dropped skills and rule files and with replaced descriptions; `src` itself is never written.

    Files that change are unlinked first, so the write cannot reach the shared inode.
    """
    shutil.copytree(src, dest, copy_function=os.link, ignore=shutil.ignore_patterns(".git", *LINKED_DIRS), symlinks=True)
    for name in LINKED_DIRS:  # large trees no profile edits are linked whole instead of file by file
        if (src / name).exists():
            (dest / name).symlink_to((src / name).resolve())
    if drop:
        for name in drop:
            shutil.rmtree(dest / "skills" / name)
        for rel, body in strip_registry(dest, set(drop)).items():
            (dest / rel).unlink()
            (dest / rel).write_bytes(body)
    for name in drop_rules:
        (dest / "rules" / name).unlink()  # a missing rule raises: the profile names a rule this source does not have
    for skill, text in (descriptions or {}).items():
        set_description(dest / "skills" / skill / "SKILL.md", text)
    return dest


def render(src: Path, host: str, profile: Profile, home: Path, node: str = "node") -> None:
    """Run the production installer for `host` into `home`: general first, then each category, `--no-mcps`."""
    # The installer runs with cwd=src, so a relative `src` or `home` would point somewhere else there.
    src, home = src.resolve(), home.resolve()
    home.mkdir(parents=True, exist_ok=True)
    if not profile.installed:
        return
    if profile.rules_only and host not in RULES_DOCS:
        raise ValueError(f"profile {profile.name}: no rules document is known for {host}")
    # Resolve the real binary first: a version-manager shim would look for its own state under the new HOME.
    node = subprocess.run([node, "-p", "process.execPath"], capture_output=True, text=True, check=True).stdout.strip()
    env = {"PATH": os.environ.get("PATH", "/usr/bin:/bin"), "HOME": str(home), "LANG": "C.UTF-8"}
    for category in (None, *profile.installs):
        cmd = [node, "src/cli.mjs", "install", "--target", host, "--scope", "user", "--dest", str(home), "--no-mcps", "-y"]
        if category:
            cmd += ["--category", category]
        done = subprocess.run(cmd, cwd=src, env=env, capture_output=True, text=True)
        if done.returncode != 0:
            raise RuntimeError(f"install {host} {category or 'general'} failed ({done.returncode}): {done.stdout[-400:]}{done.stderr[-400:]}")
    if profile.rules_only:
        keep_rules_document(home, host)
    add_operator_files(home, host)


def keep_rules_document(home: Path, host: str) -> None:
    """Reduce a rendered home to the host's rules document and the installer's manifest entry for it.

    The attempt setup keeps the manifest of every installed arm, so the manifest stays, listing only the file that does.
    """
    rel = RULES_DOCS[host]
    manifest_path = home / ".agent-surface" / f"{host}-manifest.json"
    body, manifest = (home / rel).read_bytes(), json.loads(manifest_path.read_text(encoding="utf-8"))
    manifest["managed"] = [entry for entry in manifest["managed"] if entry.get("output") == rel]
    if len(manifest["managed"]) != 1:
        raise ValueError(f"{manifest_path}: expected one entry for {rel}, found {len(manifest['managed'])}")
    shutil.rmtree(home)
    for path, data in ((home / rel, body), (manifest_path, (json.dumps(manifest, indent=2) + "\n").encode())):
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)


# Operator steps the installer documents but never does. Claude Code loads the rules document through an import
# in ~/.claude/CLAUDE.md, which stays the operator's file (docs/adapters/claude-code/README.md); the operator's real
# profile has the line, so every Claude Code arm gets exactly it. The other hosts write their own instruction files.
OPERATOR_FILES = {"claude-code": (".claude/CLAUDE.md", "@agent-surface/rules.md\n")}


def add_operator_files(home: Path, host: str) -> None:
    if host in OPERATOR_FILES:
        rel, body = OPERATOR_FILES[host]
        (home / rel).write_text(body)


def pack(home: Path, out: Path) -> str:
    """Write `home` as a reproducible tar.gz (sorted, owner 0, fixed mtime) and return its sha256."""
    buffer = io.BytesIO()
    with gzip.GzipFile(fileobj=buffer, mode="wb", mtime=0) as gz, tarfile.open(fileobj=gz, mode="w") as tar:
        for path in sorted(home.rglob("*")):
            info = tar.gettarinfo(str(path), arcname=str(path.relative_to(home)))
            info.uid = info.gid = 0
            info.uname = info.gname = ""
            info.mtime = PACK_MTIME
            if path.is_file() and not path.is_symlink():
                with path.open("rb") as body:
                    tar.addfile(info, body)
            else:
                tar.addfile(info)
    out.write_bytes(buffer.getvalue())
    return hashlib.sha256(buffer.getvalue()).hexdigest()


def installed_skills(home: Path, host: str) -> list[str]:
    """Skill directory names that have a SKILL.md under the host's skill roots."""
    return sorted({p.parent.name for root in SKILL_DIRS[host] for p in (home / root).rglob("SKILL.md")})


def load_arms(path: Path) -> dict:
    """`arms.json` with each tarball path made absolute (they are stored relative, so the arm set can be copied)."""
    arms = json.loads(path.read_text())
    for arm in arms.values():
        arm["tarball"] = str(path.parent / arm["tarball"])
    return arms


def prepare_all(src: Path, hosts: list[str], profiles: list[str], out: Path, desc_texts: dict[str, dict[str, str]] | None = None) -> dict:
    """Render every host-and-profile arm; the sources of a profile that drops a skill or changes descriptions are prepared once."""
    src, out = src.resolve(), out.resolve()
    out.mkdir(parents=True, exist_ok=True)
    arms: dict[str, dict] = {}
    work = out / "_work"
    for name in profiles:
        profile = PROFILES[name]
        descriptions = (desc_texts or {}).get(profile.desc_arm) if profile.desc_arm != "A" else None
        if profile.desc_arm != "A" and not descriptions:
            raise ValueError(f"profile {name} needs description texts for arm {profile.desc_arm}")
        edited = profile.drop_skills or descriptions or profile.drop_rules
        source = prepare_source(src, profile.drop_skills, work / name, descriptions, profile.drop_rules) if edited else src
        for host in hosts:
            home = out / name / host / "home"
            if home.exists():
                shutil.rmtree(home)
            render(source, host, profile, home)
            tarball = out / name / f"{host}.tgz"
            digest = pack(home, tarball)
            commit = (src / ".source-commit").read_text().strip() if (src / ".source-commit").exists() else "unknown"
            arms[f"{host}-{name}"] = {
                "profile": name, "host": host, "tarball": str(tarball.relative_to(out)), "arm_sha256": digest, "source_commit": commit,
                "dropped_skills": list(profile.drop_skills), "skills": installed_skills(home, host), "desc_arm": profile.desc_arm,
                "installed": profile.installed, "dropped_rules": list(profile.drop_rules), "rules_only": profile.rules_only,
                "desc_sha256": {k: hashlib.sha256(v.encode()).hexdigest() for k, v in (descriptions or {}).items()},
            }
    shutil.rmtree(work, ignore_errors=True)
    return arms


def check_arms(arms: dict) -> list[str]:
    """Problems with the rendered arms: `dev-fix` present or absent as the profile says, `full` containing `dev`, and no skill in `none`."""
    problems = []
    for key, arm in arms.items():
        if not arm["installed"]:
            if arm["skills"]:
                problems.append(f"{key}: installs nothing but has {len(arm['skills'])} skills")
            continue
        if arm.get("rules_only"):  # its contents are checked against the host's full arm by check_rules_arms
            if arm["skills"]:
                problems.append(f"{key}: keeps only the rules document but has {len(arm['skills'])} skills")
            continue
        if not arm["skills"]:
            problems.append(f"{key}: rendered with no skills")
        parent = arms.get(f"{arm['host']}-{arm['profile'].removesuffix('-minus-dev-fix')}") if arm["dropped_skills"] else None
        if parent and parent["skills"] and len(arm["skills"]) != len(parent["skills"]) - len(arm["dropped_skills"]):
            problems.append(f"{key}: {len(arm['skills'])} skills, expected {len(parent['skills']) - len(arm['dropped_skills'])} (its source has {len(parent['skills'])}, minus {len(arm['dropped_skills'])} dropped)")
        expected_absent = "dev-fix" in arm["dropped_skills"]
        if ("dev-fix" in arm["skills"]) == expected_absent:
            problems.append(f"{key}: dev-fix {'present' if expected_absent else 'absent'}, expected the opposite")
    for host in {a["host"] for a in arms.values()}:
        dev, full = arms.get(f"{host}-dev"), arms.get(f"{host}-full")
        if dev and full and not set(dev["skills"]) <= set(full["skills"]):
            problems.append(f"{host}: full is missing skills that dev has")
        minus, full_minus = arms.get(f"{host}-dev-minus-dev-fix"), arms.get(f"{host}-full-minus-dev-fix")
        if dev and minus and set(dev["skills"]) - set(minus["skills"]) != {"dev-fix"}:
            problems.append(f"{host}: dev-minus-dev-fix differs from dev by more than dev-fix")
        if full and full_minus and set(full["skills"]) - set(full_minus["skills"]) != {"dev-fix"}:
            problems.append(f"{host}: full-minus-dev-fix differs from full by more than dev-fix")
    return problems


# The heading the installer puts before each rule file's text in the rules document.
RULE_HEADING = re.compile(r"^## ([\w.-]+\.md)$", re.MULTILINE)


def rule_sections(text: str) -> tuple[str, dict[str, str]]:
    """The rules document's text before the first rule file, and each rule file's section by name, trailing newlines dropped."""
    marks = list(RULE_HEADING.finditer(text))
    ends = [m.start() for m in marks[1:]] + [len(text)]
    head = text[: marks[0].start()] if marks else text
    return head, {m.group(1): text[m.start():end].rstrip("\n") for m, end in zip(marks, ends)}


def check_rules_arms(arms: dict, base: Path) -> list[str]:
    """Each rules-only arm holds the rules document and its manifest entry alone, and the document is the host's `full`
    document without the dropped rule files: every other rule file's section byte for byte, so the arm carries no second treatment."""
    problems = []
    for key, arm in sorted(arms.items()):
        if not arm.get("rules_only"):
            continue
        host, full = arm["host"], arms.get(f"{arm['host']}-full")
        if not full:
            problems.append(f"{key}: no {host}-full arm to compare against")
            continue
        rel, manifest_rel = RULES_DOCS[host], f".agent-surface/{host}-manifest.json"
        ours, theirs = tar_files(base / arm["tarball"]), tar_files(base / full["tarball"])
        files = sorted(name for name, body in ours.items() if body is not None)
        if files != sorted([rel, manifest_rel]):
            problems.append(f"{key}: holds {files}, expected only {rel} and {manifest_rel}")
            continue
        outputs = [entry.get("output") for entry in json.loads(ours[manifest_rel])["managed"]]
        if outputs != [rel]:
            problems.append(f"{key}: its manifest lists {outputs}, expected only {rel}")
        if theirs.get(rel) is None:
            problems.append(f"{key}: {host}-full has no {rel}")
            continue
        (head, kept), (full_head, sections) = rule_sections(ours[rel].decode()), rule_sections(theirs[rel].decode())
        missing = [name for name in arm["dropped_rules"] if name not in sections]
        if missing:
            problems.append(f"{key}: {host}-full's rules document has no section for {missing}")
        expected = {name: body for name, body in sections.items() if name not in arm["dropped_rules"]}
        changed = (["(head)"] if head != full_head else []) + sorted(n for n in kept.keys() | expected.keys() if kept.get(n) != expected.get(n))
        if changed:
            problems.append(f"{key}: rules document differs from {host}-full without {arm['dropped_rules']} in {changed}")
    return problems


def tar_files(path: Path) -> dict[str, bytes | None]:
    """Regular files of a tarball by name (None for other members). The manifest's `generated_at` is dropped: it differs on every render."""
    files: dict[str, bytes | None] = {}
    with tarfile.open(path) as tar:
        for member in tar:
            body = tar.extractfile(member).read() if member.isfile() else None
            if body is not None and member.name.endswith("-manifest.json") and member.name.startswith(".agent-surface/"):
                manifest = json.loads(body)
                manifest.pop("generated_at", None)
                body = json.dumps(manifest, sort_keys=True).encode()
            files[member.name] = body
    return files


def check_desc_arms(arms: dict, base: Path, texts: dict[str, dict[str, str]]) -> list[str]:
    """Per host, each description arm's tarball differs from `full` in exactly the SKILL.md files of DESC_SKILLS, and in each only the description line.

    Codex's installer also derives `agents/openai.yaml` from the description; that file of the same skills may differ in its one
    `short_description` line, set to the same text. A difference anywhere else (another file, another line, a member present on
    one side only) is a second treatment.
    """
    problems = []
    for key, arm in sorted(arms.items()):
        if arm["desc_arm"] == "A":
            continue
        host = arm["host"]
        full = arms.get(f"{host}-full")
        if not full:
            problems.append(f"{key}: no {host}-full arm to compare against")
            continue
        ours, theirs = tar_files(base / arm["tarball"]), tar_files(base / full["tarball"])
        changed = sorted(name for name in ours.keys() | theirs.keys() if ours.get(name, "") != theirs.get(name, ""))
        allowed = {name for name in changed if desc_file_skill(name)}
        for name in sorted(set(changed) - allowed):
            problems.append(f"{key}: differs from {host}-full in {name}")
        for skill in DESC_SKILLS:
            if not any(name.endswith(f"/{skill}/SKILL.md") for name in allowed):
                problems.append(f"{key}: {skill} SKILL.md does not differ from {host}-full")
        for name in sorted(allowed):
            text = texts[arm["desc_arm"]][desc_file_skill(name)]
            problems.extend(f"{key}: {name}: {p}" for p in line_diff_problems(theirs.get(name), ours.get(name), name.endswith("SKILL.md"), text))
    return problems


def desc_file_skill(name: str) -> str | None:
    """The DESC_SKILLS skill whose description a tarball member carries: its SKILL.md, or the `openai.yaml` derived from it."""
    for skill in DESC_SKILLS:
        if name.endswith(f"/{skill}/SKILL.md") or name.endswith(f"/{skill}/agents/openai.yaml"):
            return skill
    return None


def line_diff_problems(before: bytes | None, after: bytes | None, is_skill_file: bool, text: str) -> list[str]:
    if before is None or after is None:
        return ["present on one side only"]
    old, new = before.decode().split("\n"), after.decode().split("\n")
    if len(old) != len(new):
        return ["line count differs"]
    lines = [i for i in range(len(old)) if old[i] != new[i]]
    if is_skill_file:
        ok = len(lines) == 1 and old[lines[0]].startswith("description:") and new[lines[0]] == description_line(text)
    else:
        ok = len(lines) == 1 and lines[0] > 0 and old[lines[0] - 1] == "  short_description: >-" and new[lines[0]] == "    " + " ".join(text.split())
    return [] if ok else [f"differs in lines {[i + 1 for i in lines]}, expected only the description set to the approved text"]


def detector_start(target: str) -> str:
    """Start the file-open watcher on the installed skills directories; each event gets a sub-second timestamp.

    The audit is a cross-check only: both hosts open every SKILL.md at startup to build their catalogue, so
    `evals/detect.py` decides loads from the host's own tool-call record and uses these events to confirm it.
    """
    dirs = " ".join(f'"$HOME/{d}"' for d in SKILL_DIRS[target])
    return (
        f'dirs=""; for d in {dirs}; do [ -d "$d" ] && dirs="$dirs $d"; done; '
        f'[ -n "$dirs" ] || exit 0; mkdir -p {LOGS}; '
        f"nohup setsid sh -c \"inotifywait -m -r -e open --format '%e %w%f' $dirs | python3 -u {STAMP}\" "
        f"> {LOGS}/skill-opens.log 2> {LOGS}/skill-opens.err < /dev/null & "
        f"sleep 1; pgrep -x inotifywait > /dev/null"
    )
