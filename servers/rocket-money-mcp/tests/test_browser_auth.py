"""Real browser + HTTP cookie behavior using only a local synthetic HTTPS service."""

import ipaddress
import json
import ssl
import socket
import subprocess
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener
import threading
from datetime import UTC, datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
import pytest
from playwright.sync_api import APIRequest, APIRequestContext, BrowserType
from puddles_browser_auth import BrowserAuth, Site
from puddles_browser_auth.state import read_private


@pytest.mark.parametrize("http_only", [False, True])
def test_browser_http_cookie_rotation_and_restart(tmp_path, monkeypatch, http_only):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    subject = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "fixture.local")])
    cert = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(subject)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(datetime.now(UTC) - timedelta(minutes=1))
        .not_valid_after(datetime.now(UTC) + timedelta(hours=1))
        .add_extension(
            x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), False
        )
        .sign(key, hashes.SHA256())
    )
    certfile, keyfile = tmp_path / "cert.pem", tmp_path / "key.pem"
    certfile.write_bytes(cert.public_bytes(serialization.Encoding.PEM))
    keyfile.write_bytes(
        key.private_bytes(
            serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
        )
    )
    requests = []

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *_args):
            pass

        def do_GET(self):
            if self.path == "/download":
                self.send_response(200)
                self.send_header("Content-Disposition", 'attachment; filename="fixture.txt"')
                self.end_headers()
                self.wfile.write(b"synthetic download")
                return
            if self.path != "/":
                self.send_response(204)
                self.end_headers()
                return
            self.send_response(200)
            self.send_header("Set-Cookie", "session=fixture-initial; HttpOnly; Secure; Path=/")
            self.end_headers()
            self.wfile.write(b"<html><body>Synthetic login</body></html>")

        def do_POST(self):
            requests.append(self.headers.get("Cookie", ""))
            self.rfile.read(int(self.headers["Content-Length"]))
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Set-Cookie", "session=fixture-rotated; HttpOnly; Secure; Path=/")
            self.end_headers()
            self.wfile.write(json.dumps({"data": {"ok": True}}).encode())

    http = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    tls.minimum_version = ssl.TLSVersion.TLSv1_2
    tls.load_cert_chain(certfile, keyfile)
    http.socket = tls.wrap_socket(http.socket, server_side=True)
    thread = threading.Thread(target=http.serve_forever, daemon=True)
    thread.start()
    base = f"https://127.0.0.1:{http.server_port}"
    site = Site(base, base + "/api", base, (base,))
    from puddles_browser_auth.chrome import HostChrome
    original = HostChrome.arguments
    launches = []

    def fixture_arguments(self):
        args = original(self)
        launches.append(args)
        assert "--password-store=basic" not in args
        assert "--use-mock-keychain" not in args
        assert "--enable-automation" not in args
        assert f"--remote-debugging-port={self.port}" in args
        # Only this self-signed synthetic HTTPS fixture ignores certificate errors.
        return [*args, "--ignore-certificate-errors"]

    monkeypatch.setattr(HostChrome, "arguments", fixture_arguments)
    original_attach = BrowserType.connect_over_cdp
    flag_baselines = []

    def fixture_attach(self, endpoint, **kwargs):
        # Plain CDP observes the flag before Playwright initializes its controller.
        opener = build_opener(ProxyHandler({}))
        with opener.open(f"http://127.0.0.1:{urlsplit(endpoint).port}/json/list", timeout=1) as response:
            pages = json.loads(response.read())
        target = next(x["webSocketDebuggerUrl"] for x in pages if x["type"] == "page")
        script = """
const socket = new WebSocket(process.argv[1]);
await new Promise((resolve, reject) => {
  socket.onopen = () => socket.send(JSON.stringify({id:1,method:'Runtime.evaluate',params:{expression:'navigator.webdriver',returnByValue:true}}));
  socket.onerror = reject;
  socket.onmessage = event => {
    const value = JSON.parse(event.data);
    if (value.id === 1) { console.log(JSON.stringify(value.result.result.value)); socket.close(); resolve(); }
  };
});
"""
        result = subprocess.run(["node", "--input-type=module", "-e", script, target],
                                check=True, capture_output=True, text=True, timeout=5)
        flag_baselines.append(json.loads(result.stdout))
        assert flag_baselines[-1] is False
        return original_attach(self, endpoint, **kwargs)

    monkeypatch.setattr(BrowserType, "connect_over_cdp", fixture_attach)
    original_request = APIRequest.new_context
    def fixture_request(self, **kwargs):
        return original_request(self, **{**kwargs, "ignore_https_errors": True})
    monkeypatch.setattr(APIRequest, "new_context", fixture_request)
    original_post = APIRequestContext.post
    def fixture_post(self, url, **kwargs):
        return original_post(self, url, **{**kwargs, "ignore_https_errors": True})
    monkeypatch.setattr(APIRequestContext, "post", fixture_post)
    user_chrome = Path.home() / "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    executable = str(user_chrome) if user_chrome.is_file() else None
    with socket.socket() as port_probe:
        port_probe.bind(("127.0.0.1", 0))
        debug_port = port_probe.getsockname()[1]
    auth = BrowserAuth(tmp_path / "auth", site, executable=executable, debug_port=debug_port)
    try:
        ctx = auth.start()
        assert auth.webdriver is False
        assert flag_baselines == [False]
        ctx.pages[0].goto(base)
        assert auth.post({"query": "fixture"}) == {"data": {"ok": True}}
        assert requests[-1] == "session=fixture-initial"
        # A browser's late favicon request must not reset the login cookie.
        assert ctx.request.get(base + "/favicon.ico", ignore_https_errors=True).status == 204
        assert ctx.cookies(base)[0]["value"] == "fixture-rotated"
        assert ctx.cookies(base)[0]["httpOnly"] is True
        page = ctx.pages[0]
        page.set_content(f'<a href="{base}/download">Fixture download</a>')
        with page.expect_download(timeout=5000) as pending:
            page.get_by_text("Fixture download", exact=True).click()
        assert pending.value.failure() == "canceled"
        auth.close()
        stored = read_private(tmp_path / "auth/session.json")
        assert stored["cookies"][0]["value"] == "fixture-rotated"
        assert (tmp_path / "auth/session.json").stat().st_mode & 0o077 == 0
        auth = BrowserAuth(tmp_path / "auth", site, executable=executable, debug_port=debug_port)
        if http_only:
            auth.start_http()
        auth.post({"query": "fixture"})
        assert requests[-1] == "session=fixture-rotated"
        assert len(launches) == (1 if http_only else 2)
    finally:
        auth.close()
        http.shutdown()
        http.server_close()
        thread.join(timeout=5)


def test_dead_browser_releases_profile_for_next_owner(tmp_path):
    from puddles_browser_auth.state import account_lock

    class DeadContext:
        def storage_state(self):
            raise RuntimeError("dead browser")

        def close(self):
            raise RuntimeError("dead browser")

    class DeadDriver:
        def stop(self):
            raise RuntimeError("dead driver")

    site = Site("https://example.invalid", "https://example.invalid/api", "https://example.invalid", ())
    auth = BrowserAuth(tmp_path / "auth", site)
    auth.context, auth.driver = DeadContext(), DeadDriver()
    auth.lock = account_lock(auth.directory, timeout=0)
    auth.lock.__enter__()
    auth.close()
    assert auth.context is auth.driver is auth.lock is None
    with account_lock(auth.directory, timeout=0):
        pass
