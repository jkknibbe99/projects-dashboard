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
import json
import os
import posixpath
import sys
import threading
import urllib.parse

ALLOWED = {".html", ".js", ".css", ".webmanifest", ".svg", ".png", ".ico"}
BLOCKED_DIRS = {"data", "local"}
DEFAULT_SETTINGS = {"maxActiveProjects": 4, "leadsEnabled": True}
_SETTINGS_LOCK = threading.Lock()
_MAX_SETTINGS_BYTES = 4096


def _settings_path(root):
    return os.path.join(os.path.abspath(root), "data", "settings.json")


def _valid_max_active(v):
    return not isinstance(v, bool) and isinstance(v, int) and 0 <= v <= 999


def load_settings(root):
    out = dict(DEFAULT_SETTINGS)
    path = _settings_path(root)
    try:
        with _SETTINGS_LOCK:
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
    except (OSError, ValueError):
        return out
    if not isinstance(data, dict):
        return out
    if "maxActiveProjects" in data and _valid_max_active(data["maxActiveProjects"]):
        out["maxActiveProjects"] = data["maxActiveProjects"]
    if "leadsEnabled" in data and isinstance(data["leadsEnabled"], bool):
        out["leadsEnabled"] = data["leadsEnabled"]
    return out


def save_settings(root, data):
    path = _settings_path(root)
    tmp = path + ".tmp"
    payload = {
        "maxActiveProjects": data["maxActiveProjects"],
        "leadsEnabled": data["leadsEnabled"],
    }
    with _SETTINGS_LOCK:
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(payload, f, indent=2)
            f.write("\n")
        os.replace(tmp, path)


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

    def _api_path(self):
        return posixpath.normpath(urllib.parse.urlsplit(self.path).path)

    def _send_json(self, status, payload, head_only=False):
        body = json.dumps(payload).encode("utf-8")
        self._no_store = True
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        if not head_only:
            self.wfile.write(body)

    def _same_origin(self):
        sfs = (self.headers.get("Sec-Fetch-Site") or "").strip().lower()
        if sfs and sfs not in {"same-origin", "same-site", "none"}:
            return False
        origin = (self.headers.get("Origin") or "").strip()
        if origin:
            origin_host = urllib.parse.urlsplit(origin).netloc.lower()
            allowed_hosts = set()
            for hdr in ("Host", "X-Forwarded-Host"):
                val = (self.headers.get(hdr) or "").split(",")[0].strip().lower()
                if val:
                    allowed_hosts.add(val)
            if not origin_host or origin_host not in allowed_hosts:
                return False
        return True

    def list_directory(self, path):
        self.send_error(404)
        return None

    def do_GET(self):
        api_path = self._api_path()
        if api_path == "/api/settings":
            self._send_json(200, load_settings(self.directory))
            return
        if api_path.startswith("/api/"):
            self._send_json(404, {"error": "Not found."})
            return
        if not self._allowed():
            self.send_error(404)
            return
        super().do_GET()

    def do_HEAD(self):
        api_path = self._api_path()
        if api_path == "/api/settings":
            self._send_json(200, load_settings(self.directory), head_only=True)
            return
        if api_path.startswith("/api/"):
            self._send_json(404, {"error": "Not found."}, head_only=True)
            return
        if not self._allowed():
            self.send_error(404)
            return
        super().do_HEAD()

    def do_POST(self):
        api_path = self._api_path()
        if api_path != "/api/settings":
            self._send_json(404 if api_path.startswith("/api/") else 405, {"error": "Not found."})
            return
        if not self._same_origin():
            self._send_json(403, {"error": "Cross-origin requests are not allowed."})
            return
        raw_len = self.headers.get("Content-Length")
        try:
            length = int(raw_len) if raw_len is not None else 0
        except ValueError:
            self._send_json(400, {"error": "Invalid Content-Length."})
            return
        if length < 0:
            self._send_json(400, {"error": "Invalid Content-Length."})
            return
        if length > _MAX_SETTINGS_BYTES:
            self._send_json(413, {"error": "Request body too large."})
            return
        try:
            raw = self.rfile.read(length) if length else b""
            data = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            self._send_json(400, {"error": "Invalid JSON body."})
            return
        if not isinstance(data, dict):
            self._send_json(400, {"error": "Settings payload must be a JSON object."})
            return
        merged = load_settings(self.directory)
        if "maxActiveProjects" in data:
            v = data["maxActiveProjects"]
            if not _valid_max_active(v):
                self._send_json(400, {"error": "maxActiveProjects must be an integer from 0 to 999."})
                return
            merged["maxActiveProjects"] = v
        if "leadsEnabled" in data:
            v = data["leadsEnabled"]
            if not isinstance(v, bool):
                self._send_json(400, {"error": "leadsEnabled must be a boolean."})
                return
            merged["leadsEnabled"] = v
        try:
            save_settings(self.directory, merged)
        except OSError:
            self._send_json(500, {"error": "Couldn't save settings."})
            return
        self._send_json(200, merged)

    def end_headers(self):
        # Revalidate every time, so a `git pull` shows up on the next reload.
        self.send_header("Cache-Control", "no-store" if getattr(self, "_no_store", False) else "no-cache")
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
