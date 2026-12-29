from django.apps import AppConfig


class OilmillConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "oilmill"

    def ready(self) -> None:
        from . import checks, signals  # noqa: F401
