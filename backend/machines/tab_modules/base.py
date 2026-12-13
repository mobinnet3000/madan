"""
قرارداد پایه و رجیستری مرکزی ماژول‌های تب بچه (Modular Child-Tab Architecture).

هسته‌ی FactoryTab تنها شناسنامه و زیرساخت مشترک تب‌ها را نگه می‌دارد و هیچ منطق
اختصاصی از انواع مختلف تب‌ها داخل خود ندارد. هر نوع تب جدید (فعلاً simple و downtime
و در آینده ماژول‌های بعدی یا حتی Django Appهای مستقل) از BaseTabModule ارث می‌برد
و خودش را در tab_module_registry ثبت می‌کند.
"""

from __future__ import annotations

from typing import Any


class BaseTabModule:
    """کلاس پایه برای تمام ماژول‌های تب بچه."""

    key: str = ""
    label: str = ""
    badge_label: str = ""
    description: str = ""
    default_icon: str = "layers"
    default_color: str = "slate"
    order: int = 100
    capabilities: dict[str, bool] = {}

    def default_type_config(self) -> dict[str, Any]:
        return {}

    def validate_type_config(self, tab, config: dict[str, Any] | None) -> dict[str, Any]:
        if config is None:
            return self.default_type_config()
        if not isinstance(config, dict):
            raise ValueError("تنظیمات اختصاصی نوع تب (type_config) باید یک شیء JSON باشد.")
        return dict(config)

    def get_effective_tab(self, tab):
        """آبجکت سازگار با موتور گزارش‌ساز و ویجت‌ها (tab_reports)."""
        return tab

    def get_allowed_report_filters(self, tab) -> tuple[str, ...]:
        from machines.tab_reports import ALLOWED_REPORT_FILTERS

        return ALLOWED_REPORT_FILTERS

    def get_report_schema(self, tab) -> dict[str, Any]:
        """اسکیمای فیلدها و متادیتا برای فرم ثبت یا گزارش‌ساز این تب."""
        from machines.factory_tabs import build_schema

        return build_schema(tab)

    def run_report(self, tab, report, params, only_widget_ids=None) -> dict[str, Any]:
        raise NotImplementedError(f"ماژول «{self.key}» اجرای گزارش را پیاده‌سازی نکرده است.")

    def get_preview_rows(self, tab, report, params) -> tuple[Any, list[dict[str, Any]]]:
        raise NotImplementedError(f"ماژول «{self.key}» پیش‌نمایش ویجت را پیاده‌سازی نکرده است.")

    def get_card_stats(self, tab) -> dict[str, Any]:
        """آمار خلاصه کارت تب در هاب تب مادر (تعداد رکورد و آخرین تاریخ)."""
        return {"count": 0, "last_date": None}

    def export_module_data(self, tab) -> dict[str, Any]:
        """ساختار اختصاصی این ماژول هنگام خروجی JSON تب (بدون رکوردها)."""
        return {}

    def import_module_data(self, tab, raw_payload: dict[str, Any], valid_line_ids: set[int] | None = None) -> None:
        """بازیابی ساختار اختصاصی این ماژول هنگام ایمپورت JSON تب."""
        return None

    def sanitize_type_config_for_import(
        self,
        raw_config: dict[str, Any] | None,
        valid_line_ids: set[int] | None = None,
    ) -> dict[str, Any]:
        return dict(raw_config) if isinstance(raw_config, dict) else self.default_type_config()

    def on_tab_created(self, tab) -> None:
        """هوک اختیاری پس از ایجاد تب جدید از این نوع."""
        return None

    def to_metadata(self) -> dict[str, Any]:
        return {
            "key": self.key,
            "label": self.label,
            "badge_label": self.badge_label or self.label,
            "description": self.description,
            "default_icon": self.default_icon,
            "default_color": self.default_color,
            "order": self.order,
            "capabilities": dict(self.capabilities),
            "default_type_config": self.default_type_config(),
        }


class TabModuleRegistry:
    """رجیستری مرکزی ماژول‌های تب بچه."""

    def __init__(self) -> None:
        self._modules: dict[str, BaseTabModule] = {}

    def register(self, module: BaseTabModule) -> BaseTabModule:
        if not module.key:
            raise ValueError("هر ماژول تب باید کلید (key) معتبر داشته باشد.")
        self._modules[module.key] = module
        return module

    def is_registered(self, key: str | None) -> bool:
        return bool(key) and key in self._modules

    def get(self, key: str | None, *, fallback: bool = True) -> BaseTabModule:
        if key and key in self._modules:
            return self._modules[key]
        if fallback and "simple" in self._modules:
            return self._modules["simple"]
        raise KeyError(f"نوع تب «{key}» در رجیستری ثبت نشده است.")

    def all(self) -> list[BaseTabModule]:
        return sorted(self._modules.values(), key=lambda m: (m.order, m.key))

    def keys(self) -> list[str]:
        return [m.key for m in self.all()]

    def serialize_all(self) -> list[dict[str, Any]]:
        return [m.to_metadata() for m in self.all()]


tab_module_registry = TabModuleRegistry()
