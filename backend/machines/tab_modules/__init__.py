"""نقطه ورود رجیستری ماژول‌های تب بچه (Backend Plugin Registry)."""

from .base import BaseTabModule, TabModuleRegistry, tab_module_registry
from .simple import SimpleTabModule
from .downtime import DowntimeTabModule

# ثبت ماژول‌های پیش‌فرض
tab_module_registry.register(SimpleTabModule())
tab_module_registry.register(DowntimeTabModule())


def register_tab_module(module: BaseTabModule) -> BaseTabModule:
    """ثبت یک ماژول تب جدید (از داخل machines یا هر Django App مستقل)."""
    return tab_module_registry.register(module)


def get_tab_module(tab_type: str | None, *, fallback: bool = True) -> BaseTabModule:
    return tab_module_registry.get(tab_type, fallback=fallback)


def is_valid_tab_type(tab_type: str | None) -> bool:
    return tab_module_registry.is_registered(tab_type)


def list_tab_modules() -> list[BaseTabModule]:
    return tab_module_registry.all()


def serialize_tab_modules() -> list[dict]:
    return tab_module_registry.serialize_all()


__all__ = [
    "BaseTabModule",
    "TabModuleRegistry",
    "tab_module_registry",
    "register_tab_module",
    "get_tab_module",
    "is_valid_tab_type",
    "list_tab_modules",
    "serialize_tab_modules",
]
