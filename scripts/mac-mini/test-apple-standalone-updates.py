import importlib.util
import subprocess
import unittest
from pathlib import Path
from unittest.mock import call, patch

spec = importlib.util.spec_from_file_location("updates", Path(__file__).with_name("apple-standalone-updates.py"))
updates = importlib.util.module_from_spec(spec)
spec.loader.exec_module(updates)


def offer(label, title, version, suffix=""):
    return f"* Label: {label}\n\tTitle: {title}, Version: {version}, Size: 888KiB, Recommended: YES,{suffix}\n"


SAFARI = "Safari27.3TahoeAuto-27.3"
TOOLS = "Command Line Tools for Xcode 26.6"
SAFARI_OFFER = offer(SAFARI, "Safari", "27.3")
TOOLS_OFFER = offer(f"{TOOLS}-26.6", TOOLS, "26.6")
CATALOG = "Software Update Tool\n" + SAFARI_OFFER + TOOLS_OFFER


class StandaloneUpdates(unittest.TestCase):
    def test_select_latest_eligible_per_family(self):
        older = TOOLS_OFFER.replace("26.6", "26.5")
        self.assertEqual(updates.select_offers(older + SAFARI_OFFER + TOOLS_OFFER), [f"{TOOLS}-26.6", SAFARI])

    def test_ignore_unrecognized_or_disruptive_offers(self):
        for listing in (offer("macOS Tahoe 26.7.4-25G429", "macOS Tahoe", "26.7.4"),
                        SAFARI_OFFER.rstrip() + " Action: restart,\n",
                        TOOLS_OFFER + " Action: shutdown,\n",
                        SAFARI_OFFER.replace("YES", "NO"),
                        TOOLS_OFFER.replace("26.6-", "26.7-"),
                        SAFARI_OFFER.replace("Size:", "New Field:"),
                        "No new software available."):
            with self.subTest(listing=listing):
                self.assertEqual(updates.select_offers(listing), [])

    def test_install_only_exact_labels_and_defer_if_runner_starts(self):
        with patch.object(subprocess, "check_output", return_value=CATALOG), patch.object(updates, "busy", side_effect=[False, True]), patch.object(subprocess, "run") as run:
            updates.update(False)
            self.assertEqual(run.call_args_list, [call([updates.SOFTWAREUPDATE, "--install", SAFARI], check=True)])

    def test_busy_checks_worker_and_native_build(self):
        with patch.object(subprocess, "check_output", return_value="/runner/bin/Runner.Worker"), patch.object(subprocess, "run") as match:
            self.assertTrue(updates.busy())
            match.assert_not_called()
        for code in (0, 1, 2):
            with patch.object(subprocess, "check_output", return_value="/bin/sh"), patch.object(subprocess, "run", return_value=subprocess.CompletedProcess("pgrep", code)):
                if code == 2:
                    with self.assertRaises(subprocess.CalledProcessError):
                        updates.busy()
                else:
                    self.assertEqual(updates.busy(), code == 0)

    def test_preview_never_installs(self):
        with patch.object(subprocess, "check_output", return_value=CATALOG), patch.object(subprocess, "run") as run:
            updates.update(True)
            run.assert_not_called()

    def test_install_failure_stops_the_run(self):
        failure = subprocess.CalledProcessError(1, ["softwareupdate"])
        with patch.object(subprocess, "check_output", return_value=CATALOG), patch.object(updates, "busy", return_value=False), patch.object(subprocess, "run", side_effect=failure), self.assertRaises(subprocess.CalledProcessError):
            updates.update(False)


if __name__ == "__main__":
    unittest.main()
