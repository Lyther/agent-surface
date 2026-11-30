"""offline() and gateway_forwarder() report a setup that failed as that failure even when their teardown then fails the same way, and still
fail an attempt whose teardown fails after its block.

SUBSTITUTE_JUSTIFICATION
- replaces: the Docker CLI: the runs in the attempt's network namespace (`agents._in_netns`) and the forwarder's own `docker run` and `docker rm`
- necessity: the assertions need a setup and a teardown that both fail, as with a missing image or an unreachable Docker daemon; removing the
  lab image or stopping the shared lab host's daemon is destructive, and real containers cannot produce it deterministically
- real-proof: each Codex attempt's `offline.txt` and `forwarder.txt` record the real rules, proofs and removals
The exit codes and messages are the Docker 29.5 CLI's: `docker run` of a missing image exits 125, and both commands exit 1 without a daemon.
"""

import asyncio
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from evals import agents

ENV = {"LAB_GATEWAY_URL": "http://192.0.2.1:4000", "LAB_GATEWAY_KEY": "sk-teardown-test"}
NO_DAEMON = b"failed to connect to the docker API at unix:///var/run/docker.sock; check if the path is correct and if the daemon is running"


class Stdin:
    def write(self, data):
        pass

    async def drain(self):
        pass

    def close(self):
        pass


class NoDaemon:
    """A docker command without a daemon: it exits 1."""

    returncode = 1
    stdin = Stdin()

    async def wait(self):
        return 1

    async def communicate(self):
        return b"", NO_DAEMON


async def docker_without_daemon(*args, **kwargs):
    return NoDaemon()


def netns(codes: dict):
    async def run(container, script, *args):
        return codes[script], "docker: substitute output\n"
    return run


def notes(error: BaseException) -> list[str]:
    return getattr(error, "__notes__", [])


class TeardownTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.log = Path(tmp.name) / "log.txt"

    def run_block(self, manager, error: BaseException | None = None):
        async def go():
            async with manager:
                if error is not None:
                    raise error
        asyncio.run(go())

    def offline_with(self, codes: dict, error: BaseException | None = None) -> BaseException:
        with mock.patch.dict(os.environ, ENV), mock.patch.object(agents, "_in_netns", netns(codes)):
            with self.assertRaises(BaseException) as caught:
                self.run_block(agents.offline("c0ffee", self.log), error)
        return caught.exception

    def test_offline_without_its_image_reports_the_failed_rules_and_notes_the_failed_removal(self):
        failure = self.offline_with({agents.OFFLINE_ON: 125, agents.OFFLINE_OFF: 125})
        self.assertIn("offline rules or their proof failed (exit 125)", str(failure))
        self.assertEqual(notes(failure), ["offline rules were not removed (exit 125); see log.txt"])

    def test_offline_fails_an_attempt_whose_rules_stay_after_a_clean_block(self):
        failure = self.offline_with({agents.OFFLINE_ON: 0, agents.OFFLINE_OFF: 4})
        self.assertEqual(str(failure), "offline rules were not removed (exit 4); see log.txt")

    def test_offline_reports_rules_that_stay_after_a_failed_block_over_the_block_failure(self):
        ended = RuntimeError("codex exec exited 1")
        failure = self.offline_with({agents.OFFLINE_ON: 0, agents.OFFLINE_OFF: 4}, ended)
        self.assertEqual(str(failure), "offline rules were not removed (exit 4); see log.txt")
        self.assertIs(failure.__context__, ended)

    def test_forwarder_without_a_daemon_reports_the_failed_proof_and_notes_the_failed_removal(self):
        with mock.patch.dict(os.environ, ENV), mock.patch.object(agents, "_in_netns", netns({agents.FORWARDER_PROOF: 1})), \
                mock.patch.object(agents.asyncio, "create_subprocess_exec", docker_without_daemon):
            with self.assertRaises(RuntimeError) as caught:
                self.run_block(agents.gateway_forwarder("c0ffee", self.log))
        self.assertIn("the gateway forwarder or its proof failed (exit 1)", str(caught.exception))
        self.assertEqual(notes(caught.exception), [f"the gateway forwarder sq-forwarder-c0ffee was not removed: {NO_DAEMON.decode()}"])

    def test_forwarder_does_not_hang_waiting_on_live_run_when_rm_fails(self):
        killed = []

        class LiveForwarder:
            returncode = None
            stdin = Stdin()

            def __init__(self):
                self._done = asyncio.Event()

            def kill(self):
                killed.append(True)
                self.returncode = -9
                self._done.set()

            async def wait(self):
                await self._done.wait()
                return self.returncode

        class FailedRm:
            returncode = 1

            async def communicate(self):
                return b"", b"permission denied"

        async def spawn(*args, **kwargs):
            return LiveForwarder() if args[1] == "run" else FailedRm()

        for proof_code in (0, 1):
            killed.clear()
            with mock.patch.dict(os.environ, ENV), mock.patch.object(agents, "_in_netns", netns({agents.FORWARDER_PROOF: proof_code})), \
                    mock.patch.object(agents.asyncio, "create_subprocess_exec", spawn):
                with self.assertRaises(RuntimeError) as caught:
                    asyncio.run(asyncio.wait_for(self._enter_and_exit_forwarder(), timeout=2))
            self.assertEqual(killed, [True])
            if proof_code == 0:
                self.assertEqual(str(caught.exception), "the gateway forwarder sq-forwarder-c0ffee was not removed: permission denied")
            else:
                self.assertIn("the gateway forwarder or its proof failed (exit 1)", str(caught.exception))
                self.assertEqual(notes(caught.exception), ["the gateway forwarder sq-forwarder-c0ffee was not removed: permission denied"])

    async def _enter_and_exit_forwarder(self):
        async with agents.gateway_forwarder("c0ffee", self.log):
            pass


if __name__ == "__main__":
    unittest.main()
