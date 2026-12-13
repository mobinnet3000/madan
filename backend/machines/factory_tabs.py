"""
سرویس تب‌های داینامیک کارخانه — ساختار یکسان برای همه تب‌ها.

- هر تب: ورودی‌ها + خروجی‌ها با فرمول (موتور فرمول امن).
- ساخت Schema برای فرم داینامیک ثبت رکورد.
- اعتبارسنجی و محاسبه‌ی رکوردهای FactoryTabRecord.
"""

from datetime import date as _dt_date, datetime as _dt_datetime, time as _dt_time

from .formula import (
    FormulaError,
    analyze_variables,
    compile_expr,
    evaluate,
    evaluate_ast,
    norm_text,
    validate_expr,
    variables,
)

BUILTIN_RECORD_FIELDS = {
    "line",
    "line_id",
    "line_name",
    "contractor",
    "contractor_id",
    "contractor_name",
    "date_from",
    "date_to",
    "hour",
}

LOOKUP_MAX_RECORDS = 10000
_DIGIT_TRANS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")


def _topo_sort(keys, deps_by_key):
    visited = {}
    order = []

    def visit(key, stack):
        visited[key] = 1
        for dep in deps_by_key[key]:
            if visited.get(dep) == 1:
                raise ValueError(f"وابستگی دایره‌ای بین خروجی‌ها: {key} -> {dep}")
            if visited.get(dep) is None:
                visit(dep, stack + [dep])
        visited[key] = 2
        order.append(key)

    for key in keys:
        if visited.get(key) is None:
            visit(key, [key])
    return order


def formula_variables_for_tab(tab):
    """متغیرهای قابل‌استفاده در فرمول‌های یک تب (برای فرمول‌ساز ادمین).

    شامل ورودی/خروجی‌های عددی خود تب و تب‌های دیگر همین کارخانه با
    پیشوند «<key>.» (کلید با زیرخط نوشته می‌شود: tonnage_delivery.tonnage).
    """
    items = []
    for inp in tab.inputs.filter(input_type="number"):
        items.append({"var": inp.key, "label": inp.name, "group": "ورودی‌های این تب"})
    for out in tab.outputs.all():
        items.append({"var": out.key, "label": out.name, "group": "خروجی‌های این تب"})
    for other in other_tabs(tab):
        prefix = norm_tab_key(other.key)
        for inp in other.inputs.filter(input_type="number"):
            items.append({
                "var": f"{prefix}.{inp.key}",
                "label": f"{inp.name} ({other.name})",
                "group": f"ورودی‌های تب {other.name}",
            })
        for out in other.outputs.all():
            items.append({
                "var": f"{prefix}.{out.key}",
                "label": f"{out.name} ({other.name})",
                "group": f"خروجی‌های تب {other.name}",
            })
    return items


def norm_tab_key(key):
    """کلید تب برای استفاده در فرمول: خط‌تیره به زیرخط (چون `-` عملگر تفریق است)."""
    return str(key or "").replace("-", "_")


def _cross_tab_source_types():
    from .tab_modules import list_tab_modules

    types = [m.key for m in list_tab_modules() if m.capabilities.get("cross_tab_source")]
    return types or ["simple"]


def other_tabs(tab):
    """تب‌های فعال دیگرِ همان کارخانه (از انواعی که منبع داده بین‌تبی هستند)."""
    from .models import FactoryTab

    if tab.pk is None or tab.factory_id is None:
        return FactoryTab.objects.none()
    return FactoryTab.objects.filter(
        factory_id=tab.factory_id,
        is_active=True,
        tab_type__in=_cross_tab_source_types(),
    ).exclude(id=tab.id)


def other_tab_map(tab):
    """نگاشت «کلید نرمال‌شده → تب» برای تب‌های دیگر."""
    return {norm_tab_key(o.key): o for o in other_tabs(tab)}


def cross_tab_refs(tab):
    """ارجاع‌های معتبر بین‌تبی: {"<normkey>.<field>": "نام تب › نام فیلد"}."""
    refs = {}
    for other in other_tabs(tab):
        prefix = norm_tab_key(other.key)
        for inp in other.inputs.filter(input_type="number"):
            refs[f"{prefix}.{inp.key}"] = f"{other.name} › {inp.name}"
        for out in other.outputs.all():
            refs[f"{prefix}.{out.key}"] = f"{other.name} › {out.name}"
    return refs


def _select_keys(tab):
    return set(tab.inputs.filter(input_type="select").values_list("key", flat=True))


def _text_keys(tab):
    return set(tab.inputs.filter(input_type="text").values_list("key", flat=True))


def _own_keys(tab):
    keys = set(tab.inputs.values_list("key", flat=True))
    keys.update(tab.outputs.values_list("key", flat=True))
    return keys


def _all_tab_map(tab):
    """نگاشت «کلید نرمال‌شده → تب» برای همه تب‌های فعال کارخانه (شامل خود تب)."""
    from .models import FactoryTab

    if tab.factory_id is None:
        return {norm_tab_key(tab.key): tab} if tab.key else {}
    tabs = list(
        FactoryTab.objects.filter(
            factory_id=tab.factory_id,
            is_active=True,
            tab_type__in=_cross_tab_source_types(),
        ).prefetch_related("inputs", "outputs")
    )
    res = {norm_tab_key(t.key): t for t in tabs}
    if tab.pk and norm_tab_key(tab.key) not in res:
        res[norm_tab_key(tab.key)] = tab
    return res


