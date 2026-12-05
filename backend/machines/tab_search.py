"""
موتور جستجوی پیشرفته و نرمال‌سازی‌شده برای رکوردهای تب‌های کارخانه.

چرا این ماژول جایگزین `JSONField__icontains` شد؟
1. در SQLite/JSONField رشته‌های فارسی به شکل escapeشده (`\\u0647...`) ذخیره می‌شوند
   و `icontains` روی آن‌ها مطابقت نمی‌کند.
2. جستجو با ارقام فارسی/عربی (`۱۲۳` یا `١٢٣`)، حروف عربی (`ي`/`ك`)، نیم‌فاصله،
   تاریخ شمسی (`1405/09/15` یا `آذر`)، چند کلمه هم‌زمان و عملگرهای عددی (`>100`)
   را پشتیبانی می‌کند و نام کلیدهای JSON را به‌اشتباه تطبیق نمی‌دهد.
"""

import operator
import re
from functools import reduce

from django.db.models import Q

from .jalali import to_jalali, to_jalali_full, weekday_fa

_TRANS_MAP = str.maketrans(
    {
        "۰": "0",
        "۱": "1",
        "۲": "2",
        "۳": "3",
        "۴": "4",
        "۵": "5",
        "۶": "6",
        "۷": "7",
        "۸": "8",
        "۹": "9",
        "٠": "0",
        "١": "1",
        "٢": "2",
        "٣": "3",
        "٤": "4",
        "٥": "5",
        "٦": "6",
        "٧": "7",
        "٨": "8",
        "٩": "9",
        "ي": "ی",
        "ى": "ی",
        "ئ": "ی",
        "ك": "ک",
        "ة": "ه",
        "ۀ": "ه",
        "أ": "ا",
        "إ": "ا",
        "آ": "ا",
        "\u200c": " ",  # نیم‌فاصله
        "\u0640": "",   # کشیده
    }
)

_TOKEN_RE = re.compile(r'"([^"]+)"|(\S+)')
_CMP_RE = re.compile(r"^(>=|<=|>|<|=)(.+)$")
_RANGE_RE = re.compile(r"^(-?\d+(?:\.\d+)?)\.\.(-?\d+(?:\.\d+)?)$")
_FIELD_PREFIX_RE = re.compile(r"^([^:><=]+?)(:|>=|<=|>|<|=)(.+)$")


def normalize_search_text(val) -> str:
    if val is None:
        return ""
    s = str(val).translate(_TRANS_MAP).lower().strip()
    return " ".join(s.split())


