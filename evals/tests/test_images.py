import tempfile
import tomllib
import unittest
from pathlib import Path

from evals.images import BENCH_HOSTS, HOST_BASE, bench_layer, scenario_tag, task_image, write_task

HOST = {"host": "droid", "tag": "sq-host/droid:1"}
CONFIG = '[metadata]\nx = 1\n\n[agent]\ntimeout_sec = 900.0\n\n[environment]\ncpus = 1\n'


def template(root: Path, name: str, own_environment: bool) -> Path:
    task = root / name
    task.mkdir()
    (task / "task.toml").write_text(CONFIG)
    (task / "instruction.md").write_text("Use {skill_file}.")
    if own_environment:
        (task / "environment").mkdir()
        (task / "environment" / "Dockerfile").write_text("FROM x\n")
    return task


class WriteTaskTests(unittest.TestCase):
    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self.root = Path(self._tmp.name)
        self.addCleanup(self._tmp.cleanup)

    def test_task_without_environment_runs_on_the_host_image(self):
        dest = write_task(template(self.root, "plain", False), HOST, self.root / "out", {"skill_file": "/s"})
        self.assertIn('docker_image = "sq-host/droid:1"', (dest / "task.toml").read_text())
        self.assertEqual((dest / "instruction.md").read_text(), "Use /s.")

    def test_agent_timeout_is_set_in_the_copy_and_never_in_the_template(self):
        source = template(self.root, "plain", False)
        dest = write_task(source, HOST, self.root / "out", None, None, 1200)
        self.assertIn("[agent]\ntimeout_sec = 1200.0", (dest / "task.toml").read_text())
        self.assertIn("timeout_sec = 900.0", (source / "task.toml").read_text())

    def test_f011_agent_timeout_handles_comment_and_blank_lines_under_table_header(self):
        cases = [
            ("commented", '[metadata]\nx = 1\n\n[agent] # agent timeout settings\n# comment before key\n\ntimeout_sec = 600.0\n\n[environment]\ncpus = 1\n', 1500),
            ("scientific-override", '[agent]\ntimeout_sec = 9e2\n\n[environment]\ncpus = 1\n', 1500),
            ("scientific-retain", '[agent]\ntimeout_sec = 9e2\n\n[environment]\ncpus = 1\n', 900.0),
            ("underscores", '[agent]\ntimeout_sec = 1_200.0\n\n[environment]\ncpus = 1\n', 1500),
            ("indented", '  [agent]\n    timeout_sec = 900.0 # inline note\n[environment]\ncpus = 1\n', 1500),
        ]
        for name, toml_text, target_timeout in cases:
            source = template(self.root, name, False)
            (source / "task.toml").write_text(toml_text)
            dest = write_task(source, HOST, self.root / f"out-{name}", None, None, target_timeout)
            rendered = (dest / "task.toml").read_text()
            parsed = tomllib.loads(rendered)
            self.assertEqual(parsed["agent"]["timeout_sec"], float(target_timeout), msg=f"{name}: {rendered}")
            if name == "indented":
                self.assertIn("# inline note", rendered)

    def test_task_with_environment_runs_on_its_prebuilt_image_and_drops_the_dockerfile(self):
        source = template(self.root, "own", True)
        dest = write_task(source, HOST, self.root / "out", None, scenario_tag(source, "droid"))
        self.assertIn('docker_image = "sq-scn/own:droid"', (dest / "task.toml").read_text())
        self.assertFalse((dest / "environment").exists())
        self.assertTrue((source / "environment" / "Dockerfile").exists())

    def test_task_with_environment_refuses_to_run_without_its_image(self):
        with self.assertRaises(ValueError):
            write_task(template(self.root, "own", True), HOST, self.root / "out")

    def test_a_task_that_names_its_published_image_runs_on_the_built_one_instead(self):
        source = template(self.root, "bench", True)
        (source / "task.toml").write_text(CONFIG.replace("[environment]\n", '[environment]\ndocker_image = "vendor/bench:1"\n'))
        text = (write_task(source, HOST, self.root / "out", None, scenario_tag(source, "droid")) / "task.toml").read_text()
        self.assertEqual(text.count("docker_image"), 1)
        self.assertIn('docker_image = "sq-scn/bench:droid"', text)
        with self.assertRaises(ValueError):  # the published image has no host CLI in it
            write_task(source, HOST, self.root / "out2")