def _resolve_target_ref(ref, tab_map):
    """تجزیه مسیر فیلد در lookup: tab | tab.field | tab.in.field | tab.out.field."""
    parts = (ref or "").split(".")
    if len(parts) == 1:
        return tab_map.get(parts[0]), parts[0], None, None
    if len(parts) == 2:
        return tab_map.get(parts[0]), parts[0], None, parts[1]
    if len(parts) == 3 and parts[1] in ("in", "out"):
        return tab_map.get(parts[0]), parts[0], parts[1], parts[2]
    return None, (parts[0] if parts else ""), None, None


def _tab_field_maps(t):
    in_types = {i.key: i.input_type for i in t.inputs.all()}
    out_keys = {o.key for o in t.outputs.all()}
    return in_types, out_keys


def _validate_vars(tab, used, extra_help=""):
    """اعتبارسنجی متغیرهای یک فرمول تب؛ لیست خطاها برمی‌گرداند."""
    errors = []
    own = _own_keys(tab)
    cross = cross_tab_refs(tab)
    others = other_tab_map(tab)
    selects = _select_keys(tab)
    texts = _text_keys(tab)
    for v in sorted(used):
        parts = v.split(".")
        if len(parts) == 1:
            if v in selects:
                errors.append(f"متغیر «{v}» از نوع انتخابی است و در فرمول عددی قابل استفاده نیست.")
            elif v in texts:
                errors.append(f"متغیر «{v}» از نوع متنی است و در فرمول عددی قابل استفاده نیست.")
            elif v not in own:
                errors.append(f"متغیر «{v}» در این تب تعریف نشده است.")
        elif len(parts) == 2 and parts[0] in others:
            if v not in cross:
                errors.append(
                    f"«{v}» در تب «{others[parts[0]].key}» تعریف نشده است.{extra_help}"
                )
        else:
            errors.append(f"متغیر «{v}» نامعتبر است.{extra_help}")
    return errors


def _validate_lookup_calls(tab, lookups):
    """اعتبارسنجی فراخوانی‌های lookup(...) در فرمول خروجی یک تب."""
    errors = []
    if not lookups:
        return errors
    tab_map = _all_tab_map(tab)
    own_inputs, own_outputs = _tab_field_maps(tab)
    own_all = set(own_inputs) | own_outputs | BUILTIN_RECORD_FIELDS
    cross = cross_tab_refs(tab)

    for lk in lookups:
        fn = lk["func"]
        target_tab, target_prefix, src_kind, field_key = _resolve_target_ref(lk["target"], tab_map)
        if target_tab is None:
            errors.append(
                f"تب مقصد «{target_prefix}» در تابع «{fn}» یافت نشد یا فعال نیست."
            )
            continue
        t_inputs, t_outputs = _tab_field_maps(target_tab)
        t_all = set(t_inputs) | t_outputs | BUILTIN_RECORD_FIELDS

        if fn == "lookup_count":
            if field_key is not None:
                if src_kind == "in" and field_key not in t_inputs:
                    errors.append(f"ورودی «{field_key}» در تب «{target_tab.name}» تعریف نشده است.")
                elif src_kind == "out" and field_key not in t_outputs:
                    errors.append(f"خروجی «{field_key}» در تب «{target_tab.name}» تعریف نشده است.")
                elif src_kind is None and field_key not in t_all:
                    errors.append(f"فیلد «{field_key}» در تب «{target_tab.name}» تعریف نشده است.")
        else:
            if not field_key:
                errors.append(f"در تابع «{fn}» باید فیلد مقصد را هم مشخص کنید (مثلاً {target_prefix}.price).")
                continue
            if src_kind == "in":
                if field_key not in t_inputs:
                    errors.append(f"ورودی «{field_key}» در تب «{target_tab.name}» تعریف نشده است.")
                elif t_inputs[field_key] != "number":
                    errors.append(f"فیلد «{field_key}» در تب «{target_tab.name}» عددی نیست و نمی‌تواند خروجی lookup باشد.")
            elif src_kind == "out":
                if field_key not in t_outputs:
                    errors.append(f"خروجی «{field_key}» در تب «{target_tab.name}» تعریف نشده است.")
            else:
                if field_key in t_inputs:
                    if t_inputs[field_key] != "number":
                        errors.append(f"فیلد «{field_key}» در تب «{target_tab.name}» عددی نیست و نمی‌تواند خروجی lookup باشد.")
                elif field_key not in t_outputs:
                    errors.append(f"فیلد عددی یا خروجی «{field_key}» در تب «{target_tab.name}» تعریف نشده است.")

        for v in sorted(lk["cond_vars"]):
            parts = v.split(".")
            if len(parts) == 1:
                if v not in own_all:
                    errors.append(f"متغیر شرط «{v}» در این تب تعریف نشده است.")
            elif parts[0] == target_prefix:
                _, _, c_src, c_field = _resolve_target_ref(v, tab_map)
                if not c_field:
                    errors.append(f"مسیر شرط «{v}» ناقص است.")
                elif c_src == "in" and c_field not in t_inputs:
                    errors.append(f"ورودی «{c_field}» در تب «{target_tab.name}» تعریف نشده است.")
                elif c_src == "out" and c_field not in t_outputs:
                    errors.append(f"خروجی «{c_field}» در تب «{target_tab.name}» تعریف نشده است.")
                elif c_src is None and c_field not in t_all:
                    errors.append(f"فیلد شرط «{c_field}» در تب «{target_tab.name}» تعریف نشده است.")
            elif len(parts) == 2 and v in cross:
                continue
            else:
                errors.append(
                    f"متغیر شرط «{v}» نامعتبر است — از فیلدهای این تب یا «{target_prefix}.فیلد» استفاده کنید."
                )
    return errors


