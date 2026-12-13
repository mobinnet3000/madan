from django.apps import AppConfig


class ExplorationDrillingConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "exploration_drilling"
    verbose_name = "مدیریت حفاری اکتشافی"

    def ready(self):
        from machines.tab_modules import register_tab_module
        from exploration_drilling.tab_module import ExplorationDrillingTabModule

        register_tab_module(ExplorationDrillingTabModule())
