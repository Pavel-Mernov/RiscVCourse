from functools import lru_cache
from hashlib import sha256
from secrets import compare_digest
from urllib.parse import urlsplit

import jwt
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed


def course_username(subject):
    issuer = settings.KEYCLOAK_ISSUER
    if not issuer or not isinstance(subject, str) or not 1 <= len(subject) <= 128:
        raise AuthenticationFailed("Invalid platform identity")
    identifier = sha256(f"{issuer}\n{subject}".encode()).hexdigest()
    return f"course-{identifier}"


def course_user(subject):
    user, _ = get_user_model().objects.get_or_create(username=course_username(subject))
    if not user.is_active:
        raise AuthenticationFailed("Inactive platform identity")
    return user


def existing_course_user(subject):
    return get_user_model().objects.filter(username=course_username(subject), is_active=True).first()


@lru_cache(maxsize=4)
def jwks(url):
    return jwt.PyJWKClient(url, timeout=4)


class CourseAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return "Bearer"

    def authenticate(self, request):
        parts = get_authorization_header(request).split()
        if len(parts) != 2 or parts[0].lower() != b"bearer" or parts[1].count(b".") != 2:
            return None
        issuer, audience, url = settings.KEYCLOAK_ISSUER, settings.KEYCLOAK_AUDIENCE, settings.KEYCLOAK_JWKS_URL
        if not issuer or not audience or urlsplit(url).scheme != "https" or len(parts[1]) > 8192:
            raise AuthenticationFailed("Platform authentication unavailable")
        try:
            key = jwks(url).get_signing_key_from_jwt(parts[1])
            claims = jwt.decode(parts[1], key.key, algorithms=["RS256"], issuer=issuer, audience=audience,
                                options={"require": ["sub", "iss", "aud", "exp"]})
            if claims.get("typ") != "Bearer":
                raise jwt.InvalidTokenError("Access token required")
        except (jwt.PyJWTError, ValueError):
            raise AuthenticationFailed("Invalid platform token") from None
        return course_user(claims["sub"]), None


class ServiceAuthentication(BaseAuthentication):
    scheme = "Service"
    setting = "INTERNAL_SERVICE_TOKEN"
    source = "riscvcourse"

    def authenticate_header(self, request):
        return self.scheme

    def authenticate(self, request):
        parts = get_authorization_header(request).split()
        expected = getattr(settings, self.setting).encode()
        if len(expected) < 32 or len(parts) != 2 or parts[0].lower() != self.scheme.lower().encode():
            raise AuthenticationFailed("Service authentication required")
        if not compare_digest(parts[1], expected):
            raise AuthenticationFailed("Service authentication required")
        return None, self.source
