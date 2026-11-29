from django.db import migrations


def forward(apps, schema_editor):
    task = apps.get_model("agents", "AgentTask")
    task.objects.filter(status="waiting").update(status="WAITING_APPROVAL")
    task.objects.filter(status="ready", phase="plan").update(status="PLANNING")
    task.objects.filter(status="ready", phase__in=["checkout", "recovery"]).update(status="WAITING_EXTERNAL_EVENT")
    task.objects.filter(status="ready").update(status="PENDING")
    for outcome, state in [("failed", "FAILED"), ("canceled", "CANCELLED"), ("expired", "CANCELLED"),
                           ("review", "NEEDS_REVIEW")]:
        task.objects.filter(status="done", goal__status=outcome).update(status=state)
    task.objects.filter(status="done").update(status="COMPLETED")


def reverse(apps, schema_editor):
    task = apps.get_model("agents", "AgentTask")
    task.objects.filter(status="WAITING_APPROVAL").update(status="waiting")
    task.objects.filter(status__in=["PENDING", "PLANNING", "EXECUTING", "WAITING_EXTERNAL_EVENT", "RETRYING"]).update(
        status="ready",
    )
    task.objects.exclude(status__in=["waiting", "ready"]).update(status="done")


class Migration(migrations.Migration):
    dependencies = [("agents", "0002_agentcontrol_agentgoal_constraints_and_more")]
    operations = [migrations.RunPython(forward, reverse)]
