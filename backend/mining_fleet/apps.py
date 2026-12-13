from django.apps import AppConfig


class MiningFleetConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "mining_fleet"
    verbose_name = "مدیریت ناوگان معدنی و چرخه بارگیری و حمل"

    def ready(self):
        from machines.tab_modules import register_tab_module
        from mining_fleet.tab_module import FleetHaulageTabModule

        register_tab_module(FleetHaulageTabModule())
