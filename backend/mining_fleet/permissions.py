"""یکپارچه‌سازی دسترسی‌های ماژول ناوگان معدنی و چرخه حمل با RBAC موجود سامانه (`accounts.permissions`)."""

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
            request.data.get("tab") if isinstance(getattr(request, "data", None), dict) else None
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
        raise PermissionDenied("شما به این کارخانه و تب دسترسی ندارید.")

    if action == "view":
        allowed = user_has_any_tab_permission(request.user, tab.id, "view", "reports", "manage")
    elif action == "reports":
        allowed = user_has_any_tab_permission(request.user, tab.id, "reports", "view", "manage")
    elif action == "approve":
        allowed = is_admin_or_manager(request.user) or user_has_any_tab_permission(
            request.user, tab.id, "manage", "edit"
        )
    else:
        allowed = user_has_tab_permission(request.user, tab.id, action)

    if not allowed:
        raise PermissionDenied("شما مجوز انجام این عملیات را در ماژول ناوگان و چرخه حمل ندارید.")

    return tab


def get_fleet_capabilities_for_user(user, tab: FactoryTab) -> dict[str, bool]:
    is_mgr = is_admin_or_manager(user)
    can_view = user_has_any_tab_permission(user, tab.id, "view", "reports", "manage")
    can_create = user_has_tab_permission(user, tab.id, "create")
    can_edit = user_has_tab_permission(user, tab.id, "edit")
    can_delete = user_has_tab_permission(user, tab.id, "delete")
    can_reports = user_has_any_tab_permission(user, tab.id, "reports", "view", "manage")
    can_manage = user_has_tab_permission(user, tab.id, "manage")
    can_approve = bool(is_mgr or can_manage or can_edit)
    return {
        "can_view": can_view,
        "can_create": can_create,
        "can_edit": can_edit,
        "can_delete": can_delete,
        "can_reports": can_reports,
        "can_manage": can_manage,
        "can_approve_reports": can_approve,
        "can_manage_costs": can_approve,
    }