def _validate_formula_analysis(tab, expr):
    """اعتبارسنجی کامل یک فرمول (متغیرهای مستقیم + lookupها)؛ لیست خطاها."""
    try:
        validate_expr(expr)
        analysis = analyze_variables(expr)
    except FormulaError as e:
        return [str(e)]
    errors = _validate_vars(
        tab,
        analysis["direct_vars"],
        " فقط «ورودی/خروجی همین تب» یا «کلیدتب.کلیدفیلد» برای تب‌های دیگر مجاز است.",
    )
    errors.extend(_validate_lookup_calls(tab, analysis["lookups"]))
    return errors


def validate_formula_for_tab(tab, expr):
    """اعتبارسنجی فرمول نسبت به یک تب؛ لیست خطاها (خالی = معتبر)."""
    if not expr or not str(expr).strip():
        return ["فرمول خالی است."]
    return _validate_formula_analysis(tab, expr)


def validate_output_formula_for_tab(tab):
    """بررسی متغیرهای فرمول هر خروجی در سطح تعریف تب (شامل ارجاع بین‌تبی و lookup)."""
    if not tab.pk:
        return
    for out in tab.outputs.all():
        errors = _validate_formula_analysis(tab, out.formula)
        if errors:
            raise ValueError(f"فرمول خروجی «{out.name}»: " + " ".join(errors))


def _output_deps(expr, output_keys, self_key):
    try:
        analysis = analyze_variables(expr)
    except FormulaError:
        return set()
    used = set(analysis["direct_vars"])
    for lk in analysis["lookups"]:
        for v in lk["cond_vars"]:
            if "." not in v:
                used.add(v)
    return {v for v in used if v in output_keys and v != self_key}


def validate_outputs_no_cycle_tab(tab):
    """جلوگیری از وابستگی دایره‌ای بین خروجی‌های تب."""
    if not tab.pk:
        return
    key_to_name = {o.key: o.name for o in tab.outputs.all()}
    graph = {
        o.key: _output_deps(o.formula, key_to_name, o.key)
        for o in tab.outputs.all()
    }
    WHITE, GRAY, BLACK = 0, 1, 2
    color = {k: WHITE for k in graph}

    def dfs(k, stack):
        color[k] = GRAY
        for dep in graph[k]:
            if color[dep] == GRAY:
                raise ValueError(
                    "وابستگی دایره‌ای بین خروجی‌ها: " + " -> ".join(stack + [dep])
                )
            if color[dep] == WHITE:
                dfs(dep, stack + [dep])
        color[k] = BLACK

    for k in graph:
        if color[k] == WHITE:
            dfs(k, [k])


def build_schema(tab):
    """ساختار کامل فرم داینامیک ثبت رکورد یک تب."""
    factory = tab.factory
    contractors = (
        factory.contractors.filter(is_active=True).order_by("name")
        if factory.id
        else []
    )
    lines = factory.lines.order_by("name") if factory.id else []
    line_mode = getattr(tab, "line_mode", "required" if getattr(tab, "require_line", True) else "optional")
    contractor_mode = getattr(tab, "contractor_mode", "required" if getattr(tab, "contractor_required", False) else "optional")
    hour_mode = getattr(tab, "hour_mode", "required" if getattr(tab, "record_type", "range") == "daily" else "disabled")
    return {
        "tab": {
            "id": tab.id,
            "key": tab.key,
            "name": tab.name,
            "record_type": tab.record_type,
            "require_line": bool(line_mode == "required"),
            "line_mode": line_mode,
            "contractor_mode": contractor_mode,
            "hour_mode": hour_mode,
        },
        "cross_tabs": [
            {
                "id": o.id,
                "key": o.key,
                "norm_key": norm_tab_key(o.key),
                "name": o.name,
                "record_type": o.record_type,
            }
            for o in other_tabs(tab).order_by("order", "id")
        ],
        "contractor": {
            "required": bool(contractor_mode == "required"),
            "mode": contractor_mode,
            "options": [
                {
                    "id": c.id,
                    "name": c.name,
                    "contact_name": c.contact_name,
                    "phone": c.phone,
                }
                for c in contractors
            ],
        },
        "lines": [{"id": l.id, "name": l.name} for l in lines],
        "inputs": [
            {
                "id": i.id,
                "key": i.key,
                "name": i.name,
                "type": i.input_type,
                "options": list(i.options or []),
                "required": i.required,
                "unit": i.unit,
                "conditions": getattr(i, "conditions", None) or {},
            }
            for i in tab.inputs.all()
        ],
        "outputs": [
            {
                "id": o.id,
                "key": o.key,
                "name": o.name,
                "unit": o.unit,
                "conditions": getattr(o, "conditions", None) or {},
            }
            for o in tab.outputs.all()
        ],
        "defined": True,
    }


