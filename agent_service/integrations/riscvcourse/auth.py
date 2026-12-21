import logging
from functools import lru_cache
from hashlib import sha256
from secrets import compare_digest
from urllib.parse import urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

import jwt
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import APIException, AuthenticationFailed

logger = logging.getLogger(__name__)


class SigningKeysUnavailable(APIException):
    status_code = 503
    default_detail = "Проверка входа временно недоступна. Попробуйте позже."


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


def trusted_jwks_url(url):
    try:
        target = urlsplit(url)
        return bool(target.hostname and not target.username and not target.password and not target.fragment and (
            target.scheme == "https" or (
                settings.KEYCLOAK_INTERNAL_HTTP and target.scheme == "http"
                and target.hostname == "keycloak" and target.port == 8080
            )
        ))
    except ValueError:
        return False


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class TrustedJwksClient(jwt.PyJWKClient):
    def fetch_data(self):
        # A trusted key endpoint may rotate its keys, but it cannot redirect token verification elsewhere.
        import json

        data = None
        try:
            request = Request(self.uri, headers=self.headers)
            with build_opener(NoRedirect()).open(request, timeout=self.timeout) as response:
                data = json.load(response)
            return data
        except (OSError, ValueError) as exc:
            raise jwt.PyJWKClientConnectionError("Could not load platform signing keys") from exc
        finally:
            if self.jwk_set_cache is not None and data is not None:
                self.jwk_set_cache.put(data)


@lru_cache(maxsize=4)
def jwks(url):
    return TrustedJwksClient(url, timeout=4)


class CourseAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return "Bearer"

    def authenticate(self, request):
        parts = get_authorization_header(request).split()
        if len(parts) != 2 or parts[0].lower() != b"bearer" or parts[1].count(b".") != 2:
            return None
        issuer, audience, url = settings.KEYCLOAK_ISSUER, settings.KEYCLOAK_AUDIENCE, settings.KEYCLOAK_JWKS_URL
        if not issuer or not audience or not trusted_jwks_url(url) or len(parts[1]) > 8192:
            raise AuthenticationFailed("Platform authentication unavailable")
        try:
            key = jwks(url).get_signing_key_from_jwt(parts[1])
            claims = jwt.decode(parts[1], key.key, algorithms=["RS256"], issuer=issuer, audience=audience,
                                options={"require": ["sub", "iss", "aud", "exp"]})
            if claims.get("typ") != "Bearer":
                raise jwt.InvalidTokenError("Access token required")
        except jwt.PyJWKClientConnectionError:
            logger.warning("Platform authentication unavailable: JWKS connection failed")
            raise SigningKeysUnavailable() from None
        except jwt.MissingRequiredClaimError as exc:
            claim = exc.claim if exc.claim in {"sub", "iss", "aud", "exp"} else "unknown"
            logger.warning("Platform authentication rejected: MissingRequiredClaimError claim=%s", claim)
            raise AuthenticationFailed("Не удалось подтвердить вход. Выйдите и войдите снова.") from None
        except (jwt.PyJWTError, ValueError) as exc:
            # Never log the token, claims or exception message.
            logger.warning("Platform authentication rejected: %s", type(exc).__name__)
            raise AuthenticationFailed("Не удалось подтвердить вход. Выйдите и войдите снова.") from None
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
