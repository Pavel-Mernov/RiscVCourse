import sqlite3
import unittest

from delta.course_store import read_courses, remove_course, save_course


class CourseStoreTests(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")

    def tearDown(self):
        self.db.close()

    def test_add_update_and_remove_course_snapshot(self):
        course = {"id": "memory", "title": "Память", "description": "Массивы",
                  "is_active": True, "paid_access": True}
        saved = save_course(self.db, course)
        self.assertEqual(saved["id"], "memory")
        self.assertTrue(saved["paid_access"])

        save_course(self.db, {**course, "title": "Память RISC-V", "is_active": False})
        self.assertEqual(read_courses(self.db)[0]["title"], "Память RISC-V")
        self.assertFalse(read_courses(self.db)[0]["is_active"])
        self.assertTrue(remove_course(self.db, "memory"))
        self.assertEqual(read_courses(self.db), [])
        self.assertFalse(remove_course(self.db, "memory"))

    def test_rejects_incomplete_course(self):
        with self.assertRaises(ValueError):
            save_course(self.db, {"id": "memory", "is_active": True})


if __name__ == "__main__":
    unittest.main()
