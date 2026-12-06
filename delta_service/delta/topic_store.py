"""Manage the course-topic catalog shared by the Delta worker and its CLI."""

import argparse
import json
import os
import sqlite3
from contextlib import closing

from .continuation import course_topics
from .integration import COURSE_TOPICS, course_slug


def connect():
    db = sqlite3.connect(os.getenv("DELTA_TOPICS_DB", "course-topics.sqlite3"))
    try:
        db.execute("""
            CREATE TABLE IF NOT EXISTS delta_course_topics (
                course_id TEXT NOT NULL,
                topic TEXT NOT NULL CHECK (topic IN ('memory', 'stack')),
                PRIMARY KEY (course_id, topic)
            )
        """)
    except sqlite3.Error:
        db.close()
        raise
    return db


def read_topics(db):
    mapping = {}
    for course_id, topic in db.execute(
        "SELECT course_id, topic FROM delta_course_topics ORDER BY course_id, topic"
    ):
        mapping.setdefault(course_id, []).append(topic)
    return mapping


def set_topics(db, course_id, topics):
    course_slug(course_id)
    if not set(topics) <= COURSE_TOPICS:
        raise ValueError("unsupported course topic")
    with db:
        db.execute("DELETE FROM delta_course_topics WHERE course_id = ?", (course_id,))
        db.executemany(
            "INSERT INTO delta_course_topics (course_id, topic) VALUES (?, ?)",
            ((course_id, topic) for topic in sorted(set(topics))),
        )


def import_env(db, raw):
    mapping = course_topics(raw)
    with db:
        db.executemany(
            "INSERT OR IGNORE INTO delta_course_topics (course_id, topic) VALUES (?, ?)",
            ((course_id, topic) for course_id, topics in mapping.items() for topic in topics),
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("list", help="Show the current mapping")
    commands.add_parser("import-env", help="Import the legacy DELTA_COURSE_TOPICS value")
    update = commands.add_parser("set", help="Replace a course's topics")
    update.add_argument("course_id")
    update.add_argument("topics", nargs="+", choices=sorted(COURSE_TOPICS))
    remove = commands.add_parser("remove", help="Remove a course's topic assignments")
    remove.add_argument("course_id")
    args = parser.parse_args()
    try:
        with closing(connect()) as db:
            if args.command == "set":
                set_topics(db, args.course_id, args.topics)
            elif args.command == "remove":
                set_topics(db, args.course_id, [])
            elif args.command == "import-env":
                import_env(db, os.getenv("DELTA_COURSE_TOPICS", ""))
            print(json.dumps(read_topics(db), ensure_ascii=False))
    except (ValueError, sqlite3.Error) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
