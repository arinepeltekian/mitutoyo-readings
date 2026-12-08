"""Read-only HTTP view of the local gauge logger."""

import json
import sqlite3
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DB = (ROOT / "measurements.sqlite3").as_uri() + "?mode=ro"


class DashboardHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/":
            self.reply(200, "text/html", (ROOT / "web-dashboard.html").read_bytes())
        elif self.path == "/readings":
            try:
                with sqlite3.connect(DB, uri=True) as db:
                    rows = db.execute(
                        "SELECT captured_at, value FROM readings ORDER BY id DESC LIMIT 60"
                    ).fetchall()
                    total = db.execute("SELECT MAX(id) FROM readings").fetchone()[0] or 0
                self.reply(200, "application/json", json.dumps({
                    "readings": rows[::-1],
                    "total": total,
                    "live": bool(rows and (
                        datetime.now().astimezone() - datetime.fromisoformat(rows[0][0])
                    ).total_seconds() < 5),
                }).encode())
            except sqlite3.Error:
                self.reply(503, "application/json", b'{"error":"Readings unavailable"}')
        else:
            self.reply(404, "text/plain", b"Page not found")

    def reply(self, status, media_type, data):
        self.send_response(status)
        self.send_header("Content-Type", media_type + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    with ThreadingHTTPServer(("127.0.0.1", 8765), DashboardHandler) as server:
        server.serve_forever()
