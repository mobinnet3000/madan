from ipaddress import ip_address
from django.contrib.auth.models import User
from .models import UserProfile, ActivityLog


def get_user_factory(user: User):
    """Returns the factory the user is scoped to, or None for full access."""
    if user.is_superuser:
        return None
    profile = getattr(user, 'profile', None)
    if profile and profile.role == 'admin':
        return None
    return profile.factory if profile else None


def extract_client_ip(request):
    """استخراج آی‌پی واقعی کاربر حتی پشت پروکسی/سی‌پنل/کلودفلر."""
    if not request:
        return None
    candidates = []
    cf_ip = request.META.get('HTTP_CF_CONNECTING_IP')
    if cf_ip:
        candidates.append(cf_ip.strip())
    xff = request.META.get('HTTP_X_FORWARDED_FOR')
    if xff:
        for part in xff.split(','):
            part = part.strip()
            if part:
                candidates.append(part)
    real_ip = request.META.get('HTTP_X_REAL_IP')
    if real_ip:
        candidates.append(real_ip.strip())
    remote = request.META.get('REMOTE_ADDR')
    if remote:
        candidates.append(remote.strip())

    for cand in candidates:
        # حذف پورت احتمالی روی IPv4
        if cand.count(':') == 1 and '.' in cand:
            cand = cand.split(':', 1)[0]
        try:
            ip_address(cand)
            return cand
        except ValueError:
            continue
    return None


def parse_device_label(ua: str) -> str:
    """تبدیل User-Agent خام به عنوان کوتاه و خوانای مرورگر و سیستم‌عامل."""
    if not ua:
        return ''
    s = ua.lower()
    if 'edg/' in s or 'edge/' in s:
        browser = 'Edge'
    elif 'opr/' in s or 'opera' in s:
        browser = 'Opera'
    elif 'firefox/' in s or 'fxios/' in s:
        browser = 'Firefox'
    elif 'chrome/' in s or 'crios/' in s:
        browser = 'Chrome'
    elif 'safari/' in s:
        browser = 'Safari'
    else:
        browser = 'مرورگر'

    if 'iphone' in s:
        os_name = 'iPhone'
    elif 'ipad' in s:
        os_name = 'iPad'
    elif 'android' in s:
        os_name = 'Android'
    elif 'windows' in s:
        os_name = 'Windows'
    elif 'mac os' in s or 'macintosh' in s:
        os_name = 'macOS'
    elif 'linux' in s:
        os_name = 'Linux'
    else:
        os_name = 'دستگاه نامشخص'

    return f'{browser} · {os_name}'


def build_field_diff(before: dict, after: dict, labels: dict | None = None, max_items: int = 25) -> list[dict]:
    """محاسبه دقیق تغییرات فیلد به فیلد (مقدار قبلی -> مقدار جدید)."""
    labels = labels or {}
    changes = []
    all_keys = list(dict.fromkeys([*(before or {}).keys(), *(after or {}).keys()]))
    for k in all_keys:
        old_v = (before or {}).get(k)
        new_v = (after or {}).get(k)
        if old_v == new_v:
            continue
        if (old_v is None or old_v == '') and (new_v is None or new_v == ''):
            continue
        changes.append({
            'key': str(k),
            'field': str(labels.get(k, k)),
            'old': '—' if old_v in (None, '') else old_v,
            'new': '—' if new_v in (None, '') else new_v,
        })
        if len(changes) >= max_items:
            break
    return changes


def log_activity(
    user,
    action,
    model_name,
    object_repr,
    request=None,
    description='',
    factory=None,
    details=None,
):
    ip = extract_client_ip(request)
    ua = ''
    payload_details = dict(details) if isinstance(details, dict) else {}
    if request:
        ua = (request.META.get('HTTP_USER_AGENT') or '')[:255]
        if 'path' not in payload_details and getattr(request, 'path', None):
            payload_details['path'] = request.path
        if 'method' not in payload_details and getattr(request, 'method', None):
            payload_details['method'] = request.method

    ActivityLog.objects.create(
        user=user,
        action=action,
        model_name=model_name,
        object_repr=str(object_repr)[:200],
        description=description,
        factory=factory,
        ip=ip,
        user_agent=ua,
        details=payload_details,
    )


def ensure_profile(user: User):
    UserProfile.objects.get_or_create(user=user)
