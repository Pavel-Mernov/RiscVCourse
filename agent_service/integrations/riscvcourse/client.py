from re import fullmatch

import httpx
from django.conf import settings


def route_id(value):
    if not fullmatch(r"[a-zA-Z0-9_-]{1,96}", value):
        raise ValueError("Unexpected RiscVCourse identifier")
    return value


class RiscVCourseClient:
    """Read-only platform adapter for a process inside the approved service network."""

    def __init__(self, http=None):
        self.http = http or httpx.Client(timeout=5, follow_redirects=False, trust_env=False)

    def __enter__(self):
        return self

    def __exit__(self, *args):
        self.http.close()

    def _read(self, base, route, *, expected, params=None):
        response = self.http.get(f"{base}/api/{route}", params=params)
        response.raise_for_status()
        data = response.json()
        if not isinstance(data, expected):
            raise ValueError("Unexpected RiscVCourse response shape")
        return data

    def contests(self):
        return self._read(settings.CONTEST_SERVICE_URL, "contests", expected=list)

    def contest(self, identifier):
        return self._read(settings.CONTEST_SERVICE_URL, f"contests/{route_id(identifier)}", expected=dict)

    def contest_tasks(self, identifier):
        return self._read(settings.CONTEST_SERVICE_URL, f"contests/{route_id(identifier)}/tasks", expected=list)

    def task(self, identifier):
        return self._read(settings.CONTEST_SERVICE_URL, f"tasks/{route_id(identifier)}", expected=dict)

    def submissions(self, task_id, verified_student_id):
        return self._read(settings.SUBMISSION_SERVICE_URL, "submissions", expected=list,
                          params={"taskId": task_id, "userId": verified_student_id})

    def points(self, task_id, verified_student_id):
        return self._read(settings.SUBMISSION_SERVICE_URL, "points", expected=dict,
                          params={"taskId": task_id, "userId": verified_student_id})
