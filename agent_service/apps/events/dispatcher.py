from .models import BusinessEvent


def emit(user, kind, key, data):
    return BusinessEvent.objects.get_or_create(
        user=user, kind=kind, key=key, defaults={"data": data},
    )[0]
