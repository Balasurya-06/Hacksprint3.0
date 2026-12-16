from django.db import migrations, models


def raise_fee(apps, schema_editor):
    """Old fee → new fee, unless someone already submitted a payment (the fee is fixed from then on)."""
    if not apps.get_model("portal", "PaymentSubmission").objects.exists():
        apps.get_model("portal", "SiteConfig").objects.filter(fee_inr=300).update(fee_inr=500)


class Migration(migrations.Migration):

    dependencies = [("portal", "0004_event_features")]

    operations = [
        migrations.AlterField(model_name="siteconfig", name="fee_inr", field=models.PositiveIntegerField(default=500)),
        migrations.RunPython(raise_fee, migrations.RunPython.noop),
    ]
