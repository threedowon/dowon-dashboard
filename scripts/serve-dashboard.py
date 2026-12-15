"""Serve the local workspace preview opened by Open-Dashboard.cmd."""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import sys
import webbrowser
from urllib.parse import unquote, urlsplit


ROOT = Path(__file__).resolve().parents[1]
PUBLIC_FILES = {"index.html", "library.css", "library.js", "design-study.html",
                ".local-preview/projects.json"}


class DashboardHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def send_head(self):
        requested = unquote(urlsplit(self.path).path).lstrip("/") or "index.html"
        resource = (ROOT / requested).resolve()
        if resource.is_dir():
            resource = resource / "index.html"
        if resource.is_relative_to(ROOT):
            name = resource.relative_to(ROOT).as_posix()
            if name in PUBLIC_FILES or name.startswith(("assets/", "hardware/", "signal-tester/")):
                if resource.is_file():
                    return super().send_head()
        self.send_error(404)
        return None

    def list_directory(self, path):
        self.send_error(404)
        return None


if __name__ == "__main__":
    launch_browser = "--open" in sys.argv
    # A user-launched preview owns its port and remains alive in its own window.
    port = 0 if launch_browser else 4185
    with ThreadingHTTPServer(("127.0.0.1", port), DashboardHandler) as server:
        if launch_browser:
            url = f"http://127.0.0.1:{server.server_port}/#home"
            print(f"Dashboard: {url}\nKeep this window open while viewing.", flush=True)
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
