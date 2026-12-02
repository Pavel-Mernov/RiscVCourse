from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("agents", "0008_agenttask_paused_agenttask_priority")]

    operations = [
        migrations.CreateModel(
            name="YooKassaTestProbe",
            fields=[
                ("shop_id", models.CharField(max_length=32, primary_key=True, serialize=False)),
                ("payment_id", models.UUIDField(null=True)),
            ],
        ),
    ]
