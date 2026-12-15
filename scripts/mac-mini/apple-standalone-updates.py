"""Install recommended, reboot-free Safari and Command Line Tools offers."""
import argparse
import os
import re
import subprocess
from pathlib import Path

SOFTWAREUPDATE = "/usr/sbin/softwareupdate"
VERSION = r"[0-9]+(?:\.[0-9]+)*"
# Apple's English listing omits Action for a reboot-free standalone package.
# Require the complete known metadata shape. New fields require review.
DETAILS = re.compile(
    rf"Title: (?P<title>.+?), Version: (?P<version>{VERSION}), "
    r"Size: [0-9]+KiB, Recommended: YES,?"
)
BUSY_PROCESSES = {"Runner.Worker", "clang", "clang++", "swiftc", "swift-frontend", "xcodebuild"}


def select_offers(listing):
    selected = {}
    for block in re.split(r"^\* Label: ", listing, flags=re.MULTILINE)[1:]:
        lines = block.strip().splitlines()
        if len(lines) != 2:
            continue
        label, details = lines
        match = DETAILS.fullmatch(details.strip())
        if not match:
            continue
        title, version = match.groups()
        if title == "Safari" and re.fullmatch(rf"Safari{re.escape(version)}[A-Za-z]*Auto-{re.escape(version)}", label):
            family = "Safari"
        elif title == f"Command Line Tools for Xcode {version}" and label == f"{title}-{version}":
            family = "Command Line Tools"
        else:
            continue
        parts = tuple(map(int, version.split(".")))
        if family not in selected or parts > selected[family][0]:
            selected[family] = (parts, label)
    return [label for _, label in selected.values()]


def busy():
    processes = subprocess.check_output(["/bin/ps", "-axo", "comm="], text=True)
    if any(Path(line.strip()).name in BUSY_PROCESSES for line in processes.splitlines()):
        return True
    # Native CI builds can run for some time before starting a compiler or runner.
    pattern = r"(^|[[:space:]])([^[:space:]]*/)?(puddles-ci|ci[.]mjs)[[:space:]]+build([[:space:]]|$)"
    match = subprocess.run(["/usr/bin/pgrep", "-f", pattern], stdout=subprocess.DEVNULL)
    if match.returncode not in (0, 1):
        match.check_returncode()
    return match.returncode == 0


def update(preview):
    listing = subprocess.check_output([SOFTWAREUPDATE, "--list"], text=True)
    labels = select_offers(listing)
    for label in labels:
        if preview:
            print(f"Eligible: {label}")
            continue
        if busy():
            print("An active build, runner or compiler is using the Mini. Deferring to the next run.")
            return
        print(f"Installing {label}", flush=True)
        subprocess.run([SOFTWAREUPDATE, "--install", label], check=True)
    if not labels:
        print("No eligible standalone update.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--preview", action="store_true", help="list eligible updates")
    os.environ["LC_ALL"] = "C"
    update(parser.parse_args().preview)