def _to_float_or_none(val):
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        s = val.translate(_DIGIT_TRANS).strip()
        if not s:
            return None
        try:
            return float(s)
        except ValueError:
            return None
    return None


def _build_record_ctx(
    cleaned,
    line=None,
    contractor=None,
    date_from=None,
    date_to=None,
    hour=None,
):
    ctx = {
        "line_id": getattr(line, "id", None) if line is not None else None,
        "line_name": getattr(line, "name", None) if line is not None else None,
        "line": getattr(line, "id", None) if line is not None else None,
        "contractor_id": getattr(contractor, "id", None) if contractor is not None else None,
        "contractor_name": getattr(contractor, "name", None) if contractor is not None else None,
        "contractor": getattr(contractor, "id", None) if contractor is not None else None,
        "date_from": date_from.isoformat() if hasattr(date_from, "isoformat") else (str(date_from) if date_from else None),
        "date_to": date_to.isoformat() if hasattr(date_to, "isoformat") else (str(date_to) if date_to else None),
        "hour": hour.strftime("%H:%M") if hasattr(hour, "strftime") else (str(hour)[:5] if hour else None),
    }
    ctx.update(cleaned)
    return ctx


class _LookupCandidateEnv:
    """محیط ارزیابی شرط lookup برای یک رکورد کاندیدا در تب مقصد."""

    def __init__(self, rec, target_prefix, target_inputs, target_outputs, cur_env):
        self.rec = rec
        self.target_prefix = target_prefix
        self.target_dot = target_prefix + "."
        self.target_inputs = target_inputs
        self.target_outputs = target_outputs
        self.cur_env = cur_env

    def _get_target_field(self, key, src_kind=None):
        rec = self.rec
        if src_kind == "in":
            return (rec.inputs or {}).get(key)
        if src_kind == "out":
            return (rec.outputs or {}).get(key)
        if key in self.target_inputs:
            return (rec.inputs or {}).get(key)
        if key in self.target_outputs:
            return (rec.outputs or {}).get(key)
        if key in ("line", "line_id"):
            return rec.line_id
        if key == "line_name":
            return rec.line.name if rec.line_id and rec.line else None
        if key in ("contractor", "contractor_id"):
            return rec.contractor_id
        if key == "contractor_name":
            return rec.contractor.name if rec.contractor_id and rec.contractor else None
        if key == "date_from":
            return rec.date_from.isoformat() if rec.date_from else None
        if key == "date_to":
            return rec.date_to.isoformat() if rec.date_to else None
        if key == "hour":
            return rec.hour.strftime("%H:%M") if rec.hour else None
        return None

    def __contains__(self, key):
        if key.startswith(self.target_dot):
            return True
        return key in self.cur_env

    def __getitem__(self, key):
        if key.startswith(self.target_dot):
            rest = key[len(self.target_dot):]
            parts = rest.split(".")
            if len(parts) == 2 and parts[0] in ("in", "out"):
                return self._get_target_field(parts[1], src_kind=parts[0])
            return self._get_target_field(rest)
        return self.cur_env.get(key)


def _ast_references_prefix(node, prefix_dot):
    if isinstance(node, list):
        return any(_ast_references_prefix(c, prefix_dot) for c in node)
    if node is None:
        return False
    if node.kind == "VAR" and node.value.startswith(prefix_dot):
        return True
    return _ast_references_prefix(node.left, prefix_dot) or _ast_references_prefix(
        node.right, prefix_dot
    )


def _extract_eq_index_cond(cond_ast, target_prefix):
    """اگر شرط به شکل «فیلد_تب_مقصد == عبارت_رکورد_فعلی» باشد، آن را برای ایندکس O(1) برمی‌گرداند."""
    if cond_ast is None or cond_ast.kind != "BINOP" or cond_ast.value != "==":
        return None
    prefix_dot = target_prefix + "."
    left, right = cond_ast.left, cond_ast.right
    if left.kind == "VAR" and left.value.startswith(prefix_dot) and not _ast_references_prefix(right, prefix_dot):
        return left.value[len(prefix_dot):], right
    if right.kind == "VAR" and right.value.startswith(prefix_dot) and not _ast_references_prefix(left, prefix_dot):
        return right.value[len(prefix_dot):], left
    return None


def _norm_eq_text(val):
    return norm_text(val, strip_all_spaces=True)


def _to_date_or_none(val):
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, _dt_datetime):
        return val.date()
    if isinstance(val, _dt_date):
        return val
    if isinstance(val, str):
        s = val.strip()[:10]
        if not s:
            return None
        try:
            return _dt_date.fromisoformat(s)
        except ValueError:
            return None
    return None


