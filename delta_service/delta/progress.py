"""Validate local synthetic course data and derive student progress features."""

import re
from datetime import datetime, timezone
from decimal import Decimal
from fractions import Fraction
from graphlib import CycleError, TopologicalSorter


SUCCESS = {"OK"}
FAILURE = {"WA", "TL", "ML", "RE", "CE"}
UNFINISHED = {"PENDING", "RUNNING"}


def _object(value, path, *required):
    if not isinstance(value, dict):
        raise ValueError(f"{path}: expected an object")
    for key in required:
        if key not in value:
            raise ValueError(f"{path}.{key}: required")
    return value


def _array(value, path):
    if not isinstance(value, list):
        raise ValueError(f"{path}: expected an array")
    return value


def _text(value, path):
    if not isinstance(value, str) or not value.strip() or value != value.strip():
        raise ValueError(f"{path}: expected a non-empty string without surrounding whitespace")
    return value


def _ids(value, path, known=None, *, nonempty=False):
    ids = [_text(item, f"{path}[{i}]") for i, item in enumerate(_array(value, path))]
    if len(set(ids)) != len(ids):
        raise ValueError(f"{path}: duplicate IDs")
    if nonempty and not ids:
        raise ValueError(f"{path}: expected at least one ID")
    if known is not None:
        missing = set(ids).difference(known)
        if missing:
            raise ValueError(f"{path}: unknown IDs {sorted(missing)}")
    return ids


def _records(value, path, *required):
    records = {}
    for i, row in enumerate(_array(value, path)):
        location = f"{path}[{i}]"
        row = _object(row, location, "id", *required)
        key = _text(row["id"], f"{location}.id")
        if key in records:
            raise ValueError(f"{location}.id: duplicate ID {key!r}")
        records[key] = row
    return records


def _money(value, path):
    money = _object(value, path, "amount_minor", "currency")
    amount = money["amount_minor"]
    if type(amount) is not int or amount < 0:
        raise ValueError(f"{path}.amount_minor: expected a non-negative integer")
    currency = _text(money["currency"], f"{path}.currency")
    if re.fullmatch(r"[A-Z]{3}", currency) is None:
        raise ValueError(f"{path}.currency: expected a three-letter currency code")
    return {"amount_minor": amount, "currency": currency}


def _time(value, path):
    value = _text(value, path)
    try:
        if "T" not in value:
            raise ValueError
        stamp = datetime.fromisoformat(value)
        if stamp.tzinfo is None:
            raise ValueError
        return stamp.astimezone(timezone.utc)
    except (ValueError, OverflowError) as exc:
        raise ValueError(f"{path}: expected an ISO 8601 timestamp with timezone") from exc


def _weights(value, path, topics):
    weights = _object(value, path)
    _ids(list(weights), path, topics, nonempty=True)
    for topic, weight in weights.items():
        if not isinstance(weight, str) or re.fullmatch(r"(?:0(?:\.[0-9]+)?|1(?:\.0+)?)", weight) is None:
            raise ValueError(f"{path}.{topic}: expected a decimal string in [0, 1]")
    if sum(Fraction(Decimal(weight)) for weight in weights.values()) != 1:
        raise ValueError(f"{path}: topic weights must sum to 1")
    return weights.copy()


def _catalog(value, topics):
    source = _records(value, "courses", "title", "price", "available", "topic_weights", "prerequisites")
    courses = []
    for key, row in source.items():
        path = f"courses[{key}]"
        if type(row["available"]) is not bool:
            raise ValueError(f"{path}.available: expected a boolean")
        courses.append({
            "id": key,
            "title": _text(row["title"], f"{path}.title"),
            "price": _money(row["price"], f"{path}.price"),
            "available": row["available"],
            "topic_weights": _weights(row["topic_weights"], f"{path}.topic_weights", topics),
            "prerequisites": _ids(row["prerequisites"], f"{path}.prerequisites", source),
        })
    try:
        tuple(TopologicalSorter({row["id"]: row["prerequisites"] for row in courses}).static_order())
    except CycleError as exc:
        raise ValueError(f"courses: cyclic prerequisites {exc.args[1]}") from exc
    return courses


