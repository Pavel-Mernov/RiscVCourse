"""Store course snapshots selected for Delta in its local SQLite database."""

from datetime import datetime, timezone


def ensure_schema(db):
    db.execute("""
        CREATE TABLE IF NOT EXISTS delta_courses (
            course_id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            description TEXT,
            is_active INTEGER NOT NULL CHECK (is_active IN (0, 1)),
            paid_access INTEGER NOT NULL CHECK (paid_access IN (0, 1)),
            imported_at TEXT NOT NULL
        )
    """)


def read_courses(db):
    ensure_schema(db)
    return [
        {
            "id": course_id,
            "title": title,
            "description": description,
            "is_active": bool(is_active),
            "paid_access": bool(paid_access),
            "imported_at": imported_at,
        }
        for course_id, title, description, is_active, paid_access, imported_at in db.execute(
            """SELECT course_id, title, description, is_active, paid_access, imported_at
               FROM delta_courses ORDER BY title, course_id"""
        )
    ]


def save_course(db, course):
    course_id = course.get("id")
    title = course.get("title")
    if not isinstance(course_id, str) or not course_id or len(course_id) > 128:
        raise ValueError("invalid course id")
    if not isinstance(title, str) or not title.strip() or len(title) > 300:
        raise ValueError("invalid course title")
    description = course.get("description")
    if description is not None and (not isinstance(description, str) or len(description) > 10_000):
        raise ValueError("invalid course description")
    if not isinstance(course.get("is_active"), bool) or not isinstance(course.get("paid_access", False), bool):
        raise ValueError("invalid course flags")

    imported_at = datetime.now(timezone.utc).isoformat()
    with db:
        ensure_schema(db)
        db.execute(
            """INSERT INTO delta_courses
               (course_id, title, description, is_active, paid_access, imported_at)
               VALUES (?, ?, ?, ?, ?, ?)
               ON CONFLICT(course_id) DO UPDATE SET
                 title=excluded.title, description=excluded.description,
                 is_active=excluded.is_active, paid_access=excluded.paid_access,
                 imported_at=excluded.imported_at""",
            (course_id, title.strip(), description, int(course["is_active"]),
             int(course.get("paid_access", False)), imported_at),
        )
    return next(item for item in read_courses(db) if item["id"] == course_id)


def remove_course(db, course_id):
    if not isinstance(course_id, str) or not course_id:
        raise ValueError("invalid course id")
    with db:
        ensure_schema(db)
        cursor = db.execute("DELETE FROM delta_courses WHERE course_id = ?", (course_id,))
    return cursor.rowcount > 0
