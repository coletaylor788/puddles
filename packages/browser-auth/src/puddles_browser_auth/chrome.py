"""Launch Chrome on the trusted host, then attach to its exact CDP endpoint."""

import json
import re
import shutil
import signal
import sys
import socket
import subprocess
import threading
import time
from pathlib import Path
from urllib.request import ProxyHandler, build_opener


def chrome_executable():
    for path in (Path.home() / "Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
                 Path("/Applications/Google Chrome.app/Contents/MacOS/Google Chrome")):
        if path.is_file():
            return str(path)
    path = shutil.which("google-chrome") or shutil.which("chromium")
    if not path:
        raise RuntimeError("Chrome is unavailable")
    return path


class HostChrome:
    def __init__(self, profile, executable=None, port=9223):
        if isinstance(port, bool) or not isinstance(port, int) or not 1 <= port <= 65535:
            raise ValueError("An explicit nonzero Chrome port is required")
        self.profile = profile
        self.executable = executable
        self.port = port
        self.process = None
        self.reader = None
        self.endpoint = None
        self.ready = threading.Event()

    def arguments(self):
        # Native password manager and credential store are intentionally untouched.
        return [f"--user-data-dir={self.profile}", f"--remote-debugging-port={self.port}",
                "--remote-debugging-address=127.0.0.1", "--no-first-run",
                "--no-default-browser-check", "about:blank"]

    def _read(self):
        # Drain for the full process lifetime. Never retain or log Chrome diagnostics.
        for line in self.process.stderr:
            match = re.search(r"DevTools listening on (ws://127\.0\.0\.1:\d+/devtools/browser/[a-zA-Z0-9-]+)", line)
            if match:
                self.endpoint = match[1]
                self.ready.set()

    def start(self, timeout=30):
        with socket.socket() as probe:
            # Allow a closed browser's TIME_WAIT sockets, never a live listener.
            probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            probe.bind(("127.0.0.1", self.port))
        try:
            self.process = subprocess.Popen(
                [sys.executable, str(Path(__file__).resolve()), "--worker",
                 self.executable or chrome_executable(), *self.arguments()],
                stdin=subprocess.PIPE, stdout=subprocess.DEVNULL,
                stderr=subprocess.PIPE, text=True,
            )
            self.reader = threading.Thread(target=self._read, daemon=True)
            self.reader.start()
            deadline = time.monotonic() + timeout
            opener = build_opener(ProxyHandler({}))
            while time.monotonic() < deadline:
                if self.process.poll() is not None:
                    raise RuntimeError("Owned Chrome exited before attachment")
                if self.ready.wait(0.05):
                    if not self.endpoint.startswith(f"ws://127.0.0.1:{self.port}/"):
                        raise RuntimeError("Owned Chrome announced a different port")
                    try:
                        with opener.open(f"http://127.0.0.1:{self.port}/json/version", timeout=1) as response:
                            version = json.loads(response.read(65536))
                        # The random browser endpoint must come from our child's stderr.
                        if version.get("webSocketDebuggerUrl") == self.endpoint:
                            return self.endpoint
                    except (OSError, ValueError):
                        pass
                    time.sleep(0.05)
            raise TimeoutError("Owned Chrome did not become ready")
        except BaseException:
            self.close()
            raise

    def close(self):
        process = self.process
        if process is None:
            return
        if process.poll() is None:
            # EOF also reaches the worker if this owner exits or is killed.
            process.stdin.close()
            try:
                process.wait(timeout=15)
            except subprocess.TimeoutExpired:
                process.terminate()
                process.wait(timeout=15)
        else:
            process.wait()
        if self.reader:
            self.reader.join(timeout=5)
            if self.reader.is_alive():
                raise RuntimeError("Owned Chrome diagnostic reader remains")
        if not process.stdin.closed:
            process.stdin.close()
        process.stderr.close()
        self.process = self.reader = None


def supervise(arguments):
    """A lifetime pipe closes even on SIGKILL of the owning host process."""
    stopped = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopped.set())
    signal.signal(signal.SIGINT, lambda *_: stopped.set())

    def watch_owner():
        sys.stdin.buffer.read()
        stopped.set()

    threading.Thread(target=watch_owner, daemon=True).start()
    if stopped.is_set():
        return
    child = subprocess.Popen(arguments, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
    try:
        while child.poll() is None and not stopped.wait(0.05):
            pass
    finally:
        if child.poll() is None:
            child.terminate()
            try:
                child.wait(timeout=5)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(timeout=5)
        else:
            child.wait()


if __name__ == "__main__":
    if len(sys.argv) < 4 or sys.argv[1] != "--worker":
        raise SystemExit("Chrome worker requires its owning launcher")
    supervise(sys.argv[2:])
