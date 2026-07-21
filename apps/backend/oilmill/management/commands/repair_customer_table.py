from django.core.management.base import BaseCommand
from django.db import connection, transaction
from django.db import models

from ...models import Customer


FIELDS_TO_ADD = {
    "first_name": models.CharField(max_length=80, blank=True, default=""),
    "middle_name": models.CharField(max_length=80, blank=True, default=""),
    "last_name": models.CharField(max_length=80, blank=True, default=""),
    "street_name": models.CharField(max_length=120, blank=True, default=""),
    "street_number": models.CharField(max_length=20, blank=True, default=""),
    "street_snc": models.BooleanField(default=False),
    "street_type": models.CharField(max_length=30, blank=True, default=""),
}


class Command(BaseCommand):
    help = "Check Customer table for missing columns and add them if needed."

    def handle(self, *args, **options):
        table = Customer._meta.db_table
        with connection.cursor() as cursor:
            existing = {col.name for col in connection.introspection.get_table_description(cursor, table)}

        missing = [name for name in FIELDS_TO_ADD.keys() if name not in existing]
        if not missing:
            self.stdout.write(self.style.SUCCESS("No missing Customer columns detected."))
            return

        self.stdout.write(f"Missing columns detected: {', '.join(missing)}")

        # Add missing columns using schema_editor; use defaults to avoid NULL issues
        try:
            with transaction.atomic(), connection.schema_editor() as editor:
                for name in missing:
                    field = FIELDS_TO_ADD[name]
                    # ensure field has correct name for schema editor
                    field.set_attributes_from_name(name)
                    editor.add_field(Customer, field)
                    self.stdout.write(self.style.SUCCESS(f"Added column `{name}`"))
        except Exception as exc:
            self.stderr.write(self.style.ERROR(f"Failed to add columns: {exc}"))
            raise
