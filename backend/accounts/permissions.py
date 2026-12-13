"""
سیستم دسترسی مبتنی بر نقش (RBAC) — شامل دسترسی‌های کلی و دسترسی‌های تفکیکی به ازای هر تب کارخانه.

- `PERMISSIONS_CATALOG`: کاتالوگ دسترسی‌های پایه برنامه (کد + برچسب + گروه).
- `permissions_catalog()`: کاتالوگ کامل شامل بخش مجزای هر تب ایجادشده (`tab.<id>.<action>`).
- `permissions_for_role`: دسترسی‌های پیش‌فرض هر نقش.
- جدول `RolePermissionConfig` اجازه می‌دهد ماتریس «نقش × دسترسی» (هم کلی و هم برای هر تب) سفارشی شود.
- دسترسی مؤثر هر کاربر = پیکربندی نقش + دسترسی‌های افزوده‌شده − دسترسی‌های ممنوع‌شده (در پروفایل کاربر).
"""

import functools
import re
from django.http import JsonResponse
from rest_framework import permissions

ROLE_ADMIN = "admin"
ROLE_MANAGER = "manager"
ROLE_OPERATOR = "operator"
ROLE_VIEWER = "viewer"

ROLE_CHOICES = [
    (ROLE_ADMIN, "مدیر سیستم (ادمین)"),
    (ROLE_MANAGER, "مدیر کارخانه"),
    (ROLE_OPERATOR, "اپراتور"),
    (ROLE_VIEWER, "بیننده (فقط مشاهده)"),
]

ALL_PERMISSIONS = [
    "dashboard.view",
    "factory.view",
    "contractor.manage",
    "lines.view",
    "lines.manage",
    "devices.view",
    "devices.manage",
    "logs.view",
    "logs.create",
    "logs.edit",
    "logs.delete",
    "logs.bulk",
    "logs.reports",
    "logs.view_settings",
    "factory-tabs.view",
    "factory-tabs.create",
    "factory-tabs.edit",
    "factory-tabs.delete",
    "factory-tabs.bulk",
    "factory-tabs.reports",
    "factory-tabs.view_settings",
    "factory-tabs.manage",
    "factory-tabs.widgets",
    "reports.view",
    "reports.export",
    "activity.view",
    "users.view",
    "users.manage",
    "roles.view",
    "roles.manage",
    "management.menu",
    "settings.view",
    "settings.manage",
]
ALL_SET = frozenset(ALL_PERMISSIONS)

# دسترسی‌های تفکیکی به ازای هر تب کارخانه: tab.<tab_id>.<action>
TAB_PERMISSION_ACTIONS = [
    ("view", "مشاهده تب و رکوردها"),
    ("create", "ثبت رکورد جدید"),
    ("edit", "ویرایش رکوردها"),
    ("delete", "حذف رکوردها"),
    ("bulk", "ثبت گروهی و ورود اکسل"),
    ("reports", "مشاهده گزارش‌ها و ویجت‌ها"),
    ("view_settings", "تنظیمات نمایش، صفحه‌بندی و تجمیع روزانه"),
    ("manage", "تنظیمات تب و فرمول‌ها"),
    ("widgets", "طراحی و ویرایش گزارش‌ساز و ویجت‌ها"),
]
RESTRICTED_TAB_ACTIONS = frozenset({"view_settings", "manage", "widgets"})
_TAB_PERM_RE = re.compile(r"^tab\.(\d+)\.([a-z_]+)$")

# دسترسی‌های مدیریتی/تنظیمات که برای اپراتور و بیننده غیرفعال و قفل می‌مانند
# (فقط برای ادمین و به‌صورت قابل‌انتخاب برای مدیر کارخانه)
RESTRICTED_FROM_LOW_ROLES = frozenset({
    "contractor.manage",
    "lines.manage",
    "devices.manage",
    "logs.view_settings",
    "factory-tabs.view_settings",
    "factory-tabs.widgets",
    "factory-tabs.manage",
    "activity.view",
    "users.view",
    "users.manage",
    "roles.view",
    "roles.manage",
    "settings.view",
    "settings.manage",
})

