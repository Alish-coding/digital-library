from django.db import migrations


def add_public_policy(apps, schema_editor):
    policy = apps.get_model("catalog", "AccessPolicy")
    policy.objects.using(schema_editor.connection.alias).get_or_create(
        code="public-view", defaults={"allows_public_view": True},
    )


class Migration(migrations.Migration):
    dependencies = [("catalog", "0009_resource_access_policies")]
    operations = [migrations.RunPython(add_public_policy, migrations.RunPython.noop)]