def _extract_record_raw_field(rec, t_inputs, t_outputs, rest):
    parts = rest.split(".")
    if len(parts) == 2 and parts[0] in ("in", "out"):
        bucket = rec.inputs if parts[0] == "in" else rec.outputs
        return (bucket or {}).get(parts[1])
    if rest in t_inputs:
        return (rec.inputs or {}).get(rest)
    if rest in t_outputs:
        return (rec.outputs or {}).get(rest)
    if rest in ("line", "line_id"):
        return rec.line_id
    if rest == "line_name":
        return rec.line.name if rec.line_id and rec.line else None
    if rest in ("contractor", "contractor_id"):
        return rec.contractor_id
    if rest == "contractor_name":
        return rec.contractor.name if rec.contractor_id and rec.contractor else None
    if rest == "date_from":
        return rec.date_from.isoformat() if rec.date_from else None
    if rest == "date_to":
        return rec.date_to.isoformat() if rec.date_to else None
    if rest == "hour":
        return rec.hour.strftime("%H:%M") if rec.hour else None
    return None


def _make_lookup_resolver(tab, record_ctx, batch_cache=None):
    """ساخت resolver کش‌شده (با ایندکس هش O(1) برای شرط‌های تساوی) برای توابع lookup(...)."""
    from .models import FactoryTabRecord

    tab_map = batch_cache["tab_map"] if batch_cache is not None else _all_tab_map(tab)
    field_cache = batch_cache["field_cache"] if batch_cache is not None else {}
    records_cache = batch_cache["records_cache"] if batch_cache is not None else {}
    eq_index_cache = (
        batch_cache.setdefault("eq_index_cache", {}) if batch_cache is not None else {}
    )

    def _get_fields(t):
        if t.id not in field_cache:
            field_cache[t.id] = _tab_field_maps(t)
        return field_cache[t.id]

    def _get_records(t):
        if t.id not in records_cache:
            qs = (
                FactoryTabRecord.objects.filter(tab=t)
                .select_related("line", "contractor")
                .only(
                    "id",
                    "tab_id",
                    "line_id",
                    "contractor_id",
                    "date_from",
                    "date_to",
                    "hour",
                    "inputs",
                    "outputs",
                    "created_at",
                    "line__name",
                    "contractor__name",
                )
                .order_by("-date_from", "-created_at", "-id")[:LOOKUP_MAX_RECORDS]
            )
            recs = list(qs)
            recs.sort(
                key=lambda r: (
                    r.date_from,
                    r.hour or _dt_time.min,
                    r.created_at,
                    r.id,
                ),
                reverse=True,
            )
            records_cache[t.id] = recs
        return records_cache[t.id]

    def _get_eq_index(target_tab, target_field_rest):
        cache_key = (target_tab.id, target_field_rest)
        if cache_key not in eq_index_cache:
            t_inputs, t_outputs = _get_fields(target_tab)
            recs = _get_records(target_tab)
            idx_str = {}
            idx_num_pure = {}
            idx_num_all = {}
            for rec in recs:
                v = _extract_record_raw_field(rec, t_inputs, t_outputs, target_field_rest)
                if v is None or isinstance(v, bool):
                    continue
                if isinstance(v, (int, float)):
                    fv = float(v)
                    idx_num_pure.setdefault(fv, []).append(rec)
                    idx_num_all.setdefault(fv, []).append(rec)
                else:
                    ns = _norm_eq_text(v)
                    idx_str.setdefault(ns, []).append(rec)
                    fv = _to_float_or_none(ns)
                    if fv is not None:
                        idx_num_all.setdefault(fv, []).append(rec)
            eq_index_cache[cache_key] = (idx_str, idx_num_pure, idx_num_all)
        return eq_index_cache[cache_key]

    def _cond_is_true(val):
        if val is None or isinstance(val, bool):
            return False
        if isinstance(val, str):
            return bool(val.strip())
        return float(val) != 0.0

    def resolver(func_name, arg_asts, cur_env, eval_fn):
        if func_name == "lookup_or":
            default_ast = arg_asts[0]
            target_ast = arg_asts[1]
            cond_asts = arg_asts[2:]
        else:
            default_ast = None
            target_ast = arg_asts[0]
            cond_asts = arg_asts[1:]

        target_tab, target_prefix, src_kind, field_key = _resolve_target_ref(
            target_ast.value, tab_map
        )
        if target_tab is None:
            raise FormulaError(f"تب مقصد «{target_prefix}» در تابع «{func_name}» یافت نشد.")

        t_inputs, t_outputs = _get_fields(target_tab)
        combined_cur = dict(record_ctx)
        combined_cur.update(cur_env)

        # تلاش برای یافتن شرط تساوی قابل ایندکس (O(1) به‌جای پیمایش کل تب مقصد)
        indexed_cond_idx = None
        candidates = None
        for c_idx, cond_ast in enumerate(cond_asts):
            eq_spec = _extract_eq_index_cond(cond_ast, target_prefix)
            if eq_spec is None:
                continue
            target_field_rest, rhs_ast = eq_spec
            rhs_val = eval_fn(rhs_ast, combined_cur, True)
            indexed_cond_idx = c_idx
            if rhs_val is None or isinstance(rhs_val, bool):
                candidates = []
            else:
                idx_str, idx_num_pure, idx_num_all = _get_eq_index(
                    target_tab, target_field_rest
                )
                if isinstance(rhs_val, (int, float)):
                    candidates = idx_num_all.get(float(rhs_val), [])
                else:
                    ns = _norm_eq_text(rhs_val)
                    c1 = idx_str.get(ns)
                    fv = _to_float_or_none(ns)
                    c2 = idx_num_pure.get(fv) if fv is not None else None
                    if c1 and c2:
                        seen_ids = {r.id for r in c1}
                        candidates = list(c1) + [r for r in c2 if r.id not in seen_ids]
                    else:
                        candidates = c1 or c2 or []
            break

        if candidates is None:
            candidates = _get_records(target_tab)

        if func_name == "lookup_first":
            candidates = list(reversed(candidates))

        remaining_conds = (
            [c for i, c in enumerate(cond_asts) if i != indexed_cond_idx]
            if indexed_cond_idx is not None
            else cond_asts
        )

        cur_date = _to_date_or_none(combined_cur.get("date_from"))

        matched_records = []
        for rec in candidates:
            if cur_date is not None:
                rec_date = _to_date_or_none(getattr(rec, "date_from", None))
                if rec_date is not None and rec_date > cur_date:
                    continue
            cand_env = _LookupCandidateEnv(
                rec, target_prefix, t_inputs, t_outputs, combined_cur
            )
            ok = True
            for cond_ast in remaining_conds:
                res = eval_fn(cond_ast, cand_env, True)
                if not _cond_is_true(res):
                    ok = False
                    break
            if ok:
                matched_records.append((rec, cand_env))
                if func_name in ("lookup", "lookup_last", "lookup_first", "lookup_or"):
                    # اولین رکوردی که مقدار عددی معتبر داشته باشد کافی است
                    val = _to_float_or_none(cand_env._get_target_field(field_key, src_kind))
                    if val is not None:
                        return val

        if func_name in ("lookup", "lookup_last", "lookup_first", "lookup_or"):
            if func_name == "lookup_or":
                return eval_fn(default_ast, cur_env, False)
            raise FormulaError(
                f"در تب «{target_tab.name}» رکوردی مطابق شرط برای «{field_key}» یافت نشد."
            )

        if func_name == "lookup_count":
            if not field_key:
                return float(len(matched_records))
            cnt = sum(
                1
                for _r, cenv in matched_records
                if cenv._get_target_field(field_key, src_kind) not in (None, "")
            )
            return float(cnt)

        vals = []
        for _r, cenv in matched_records:
            val = _to_float_or_none(cenv._get_target_field(field_key, src_kind))
            if val is not None:
                vals.append(val)

        if func_name == "lookup_sum":
            return float(sum(vals)) if vals else 0.0
        if not vals:
            raise FormulaError(
                f"در تب «{target_tab.name}» رکوردی مطابق شرط برای «{field_key}» یافت نشد."
            )
        if func_name == "lookup_avg":
            return float(sum(vals) / len(vals))
        if func_name == "lookup_min":
            return float(min(vals))
        if func_name == "lookup_max":
            return float(max(vals))
        raise FormulaError(f"تابع ناشناخته «{func_name}».")

    return resolver