class TaskImageTests(unittest.TestCase):
    def test_a_task_that_names_only_its_published_image_runs_on_its_scenario_image(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            plain, own, bench = template(root, "plain", False), template(root, "own", True), template(root, "bench", False)
            (bench / "task.toml").write_text(CONFIG.replace("[environment]\n", '[environment]\ndocker_image = "vendor/bench:1"\n'))
            self.assertIsNone(task_image(plain, "droid"))
            self.assertEqual(task_image(own, "droid"), scenario_tag(own, "droid"))
            self.assertEqual(task_image(bench, "droid"), scenario_tag(bench, "droid"))
            write_task(bench, HOST, root / "out", None, task_image(bench, "droid"))  # the pair the cohort passes no longer raises

    def test_an_image_the_verifier_table_names_stays_the_verifiers(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            verifier = '[verifier.environment]\ndocker_image = "vendor/verifier:1"\n\n'
            only, both = template(root, "only", False), template(root, "both", False)
            (only / "task.toml").write_text(verifier + CONFIG)
            (both / "task.toml").write_text(verifier + CONFIG.replace("[environment]\n", '[environment]\ndocker_image = "vendor/bench:1"\n'))
            self.assertIsNone(task_image(only, "droid"))
            self.assertEqual(task_image(both, "droid"), scenario_tag(both, "droid"))
            for source, image in ((only, HOST["tag"]), (both, scenario_tag(both, "droid"))):
                dest = write_task(source, HOST, root / f"{source.name}-out", None, task_image(source, "droid"))
                config = tomllib.loads((dest / "task.toml").read_text())
                self.assertEqual(config["environment"]["docker_image"], image)
                self.assertEqual(config["verifier"]["environment"]["docker_image"], "vendor/verifier:1")

    def test_benchmark_tasks_allow_bench_hosts_only_while_shared_base_scenarios_allow_all_hosts(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            plain = template(root, "plain", False)
            bench_img = template(root, "bench_img", False)
            (bench_img / "task.toml").write_text(CONFIG.replace("[environment]\n", '[environment]\ndocker_image = "vendor/bench:1"\n'))
            bench_df = template(root, "bench_df", True)  # FROM x (non-HOST_BASE)
            first_party = template(root, "first_party", True)
            (first_party / "environment" / "Dockerfile").write_text(f"FROM {HOST_BASE}\n")

            all_hosts = ("opencode", "droid", "claude-code", "codex")
            for host in all_hosts:
                self.assertIsNone(task_image(plain, host))
                self.assertEqual(task_image(first_party, host), scenario_tag(first_party, host))
            for task in (bench_img, bench_df):
                for host in BENCH_HOSTS:
                    self.assertEqual(task_image(task, host), scenario_tag(task, host))
                for host in set(all_hosts) - set(BENCH_HOSTS):
                    with self.assertRaises(ValueError, msg=f"{task.name} on {host}"):
                        task_image(task, host)


class BenchLayerTests(unittest.TestCase):
    def test_root_or_unset_user_emits_no_user_directives(self):
        for user in ("", "0", "root", "0:0", "root:root"):
            dockerfile = bench_layer("vendor/bench:1", HOST, user=user)
            self.assertNotIn("USER ", dockerfile, msg=f"unexpected USER for {user!r}")

    def test_non_root_user_runs_install_as_root_and_restores_user(self):
        codex_host = {"host": "codex", "tag": "sq-host/codex:1"}
        for host, user in ((HOST, "1000:1000"), (codex_host, "appuser")):
            lines = bench_layer("vendor/bench:1", host, user=user).splitlines()
            self.assertEqual(lines[0], "FROM vendor/bench:1")
            self.assertEqual(lines[1], "USER root")
            if host["host"] == "codex":
                self.assertTrue(any(line.startswith("COPY --from=sq-host/codex:1 ") for line in lines))
            run_idx = next(i for i, line in enumerate(lines) if line.startswith("RUN "))
            self.assertLess(1, run_idx)
            self.assertEqual(lines[run_idx + 1], f"USER {user}")

    def test_bench_layer_installs_ca_certificates_for_minimal_images(self):
        codex_host = {"host": "codex", "tag": "sq-host/codex:1"}
        for host in (HOST, codex_host):
            dockerfile = bench_layer("vendor/bench:1", host)
            self.assertIn("ca-certificates", dockerfile)


if __name__ == "__main__":
    unittest.main()
