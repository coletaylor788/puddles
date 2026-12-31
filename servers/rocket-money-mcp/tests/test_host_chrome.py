"""Host-owned startup and shutdown with disposable local processes only."""

import socket
import sys
import textwrap
from pathlib import Path

import pytest
from puddles_browser_auth import BrowserAuth, Site
from puddles_browser_auth.chrome import HostChrome


def unused_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


@pytest.fixture
def fake_chrome(tmp_path):
    script = tmp_path / "chrome"
    script.write_text(f"#!{sys.executable}\n" + textwrap.dedent('''
        import json, sys
        from http.server import BaseHTTPRequestHandler, HTTPServer
        port = int(next(x.split('=', 1)[1] for x in sys.argv if x.startswith('--remote-debugging-port=')))
        endpoint = f'ws://127.0.0.1:{port}/devtools/browser/fixture-owned'
        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *args): pass
            def do_GET(self):
                self.send_response(200); self.end_headers()
                self.wfile.write(json.dumps({'webSocketDebuggerUrl': endpoint}).encode())
        server = HTTPServer(('127.0.0.1', port), Handler)
        print('DevTools listening on ' + endpoint, file=sys.stderr, flush=True)
        server.serve_forever()
    '''))
    script.chmod(0o700)
    return script


def test_owned_start_and_join_preserve_foreign_listener(tmp_path, fake_chrome):
    with socket.socket() as foreign:
        foreign.bind(("127.0.0.1", 0))
        foreign.listen()
        chrome = HostChrome(tmp_path, str(fake_chrome), unused_port())
        try:
            assert chrome.start(timeout=3) == chrome.endpoint
            process = chrome.process
            assert process.poll() is None
        finally:
            chrome.close()
        assert process.poll() is not None
        assert foreign.getsockname()[1] > 0
        assert chrome.process is chrome.reader is None
        chrome.close()


def test_busy_port_never_launches_or_attaches(tmp_path, fake_chrome):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        listener.listen()
        chrome = HostChrome(tmp_path, str(fake_chrome), listener.getsockname()[1])
        with pytest.raises(OSError):
            chrome.start(timeout=1)
        assert chrome.process is None
        assert listener.getsockname()[1] > 0


@pytest.mark.parametrize('port', [0, -1, 65536, True, '9223'])
def test_requires_explicit_nonzero_port(tmp_path, port):
    with pytest.raises(ValueError):
        HostChrome(tmp_path, port=port)


@pytest.mark.parametrize('body', ['raise SystemExit(1)', 'import time; time.sleep(60)'])
def test_startup_failure_joins_child(tmp_path, body):
    script = tmp_path / 'chrome'
    script.write_text(f'#!{sys.executable}\n{body}\n')
    script.chmod(0o700)
    chrome = HostChrome(tmp_path, str(script), unused_port())
    with pytest.raises((RuntimeError, TimeoutError)):
        chrome.start(timeout=0.2)
    assert chrome.process is chrome.reader is None


def test_attachment_failure_closes_chrome_and_releases_profile(tmp_path, fake_chrome, monkeypatch):
    from playwright.sync_api import BrowserType
    from puddles_browser_auth.state import account_lock
    monkeypatch.setattr(BrowserType, 'connect_over_cdp', lambda *_args, **_kwargs: (_ for _ in ()).throw(RuntimeError('private diagnostics')))
    site = Site('https://example.invalid', 'https://example.invalid/api', 'https://example.invalid', ())
    auth = BrowserAuth(tmp_path / 'auth', site, str(fake_chrome), debug_port=unused_port())
    with pytest.raises(Exception, match='AUTH_UNAVAILABLE'):
        auth.start()
    assert auth.chrome is auth.context is auth.driver is auth.lock is None
    with account_lock(auth.directory, timeout=0):
        pass


def test_native_credential_flags_are_preserved(tmp_path):
    args = HostChrome(Path(tmp_path)).arguments()
    assert '--remote-debugging-port=9223' in args
    assert '--remote-debugging-address=127.0.0.1' in args
    assert not any(x in args for x in ['--password-store=basic', '--use-mock-keychain', '--enable-automation', '--headless'])


@pytest.mark.parametrize('termination', ['terminate', 'kill'])
def test_owner_loss_stops_owned_browser(tmp_path, fake_chrome, termination):
    import json
    import subprocess
    import time
    from urllib.request import ProxyHandler, build_opener

    port = unused_port()
    code = textwrap.dedent('''
        from puddles_browser_auth.chrome import HostChrome
        from pathlib import Path
        import sys, time
        chrome = HostChrome(Path(sys.argv[1]), sys.argv[2], int(sys.argv[3]))
        chrome.start()
        print(chrome.process.pid, flush=True)
        time.sleep(60)
    ''')
    owner = subprocess.Popen([sys.executable, '-c', code, str(tmp_path), str(fake_chrome), str(port)],
                             stdout=subprocess.PIPE, text=True)
    try:
        worker = int(owner.stdout.readline())
        opener = build_opener(ProxyHandler({}))
        with opener.open(f'http://127.0.0.1:{port}/json/version', timeout=1) as response:
            assert json.loads(response.read())['webSocketDebuggerUrl'].endswith('fixture-owned')
        getattr(owner, termination)()
        owner.wait(timeout=5)
        # Parent loss closes the lifetime pipe. Worker joins the exact Chrome child.
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            try:
                with opener.open(f'http://127.0.0.1:{port}/json/version', timeout=0.2):
                    pass
            except OSError:
                break
            time.sleep(0.05)
        else:
            pytest.fail('Chrome endpoint remains after owner loss')
        # The OS may retain a reparented worker zombie briefly; it must not run.
        state = subprocess.run(['/bin/ps', '-p', str(worker), '-o', 'stat='], capture_output=True, text=True).stdout.strip()
        while state and not state.startswith('Z') and time.monotonic() < deadline:
            time.sleep(0.05)
            state = subprocess.run(['/bin/ps', '-p', str(worker), '-o', 'stat='], capture_output=True, text=True).stdout.strip()
        assert not state or state.startswith('Z')
    finally:
        if owner.poll() is None:
            owner.kill()
            owner.wait(timeout=5)
        owner.stdout.close()
