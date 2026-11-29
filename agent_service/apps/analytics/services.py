from django.db.models import Exists, OuterRef, Sum
from django.db.models.functions import Substr
from django.utils import timezone

from apps.commerce.models import Offer, Order
from apps.events.models import BusinessEvent
from apps.licenses.models import License
from apps.payments.models import ReconciliationIssue
from apps.payments.services import ORDER_PREFIX


def metrics():
    offers = Offer.objects.count()
    orders = Order.objects.count()
    paid_orders = Order.objects.filter(status="paid", currency="RUB")
    paid = paid_orders.count()
    reminded = BusinessEvent.objects.filter(kind="checkout_reminder")
    paid_after_reminder = paid_orders.filter(Exists(reminded.filter(
        key=Substr(OuterRef("payment__description"), len(ORDER_PREFIX) + 1),
    )))
    return {
        "learning_signals": BusinessEvent.objects.filter(kind="learning_signal").count(),
        "offers": offers,
        "orders": orders,
        "paid": paid,
        "offer_to_payment": paid / offers if offers else None,
        "test_revenue_rub": str(paid_orders.aggregate(total=Sum("amount"))["total"] or 0),
        "checkout_reminders": reminded.count(),
        "paid_after_reminder": paid_after_reminder.count(),
        "active_test_licenses": License.objects.filter(expires_at__gt=timezone.now()).count(),
        "reconciliation_issues": ReconciliationIssue.objects.count(),
        "reviews": Order.objects.filter(status="review").count(),
    }