def _snapshot(key, row, topics, courses, tasks):
    path = f"students[{key}]"
    budget = None if row["budget"] is None else _money(row["budget"], f"{path}.budget")
    interests = row.get("interests")
    if interests is not None:
        interests = _ids(interests, f"{path}.interests", topics)
    available = _ids(row["available_course_ids"], f"{path}.available_course_ids", courses)
    completed = row.get("completed_course_ids")
    if completed is not None:
        completed = _ids(completed, f"{path}.completed_course_ids", courses)
    start = _time(row["window_start"], f"{path}.window_start")
    progress_start = _time(row.get("progress_start", row["window_start"]), f"{path}.progress_start")
    as_of = _time(row["as_of"], f"{path}.as_of")
    if not progress_start <= start <= as_of:
        raise ValueError(f"{path}: expected progress_start <= window_start <= as_of")
    quotes = row.get("server_quotes")
    if quotes is not None:
        quotes = _object(quotes, f"{path}.server_quotes")
        _ids(list(quotes), f"{path}.server_quotes", courses)
        quotes = {course: _money(price, f"{path}.server_quotes[{course}]") for course, price in quotes.items()}
    completeness = row["history_completeness"]
    if completeness not in ("complete", "partial", "unavailable"):
        raise ValueError(f"{path}.history_completeness: expected complete, partial or unavailable")
    assignments = _ids(row["assigned_task_ids"], f"{path}.assigned_task_ids", tasks)
    raw_submissions = _records(row["submissions"], f"{path}.submissions", "task_id", "submitted_at", "verdict")
    if completeness == "unavailable" and raw_submissions:
        raise ValueError(f"{path}.submissions: unavailable history must be empty")
    submissions = []
    for submission_id, submission in raw_submissions.items():
        location = f"{path}.submissions[{submission_id}]"
        task = _text(submission["task_id"], f"{location}.task_id")
        if task not in tasks:
            raise ValueError(f"{location}.task_id: unknown task {task!r}")
        stamp = _time(submission["submitted_at"], f"{location}.submitted_at")
        if not progress_start <= stamp <= as_of:
            raise ValueError(f"{location}.submitted_at: outside observation window for progress")
        verdict = submission["verdict"]
        if verdict is not None:
            _text(verdict, f"{location}.verdict")
        submissions.append((task, stamp, verdict))
    return {
        "id": key,
        "budget": budget,
        "interests": interests,
        "available_course_ids": available,
        "completed_course_ids": completed,
        "server_quotes": quotes,
        "progress_start": progress_start.isoformat(),
        "window_start": start.isoformat(),
        "as_of": as_of.isoformat(),
        "history_completeness": completeness,
        "assigned_task_ids": assignments,
        **_derive_features(topics, tasks, assignments, submissions, start, as_of, completeness),
    }


def _derive_features(topics, tasks, assignments, submissions, start, as_of, completeness):
    assigned = {topic: set() for topic in topics}
    solved = {topic: set() for topic in topics}
    counts = {
        topic: dict(successful=0, unsuccessful=0, unfinished=0, unknown=0)
        for topic in topics
    }
    for task in assignments:
        for topic in tasks[task]:
            assigned[topic].add(task)
    assigned_ids = set(assignments)
    for task, _, verdict in submissions:
        if task not in assigned_ids:
            continue
        if verdict in SUCCESS:
            category = "successful"
        elif verdict in FAILURE:
            category = "unsuccessful"
        elif verdict in UNFINISHED:
            category = "unfinished"
        else:
            category = "unknown"
        for topic in tasks[task]:
            counts[topic][category] += 1
            if category == "successful":
                solved[topic].add(task)

    observed = completeness != "unavailable"
    by_topic = {}
    knowledge = {}
    gaps = {}
    success_rates = {}
    for topic in topics:
        total = len(assigned[topic])
        completed = len(solved[topic])
        rate = completed / total if observed and total else None
        evidence = counts[topic]["successful"] + counts[topic]["unsuccessful"]
        proxy = rate if completeness == "complete" and evidence else None
        by_topic[topic] = {
            "assigned_count": total,
            "solved_count": completed if observed else None,
            "completion_rate": rate,
            **{name: count if observed else None for name, count in counts[topic].items()},
        }
        knowledge[topic] = proxy
        gaps[topic] = (total - completed) / total if proxy is not None else None
        success_rates[topic] = counts[topic]["successful"] / evidence if evidence else None

    timestamps = [stamp for _, stamp, _ in submissions if stamp >= start]
    return {
        "by_topic": by_topic,
        "knowledge_vector": knowledge,
        "gap_vector": gaps,
        "success_rate_by_topic": success_rates,
        "activity": {
            "active_days": len({stamp.date() for stamp in timestamps}) if observed else None,
            "last_submission_age_seconds": (as_of - max(timestamps)).total_seconds() if timestamps else None,
        },
    }


def build_progress_report(document):
    """Validate a synthetic dataset and return a deterministic JSON-ready report."""
    data = _object(document, "input", "synthetic", "topic_ids", "courses", "tasks", "students")
    if data["synthetic"] is not True:
        raise ValueError("input.synthetic: expected true")
    topics = _ids(data["topic_ids"], "topic_ids", nonempty=True)
    catalog = _catalog(data["courses"], topics)
    course_ids = {row["id"] for row in catalog}
    tasks = {
        key: _ids(row["topic_ids"], f"tasks[{key}].topic_ids", topics, nonempty=True)
        for key, row in _records(data["tasks"], "tasks", "topic_ids").items()
    }
    students = _records(
        data["students"], "students", "budget", "available_course_ids", "window_start",
        "as_of", "history_completeness", "assigned_task_ids", "submissions",
    )
    snapshots = [
        _snapshot(key, row, topics, course_ids, tasks) for key, row in students.items()
    ]
    return {"synthetic": True, "topic_ids": topics, "courses": catalog, "students": snapshots}
