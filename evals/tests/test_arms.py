"""Arm tests on a tiny constructed source tree: dropped skills and rules, the rules-only arm, path independence and reproducible packing.

The installer is not run here (it needs the full sources and node dependencies); the real arms are checked
by `evals.images arms` on the lab host. These tests cover the lab's own code around it.
"""

import json
import os
import shutil
import tarfile
import tempfile
import unittest
from pathlib import Path

from evals.arms import (DESC_SKILLS, PACK_MTIME, PROFILES, add_operator_files, check_arms, check_desc_arms, check_rules_arms, keep_rules_document,
                        load_desc_texts, pack, prepare_all, prepare_source, set_description)

REPO = Path(__file__).resolve().parents[2]
WORLD = REPO / "evals" / "world.py"


def make_source(root: Path) -> Path:
    (root / "skills" / "dev-fix").mkdir(parents=True)
    (root / "skills" / "dev-fix" / "SKILL.md").write_text("---\nname: dev-fix\ndescription: \"Committed.\"\n---\nbody\n")
    (root / "skills" / "qa-review").mkdir()
    (root / "skills" / "qa-review" / "SKILL.md").write_text("---\nname: qa-review\n---\nbody\n")
    (root / "src" / "registry").mkdir(parents=True)
    (root / "src" / "registry" / "development-assets.json").write_text(json.dumps({"category": "development", "skills": ["dev-fix", "qa-review"]}))
    return root


