from django.apps import AppConfig


class BlastOptimizationConfig(AppConfig):
    default_auto_field = "django.db.models.BigAutoField"
    name = "blast_optimization"
    verbose_name = "بهینه‌سازی انفجار و آنالیز خردایش سنگ (AI)"

    def ready(self):
        from blast_optimization.tab_module import BlastOptimizationTabModule
        from machines.tab_modules import register_tab_module

        register_tab_module(BlastOptimizationTabModule())