def prepare_tab_compute_cache(tab):
    """کش مشترک برای محاسبه‌ی سریع دسته‌ای رکوردهای یک تب (بدون تکرار کوئری و پارس فرمول)."""
    allowed_inputs = {i.key: i for i in tab.inputs.all()}
    output_defs = list(tab.outputs.all())
    by_key = {o.key: o for o in output_defs}
    deps_by_key = {o.key: _output_deps(o.formula, by_key, o.key) for o in output_defs}
    topo_order = _topo_sort([o.key for o in output_defs], deps_by_key=deps_by_key)
    compiled_asts = {}
    uses_direct_cross = False
    cross_names = set(cross_tab_refs(tab).keys())
    for o in output_defs:
        try:
            compiled_asts[o.key] = compile_expr(o.formula)
            if analyze_variables(o.formula)["direct_vars"] & cross_names:
                uses_direct_cross = True
        except FormulaError:
            compiled_asts[o.key] = None
    return {
        "allowed_inputs": allowed_inputs,
        "output_defs": output_defs,
        "by_key": by_key,
        "deps_by_key": deps_by_key,
        "topo_order": topo_order,
        "compiled_asts": compiled_asts,
        "cross_names": cross_names,
        "uses_direct_cross": uses_direct_cross,
        "tab_map": _all_tab_map(tab),
        "other_tab_map": other_tab_map(tab),
        "field_cache": {},
        "records_cache": {},
        "cross_ctx_cache": {},
    }


