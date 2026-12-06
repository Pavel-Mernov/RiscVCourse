import os
import sqlite3
import unittest
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from delta.topic_store import connect, import_env, read_topics, set_topics


class TopicStoreTests(unittest.TestCase):
    def test_import_is_idempotent_and_worker_sees_changes_on_reopen(self):
        with TemporaryDirectory() as folder, patch.dict(
            os.environ, {"DELTA_TOPICS_DB": str(Path(folder) / "topics.sqlite3")}
        ):
            with closing(connect()) as db:
                self.assertEqual(read_topics(db), {})
                for _ in range(2):
                    import_env(db, '{"course-1":["memory"],"course-2":["stack"]}')
                set_topics(db, "course-1", ["stack", "stack"])
                set_topics(db, "course-2", [])
            with closing(connect()) as db:
                self.assertEqual(read_topics(db), {"course-1": ["stack"]})

    def test_invalid_assignments_preserve_existing_topics(self):
        with patch.dict(os.environ, {"DELTA_TOPICS_DB": ":memory:"}), closing(connect()) as db:
            set_topics(db, "course-1", ["stack", "memory"])
            with self.assertRaises(ValueError):
                set_topics(db, "course-1", ["unknown"])
            with self.assertRaises(ValueError):
                import_env(db, '{"course-2":["memory"],"invalid/id":["stack"]}')
            with self.assertRaises(sqlite3.IntegrityError):
                db.execute("INSERT INTO delta_course_topics VALUES (?, ?)", ("course-2", "unknown"))
            self.assertEqual(read_topics(db), {"course-1": ["memory", "stack"]})
