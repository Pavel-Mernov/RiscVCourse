from .base import *  # noqa: F403
from .base import enabled

DEBUG = enabled("DJANGO_DEBUG")