PERMISSIONS_CATALOG = [
    {"code": "dashboard.view", "label": "مشاهده داشبورد", "group": "داشبورد"},
    {"code": "factory.view", "label": "مشاهده کارخانه و شیفت‌ها", "group": "کارخانه"},
    {"code": "contractor.manage", "label": "مدیریت پیمانکاران", "group": "کارخانه"},
    {"code": "lines.view", "label": "مشاهده خطوط تولید", "group": "خطوط تولید"},
    {
        "code": "lines.manage",
        "label": "مدیریت خطوط (ویرایش و ویژگی‌ها)",
        "group": "خطوط تولید",
    },
    {"code": "devices.view", "label": "مشاهده دستگاه‌ها", "group": "دستگاه‌ها"},
    {
        "code": "devices.manage",
        "label": "مدیریت دستگاه‌ها (ویرایش و ویژگی‌ها)",
        "group": "دستگاه‌ها",
    },
    {"code": "logs.view", "label": "مشاهده توقفات خط تولید", "group": "توقفات خط تولید"},
    {"code": "logs.create", "label": "ثبت توقف خط تولید", "group": "توقفات خط تولید"},
    {"code": "logs.edit", "label": "ویرایش توقف خط تولید", "group": "توقفات خط تولید"},
    {"code": "logs.delete", "label": "حذف توقف خط تولید", "group": "توقفات خط تولید"},
    {"code": "logs.bulk", "label": "ثبت گروهی توقفات خط تولید", "group": "توقفات خط تولید"},
    {"code": "logs.reports", "label": "مشاهده گزارش‌ها و ویجت‌های توقفات", "group": "توقفات خط تولید"},
    {"code": "logs.view_settings", "label": "تنظیمات نمایش و ستون‌های توقفات", "group": "توقفات خط تولید"},
    {"code": "factory-tabs.view", "label": "پیش‌فرض کلی: مشاهده تب‌ها", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {"code": "factory-tabs.create", "label": "پیش‌فرض کلی: ثبت رکورد", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {"code": "factory-tabs.edit", "label": "پیش‌فرض کلی: ویرایش رکورد", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {"code": "factory-tabs.delete", "label": "پیش‌فرض کلی: حذف رکورد", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {"code": "factory-tabs.bulk", "label": "پیش‌فرض کلی: ثبت گروهی و اکسل", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {"code": "factory-tabs.reports", "label": "پیش‌فرض کلی: مشاهده گزارش‌ها", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {"code": "factory-tabs.view_settings", "label": "پیش‌فرض کلی: تنظیمات نمایش", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {"code": "factory-tabs.manage", "label": "پیش‌فرض کلی: ساخت تب و تنظیمات/فرمول‌ها", "group": "پیش‌فرض کلی تب‌های کارخانه"},
    {
        "code": "factory-tabs.widgets",
        "label": "طراحی و ویرایش گزارش‌ساز و ویجت‌ها (پیش‌فرض تب‌ها و توقفات)",
        "group": "گزارش‌ها",
    },
    {
        "code": "reports.view",
        "label": "مشاهده گزارش‌ها و تحلیل‌ها",
        "group": "گزارش‌ها",
    },
    {"code": "reports.export", "label": "خروجی گزارش‌ها (PDF / Excel / CSV / JSON)", "group": "گزارش‌ها"},
    {"code": "activity.view", "label": "مشاهده لاگ فعالیت‌ها", "group": "مدیریت"},
    {"code": "users.view", "label": "مشاهده کاربران", "group": "مدیریت"},
    {
        "code": "users.manage",
        "label": "مدیریت کاربران (ایجاد/ویرایش/حذف)",
        "group": "مدیریت",
    },
    {"code": "roles.view", "label": "مشاهده نقش‌ها و دسترسی‌ها", "group": "مدیریت"},
    {"code": "roles.manage", "label": "تعریف دسترسی‌های نقش‌ها", "group": "مدیریت"},
    {"code": "management.menu", "label": "مشاهده منوی «مدیریت» در نوار بالای سایت", "group": "مدیریت"},
    {"code": "settings.view", "label": "مشاهده تنظیمات کارخانه، خط و علل خرابی", "group": "تنظیمات"},
    {"code": "settings.manage", "label": "مدیریت تنظیمات کارخانه، خط و علل خرابی", "group": "تنظیمات"},
]


def tab_permission_code(tab_id, action):
    return f"tab.{int(tab_id)}.{action}"


def parse_tab_permission_code(code):
    m = _TAB_PERM_RE.match(str(code or ""))
    if not m:
        return None
    return int(m.group(1)), m.group(2)


def _is_restricted_perm(code):
    if code in RESTRICTED_FROM_LOW_ROLES:
        return True
    parsed = parse_tab_permission_code(code)
    return bool(parsed and parsed[1] in RESTRICTED_TAB_ACTIONS)


def _active_factory_tabs(factory_id=None):
    from machines.models import FactoryTab

    qs = (
        FactoryTab.objects.select_related("factory", "parent")
        .filter(is_active=True)
        .order_by("factory_id", "order", "id")
    )
    if factory_id is not None:
        qs = qs.filter(factory_id=factory_id)
    return list(qs)


def filter_custom_permissions_for_factory(custom, factory_id):
    """حذف دسترسی‌های تب‌های متعلق به کارخانه‌های دیگر هنگام ذخیره پروفایل کاربر."""
    if not isinstance(custom, dict):
        return {"granted": [], "denied": []}
    allowed_tab_ids = None
    if factory_id is not None:
        allowed_tab_ids = {t.id for t in _active_factory_tabs(factory_id=factory_id)}

    def _clean(codes):
        out = []
        for c in codes or []:
            parsed = parse_tab_permission_code(c)
            if parsed is not None and allowed_tab_ids is not None and parsed[0] not in allowed_tab_ids:
                continue
            out.append(c)
        return out

    return {
        "granted": _clean(custom.get("granted", [])),
        "denied": _clean(custom.get("denied", [])),
    }


def all_permission_codes():
    codes = list(ALL_PERMISSIONS)
    for t in _active_factory_tabs():
        for act, _ in TAB_PERMISSION_ACTIONS:
            codes.append(tab_permission_code(t.id, act))
    return codes


def restricted_codes_for_low_roles():
    restricted = set(RESTRICTED_FROM_LOW_ROLES)
    for t in _active_factory_tabs():
        for act in RESTRICTED_TAB_ACTIONS:
            restricted.add(tab_permission_code(t.id, act))
    return restricted


def permissions_catalog(factory_id=None):
    """کاتالوگ کامل دسترسی‌ها شامل بخش اختصاصی هر تب کارخانه."""
    from machines.tab_modules import get_tab_module

    items = list(PERMISSIONS_CATALOG)
    for t in _active_factory_tabs(factory_id=factory_id):
        mod = get_tab_module(getattr(t, "tab_type", "simple"))
        grp = f"تب ({mod.badge_label}): {t.name}"
        fac_name = t.factory.name if t.factory_id else ""
        parent_name = t.parent.name if t.parent_id else ""
        for act, act_label in TAB_PERMISSION_ACTIONS:
            items.append({
                "code": tab_permission_code(t.id, act),
                "label": act_label,
                "group": grp,
                "tab_id": t.id,
                "tab_name": t.name,
                "tab_type": mod.key,
                "tab_type_badge": mod.badge_label,
                "parent_name": parent_name,
                "factory_id": t.factory_id,
                "factory_name": fac_name,
            })
    return items


def permissions_for_role(role):
    """پیش‌فرض دسترسی‌های پایه یک نقش."""
    if role == ROLE_ADMIN:
        return ALL_SET
    if role == ROLE_MANAGER:
        return {
            "dashboard.view",
            "factory.view",
            "contractor.manage",
            "lines.view",
            "lines.manage",
            "devices.view",
            "devices.manage",
            "logs.view",
            "logs.create",
            "logs.edit",
            "logs.delete",
            "logs.bulk",
            "logs.reports",
            "factory-tabs.view",
            "factory-tabs.create",
            "factory-tabs.edit",
            "factory-tabs.delete",
            "factory-tabs.bulk",
            "factory-tabs.reports",
            "reports.view",
            "reports.export",
            "activity.view",
            "users.view",
            "users.manage",
        }
    if role == ROLE_OPERATOR:
        return {
            "dashboard.view",
            "factory.view",
            "lines.view",
            "devices.view",
            "logs.view",
            "logs.create",
            "logs.bulk",
            "logs.reports",
            "factory-tabs.view",
            "factory-tabs.create",
            "factory-tabs.bulk",
            "factory-tabs.reports",
            "reports.view",
            "reports.export",
        }
    if role == ROLE_VIEWER:
        return {
            "dashboard.view",
            "factory.view",
            "lines.view",
            "devices.view",
            "logs.view",
            "logs.reports",
            "factory-tabs.view",
            "factory-tabs.reports",
            "reports.view",
        }
    return set()


def _sanitize_role_enabled(role, perms_iterable, valid_codes=None):
    valid = valid_codes if valid_codes is not None else set(all_permission_codes())
    perms = set(perms_iterable) & valid
    if role in (ROLE_OPERATOR, ROLE_VIEWER):
        perms = {p for p in perms if not _is_restricted_perm(p)}
    return perms


def _resolve_role_effective_set(role, defaults, config_map, tab_ids):
    if role == ROLE_ADMIN:
        res = set(ALL_PERMISSIONS)
        for tid in tab_ids:
            for act, _ in TAB_PERMISSION_ACTIONS:
                res.add(tab_permission_code(tid, act))
        return res

    enabled = set()
    for p in ALL_PERMISSIONS:
        if config_map.get(p, p in defaults):
            enabled.add(p)

    for tid in tab_ids:
        for act, _ in TAB_PERMISSION_ACTIONS:
            code = tab_permission_code(tid, act)
            if code in config_map:
                val = config_map[code]
            else:
                val = f"factory-tabs.{act}" in enabled
            if val and not (role in (ROLE_OPERATOR, ROLE_VIEWER) and act in RESTRICTED_TAB_ACTIONS):
                enabled.add(code)

    if role in (ROLE_OPERATOR, ROLE_VIEWER):
        enabled = {p for p in enabled if not _is_restricted_perm(p)}
    return enabled


def effective_role_permissions(role):
    """دسترسی‌های نقش با اعمال ماتریس سفارشی و وراثت هر تب."""
    tab_ids = [t.id for t in _active_factory_tabs()]
    if role == ROLE_ADMIN:
        return _resolve_role_effective_set(role, ALL_SET, {}, tab_ids)

    from .models import RolePermissionConfig

    defaults = permissions_for_role(role)
    config = {
        row.permission: row.enabled
        for row in RolePermissionConfig.objects.filter(role=role)
    }
    return _resolve_role_effective_set(role, defaults, config, tab_ids)


def role_permission_matrix():
    """ماتریس کامل نقش × دسترسی (شامل کلی و به ازای هر تب)."""
    from .models import RolePermissionConfig

    tabs = _active_factory_tabs()
    tab_ids = [t.id for t in tabs]
    all_codes = list(ALL_PERMISSIONS) + [
        tab_permission_code(tid, act)
        for tid in tab_ids
        for act, _ in TAB_PERMISSION_ACTIONS
    ]
    all_rows = list(RolePermissionConfig.objects.all())
    by_role = {}
    for c in all_rows:
        by_role.setdefault(c.role, {})[c.permission] = c.enabled

    matrix = {}
    for role, _ in ROLE_CHOICES:
        eff = _resolve_role_effective_set(
            role, permissions_for_role(role), by_role.get(role, {}), tab_ids
        )
        matrix[role] = {code: (code in eff) for code in all_codes}
    return matrix


def save_role_permission_matrix(role, enabled_list):
    """ذخیره ماتریس یک نقش (دسترسی‌های کلی + دسترسی‌های اختصاصی هر تب)."""
    from .models import RolePermissionConfig

    valid_codes = all_permission_codes()
    valid_set = set(valid_codes)
    if role == ROLE_ADMIN:
        enabled_set = valid_set
    else:
        enabled_set = _sanitize_role_enabled(role, enabled_list, valid_codes=valid_set)

    RolePermissionConfig.objects.filter(role=role).delete()
    rows = [
        RolePermissionConfig(role=role, permission=p, enabled=(p in enabled_set))
        for p in valid_codes
    ]
    RolePermissionConfig.objects.bulk_create(rows)
    return {p: (p in enabled_set) for p in valid_codes}


def user_permissions(user):
    """مجموعه دسترسی‌های مؤثر یک کاربر (شامل اولویت‌دهی دقیق هر تب و محدود به کارخانه کاربر)."""
    if user.is_superuser:
        tab_ids = [t.id for t in _active_factory_tabs()]
        return set(ALL_PERMISSIONS) | {
            tab_permission_code(tid, act)
            for tid in tab_ids
            for act, _ in TAB_PERMISSION_ACTIONS
        }
    profile = getattr(user, "profile", None)
    if profile is None:
        return set()
    if profile.role == ROLE_ADMIN:
        tab_ids = [t.id for t in _active_factory_tabs()]
        return set(ALL_PERMISSIONS) | {
            tab_permission_code(tid, act)
            for tid in tab_ids
            for act, _ in TAB_PERMISSION_ACTIONS
        }

    tabs = _active_factory_tabs(factory_id=profile.factory_id) if profile.factory_id else []
    tab_ids = [t.id for t in tabs]

    from .models import RolePermissionConfig

    role = profile.role
    defaults = permissions_for_role(role)
    role_config = {
        row.permission: row.enabled
        for row in RolePermissionConfig.objects.filter(role=role)
    }

    custom = profile.permissions or {}
    granted = set(custom.get("granted", []))
    denied = set(custom.get("denied", []))
    if role in (ROLE_OPERATOR, ROLE_VIEWER):
        granted = {p for p in granted if not _is_restricted_perm(p)}

    # دسترسی‌های پایه کلی
    resolved = set()
    for p in ALL_PERMISSIONS:
        if p in denied:
            continue
        if p in granted or role_config.get(p, p in defaults):
            resolved.add(p)

    # دسترسی‌های هر تب بر اساس زنجیره اولویت:
    # ۱) منع/اعطای سفارشی کاربر برای خود تب
    # ۲) تنظیم سفارشی نقش برای خود تب
    # ۳) دسترسی کلی کاربر/نقش برای factory-tabs.<action>
    for tid in tab_ids:
        for act, _ in TAB_PERMISSION_ACTIONS:
            if role in (ROLE_OPERATOR, ROLE_VIEWER) and act in RESTRICTED_TAB_ACTIONS:
                continue
            t_code = tab_permission_code(tid, act)
            if t_code in denied:
                continue
            if t_code in granted:
                resolved.add(t_code)
                continue
            if t_code in role_config:
                if role_config[t_code]:
                    resolved.add(t_code)
                continue
            if f"factory-tabs.{act}" in resolved:
                resolved.add(t_code)

    if role in (ROLE_OPERATOR, ROLE_VIEWER):
        resolved = {p for p in resolved if not _is_restricted_perm(p)}
    return resolved


def user_has_permission(user, code):
    if user.is_superuser:
        return True
    if isinstance(code, (tuple, list, set, frozenset)):
        perms = user_permissions(user)
        return any(c in perms for c in code)
    return code in user_permissions(user)


def user_has_tab_permission(user, tab_id, action):
    """بررسی دسترسی یک کاربر به عملیات مشخص روی یک تب خاص."""
    if user.is_superuser:
        return True
    profile = getattr(user, "profile", None)
    if profile and profile.role == ROLE_ADMIN:
        return True
    if not tab_id:
        return user_has_permission(user, f"factory-tabs.{action}")
    return tab_permission_code(tab_id, action) in user_permissions(user)


def user_has_any_tab_permission(user, tab_id, *actions):
    if user.is_superuser:
        return True
    profile = getattr(user, "profile", None)
    if profile and profile.role == ROLE_ADMIN:
        return True
    perms = user_permissions(user)
    return any(tab_permission_code(tab_id, act) in perms for act in actions)


def user_has_any_permission(user, *codes):
    return user_has_permission(user, codes)


def require_permission(code):
    """دکوریتور بررسی دسترسی برای تابع‌ویوهای @api_view (اجرای مطمئن قبل از بدنه)."""

    def decorator(fn):
        @functools.wraps(fn)
        def wrapper(request, *args, **kwargs):
            if not user_has_permission(request.user, code):
                return JsonResponse(
                    {"detail": "شما به این بخش دسترسی ندارید."}, status=403
                )
            return fn(request, *args, **kwargs)

        return wrapper

    return decorator


class HasPermission(permissions.BasePermission):
    """
    کلاس دسترسی DRF برای ویوست‌ها.
    روی viewset: `required_permission` + `action_permissions` (کلاس)
    """

    message = "شما به این بخش دسترسی ندارید."

    def has_permission(self, request, view):
        action = getattr(view, "action", None)
        ap = getattr(view, "action_permissions", {})
        if action:
            code = ap.get(action) or getattr(view, "required_permission", None)
        else:
            code = ap.get(request.method) or getattr(view, "required_permission", None)
        if not code:
            return True
        return user_has_permission(request.user, code)
