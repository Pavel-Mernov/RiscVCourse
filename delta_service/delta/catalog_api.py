"""Internal HTTP API for the local Delta course catalog."""

import hmac
import json
import os
import sqlite3
from contextlib import closing
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

from .course_store import read_courses, remove_course, save_course
from .topic_store import connect


class CatalogHandler(BaseHTTPRequestHandler):
    server_version = "DeltaCatalog/1"

    def _authorized(self):
        expected = os.getenv("DELTA_SERVICE_TOKEN", "")
        supplied = self.headers.get("Authorization", "")
        return len(expected) >= 32 and hmac.compare_digest(supplied, f"Service {expected}")

    def _json(self, status, body):
        payload = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def _course_id(self):
        path = urlparse(self.path).path
        prefix = "/courses/"
        return unquote(path[len(prefix):]) if path.startswith(prefix) else None

    def do_GET(self):
        if not self._authorized():
            return self._json(401, {"detail": "unauthorized"})
        if urlparse(self.path).path != "/courses":
            return self._json(404, {"detail": "not found"})
        try:
            with closing(connect()) as db:
                return self._json(200, read_courses(db))
        except sqlite3.Error:
            return self._json(500, {"detail": "course database is unavailable"})

    def do_PUT(self):
        if not self._authorized():
            return self._json(401, {"detail": "unauthorized"})
        course_id = self._course_id()
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not course_id or length < 2 or length > 20_000:
                raise ValueError("invalid request")
            course = json.loads(self.rfile.read(length))
            if not isinstance(course, dict) or course.get("id") != course_id:
                raise ValueError("course id mismatch")
            with closing(connect()) as db:
                return self._json(200, save_course(db, course))
        except (ValueError, json.JSONDecodeError):
            return self._json(400, {"detail": "invalid course"})
        except sqlite3.Error:
            return self._json(500, {"detail": "course database is unavailable"})

    def do_DELETE(self):
        if not self._authorized():
            return self._json(401, {"detail": "unauthorized"})
        course_id = self._course_id()
        try:
            if not course_id:
                raise ValueError("invalid request")
            with closing(connect()) as db:
                removed = remove_course(db, course_id)
            return self._json(200 if removed else 404, {"removed": removed})
        except ValueError:
            return self._json(400, {"detail": "invalid course id"})
        except sqlite3.Error:
            return self._json(500, {"detail": "course database is unavailable"})

    def log_message(self, format, *args):
        return


def main():
    address = os.getenv("DELTA_CATALOG_HOST", "0.0.0.0")
    port = int(os.getenv("DELTA_CATALOG_PORT", "8080"))
    ThreadingHTTPServer((address, port), CatalogHandler).serve_forever()


if __name__ == "__main__":
    main()