def validate_and_compute(
    tab,
    payload,
    line=None,
    cross_ctx=None,
    contractor=None,
    date_from=None,
    date_to=None,
    hour=None,
    batch_cache=None,
):
    """اعتبارسنجی و محاسبه‌ی یک رکورد تب بر اساس Inputهای ارسالی.

    cross_ctx: دیکشنری مقادیر ارجاع بین‌تبی («<normkey>.<field>» → عدد)
    که در فرمول خروجی‌های این تب قابل استفاده است.
    """
    allowed = (
        batch_cache["allowed_inputs"]
        if batch_cache is not None
        else {i.key: i for i in tab.inputs.all()}
    )
    raw = payload.get("inputs") or {}
    if not isinstance(raw, dict):
        raise ValueError("ساختار inputs باید یک شیء باشد.")
    unknown = set(raw.keys()) - set(allowed.keys())
    if unknown:
        raise ValueError("ورودی‌های ناشناخته: " + ", ".join(sorted(unknown)))

    line_id = getattr(line, "id", None) if line is not None else None
    cleaned = {}
    for key, inp in allowed.items():
        cond_lines = (getattr(inp, "conditions", None) or {}).get("lines")
        if cond_lines and (line_id is None or line_id not in cond_lines):
            # شرط خط تولید برقرار نیست -> فیلد صفر در نظر گرفته می‌شود
            cleaned[key] = 0.0 if inp.input_type == "number" else 0
            continue

        if key not in raw or raw[key] is None or raw[key] == "":
            if inp.required:
                raise ValueError(f"ورودی اجباری «{inp.name}» وارد نشده است.")
            continue
        value = raw[key]
        if inp.input_type == "number":
            if isinstance(value, bool):
                raise ValueError(f"مقدار «{inp.name}» باید عدد باشد.")
            try:
                cleaned[key] = float(value)
            except (TypeError, ValueError):
                raise ValueError(f"مقدار «{inp.name}» باید عدد باشد.")
        elif inp.input_type == "select":
            text = str(value).strip() if not isinstance(value, bool) else ""
            if text not in (inp.options or []):
                raise ValueError(
                    f"مقدار «{inp.name}» باید یکی از گزینه‌ها باشد: "
                    + "، ".join(inp.options or [])
                )
            cleaned[key] = text
        else:
            cleaned[key] = str(value)

    env = {
        k: float(v)
        for k, v in cleaned.items()
        if isinstance(v, (int, float)) and not isinstance(v, bool)
    }
    if cross_ctx:
        env.update({k: v for k, v in cross_ctx.items() if isinstance(v, (int, float))})
    record_ctx = _build_record_ctx(
        cleaned,
        line=line,
        contractor=contractor,
        date_from=date_from if date_from is not None else payload.get("date_from"),
        date_to=date_to if date_to is not None else payload.get("date_to"),
        hour=hour if hour is not None else payload.get("hour"),
    )
    outputs = _compute_outputs(
        tab, env, line_id=line_id, record_ctx=record_ctx, batch_cache=batch_cache
    )
    return cleaned, outputs


def build_cross_context(tab, date_from=None, date_to=None, line=None, linked_records=None):
    """مقادیر ارجاع بین‌تبی برای یک رکورد.

    اگر linked_records شامل {norm_key: record_id} باشد، مقدار دقیق همان رکورد
    (با چک کارخانه/تب) برگردانده می‌شود. در غیر این صورت میانگین رکوردهای
    هم‌بازه/هم‌خط (سازگار با رفتار قبلی).

    میانگین فقط وقتی محاسبه می‌شود که کاربر رکورد خاصی انتخاب نکرده باشد.
    اگر میانگینی هم یافت نشود، کلیدی در ctx گذاشته نمی‌شود تا فرمول خطای
    صریح «متغیر وجود ندارد» بدهد.
    """
    from .models import FactoryTabRecord

    if not tab.pk or tab.factory_id is None:
        return {}
    ctx = {}
    linked_records = linked_records or {}
    tab_map = other_tab_map(tab)
    for other in other_tabs(tab):
        prefix = norm_tab_key(other.key)
        linked_id = linked_records.get(prefix)
        if linked_id is not None:
            try:
                linked_id = int(linked_id)
            except (TypeError, ValueError):
                linked_id = None
        if linked_id is not None:
            expected_tab = tab_map.get(prefix)
            rec = FactoryTabRecord.objects.filter(pk=linked_id).first()
            if rec is None or rec.tab_id != (expected_tab.id if expected_tab else other.id):
                continue
            fields = {i.key: "in" for i in other.inputs.filter(input_type="number")}
            for o in other.outputs.all():
                fields[o.key] = "out"
            for key, src in fields.items():
                bucket = rec.outputs if src == "out" else rec.inputs
                v = (bucket or {}).get(key)
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    ctx[f"{prefix}.{key}"] = float(v)
            continue
        qs = FactoryTabRecord.objects.filter(tab=other)
        if date_from:
            qs = qs.filter(date_to__gte=date_from)
        if date_to:
            qs = qs.filter(date_from__lte=date_to)
        if line is not None and getattr(line, "id", None):
            qs = qs.filter(line_id=line.id)
        qs = qs.order_by("-date_from", "-created_at")[:500]
        records = list(qs)
        if not records:
            continue
        fields = {i.key: "in" for i in other.inputs.filter(input_type="number")}
        for o in other.outputs.all():
            fields[o.key] = "out"
        for key, src in fields.items():
            vals = []
            for r in records:
                bucket = r.outputs if src == "out" else r.inputs
                v = (bucket or {}).get(key)
                if isinstance(v, (int, float)) and not isinstance(v, bool):
                    vals.append(float(v))
            if vals:
                ctx[f"{prefix}.{key}"] = sum(vals) / len(vals)
    return ctx


