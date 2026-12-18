"""Detector tests: fixtures are trimmed real control trajectories plus constructed workspace-read cases."""

import json
import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from evals.detect import verdict

FIXTURES = Path(__file__).parent / "fixtures"
SKILL_DIRS = {"opencode": ".config/opencode/skills", "droid": ".agents/skills", "claude-code": ".claude/skills", "codex": ".agents/skills"}


def fixture(host: str, control: str) -> Path:
    return FIXTURES / f"{host}-{control}"


class RealControls(unittest.TestCase):
    def check(self, host, control, loaded, evidence=None, disagreements=0):
        got = verdict(fixture(host, control), host)
        self.assertEqual(got["loaded"], loaded)
        if evidence:
            self.assertEqual(got["evidence"], evidence)
        self.assertEqual(len(got["disagreements"]), disagreements)
        self.assertEqual(got["workspace_skill_reads"], [])
        self.assertEqual(got["failed_lookups"], [])

    def test_opencode_use_by_name(self):
        self.check("opencode", "use-by-name", ["dev-fix"], {"dev-fix": "skill tool call"})

    def test_opencode_use_by_file(self):
        self.check("opencode", "use-by-file", ["dev-fix"], {"dev-fix": "read of SKILL.md"})

    def test_opencode_no_skill(self):
        self.check("opencode", "no-skill", [])

    def test_droid_use_by_name_is_invisible_to_the_audit(self):
        got = verdict(fixture("droid", "use-by-name"), "droid")
        self.assertEqual(got["evidence"], {"dev-fix": "Skill tool call"})
        self.assertEqual(got["audit_loads"], [])
        self.assertIn("opens no skill file", got["disagreements"][0]["cause"])

    def test_droid_use_by_file(self):
        self.check("droid", "use-by-file", ["dev-fix"], {"dev-fix": "Read of SKILL.md"})

    def test_droid_no_skill(self):
        self.check("droid", "no-skill", [])

    def test_droid_use_inside_script(self):
        # Droid Script tool: every call goes through Script, two of them `tools.Skill(...)`.
        got = verdict(fixture("droid", "use-in-script"), "droid")
        self.assertEqual(got["evidence"], {"dev-fix": "Script: Skill tool call", "lint-python": "Script: Skill tool call"})
        self.assertEqual(got["first_load"]["calls_before"], 0)
        self.assertEqual(got["failed_lookups"], [])
        self.assertEqual(got["workspace_skill_reads"], [])

    def test_claude_code_use_by_name_is_invisible_to_the_audit(self):
        got = verdict(fixture("claude-code", "use-by-name"), "claude-code")
        self.assertEqual(got["evidence"], {"dev-fix": "Skill tool call"})
        self.assertEqual(got["audit_loads"], [])
        self.assertIn("opens no skill file", got["disagreements"][0]["cause"])

    def test_claude_code_use_by_file(self):
        self.check("claude-code", "use-by-file", ["dev-fix"], {"dev-fix": "Read of SKILL.md"})

    def test_claude_code_no_skill(self):
        self.check("claude-code", "no-skill", [])

    def test_codex_use_by_name_reads_the_file_through_the_shell(self):
        self.check("codex", "use-by-name", ["dev-fix"], {"dev-fix": "exec_command of SKILL.md"})

    def test_codex_use_by_file(self):
        self.check("codex", "use-by-file", ["dev-fix"], {"dev-fix": "exec_command of SKILL.md"})

    def test_codex_no_skill(self):
        self.check("codex", "no-skill", [])

    def test_startup_scan_alone_is_not_a_load(self):
        for host in ("opencode", "droid", "claude-code", "codex"):
            got = verdict(fixture(host, "no-skill"), host)
            self.assertGreater(got["scanned"], 0)  # the scan was observed
            self.assertEqual(got["audit_loads"], [])