class PrepareSourceTest(unittest.TestCase):
    def test_dropped_skill_is_removed_without_touching_the_source(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = make_source(Path(tmp) / "src")
            out = prepare_source(src, ("dev-fix",), Path(tmp) / "work")
            self.assertFalse((out / "skills" / "dev-fix").exists())
            self.assertEqual(json.loads((out / "src" / "registry" / "development-assets.json").read_text())["skills"], ["qa-review"])
            self.assertTrue((src / "skills" / "dev-fix" / "SKILL.md").exists())
            self.assertEqual(json.loads((src / "src" / "registry" / "development-assets.json").read_text())["skills"], ["dev-fix", "qa-review"])

    def test_dropped_rule_is_removed_without_touching_the_source_and_a_missing_one_raises(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = make_source(Path(tmp) / "src")
            (src / "rules").mkdir()
            for name in ("code.md", "tool.md"):
                (src / "rules" / name).write_text(f"# {name}\n")
            out = prepare_source(src, (), Path(tmp) / "work", drop_rules=("tool.md",))
            self.assertEqual(sorted(p.name for p in (out / "rules").iterdir()), ["code.md"])
            self.assertTrue((src / "rules" / "tool.md").exists())
            with self.assertRaises(FileNotFoundError):
                prepare_source(src, (), Path(tmp) / "work2", drop_rules=("absent.md",))


# SUBSTITUTE_JUSTIFICATION
# - replaces: src/cli.mjs (the installer), for the codex host only
# - necessity: RelativePathsTest builds a minimal temporary fixture tree (without the full repo registry) to isolate relative-path handling in prepare_all
# - real-proof: python -m evals.images arms exercises prepare_all against the real repository and src/cli.mjs
# It resolves --dest against its working directory, as the real installer does; everything else here is the real arm-building path.
FAKE_INSTALLER = """import fs from 'node:fs';
import path from 'node:path';
const dest = path.resolve(process.argv[process.argv.indexOf('--dest') + 1]);
for (const name of fs.readdirSync('skills')) fs.cpSync(path.join('skills', name), path.join(dest, '.agents', 'skills', name), {recursive: true});
"""


class RelativePathsTest(unittest.TestCase):
    def build(self, tmp: Path, src: str, out: str) -> dict:
        make_source(tmp / "lab" / "src")
        (tmp / "lab" / "src" / "skills" / "other").mkdir()
        (tmp / "lab" / "src" / "skills" / "other" / "SKILL.md").write_text("---\nname: other\n---\nbody\n")
        (tmp / "lab" / "src" / "src").mkdir(exist_ok=True)
        (tmp / "lab" / "src" / "src" / "cli.mjs").write_text(FAKE_INSTALLER)
        cwd = os.getcwd()
        os.chdir(tmp / "lab")
        try:
            return prepare_all(Path(src), ["codex"], ["full", "full-minus-dev-fix"], Path(out))
        finally:
            os.chdir(cwd)

    @unittest.skipUnless(shutil.which("node"), "node is not available")
    def test_relative_src_and_out_render_the_same_skills_as_absolute_ones(self):
        with tempfile.TemporaryDirectory() as tmp:
            arms = self.build(Path(tmp).resolve(), "src", "arms")
        self.assertEqual(arms["codex-full"]["skills"], ["dev-fix", "other", "qa-review"])
        self.assertEqual(arms["codex-full-minus-dev-fix"]["skills"], ["other", "qa-review"])


class PackTest(unittest.TestCase):
    def tree(self, root: Path, mtime: int) -> Path:
        (root / "a").mkdir(parents=True)
        for name, body in (("a/one", "1"), ("two", "2")):
            (root / name).write_text(body)
            os.utime(root / name, (mtime, mtime))
        return root

    def test_the_same_content_packs_to_the_same_bytes_wherever_it_lives(self):
        with tempfile.TemporaryDirectory() as tmp:
            first = pack(self.tree(Path(tmp) / "x" / "home", 1000), Path(tmp) / "one.tgz")
            second = pack(self.tree(Path(tmp) / "deeper" / "y" / "home", 2000), Path(tmp) / "two.tgz")
            self.assertEqual(first, second)
            with tarfile.open(Path(tmp) / "one.tgz") as tar:
                self.assertEqual(sorted(tar.getnames()), ["a", "a/one", "two"])
                self.assertTrue(all(m.uid == 0 and m.mtime == PACK_MTIME for m in tar.getmembers()))


class ProfilesTest(unittest.TestCase):
    def test_profiles_are_the_named_arms(self):
        self.assertEqual(list(PROFILES), ["none", "dev-minus-dev-fix", "dev", "full", "full-minus-dev-fix", "full-descB", "full-descC", "rules"])
        self.assertEqual([n for n, p in PROFILES.items() if not p.installed], ["none"])
        self.assertEqual([n for n, p in PROFILES.items() if p.rules_only or p.drop_rules], ["rules"])
        self.assertEqual((PROFILES["rules"].installs, PROFILES["rules"].drop_rules), ((), ("tool.md",)))
        self.assertEqual([PROFILES[n].desc_arm for n in ("full", "full-descB", "full-descC")], ["A", "B", "C"])
        self.assertEqual(PROFILES["full-descB"].installs, PROFILES["full"].installs)
        self.assertEqual(PROFILES["full"].installs, ("external", "development,cybersecurity,private"))
        self.assertNotIn("modding", ",".join(PROFILES["full"].installs))

    def arm(self, host, profile, skills):
        return {"host": host, "profile": profile, "dropped_skills": list(PROFILES[profile].drop_skills), "skills": skills,
                "installed": PROFILES[profile].installed}

    def test_check_accepts_consistent_arms_and_flags_a_wrong_drop(self):
        good = {
            "h-dev": self.arm("h", "dev", ["dev-fix", "a"]), "h-dev-minus-dev-fix": self.arm("h", "dev-minus-dev-fix", ["a"]),
            "h-full": self.arm("h", "full", ["dev-fix", "a", "b"]), "h-full-minus-dev-fix": self.arm("h", "full-minus-dev-fix", ["a", "b"]),
        }
        self.assertEqual(check_arms(good), [])
        bad = dict(good, **{"h-dev-minus-dev-fix": self.arm("h", "dev-minus-dev-fix", ["a", "dev-fix"])})
        self.assertTrue(check_arms(bad))

    def test_check_flags_an_empty_arm_and_a_wrong_exclusion_count(self):
        arms = {"h-full": self.arm("h", "full", ["dev-fix", "a", "b"]), "h-full-minus-dev-fix": self.arm("h", "full-minus-dev-fix", [])}
        problems = check_arms(arms)
        self.assertTrue(any("h-full-minus-dev-fix" in p and "no skills" in p for p in problems), problems)
        short = dict(arms, **{"h-full-minus-dev-fix": self.arm("h", "full-minus-dev-fix", ["a"])})
        self.assertTrue(any("expected 2" in p for p in check_arms(short)), check_arms(short))

    def test_check_accepts_an_empty_none_arm_and_flags_one_with_skills(self):
        arms = {"h-none": self.arm("h", "none", []), "h-full": self.arm("h", "full", ["dev-fix", "a"])}
        self.assertEqual(check_arms(arms), [])
        problems = check_arms(dict(arms, **{"h-none": self.arm("h", "none", ["dev-fix"])}))
        self.assertTrue(any("h-none" in p and "installs nothing" in p for p in problems), problems)

    def test_check_accepts_a_rules_only_arm_without_skills_and_flags_one_with_skills(self):
        rules = dict(self.arm("h", "rules", []), rules_only=True)
        self.assertEqual(check_arms({"h-rules": rules}), [])
        problems = check_arms({"h-rules": dict(rules, skills=["dev-fix"])})
        self.assertTrue(any("h-rules" in p and "only the rules document" in p for p in problems), problems)


DOC_HEAD = "# AGENTS.md - rules\n\n> Generated from `rules/*.md`.\n\n"
SECTIONS = {"code.md": "## code.md\n\n# Coding Style\n\n## Language-Specific Rules\n\n- no bare except\n",
            "task.md": "## task.md\n\n# Task Workflows\n",
            "tool.md": "## tool.md\n\n# Tools\n\n## Skills\n\nLoad matching skills first.\n"}
MANIFEST = ".agent-surface/codex-manifest.json"


def rules_doc(*names: str) -> str:
    return DOC_HEAD + "\n".join(SECTIONS[name] for name in names)


def write_home(home: Path, files: dict[str, str]) -> Path:
    for rel, body in files.items():
        (home / rel).parent.mkdir(parents=True, exist_ok=True)
        (home / rel).write_text(body)
    return home


def manifest(*outputs: str) -> str:
    return json.dumps({"target": "codex", "generated_at": "now", "managed": [{"output": o, "source": "x"} for o in outputs]})


class RulesArmTest(unittest.TestCase):
    def test_keep_rules_document_leaves_the_document_and_its_manifest_entry_alone(self):
        rendered = {".codex/AGENTS.md": rules_doc("code.md", "task.md"), ".agents/skills/ops-ask/SKILL.md": "x", ".codex/agents/worker.toml": "x",
                    ".codex/config.toml": "x", MANIFEST: manifest(".codex/AGENTS.md", ".agents/skills/ops-ask/SKILL.md", ".codex/agents/worker.toml")}
        with tempfile.TemporaryDirectory() as tmp:
            home = write_home(Path(tmp) / "home", rendered)
            keep_rules_document(home, "codex")
            self.assertEqual(sorted(str(p.relative_to(home)) for p in home.rglob("*") if p.is_file()), [MANIFEST, ".codex/AGENTS.md"])
            self.assertEqual((home / ".codex" / "AGENTS.md").read_text(), rendered[".codex/AGENTS.md"])
            self.assertEqual([e["output"] for e in json.loads((home / MANIFEST).read_text())["managed"]], [".codex/AGENTS.md"])

    def build(self, tmp: Path, rules_files: dict[str, str]) -> dict:
        full = {".codex/AGENTS.md": rules_doc("code.md", "task.md", "tool.md"), ".agents/skills/a/SKILL.md": "x", MANIFEST: manifest(".codex/AGENTS.md")}
        arms = {}
        for name, files, extra in (("full", full, {}), ("rules", rules_files, {"rules_only": True, "dropped_rules": ["tool.md"]})):
            pack(write_home(tmp / name / "home", files), tmp / f"{name}.tgz")
            arms[f"codex-{name}"] = {"host": "codex", "profile": name, "tarball": f"{name}.tgz", **extra}
        return arms

    def test_the_full_document_without_the_dropped_rule_passes_and_any_other_difference_fails(self):
        good = {".codex/AGENTS.md": rules_doc("code.md", "task.md"), MANIFEST: manifest(".codex/AGENTS.md")}
        cases = {
            "changed": (dict(good, **{".codex/AGENTS.md": rules_doc("code.md", "task.md").replace("bare", "silent")}), "in ['code.md']"),
            "kept tool.md": (dict(good, **{".codex/AGENTS.md": rules_doc("code.md", "task.md", "tool.md")}), "in ['tool.md']"),
            "head": (dict(good, **{".codex/AGENTS.md": "# Note\n\n" + rules_doc("code.md", "task.md")}), "in ['(head)']"),
            "extra file": (dict(good, **{".codex/config.toml": "x"}), "expected only"),
            "manifest": (dict(good, **{MANIFEST: manifest(".codex/AGENTS.md", ".codex/config.toml")}), "its manifest lists"),
        }
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(check_rules_arms(self.build(Path(tmp) / "good", good), Path(tmp) / "good"), [])
            for case, (files, expected) in cases.items():
                base = Path(tmp) / case.replace(" ", "-")
                problems = check_rules_arms(self.build(base, files), base)
                self.assertTrue(any(expected in p for p in problems), (case, problems))
            alone = {k: v for k, v in self.build(Path(tmp) / "alone", good).items() if k == "codex-rules"}
            self.assertTrue(any("no codex-full arm" in p for p in check_rules_arms(alone, Path(tmp) / "alone")))


class NoneArmTest(unittest.TestCase):
    def test_none_runs_no_installer_and_packs_an_empty_home(self):
        # The source has no installer script, so any installer run would fail the render.
        with tempfile.TemporaryDirectory() as tmp:
            src = make_source(Path(tmp) / "src")
            out = Path(tmp) / "arms"
            arms = prepare_all(src, ["claude-code", "codex"], ["none"], out)
            for host in ("claude-code", "codex"):
                arm = arms[f"{host}-none"]
                self.assertEqual((arm["skills"], arm["installed"], arm["dropped_skills"]), ([], False, []))
                self.assertEqual(list((out / "none" / host / "home").iterdir()), [])
                with tarfile.open(out / arm["tarball"]) as tar:
                    self.assertEqual(tar.getnames(), [])
            self.assertEqual(arms["claude-code-none"]["arm_sha256"], arms["codex-none"]["arm_sha256"])


TEXTS = {arm: {skill: f"Use {arm} for {skill}, when it fits." for skill in DESC_SKILLS} for arm in ("B", "C")}


def skill_text(name: str, description: str) -> str:
    return f'---\nname: {name}\ndescription: "{description}"\n---\n\nbody of {name}\n'


class DescriptionTextsTest(unittest.TestCase):
    def test_texts_load_and_bad_texts_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "desc.json"
            path.write_text(json.dumps(TEXTS))
            self.assertEqual(load_desc_texts(path), TEXTS)
            for arm, skill, text in (("B", "dev-fix", "x" * 201), ("C", "qa-review", 'has "quotes"'), ("B", "verify-test", "two\nlines"), ("C", "dev-fix", " ")):
                bad = json.loads(json.dumps(TEXTS))
                bad[arm][skill] = text
                path.write_text(json.dumps(bad))
                with self.assertRaises(ValueError, msg=text[:12]):
                    load_desc_texts(path)
            path.write_text(json.dumps({"B": TEXTS["B"]}))
            with self.assertRaises(ValueError):
                load_desc_texts(path)

    def test_only_the_description_line_changes_and_the_source_stays(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = make_source(Path(tmp) / "src")
            out = prepare_source(src, (), Path(tmp) / "work", {"dev-fix": "Use when a bug is diagnosed."})
            self.assertEqual((out / "skills" / "dev-fix" / "SKILL.md").read_text(), "---\nname: dev-fix\ndescription: \"Use when a bug is diagnosed.\"\n---\nbody\n")
            self.assertEqual((src / "skills" / "dev-fix" / "SKILL.md").read_text(), "---\nname: dev-fix\ndescription: \"Committed.\"\n---\nbody\n")

    def test_a_skill_without_exactly_one_description_line_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "SKILL.md"
            path.write_text("---\nname: x\n---\ndescription: not front matter\n")
            with self.assertRaises(ValueError):
                set_description(path, "t")


class DescArmCheckTest(unittest.TestCase):
    """The tarball diff of a description arm against `full` lists exactly the three SKILL.md files and, in each, only the description line."""

    def build(self, tmp: Path, name: str, arm: str, tweak=None) -> dict:
        home = tmp / name / "home"
        (home / ".agent-surface").mkdir(parents=True)
        (home / ".agent-surface" / "codex-manifest.json").write_text(json.dumps({"generated_at": name, "managed": ["a"]}))
        for skill in (*DESC_SKILLS, "other"):
            (home / ".agents" / "skills" / skill / "agents").mkdir(parents=True)
            text = TEXTS[arm][skill] if arm != "A" and skill in DESC_SKILLS else f"Committed {skill}."
            (home / ".agents" / "skills" / skill / "SKILL.md").write_text(skill_text(skill, text))
            (home / ".agents" / "skills" / skill / "agents" / "openai.yaml").write_text(f"interface:\n  short_description: >-\n    {text}\npolicy:\n  x: 1\n")
        if tweak:
            tweak(home)
        pack(home, tmp / f"{name}.tgz")
        return {"host": "codex", "tarball": f"{name}.tgz", "desc_arm": arm}

    def arms(self, tmp: Path, tweak=None) -> dict:
        return {"codex-full": self.build(tmp, "full", "A"), "codex-full-descB": self.build(tmp, "b", "B", tweak)}

    def test_a_clean_description_arm_passes_despite_the_manifest_timestamp(self):
        with tempfile.TemporaryDirectory() as tmp:
            self.assertEqual(check_desc_arms(self.arms(Path(tmp)), Path(tmp), TEXTS), [])

    def test_another_file_another_line_or_an_unapproved_text_fails(self):
        def other_skill(home):
            (home / ".agents" / "skills" / "other" / "SKILL.md").write_text(skill_text("other", "Edited."))

        def extra_line(home):
            path = home / ".agents" / "skills" / "dev-fix" / "SKILL.md"
            path.write_text(path.read_text() + "more\n")

        def wrong_text(home):
            path = home / ".agents" / "skills" / "qa-review" / "SKILL.md"
            path.write_text(skill_text("qa-review", "Not the approved text."))

        def body_line(home):
            path = home / ".agents" / "skills" / "verify-test" / "SKILL.md"
            path.write_text(path.read_text().replace("body of", "changed body of"))

        for tweak in (other_skill, extra_line, wrong_text, body_line):
            with self.subTest(tweak.__name__), tempfile.TemporaryDirectory() as tmp:
                self.assertTrue(check_desc_arms(self.arms(Path(tmp), tweak), Path(tmp), TEXTS))

    def test_an_arm_that_leaves_a_skill_unchanged_fails(self):
        def revert(home):
            (home / ".agents" / "skills" / "dev-fix" / "SKILL.md").write_text(skill_text("dev-fix", "Committed dev-fix."))
            (home / ".agents" / "skills" / "dev-fix" / "agents" / "openai.yaml").write_text("interface:\n  short_description: >-\n    Committed dev-fix.\npolicy:\n  x: 1\n")

        with tempfile.TemporaryDirectory() as tmp:
            problems = check_desc_arms(self.arms(Path(tmp), revert), Path(tmp), TEXTS)
            self.assertTrue(any("dev-fix SKILL.md does not differ" in p for p in problems))


class OperatorFilesTest(unittest.TestCase):
    def test_claude_code_gets_the_rules_import_and_other_hosts_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            for host in ("opencode", "droid", "codex"):
                add_operator_files(Path(tmp) / host, host)
                self.assertFalse((Path(tmp) / host).exists())
            home = Path(tmp) / "claude-code"
            (home / ".claude").mkdir(parents=True)
            add_operator_files(home, "claude-code")
            self.assertEqual((home / ".claude" / "CLAUDE.md").read_text(), "@agent-surface/rules.md\n")


class VerifierCopiesTest(unittest.TestCase):
    def test_every_scenario_ships_a_byte_identical_world_py(self):
        copies = sorted((REPO / "evals" / "scenarios").glob("dev-fix/*/tests/world.py"))
        self.assertTrue(copies)
        for copy in copies:
            self.assertEqual(copy.read_bytes(), WORLD.read_bytes(), str(copy))


if __name__ == "__main__":
    unittest.main()