def validate_linked_records(tab, linked_records, norm_map=None):
    """اعتبارسنجی نگاشت {norm_key: record_id}."""
    if not linked_records:
        return {}
    if not isinstance(linked_records, dict):
        raise ValueError("linked_records باید یک شی (نگاشت تب→شناسه رکورد) باشد.")
    from .models import FactoryTabRecord

    if norm_map is None:
        norm_map = other_tab_map(tab)
    cleaned: dict[str, int] = {}
    for raw_key, raw_id in linked_records.items():
        key = str(raw_key).strip().replace("-", "_")
        if not key:
            continue
        if key not in norm_map:
            raise ValueError(f"کلید تب «{raw_key}» در این کارخانه یافت نشد.")
        try:
            rid = int(raw_id)
        except (TypeError, ValueError):
            raise ValueError(f"شناسه رکورد برای «{raw_key}» باید عدد باشد.")
        rec = FactoryTabRecord.objects.filter(pk=rid).select_related("tab").first()
        if rec is None:
            raise ValueError(f"رکورد {rid} برای تب «{raw_key}» یافت نشد.")
        if rec.tab_id != norm_map[key].id:
            raise ValueError(f"رکورد {rid} متعلق به تب «{raw_key}» نیست.")
        if rec.tab.factory_id != tab.factory_id:
            raise ValueError(f"رکورد {rid} متعلق به همین کارخانه نیست.")
        cleaned[key] = rid
    return cleaned


def _coerce_fallback_value(raw_val):
    """تبدیل مقدار جایگزین دلخواه به عدد گردشده (در صورت عددی بودن) یا متن تمیز."""
    if raw_val is None:
        return None, None
    s = str(raw_val).strip()
    if s == "":
        return None, None
    num = _to_float_or_none(s)
    if num is not None:
        rounded = round(float(num), 2)
        return rounded, rounded
    return s, None


def _apply_output_error_policy(o, conds, raw_msg, results, env, output_errors):
    """اعمال رفتار انتخاب‌شده کاربر در زمان خطای فرمول یا برقرار نبودن شرط بین‌تبی."""
    key = o.key
    on_error = conds.get("on_error", "error")
    custom_msg = (conds.get("error_message") or "").strip()

    if on_error == "zero":
        results[key] = 0.0
        env[key] = 0.0
        return
    if on_error == "empty":
        results[key] = None
        return
    if on_error == "custom":
        stored, env_num = _coerce_fallback_value(conds.get("error_value"))
        results[key] = stored
        if env_num is not None:
            env[key] = env_num
        return
    if on_error == "store_error":
        err_text = custom_msg or (raw_msg if raw_msg.startswith("خطا") else f"خطا: {raw_msg}")
        results[key] = err_text
        output_errors[key] = err_text
        return
    if custom_msg:
        raise ValueError(custom_msg)
    raise ValueError(f"خطا در محاسبه‌ی خروجی «{o.name}»: {raw_msg}")


def _compute_outputs(tab, env, line_id=None, record_ctx=None, batch_cache=None):
    if batch_cache is not None:
        output_defs = batch_cache["output_defs"]
        by_key = batch_cache["by_key"]
        deps_by_key = batch_cache["deps_by_key"]
        order = batch_cache["topo_order"]
        cross_names = batch_cache["cross_names"]
        compiled_asts = batch_cache["compiled_asts"]
    else:
        output_defs = list(tab.outputs.all())
        by_key = {o.key: o for o in output_defs}
        deps_by_key = {o.key: _output_deps(o.formula, by_key, o.key) for o in output_defs}
        order = _topo_sort([o.key for o in output_defs], deps_by_key=deps_by_key)
        cross_names = set(cross_tab_refs(tab).keys())
        compiled_asts = None

    lookup_resolver = _make_lookup_resolver(tab, record_ctx or {}, batch_cache=batch_cache)
    results = {}
    output_errors = {}
    for key in order:
        o = by_key[key]
        conds = getattr(o, "conditions", None) or {}
        cond_lines = conds.get("lines")
        if cond_lines and (line_id is None or line_id not in cond_lines):
            # شرط خط تولید برقرار نیست -> خروجی صفر است
            results[key] = 0.0
            env[key] = 0.0
            continue

        upstream_err = next((output_errors[d] for d in deps_by_key[key] if d in output_errors), None)
        if upstream_err is not None:
            on_err_mode = conds.get("on_error", "error")
            if on_err_mode in ("zero", "empty", "custom") or (conds.get("error_message") or "").strip():
                _apply_output_error_policy(o, conds, upstream_err, results, env, output_errors)
            else:
                results[key] = upstream_err
                output_errors[key] = upstream_err
            continue

        try:
            ast = compiled_asts.get(key) if compiled_asts is not None else None
            if ast is not None:
                value = evaluate_ast(ast, env, lookup_resolver=lookup_resolver)
            else:
                value = evaluate(o.formula, env, lookup_resolver=lookup_resolver)
        except FormulaError as e:
            msg = str(e)
            # پیام واضح‌تر برای ارجاع بین‌تبی خالی
            if "وجود ندارد" in msg:
                try:
                    needed = set(variables(o.formula))
                except Exception:
                    needed = set()
                cross_needed = sorted(needed & cross_names)
                if cross_needed:
                    hint = "، ".join(cross_needed)
                    msg += f" — برای «{hint}» یا رکورد خاص همان تب را انتخاب کنید یا بازه‌ای بگذارید که در تب مقصد رکورد داشته باشد (میانگین هم‌بازه فعلاً خالی است)."
            _apply_output_error_policy(o, conds, msg, results, env, output_errors)
            continue
        results[key] = round(float(value), 2)
        env[key] = results[key]
    return results
