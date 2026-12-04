"""Resolve effective features from paid snapshots and debit usage atomically."""

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import F, Q
from django.utils import timezone

from apps.commerce.models import Tariff

from .models import License, UsageDebit


def available_products(member, contest_id=None):
    eligible = Q(order__offer__goal__event__user=member, order__offer__contest_id="") & ~Q(
        order__offer__segment=Tariff.Segment.UNIVERSITY,
    )
    if contest_id:
        eligible |= Q(seats__member=member, order__offer__contest_id=contest_id)
        eligible |= Q(order__offer__goal__event__user=member, order__offer__contest_id=contest_id,
                      order__offer__catalog_snapshot__course_id=contest_id)
    licenses = License.objects.active().filter(eligible).select_related("order__offer").distinct().order_by(
        F("expires_at").asc(nulls_last=True), "pk",
    ) if member else []
    products = [(license_.order.offer.catalog_snapshot, license_) for license_ in licenses]
    free = Tariff.objects.filter(code="free", segment=Tariff.Segment.FREE, active=True).first()
    if free:
        enabled = set(settings.PRICING_ENABLED_FEATURES)
        products.append(({
            "features": [key for key in free.features if key in enabled],
            "usage_limits": {key: limit for key, limit in free.usage_limits.items() if key in enabled},
        }, None))
    return products


def feature_access(user, feature, contest_id=None):
    period = timezone.localdate().replace(day=1)
    wallets = []
    for terms, license_ in available_products(user, contest_id):
        limit = terms.get("usage_limits", {}).get(feature)
        if not limit:
            if feature in terms.get("features", []):
                return None
            continue
        lookup = {"license": license_, "free_period": None if license_ else period}
        used = UsageDebit.objects.filter(user=user, feature=feature, **lookup).count()
        if used < limit:
            wallets.append((lookup, limit - used))
    return wallets


@transaction.atomic
def consume_feature(user, feature, request_key, contest_id=None):
    get_user_model().objects.select_for_update().get(pk=user.pk)
    existing = UsageDebit.objects.filter(user=user, request_key=request_key).first()
    if existing and (existing.feature, existing.contest_id) != (feature, contest_id or ""):
        raise ValueError("Usage key was already used with different input")
    wallets = feature_access(user, feature, contest_id)
    if wallets is None:
        return True, None
    remaining = sum(balance for _, balance in wallets)
    if existing:
        return True, remaining
    if not wallets:
        return False, 0
    UsageDebit.objects.create(
        user=user, feature=feature, request_key=request_key, contest_id=contest_id or "", **wallets[0][0],
    )
    return True, remaining - 1
