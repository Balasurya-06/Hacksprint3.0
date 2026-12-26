from django.db import migrations, models

OLD = "https://rzp.io/rzp/XYRaPKRo"
NEW = "https://pages.razorpay.com/pl_U96w5dVK3ka0dF/view"


def use_new_link(apps, schema_editor):
    """Old default link → the college's current page. A link an admin typed in Settings is kept."""
    apps.get_model("portal", "SiteConfig").objects.filter(payment_link=OLD).update(payment_link=NEW)


class Migration(migrations.Migration):

    dependencies = [("portal", "0013_member_accounts_mail_queue")]

    operations = [
        migrations.AlterField(model_name="siteconfig", name="payment_link", field=models.URLField(default=NEW, max_length=500)),
        migrations.RunPython(use_new_link, migrations.RunPython.noop),
    ]