def _to_float(val):
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    s = normalize_search_text(val).replace(",", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _tokenize_query(query: str):
    tokens = []
    for m in _TOKEN_RE.finditer(query.strip()):
        quoted, plain = m.group(1), m.group(2)
        if quoted is not None:
            tokens.append(("phrase", normalize_search_text(quoted)))
        elif plain:
            tokens.append(("token", plain))
    return tokens


def _build_tab_field_aliases(tab_id):
    """نگاشت برچسب فارسی/کلید انگلیسی به (source, key) برای جستجوی فیلدمحور مثل `دستگاه:فکی`."""
    aliases = {
        "تاریخ": ("meta", "date"),
        "date": ("meta", "date"),
        "خط": ("meta", "line"),
        "خط تولید": ("meta", "line"),
        "line": ("meta", "line"),
        "پیمانکار": ("meta", "contractor"),
        "contractor": ("meta", "contractor"),
        "ساعت": ("meta", "hour"),
        "hour": ("meta", "hour"),
        "توضیحات": ("meta", "note"),
        "یادداشت": ("meta", "note"),
        "note": ("meta", "note"),
    }
    if not tab_id:
        return aliases
    try:
        from .models import FactoryTabInput, FactoryTabOutput

        tid = int(tab_id)
        for key, name in FactoryTabInput.objects.filter(tab_id=tid).values_list("key", "name"):
            aliases[normalize_search_text(key)] = ("in", key)
            aliases[normalize_search_text(name)] = ("in", key)
        for key, name in FactoryTabOutput.objects.filter(tab_id=tid).values_list("key", "name"):
            aliases[normalize_search_text(key)] = ("out", key)
            aliases[normalize_search_text(name)] = ("out", key)
    except (TypeError, ValueError):
        pass
    return aliases


def _parse_single_token(kind, raw, aliases):
    if kind == "phrase":
        return {"type": "text", "text": raw, "target": None}

    norm_raw = normalize_search_text(raw)

    # مقایسه مستقیم عددی مثل >100 یا <=50 یا 10..50
    m_range = _RANGE_RE.match(norm_raw)
    if m_range:
        return {
            "type": "range",
            "low": float(m_range.group(1)),
            "high": float(m_range.group(2)),
            "target": None,
        }

    m_cmp = _CMP_RE.match(norm_raw)
    if m_cmp:
        num = _to_float(m_cmp.group(2))
        if num is not None:
            return {"type": "cmp", "op": m_cmp.group(1), "num": num, "target": None}

    # پیشوند فیلد مثل خط:1 یا دستگاه:هیدروکن یا توقف>2
    m_fld = _FIELD_PREFIX_RE.match(raw.strip())
    if m_fld:
        lhs = normalize_search_text(m_fld.group(1))
        op = m_fld.group(2)
        rhs = m_fld.group(3).strip()
        target = aliases.get(lhs)
        if target is not None:
            if op == ":":
                m_rhs_range = _RANGE_RE.match(normalize_search_text(rhs))
                if m_rhs_range:
                    return {
                        "type": "range",
                        "low": float(m_rhs_range.group(1)),
                        "high": float(m_rhs_range.group(2)),
                        "target": target,
                    }
                m_rhs_cmp = _CMP_RE.match(normalize_search_text(rhs))
                if m_rhs_cmp:
                    num = _to_float(m_rhs_cmp.group(2))
                    if num is not None:
                        return {"type": "cmp", "op": m_rhs_cmp.group(1), "num": num, "target": target}
                return {"type": "text", "text": normalize_search_text(rhs), "target": target}
            num = _to_float(rhs)
            if num is not None:
                return {"type": "cmp", "op": op, "num": num, "target": target}

    return {"type": "text", "text": norm_raw, "target": None}


def _resolve_target_from_param(search_field, aliases=None):
    if not search_field or search_field == "all":
        return None
    parts = str(search_field).split(".", 1)
    if len(parts) == 2 and parts[0] in ("meta", "in", "out") and parts[1]:
        return (parts[0], parts[1])
    if aliases:
        return aliases.get(normalize_search_text(search_field))
    return None


def _cmp_num(val, op, num):
    v = _to_float(val)
    if v is None:
        return False
    if op == ">":
        return v > num
    if op == ">=":
        return v >= num
    if op == "<":
        return v < num
    if op == "<=":
        return v <= num
    if op == "=":
        return v == num
    return False


def _match_values_for_token(texts, nums, token):
    ttype = token["type"]
    if ttype == "text":
        needle = token["text"]
        if not needle:
            return True
        return any(needle in t for t in texts if t)
    if ttype == "cmp":
        return any(_cmp_num(n, token["op"], token["num"]) for n in nums)
    if ttype == "range":
        low, high = min(token["low"], token["high"]), max(token["low"], token["high"])
        return any(
            (v := _to_float(n)) is not None and low <= v <= high
            for n in nums
        )
    return True


def _extract_target_bucket(target, date_texts, hour_str, line_name, contractor_name, note, inputs, outputs):
    src, key = target
    if src == "meta":
        if key == "date":
            return date_texts, []
        if key == "hour":
            return [normalize_search_text(hour_str)], []
        if key == "line":
            return [normalize_search_text(line_name)], []
        if key == "contractor":
            return [normalize_search_text(contractor_name)], []
        if key == "note":
            return [normalize_search_text(note)], []
        return [], []
    bucket = inputs if src == "in" else outputs
    if not isinstance(bucket, dict):
        return [], []
    val = bucket.get(key)
    if val is None:
        return [], []
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        return [normalize_search_text(val)], [val]
    return [normalize_search_text(val)], [_to_float(val)] if _to_float(val) is not None else []


def _format_date_cache(d, cache):
    if d is None:
        return []
    cached = cache.get(d)
    if cached is not None:
        return cached
    iso = d.isoformat()
    j_short = to_jalali(d)
    j_full = to_jalali_full(d)
    wd = weekday_fa(d)
    res = [
        normalize_search_text(iso),
        normalize_search_text(j_short),
        normalize_search_text(j_short.replace("/", "-")),
        normalize_search_text(j_full),
        normalize_search_text(wd),
    ]
    cache[d] = res
    return res


def apply_tab_search(qs, search, search_field=None, tab_id=None):
    """جستجوی دقیق و نرمال‌سازی‌شده روی رکوردهای تب، بدون خطای Unicode JSON."""
    raw_query = (search or "").strip()
    if not raw_query:
        return qs

    aliases = _build_tab_field_aliases(tab_id)
    raw_tokens = _tokenize_query(raw_query)
    if not raw_tokens:
        return qs

    parsed_tokens = [_parse_single_token(k, r, aliases) for k, r in raw_tokens]
    forced_target = _resolve_target_from_param(search_field, aliases)
    if forced_target is not None:
        for t in parsed_tokens:
            if t["target"] is None:
                t["target"] = forced_target

    date_cache = {}
    matched_ids = []
    scanned = 0

    rows_iter = qs.values_list(
        "id",
        "date_from",
        "date_to",
        "hour",
        "line__name",
        "contractor__name",
        "note",
        "inputs",
        "outputs",
    ).iterator(chunk_size=2000)

    for rec_id, d_from, d_to, hour, line_name, contractor_name, note, inputs, outputs in rows_iter:
        scanned += 1
        date_texts = _format_date_cache(d_from, date_cache)
        if d_to and d_to != d_from:
            date_texts = date_texts + _format_date_cache(d_to, date_cache)
        hour_str = hour.strftime("%H:%M") if hour else ""

        all_texts = None
        all_nums = None

        ok = True
        for tok in parsed_tokens:
            if tok["target"] is not None:
                t_texts, t_nums = _extract_target_bucket(
                    tok["target"], date_texts, hour_str, line_name, contractor_name, note, inputs, outputs
                )
            else:
                if all_texts is None:
                    all_texts = [
                        *date_texts,
                        normalize_search_text(hour_str),
                        normalize_search_text(line_name),
                        normalize_search_text(contractor_name),
                        normalize_search_text(note),
                    ]
                    all_nums = []
                    for bucket in (inputs, outputs):
                        if isinstance(bucket, dict):
                            for v in bucket.values():
                                if v is None or v == "":
                                    continue
                                all_texts.append(normalize_search_text(v))
                                if isinstance(v, (int, float)) and not isinstance(v, bool):
                                    all_nums.append(v)
                    # امکان تطبیق عبارت چندکلمه‌ای بین فیلدها هم وجود داشته باشد
                    all_texts.append(" ".join(t for t in all_texts if t))
                t_texts, t_nums = all_texts, all_nums

            if not _match_values_for_token(t_texts, t_nums, tok):
                ok = False
                break

        if ok:
            matched_ids.append(rec_id)

    if not matched_ids:
        return qs.none()
    if len(matched_ids) == scanned:
        return qs

    # اگر تعداد شناسه‌ها زیاد باشد در دسته‌های ۵۰۰تایی OR می‌سازیم تا محدودیت SQLite رخ ندهد
    if len(matched_ids) <= 500:
        return qs.filter(id__in=matched_ids)

    chunks = [Q(id__in=matched_ids[i : i + 500]) for i in range(0, len(matched_ids), 500)]
    return qs.filter(reduce(operator.or_, chunks))


_DOWNTIME_ALIASES = {
    "تاریخ": ("meta", "date"),
    "date": ("meta", "date"),
    "خط": ("meta", "line"),
    "خط تولید": ("meta", "line"),
    "line": ("meta", "line"),
    "شیفت": ("in", "shift"),
    "shift": ("in", "shift"),
    "دستگاه": ("in", "device"),
    "تجهیز": ("in", "device"),
    "device": ("in", "device"),
    "کد": ("in", "device_code"),
    "علت": ("in", "failure_cause"),
    "علت خرابی": ("in", "failure_cause"),
    "failure_cause": ("in", "failure_cause"),
    "توقف": ("in", "downtime_hours"),
    "ساعت توقف": ("in", "downtime_hours"),
    "downtime": ("in", "downtime_hours"),
    "downtime_hours": ("in", "downtime_hours"),
    "کارکرد": ("in", "runtime_hours"),
    "runtime": ("in", "runtime_hours"),
    "runtime_hours": ("in", "runtime_hours"),
    "توضیحات": ("in", "failure_description"),
    "شرح": ("in", "failure_description"),
    "failure_description": ("in", "failure_description"),
    "تعمیرات": ("in", "repair_description"),
    "اقدامات": ("in", "repair_description"),
    "repair_description": ("in", "repair_description"),
    "device_code": ("in", "device_code"),
}


def apply_downtime_search(qs, search, search_field=None):
    """جستجوی پیشرفته و نرمال‌سازی‌شده روی رکوردهای توقف خط تولید (DeviceLog)."""
    raw_query = (search or "").strip()
    if not raw_query:
        return qs
    raw_tokens = _tokenize_query(raw_query)
    if not raw_tokens:
        return qs

    parsed_tokens = [_parse_single_token(k, r, _DOWNTIME_ALIASES) for k, r in raw_tokens]
    forced_target = _resolve_target_from_param(search_field, _DOWNTIME_ALIASES)
    if forced_target is not None:
        for t in parsed_tokens:
            if t["target"] is None:
                t["target"] = forced_target

    date_cache = {}
    matched_ids = []
    scanned = 0

    rows_iter = qs.values_list(
        "id",
        "date",
        "line__name",
        "shift__name",
        "device__name",
        "device__code",
        "failure_cause__title",
        "downtime_hours",
        "runtime_hours",
        "failure_description",
        "repair_description",
        "feed_tonnage",
        "product_tonnage",
        "tailing_tonnage",
    ).iterator(chunk_size=2000)

    for (
        rec_id,
        dt,
        line_name,
        shift_name,
        dev_name,
        dev_code,
        cause_title,
        down_h,
        run_h,
        fail_desc,
        rep_desc,
        feed_t,
        prod_t,
        tail_t,
    ) in rows_iter:
        scanned += 1
        date_texts = _format_date_cache(dt, date_cache)
        field_map = {
            ("meta", "date"): (date_texts, []),
            ("meta", "line"): ([normalize_search_text(line_name)], []),
            ("in", "shift"): ([normalize_search_text(shift_name)], []),
            ("in", "device"): (
                [normalize_search_text(dev_name), normalize_search_text(dev_code), normalize_search_text(f"{dev_code or ''} {dev_name or ''}")],
                [],
            ),
            ("in", "device_code"): ([normalize_search_text(dev_code)], []),
            ("in", "failure_cause"): ([normalize_search_text(cause_title)], []),
            ("in", "downtime_hours"): ([normalize_search_text(down_h)], [float(down_h or 0)]),
            ("in", "runtime_hours"): ([normalize_search_text(run_h)], [float(run_h or 0)]),
            ("in", "failure_description"): ([normalize_search_text(fail_desc)], []),
            ("in", "repair_description"): ([normalize_search_text(rep_desc)], []),
            ("in", "feed_tonnage"): ([normalize_search_text(feed_t)], [float(feed_t or 0)]),
            ("in", "product_tonnage"): ([normalize_search_text(prod_t)], [float(prod_t or 0)]),
            ("in", "tailing_tonnage"): ([normalize_search_text(tail_t)], [float(tail_t or 0)]),
        }

        all_texts = None
        all_nums = None
        ok = True
        for tok in parsed_tokens:
            if tok["target"] is not None:
                t_texts, t_nums = field_map.get(tok["target"], ([], []))
            else:
                if all_texts is None:
                    all_texts = [
                        *date_texts,
                        normalize_search_text(line_name),
                        normalize_search_text(shift_name),
                        normalize_search_text(dev_name),
                        normalize_search_text(dev_code),
                        normalize_search_text(cause_title),
                        normalize_search_text(down_h),
                        normalize_search_text(run_h),
                        normalize_search_text(fail_desc),
                        normalize_search_text(rep_desc),
                    ]
                    all_texts.append(" ".join(t for t in all_texts if t))
                    all_nums = [float(x) for x in (down_h, run_h, feed_t, prod_t, tail_t) if x is not None]
                t_texts, t_nums = all_texts, all_nums

            if not _match_values_for_token(t_texts, t_nums, tok):
                ok = False
                break

        if ok:
            matched_ids.append(rec_id)

    if not matched_ids:
        return qs.none()
    if len(matched_ids) == scanned:
        return qs
    if len(matched_ids) <= 500:
        return qs.filter(id__in=matched_ids)
    chunks = [Q(id__in=matched_ids[i : i + 500]) for i in range(0, len(matched_ids), 500)]
    return qs.filter(reduce(operator.or_, chunks))
