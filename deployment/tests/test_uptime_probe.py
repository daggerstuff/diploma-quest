import http.server
import os
import pathlib
import socketserver
import subprocess
import threading

ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "scripts" / "probe-public-surface.sh"


class ProbeHandler(http.server.BaseHTTPRequestHandler):
    mode = "ok"

    def do_GET(self):
        mode = type(self).mode
        if mode == "ok":
            code, body, headers = 200, b"ok", {}
        elif mode == "challenge-header":
            code, body, headers = 403, b"<html></html>", {"cf-mitigated": "challenge"}
        elif mode == "challenge-body":
            code, body, headers = 403, b"<title>Just a moment...</title>", {}
        elif mode == "forbidden":
            code, body, headers = 403, b"forbidden", {}
        else:
            code, body, headers = 500, b"oops", {}
        self.send_response(code)
        for name, value in headers.items():
            self.send_header(name, value)
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def probe(mode):
    ProbeHandler.mode = mode
    with socketserver.TCPServer(("127.0.0.1", 0), ProbeHandler) as server:
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            return subprocess.run(
                ["bash", str(SCRIPT), f"http://127.0.0.1:{server.server_address[1]}"],
                capture_output=True,
                text=True,
                timeout=60,
                env={**os.environ, "PROBE_RETRY": "0"},
            )
        finally:
            server.shutdown()


def test_healthy_surface_passes():
    assert probe("ok").returncode == 0


def test_cloudflare_challenge_header_is_not_a_failure():
    result = probe("challenge-header")
    assert result.returncode == 0
    assert "origin unverified" in result.stdout


def test_cloudflare_challenge_body_is_not_a_failure():
    assert probe("challenge-body").returncode == 0


def test_non_challenge_403_still_fails():
    assert probe("forbidden").returncode == 1


def test_origin_5xx_still_fails():
    assert probe("error").returncode == 1


def test_unreachable_origin_still_fails():
    result = subprocess.run(
        ["bash", str(SCRIPT), "http://127.0.0.1:1"],
        capture_output=True,
        text=True,
        timeout=60,
        env={**os.environ, "PROBE_RETRY": "0"},
    )
    assert result.returncode == 1