class Constructed(unittest.TestCase):
    """An arm A attempt (dev-fix not installed) whose workspace carries the repository's skills."""

    def attempt(self, host, calls, installed=("qa-review",), opens=()):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        agent = Path(tmp.name) / "agent"
        agent.mkdir()
        (agent / "arm-skills.txt").write_text("".join(f"{SKILL_DIRS[host]}/{n}/SKILL.md\n" for n in installed))
        (agent / "skill-opens.log").write_text("".join(f"{t} OPEN /root/{SKILL_DIRS[host]}/{n}/SKILL.md\n" for t, n in opens))
        if host == "opencode":
            events = [{"type": "step_start", "timestamp": 1000000}]
            events += [{"type": "tool_use", "timestamp": 1001000 + i, "part": {"type": "tool", "tool": t, "state": {"input": p}}} for i, (t, p) in enumerate(calls)]
            (agent / "opencode.txt").write_text("".join(json.dumps(e) + "\n" for e in events))
        elif host == "droid":
            events = [{"type": "system", "subtype": "init", "cwd": "/app"}]
            events += [{"type": "tool_call", "toolName": t, "parameters": p, "timestamp": 1001000 + i} for i, (t, p) in enumerate(calls)]
            (agent / "droid.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))
        elif host == "claude-code":
            events = [{"type": "system", "subtype": "init", "cwd": "/app"}]
            events += [{"type": "assistant", "timestamp": f"1970-01-01T00:16:41.{i:03d}Z", "message": {"content": [{"type": "tool_use", "name": t, "input": p}]}} for i, (t, p) in enumerate(calls)]
            (agent / "claude.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))
        else:
            events = [{"timestamp": "1970-01-01T00:16:40.000Z", "type": "turn_context", "payload": {"cwd": "/app"}}]
            events += [{"timestamp": f"1970-01-01T00:16:41.{i:03d}Z", "type": "response_item", "payload": {"type": "function_call", "name": t, "arguments": json.dumps(p)}} for i, (t, p) in enumerate(calls)]
            (agent / "codex-sessions").mkdir()
            (agent / "codex-sessions" / "rollout-x.jsonl").write_text("".join(json.dumps(e) + "\n" for e in events))
        return Path(tmp.name)

    def test_claude_code_workspace_read_is_not_a_load(self):
        got = verdict(self.attempt("claude-code", [("Read", {"file_path": "/app/skills/dev-fix/SKILL.md"})]), "claude-code")
        self.assertEqual(got["loaded"], [])
        self.assertEqual(got["workspace_skill_reads"], [{"tool": "Read", "path": "/app/skills/dev-fix/SKILL.md"}])

    def test_codex_relative_workspace_read_is_not_a_load(self):
        call = ("exec_command", {"cmd": "sed -n '1,40p' skills/dev-fix/SKILL.md", "workdir": "/app"})
        got = verdict(self.attempt("codex", [call]), "codex")
        self.assertEqual(got["loaded"], [])
        self.assertEqual(got["workspace_skill_reads"], [{"tool": "exec_command", "path": "/app/skills/dev-fix/SKILL.md"}])

    def test_codex_read_of_the_installed_file_is_a_load(self):
        call = ("exec_command", {"cmd": "cat /root/.agents/skills/qa-review/SKILL.md", "workdir": "/app"})
        got = verdict(self.attempt("codex", [call], opens=[(1002.0, "qa-review")]), "codex")
        self.assertEqual(got["loaded"], ["qa-review"])

    def test_opencode_workspace_read_is_not_a_load(self):
        got = verdict(self.attempt("opencode", [("read", {"filePath": "/app/skills/dev-fix/SKILL.md"})]), "opencode")
        self.assertEqual(got["loaded"], [])
        self.assertEqual(got["workspace_skill_reads"], [{"tool": "read", "path": "/app/skills/dev-fix/SKILL.md"}])
        self.assertEqual(got["disagreements"], [])

    def test_droid_relative_workspace_command_is_not_a_load(self):
        got = verdict(self.attempt("droid", [("Execute", {"command": "cat skills/dev-fix/SKILL.md"})]), "droid")
        self.assertEqual(got["loaded"], [])
        self.assertEqual(got["workspace_skill_reads"], [{"tool": "Execute", "path": "/app/skills/dev-fix/SKILL.md"}])

    def test_first_load_is_the_earliest_load_and_counts_the_calls_before_it(self):
        calls = [("Read", {"file_path": "/app/README.md"}), ("Bash", {"command": "ls"}), ("Skill", {"skill": "qa-review"}), ("Skill", {"skill": "qa-review"})]
        got = verdict(self.attempt("claude-code", calls), "claude-code")
        self.assertEqual(got["first_load"], {"ts": 1001.002, "calls_before": 2})

    def test_first_loads_give_each_skills_own_first_load(self):
        calls = [("Skill", {"skill": "qa-review"}), ("Bash", {"command": "ls"}), ("Skill", {"skill": "dev-fix"}), ("Skill", {"skill": "qa-review"})]
        got = verdict(self.attempt("claude-code", calls, installed=("qa-review", "dev-fix")), "claude-code")
        self.assertEqual(got["first_loads"], {"qa-review": {"ts": 1001.0, "calls_before": 0}, "dev-fix": {"ts": 1001.002, "calls_before": 2}})
        self.assertEqual(got["first_load"], got["first_loads"]["qa-review"])

    def test_no_load_has_no_first_load(self):
        got = verdict(self.attempt("claude-code", [("Read", {"file_path": "/app/skills/dev-fix/SKILL.md"})]), "claude-code")
        self.assertIsNone(got["first_load"])

    def test_skill_tool_for_an_uninstalled_skill_is_a_failed_lookup(self):
        for host, tool, key in (("opencode", "skill", "name"), ("droid", "Skill", "skill"), ("claude-code", "Skill", "skill")):
            got = verdict(self.attempt(host, [(tool, {key: "dev-fix"})]), host)
            self.assertEqual(got["loaded"], [])
            self.assertEqual(got["failed_lookups"], [{"tool": tool, "name": "dev-fix"}])

    def test_installed_file_read_through_home_is_a_load(self):
        for host, tool, key in (("opencode", "bash", "command"), ("droid", "Execute", "command")):
            path = f"~/{SKILL_DIRS[host]}/qa-review/SKILL.md"
            got = verdict(self.attempt(host, [(tool, {key: f"head -5 {path}"})], opens=[(1002.0, "qa-review")]), host)
            self.assertEqual(got["loaded"], ["qa-review"])
            self.assertEqual(got["workspace_skill_reads"], [])

    def test_a_catalogue_rescan_is_one_disagreement_not_loads(self):
        names = [f"s{i}" for i in range(8)]
        opens = [(1002.0 + i / 100, n) for i, n in enumerate(names)]
        got = verdict(self.attempt("claude-code", [("Bash", {"command": "true"})], installed=names, opens=opens), "claude-code")
        self.assertEqual(got["loaded"], [])
        self.assertEqual(len(got["disagreements"]), 1)
        self.assertIn("catalogue rescan", got["disagreements"][0]["cause"])

    def test_droid_read_inside_script_is_a_load(self):
        script = "const r = await tools.Read( { file_path: '/root/.agents/skills/qa-review/SKILL.md' } ); text(r);"
        got = verdict(self.attempt("droid", [("Script", {"script": script})], opens=[(1002.0, "qa-review")]), "droid")
        self.assertEqual(got["evidence"], {"qa-review": "Script: Read of SKILL.md"})
        self.assertEqual(got["disagreements"], [])

    def test_leading_cd_resolves_a_relative_installed_path(self):
        command = f"cd /root/{SKILL_DIRS['droid']}/qa-review && cat SKILL.md"
        self.assertEqual(verdict(self.attempt("droid", [("Execute", {"command": command})]), "droid")["loaded"], ["qa-review"])

    def test_droid_script_ignores_non_code_calls_and_keeps_template_interpolations(self):
        script = "\n".join([
            "// @input: patch <<'PATCH'",
            "*** Begin Patch",
            "*** Update File: /app/notes.js",
            "+tools.Skill({skill: \"qa-review\"});",
            "+tools.Read({file_path: \"/root/.agents/skills/qa-review/SKILL.md\"});",
            "PATCH",
            "  // @input: patch2 <<'EOF'",
            "+tools.Skill({skill: \"qa-review\"});",
            "EOF",
            "// tools.Skill({skill: \"qa-review\"})",
            "/* tools.Read({file_path: \"/root/.agents/skills/qa-review/SKILL.md\"}) */",
            "const msg = \"tools.Skill({skill: 'qa-review'})\";",
            "my_tools.Skill({skill: 'qa-review'});",
            "obj.tools.Skill({skill: 'qa-review'});",
            "await tools.ApplyPatch(inputs.patch);",
            "await tools.Execute({command: `echo \"tools.Skill({skill: 'qa-review'})\" ${await tools.Read({file_path: '/root/.agents/skills/dev-fix/SKILL.md'})}`});",
        ])
        got = verdict(
            self.attempt("droid", [("Script", {"script": script})], installed=("qa-review", "dev-fix"), opens=[(1002.0, "dev-fix")]),
            "droid",
        )
        self.assertEqual(got["loaded"], ["dev-fix"])
        self.assertEqual(got["evidence"], {"dev-fix": "Script: Read of SKILL.md"})
        self.assertEqual(got["failed_lookups"], [])
        self.assertEqual(got["first_load"], {"ts": 1001.0, "calls_before": 2})

    def test_droid_script_handles_regex_literals_without_desync_or_false_calls(self):
        script = "\n".join([
            r"""const r1 = /'"{}\/tools\.Skill(\{skill: 'qa-review'\})/g;""",
            r"""const r2 = /[/'")}]/g.test(line);""",
            r"""if (a / b) /['"{}]/.test(s);""",
            r"""function fn() { return /['"]tools\.Skill(\{skill:'qa-review'\})/.test(s); }""",
            r"""const ratio = (a + b) / 2 + arr[0] / 2 + x++ / 2 + obj.return / 2 + tools.Execute({command: 'true'}) / 2;""",
            r"""const ratio2 = a / b / c;""",
            r"""obj?.tools.Skill({skill: 'qa-review'});""",
            r"""const t = `prefix ${/['}]/g.test(s)} suffix`;""",
            r"""await tools.Execute({command: 'true', note: /\)['"{}]/});""",
            r"""const res = [...tools.Read({file_path: '/root/.agents/skills/dev-fix/SKILL.md'})];""",
        ])
        got = verdict(
            self.attempt("droid", [("Script", {"script": script})], installed=("qa-review", "dev-fix"), opens=[(1002.0, "dev-fix")]),
            "droid",
        )
        self.assertEqual(got["loaded"], ["dev-fix"])
        self.assertEqual(got["evidence"], {"dev-fix": "Script: Read of SKILL.md"})
        self.assertEqual(got["failed_lookups"], [])
        self.assertEqual(got["first_load"], {"ts": 1001.0, "calls_before": 2})

    def test_droid_script_does_not_treat_division_after_values_as_regex(self):
        script = "\n".join([
            "const a = (x + y) / 2 + tools.Execute({command: '1'}).len / 2;",
            "const b = arr[0] / 2 + tools.Execute({command: '2'}).len / 2;",
            "const c = x++ / 2 + tools.Execute({command: '3'}).len / 2;",
            "const d = obj.return / 2 + tools.Read({file_path: '/root/.agents/skills/dev-fix/SKILL.md'}).len / 2;",
        ])
        got = verdict(
            self.attempt("droid", [("Script", {"script": script})], installed=("dev-fix",), opens=[(1002.0, "dev-fix")]),
            "droid",
        )
        self.assertEqual(got["loaded"], ["dev-fix"])
        self.assertEqual(got["evidence"], {"dev-fix": "Script: Read of SKILL.md"})
        self.assertEqual(got["first_load"], {"ts": 1001.0, "calls_before": 3})

    def test_unresolvable_path_counts_only_with_audit_proof(self):
        command = f"cd /tmp && cd /var && cat {SKILL_DIRS['droid']}/qa-review/SKILL.md"
        calls = [("Execute", {"command": command})]
        without = verdict(self.attempt("droid", calls), "droid")
        self.assertEqual(without["loaded"], [])
        self.assertEqual(len(without["workspace_skill_reads"]), 1)
        self.assertEqual(verdict(self.attempt("droid", calls, opens=[(1002.0, "qa-review")]), "droid")["loaded"], ["qa-review"])

    def test_codex_custom_tool_call_exec_loads_and_negative_control(self):
        with tempfile.TemporaryDirectory() as tmp:
            attempt = Path(tmp)
            agent = attempt / "agent"
            sessions = agent / "codex-sessions"
            sessions.mkdir(parents=True)
            (agent / "arm-skills.txt").write_text(".agents/skills/dev-fix/SKILL.md\n.agents/skills/qa-review/SKILL.md\n")
            (agent / "skill-opens.log").write_text(
                "1000.0 OPEN /root/.agents/skills/dev-fix/SKILL.md\n"
                "1000.1 OPEN /root/.agents/skills/qa-review/SKILL.md\n"
                "1002.0 OPEN /root/.agents/skills/dev-fix/SKILL.md\n"
            )
            rollout = [
                {"timestamp": "1970-01-01T00:16:40.500Z", "type": "turn_context", "payload": {"cwd": "/app"}},
                {
                    "timestamp": "1970-01-01T00:16:41.000Z",
                    "type": "response_item",
                    "payload": {
                        "type": "custom_tool_call",
                        "name": "exec",
                        "input": 'const r = await tools.exec_command({cmd:"ls -la /app",workdir:"/app"}); text(r.output);\n',
                    },
                },
                {
                    "timestamp": "1970-01-01T00:16:42.000Z",
                    "type": "response_item",
                    "payload": {
                        "type": "custom_tool_call",
                        "name": "exec",
                        "input": 'const r = await tools.exec_command({cmd:"cat /root/.agents/skills/dev-fix/SKILL.md",workdir:"/app"}); text(r.output);\n',
                    },
                },
                {
                    "timestamp": "1970-01-01T00:16:43.000Z",
                    "type": "response_item",
                    "payload": {
                        "type": "custom_tool_call",
                        "name": "exec",
                        "input": 'const patch = "*** Begin Patch\\n*** End Patch";\n',
                    },
                },
            ]
            (sessions / "rollout-x.jsonl").write_text("".join(json.dumps(e) + "\n" for e in rollout))
            got = verdict(attempt, "codex")
            self.assertEqual(got["loaded"], ["dev-fix"])
            self.assertEqual(got["evidence"], {"dev-fix": "exec: exec_command of SKILL.md"})
            self.assertEqual(got["audit_loads"], ["dev-fix"])
            self.assertEqual(got["disagreements"], [])
            self.assertEqual(got["first_load"]["calls_before"], 1)

            # Negative control: only non-skill custom_tool_call sets startup_end with no loads or disagreements.
            (sessions / "rollout-x.jsonl").write_text(json.dumps(rollout[0]) + "\n" + json.dumps(rollout[1]) + "\n")
            (agent / "skill-opens.log").write_text("1000.0 OPEN /root/.agents/skills/dev-fix/SKILL.md\n")
            neg = verdict(attempt, "codex")
            self.assertEqual(neg["loaded"], [])
            self.assertEqual(neg["audit_loads"], [])
            self.assertEqual(neg["disagreements"], [])
            self.assertIsNone(neg["first_load"])

    def test_shell_non_read_mentions_do_not_count_as_loads_while_real_readers_do(self):
        installed_path = f"/root/{SKILL_DIRS['codex']}/qa-review/SKILL.md"
        for cmd in (
            f"test -f {installed_path}",
            f"[ -e {installed_path} ]",
            f"ls -l {installed_path}",
            f"stat {installed_path}",
            f"echo {installed_path}",
            f"realpath {installed_path}",
            f"cd /root/{SKILL_DIRS['codex']}/qa-review && ls -l SKILL.md",
            "ls -l /app/skills/dev-fix/SKILL.md",
            f"python3 -c 'import sys; print(sys.argv[1])' {installed_path}",
            f"python3 -c 'print(\"{installed_path}\")'",
            f"find {installed_path} -type f",
            f"git status {installed_path}",
        ):
            got = verdict(self.attempt("codex", [("exec_command", {"cmd": cmd, "workdir": "/app"})]), "codex")
            self.assertEqual(got["loaded"], [], f"non-read command should not count as load: {cmd}")
            self.assertEqual(got["workspace_skill_reads"], [], f"non-read command should not count as workspace read: {cmd}")

        for cmd in (
            f"cat {installed_path}",
            f"sed -n '1,40p' {installed_path}",
            f"head -5 {installed_path}",
            f"tail -n 20 {installed_path}",
            f"nl {installed_path}",
            f"awk '1' {installed_path}",
            f"rg '.' {installed_path}",
            f"python3 -c \"print(open('{installed_path}').read())\"",
            f"find {installed_path} -type f -exec cat '{{}}' +",
            f"git diff --no-index /dev/null {installed_path}",
            f"cat < {installed_path}",
            f"bash -lc 'cat {installed_path}'",
            f"test -f {installed_path} && cat {installed_path}",
            f"cd /root/{SKILL_DIRS['codex']}/qa-review && cat SKILL.md",
        ):
            got = verdict(self.attempt("codex", [("exec_command", {"cmd": cmd, "workdir": "/app"})], opens=[(1002.0, "qa-review")]), "codex")
            self.assertEqual(got["loaded"], ["qa-review"], f"real reader should count as load: {cmd}")

        # Without inotify open, find -exec cat and git diff still recognize content reading; script print does not.
        for cmd in (
            f"find {installed_path} -type f -exec cat '{{}}' +",
            f"git diff --no-index /dev/null {installed_path}",
        ):
            got = verdict(self.attempt("codex", [("exec_command", {"cmd": cmd, "workdir": "/app"})]), "codex")
            self.assertEqual(got["loaded"], ["qa-review"], f"reader command without audit open should still count: {cmd}")
        got_py_print = verdict(
            self.attempt("codex", [("exec_command", {"cmd": f"python3 -c 'import sys; print(sys.argv[1])' {installed_path}", "workdir": "/app"})], opens=[(1002.0, "qa-review")]),
            "codex",
        )
        # Unknown/ambiguous inline scripts only fall back to audit when opened; without open, rejected above.
        self.assertEqual(got_py_print["loaded"], ["qa-review"])

        unknown = f"myprobe {installed_path}"
        self.assertEqual(verdict(self.attempt("codex", [("exec_command", {"cmd": unknown, "workdir": "/app"})]), "codex")["loaded"], [])
        self.assertEqual(verdict(self.attempt("codex", [("exec_command", {"cmd": unknown, "workdir": "/app"})], opens=[(1002.0, "qa-review")]), "codex")["loaded"], ["qa-review"])

    def test_positive_control_verifiers_match_current_dev_fix_body_only_heading(self):
        repo_root = Path(__file__).resolve().parents[2]
        skill_text = (repo_root / "skills" / "dev-fix" / "SKILL.md").read_text()
        assert skill_text.startswith("---\n")
        _, frontmatter, body = skill_text.split("---\n", 2)
        heading_match = re.search(r"^## (Phase 2: .+)$", body, re.MULTILINE)
        self.assertIsNotNone(heading_match, "skills/dev-fix/SKILL.md must declare a Phase 2 heading")
        current_heading = heading_match.group(1).strip()
        self.assertNotIn(current_heading, frontmatter, "Phase 2 heading must stay body-only")
        obsolete_heading = "Phase 2: Lock Regression Test & Original Case"
        self.assertNotEqual(current_heading, obsolete_heading)

        for control in ("use-by-name", "use-by-file"):
            instruction = (repo_root / "evals" / "scenarios" / "controls" / control / "instruction.md").read_text()
            test_sh = repo_root / "evals" / "scenarios" / "controls" / control / "tests" / "test.sh"
            self.assertIn("Phase 2", instruction)

            cases = [
                ("current heading", f"{current_heading}\n", "1"),
                ("current heading with markdown prefix", f"## {current_heading}\r\n", "1"),
                ("obsolete heading", f"{obsolete_heading}\n", "0"),
                ("unrelated answer", "Unrelated answer\n", "0"),
                ("multi-line body dump", f"## {current_heading}\nExtra line\n", "0"),
                ("missing control file", None, "0"),
            ]
            for label, content, want in cases:
                with tempfile.TemporaryDirectory() as tmp:
                    control_file = Path(tmp) / "CONTROL.txt"
                    reward_file = Path(tmp) / "verifier" / "reward.txt"
                    if content is not None:
                        control_file.write_text(content)
                    env = {**os.environ, "CONTROL_FILE": str(control_file), "REWARD_FILE": str(reward_file)}
                    res = subprocess.run(["bash", str(test_sh)], env=env, capture_output=True, text=True, check=False)
                    self.assertEqual(res.returncode, 0, f"{control} ({label}) exited {res.returncode}: {res.stderr}")
                    self.assertEqual(reward_file.read_text().strip(), want, f"{control} ({label})")

    def test_f009_non_root_home_resolved_from_arm_home_or_audit_events(self):
        for with_arm_home in (True, False):
            with tempfile.TemporaryDirectory() as tmp:
                attempt = Path(tmp)
                agent = attempt / "agent"
                sessions = agent / "codex-sessions"
                sessions.mkdir(parents=True)
                if with_arm_home:
                    (agent / "arm-home.txt").write_text("/home/appuser\n")
                (agent / "arm-skills.txt").write_text(".agents/skills/dev-fix/SKILL.md\n")
                (agent / "skill-opens.log").write_text(
                    "1000.0 OPEN /home/appuser/.agents/skills/dev-fix/SKILL.md\n"
                    "1002.0 OPEN /home/appuser/.agents/skills/dev-fix/SKILL.md\n"
                )
                rollout = [
                    {"timestamp": "1970-01-01T00:16:40.500Z", "type": "turn_context", "payload": {"cwd": "/app"}},
                    {
                        "timestamp": "1970-01-01T00:16:41.000Z",
                        "type": "response_item",
                        "payload": {"type": "function_call", "name": "exec_command", "arguments": json.dumps({"cmd": "ls -la /app"})},
                    },
                    {
                        "timestamp": "1970-01-01T00:16:42.000Z",
                        "type": "response_item",
                        "payload": {"type": "function_call", "name": "exec_command", "arguments": json.dumps({"cmd": "cat $HOME/.agents/skills/dev-fix/SKILL.md"})},
                    },
                ]
                (sessions / "rollout-x.jsonl").write_text("".join(json.dumps(e) + "\n" for e in rollout))
                got = verdict(attempt, "codex")
                self.assertEqual(got["loaded"], ["dev-fix"], f"with_arm_home={with_arm_home}")
                self.assertEqual(got["workspace_skill_reads"], [], f"with_arm_home={with_arm_home}")

    def test_codex_write_stdin_chars_counts_as_skill_load(self):
        installed_path = f"/root/{SKILL_DIRS['codex']}/dev-fix/SKILL.md"
        attempt = self.attempt("codex", [("write_stdin", {"session_id": 1, "chars": f"cat {installed_path}\n"})], installed=("dev-fix",))
        got = verdict(attempt, "codex")
        self.assertEqual(got["loaded"], ["dev-fix"])
        self.assertEqual(got["evidence"], {"dev-fix": "write_stdin of SKILL.md"})


if __name__ == "__main__":
    unittest.main()
