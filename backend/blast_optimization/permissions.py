"""یکپارچه‌سازی دسترسی‌ها و ایزولاسیون داده ماژول بهینه‌سازی انفجار با RBAC موجود سامانه."""

from __future__ import annotations

from rest_framework.exceptions import PermissionDenied, ValidationError

from accounts.permissions import (
    ROLE_ADMIN,
    ROLE_MANAGER,
    user_has_any_tab_permission,
    user_has_tab_permission,
)
from accounts.services import get_user_factory
from machines.models import FactoryTab


def is_admin_or_manager(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_superuser:
        return True
    profile = getattr(user, "profile", None)
    return bool(profile and profile.role in (ROLE_ADMIN, ROLE_MANAGER))


def resolve_authorized_tab(request, tab_id=None, action: str = "view") -> FactoryTab:
    raw_id = tab_id
    if raw_id is None:
        raw_id = request.query_params.get("tab") or (
            request.data.get("tab") if hasattr(request, "data") and hasattr(request.data, "get") else None
        )
    if not raw_id:
        raise ValidationError({"tab": "شناسه تب (tab) الزامی است."})
    try:
        tid = int(raw_id)
    except (TypeError, ValueError):
        raise ValidationError({"tab": "شناسه تب نامعتبر است."})

    tab = FactoryTab.objects.select_related("factory", "parent").filter(pk=tid).first()
    if not tab:
        raise ValidationError({"tab": "تب مورد نظر یافت نشد."})

    user_factory = get_user_factory(request.user)
    if user_factory is not None and tab.factory_id != user_factory.id:
        raise PermissionDenied("شما به این کارخانه/معدن و فایل‌های این تب دسترسی ندارید.")

    if action == "view":
        allowed = user_has_any_tab_permission(request.user, tab.id, "view", "reports", "manage")
    elif action == "reports":
        allowed = user_has_any_tab_permission(request.user, tab.id, "reports", "view", "manage")
    elif action == "manage_settings":
        allowed = is_admin_or_manager(request.user) or user_has_tab_permission(request.user, tab.id, "manage")
    elif action == "approve_models":
        allowed = bool(
            request.user.is_superuser
            or is_admin_or_manager(request.user)
            or user_has_tab_permission(request.user, tab.id, "manage")
        )
    else:
        allowed = user_has_tab_permission(request.user, tab.id, action)

    if not allowed:
        raise PermissionDenied("شما مجوز انجام این عملیات را در ماژول بهینه‌سازی انفجار ندارید.")

    return tab


def get_blast_capabilities_for_user(user, tab: FactoryTab) -> dict[str, bool]:
    is_mgr = is_admin_or_manager(user)
    can_view = user_has_any_tab_permission(user, tab.id, "view", "reports", "manage")
    can_create = user_has_tab_permission(user, tab.id, "create")
    can_edit = user_has_tab_permission(user, tab.id, "edit")
    can_delete = user_has_tab_permission(user, tab.id, "delete")
    can_reports = user_has_any_tab_permission(user, tab.id, "reports", "view", "manage")
    can_manage = bool(is_mgr or user_has_tab_permission(user, tab.id, "manage"))
    return {
        "can_view": can_view,
        "can_create": can_create,
        "can_edit": can_edit,
        "can_delete": can_delete,
        "can_reports": can_reports,
        "can_manage": can_manage,
        "can_manage_crusher": can_manage,
        "can_manage_reference_catalog": can_manage,
        "can_manage_models": bool(user.is_superuser or can_manage),
        "can_review_training_samples": can_manage,
    }
