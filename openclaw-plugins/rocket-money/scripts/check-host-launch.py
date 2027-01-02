"""Check host Chrome and saved sessions against the installed Python payload."""

import json
import socket
import ssl
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


def main():
    if len(sys.argv) != 2:
        raise SystemExit("Usage: check-host-launch.py <packaged-python-lib>")
    library = Path(sys.argv[1]).resolve(strict=True)
    sys.dont_write_bytecode = True
    sys.path.insert(0, str(library))
    import puddles_browser_auth
    from puddles_browser_auth import BrowserAuth, Site
    from puddles_browser_auth.chrome import HostChrome
    from playwright.sync_api import APIRequest, APIRequestContext

    assert Path(puddles_browser_auth.__file__).resolve().is_relative_to(library)
    with tempfile.TemporaryDirectory(prefix="rocket-host-launch-") as scratch:
        root = Path(scratch)
        subprocess.run([
            "/usr/bin/openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes",
            "-keyout", str(root / "key.pem"), "-out", str(root / "cert.pem"),
            "-days", "1", "-subj", "/CN=127.0.0.1",
        ], check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        requests = []

        class Handler(BaseHTTPRequestHandler):
            def log_message(self, *_args):
                pass

            def do_GET(self):
                if self.path != "/":
                    self.send_response(204)
                    self.end_headers()
                    return
                self.send_response(200)
                self.send_header("Set-Cookie", "session=fixture-initial; HttpOnly; Secure; Path=/")
                self.end_headers()
                self.wfile.write(b"Synthetic browser login")

            def do_POST(self):
                requests.append(self.headers.get("Cookie", ""))
                self.rfile.read(int(self.headers["Content-Length"]))
                self.send_response(200)
                self.send_header("Set-Cookie", "session=fixture-rotated; HttpOnly; Secure; Path=/")
                self.end_headers()
                self.wfile.write(b'{"data":{"ok":true}}')

        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        tls.minimum_version = ssl.TLSVersion.TLSv1_2
        tls.load_cert_chain(root / "cert.pem", root / "key.pem")
        server.socket = tls.wrap_socket(server.socket, server_side=True)
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        base = f"https://127.0.0.1:{server.server_port}"
        site = Site(base, base + "/api", base, (base,))
        with socket.socket() as probe:
            probe.bind(("127.0.0.1", 0))
            port = probe.getsockname()[1]
        # Only this disposable self-signed fixture changes certificate handling.
        arguments = HostChrome.arguments
        HostChrome.arguments = lambda self: [*arguments(self), "--ignore-certificate-errors"]
        post = APIRequestContext.post
        APIRequestContext.post = lambda self, url, **kw: post(self, url, **{**kw, "ignore_https_errors": True})
        new_context = APIRequest.new_context
        APIRequest.new_context = lambda self, **kw: new_context(self, **{**kw, "ignore_https_errors": True})
        auth = BrowserAuth(root / "auth", site, debug_port=port)
        try:
            auth.open_login(verify=lambda: None)
            diagnostic = auth.status()["loginDiagnostic"]
            assert diagnostic["outcome"] == "passed"
            assert diagnostic["identityVerified"] is True
            assert diagnostic["chromeStarted"] is True
            assert diagnostic["controllerAttached"] is True
            assert auth.webdriver is False
            assert auth.post({"query": "fixture"}) == {"data": {"ok": True}}
            assert requests[-1] == "session=fixture-initial"
            auth.close()
            auth = BrowserAuth(root / "auth", site, debug_port=port)
            auth.start_http()
            auth.post({"query": "fixture"})
            assert requests[-1] == "session=fixture-rotated"
            assert auth.chrome is None
            auth.close()
            auth = BrowserAuth(root / "auth", site, debug_port=port)
            auth.start()
            assert auth.webdriver is False
            auth.post({"query": "fixture"})
            assert requests[-1] == "session=fixture-rotated"
        finally:
            auth.close()
            server.shutdown()
            server.server_close()
            thread.join(timeout=5)
        assert not thread.is_alive()
    print(json.dumps({"status": "passed", "hostChrome": True, "savedSession": True}))


if __name__ == "__main__":
    main()
