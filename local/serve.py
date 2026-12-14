"""Static server for running the dashboard locally (Python 3 stdlib only).

Serves the app files of the repo root (the folder above this one) on
127.0.0.1 only. Expose it to your tailnet with `tailscale serve`; see the
README, "Run it locally over Tailscale".

It serves only the app's own file types, never dot-folders such as .git, and
never data/, so a token file or local data in the checkout is not served.

    python local/serve.py [--port 8787] [--bind 127.0.0.1] [--root DIR]
"""
import argparse
import http.server
import os
import posixpath
import sys
import urllib.parse

ALLOWED = {".html", ".js", ".css", ".webmanifest", ".svg", ".png", ".ico"}
BLOCKED_DIRS = {"data", "local"}


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".webmanifest": "application/manifest+json",
        ".js": "text/javascript",
        ".svg": "image/svg+xml",
    }

    def _allowed(self):
        path = posixpath.normpath(urllib.parse.unquote(urllib.parse.urlsplit(self.path).path))
        parts = [p for p in path.split("/") if p]
        if any(p.startswith(".") for p in parts):
            return False
        if parts and parts[0] in BLOCKED_DIRS:
            return False
        if not parts:  # "/" serves index.html
            return True
        if os.path.isdir(self.translate_path(self.path)):
            return os.path.isfile(os.path.join(self.translate_path(self.path), "index.html"))
        return os.path.splitext(parts[-1])[1].lower() in ALLOWED

    def list_directory(self, path):
        self.send_error(404)
        return None

    def do_GET(self):
        if not self._allowed():
            self.send_error(404)
            return
        super().do_GET()

    def do_HEAD(self):
        if not self._allowed():
            self.send_error(404)
            return
        super().do_HEAD()

    def end_headers(self):
        # Revalidate every time, so a `git pull` shows up on the next reload.
        self.send_header("Cache-Control", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def log_message(self, fmt, *args):
        if sys.stderr:  # pythonw has no console
            super().log_message(fmt, *args)


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", type=int, default=8787)
    ap.add_argument("--bind", default="127.0.0.1")
    ap.add_argument("--root", default=os.path.dirname(here))
    a = ap.parse_args()
    root = os.path.abspath(a.root)
    handler = lambda *x, **k: Handler(*x, directory=root, **k)
    with http.server.ThreadingHTTPServer((a.bind, a.port), handler) as srv:
        srv.serve_forever()


if __name__ == "__main__":
    main()
