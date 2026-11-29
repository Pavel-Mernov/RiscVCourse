from django.conf import settings
from django.contrib.auth import get_user_model
from django.core import signing
from rest_framework.authentication import BaseAuthentication, get_authorization_header
from rest_framework.exceptions import AuthenticationFailed


def issue_token(user):
    return signing.dumps({"user_id": user.pk}, salt="chiplab.api.v1")


class SignedTokenAuthentication(BaseAuthentication):
    def authenticate_header(self, request):
        return "Bearer"

    def authenticate(self, request):
        if not settings.DEMO_AUTH_ENABLED:
            return None
        header = get_authorization_header(request).split()
        if not header or header[0].lower() != b"bearer":
            return None
        if len(header) != 2 or len(header[1]) > 2048:
            raise AuthenticationFailed("Invalid bearer token")
        user_model = get_user_model()
        try:
            payload = signing.loads(
                header[1].decode("ascii"), salt="chiplab.api.v1", max_age=settings.API_TOKEN_TTL_SECONDS,
            )
            user = user_model.objects.get(pk=payload["user_id"], is_active=True)
        except (signing.BadSignature, UnicodeError, ValueError, KeyError, user_model.DoesNotExist):
            raise AuthenticationFailed("Invalid or expired bearer token") from None
        return user, None
