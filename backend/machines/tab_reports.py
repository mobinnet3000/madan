"""
موتور گزارش تب‌های کارخانه — اجرای Config گزارش روی رکوردها.

- منطق Report صفحه (KPI/جدول/نمودار) که قبلا در فرانت (recharts) بود، اینجا Generic اجرا می‌شود.
- ویجت جدید = یک ورودی به WIDGET_TYPES با دو تابع validate و run.
- فرمول متریک‌ها با همان موتور امن formula.py ارزیابی می‌شود.
"""

import re
from datetime import datetime

from .formula import FormulaError, analyze_variables, evaluate, validate_expr, variables
from .jalali import to_jalali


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

ALLOWED_REPORT_FILTERS = ("line", "contractor", "date_from", "date_to")
ALLOWED_DOWNTIME_FILTERS = ("line", "shift", "device", "failure_cause", "date_from", "date_to")
REPORT_MAX_RECORDS = 10000
AGG_STATS = ("sum", "avg", "min", "max", "count")
GROUP_BYS = ("line", "contractor", "date", "week", "month", "hour", "field_value")
ROUND_DIGITS = 4


def normalize_report_filters(filters, allowed=ALLOWED_REPORT_FILTERS):
    """ترتیب کانونی فیلترها؛ تکراری‌ها حذف می‌شوند."""
    seen = set(filters or [])
    return [f for f in allowed if f in seen]


def _tab_inputs_list(tab):
    cache = getattr(tab, "_run_cache", None)
    if cache is not None and "inputs" in cache:
        return cache["inputs"]
    items = list(tab.inputs.all())
    if cache is not None:
        cache["inputs"] = items
    return items


def _tab_outputs_list(tab):
    cache = getattr(tab, "_run_cache", None)
    if cache is not None and "outputs" in cache:
        return cache["outputs"]
    items = list(tab.outputs.all())
    if cache is not None:
        cache["outputs"] = items
    return items


def _field_refs(tab):
    """ارجاع‌های عددی: {"out.key"/"in.key": label} + ارجاع‌های بین‌تبی."""
    from .factory_tabs import norm_tab_key, other_tabs

    cache = getattr(tab, "_run_cache", None)
    if cache is not None and "field_refs" in cache:
        return dict(cache["field_refs"])

    refs = {}
    for o in _tab_outputs_list(tab):
        refs[f"out.{o.key}"] = o.name
    for i in _tab_inputs_list(tab):
        if i.input_type == "number":
            refs[f"in.{i.key}"] = i.name
    qs_others = other_tabs(tab)
    if hasattr(qs_others, "prefetch_related"):
        qs_others = qs_others.prefetch_related("inputs", "outputs")
    for other in qs_others:
        prefix = norm_tab_key(other.key)
        for i in other.inputs.all():
            if i.input_type == "number":
                refs[f"{prefix}.in.{i.key}"] = f"{other.name} › {i.name}"
        for o in other.outputs.all():
            refs[f"{prefix}.out.{o.key}"] = f"{other.name} › {o.name}"
    if cache is not None:
        cache["field_refs"] = dict(refs)
    return refs


def _cat_refs(tab):
    """ارجاع‌های دسته‌ای (select/text): {"in.key": label}."""
    cache = getattr(tab, "_run_cache", None)
    if cache is not None and "cat_refs" in cache:
        return dict(cache["cat_refs"])
    cats = {
        f"in.{i.key}": i.name
        for i in _tab_inputs_list(tab)
        if i.input_type in ("select", "text")
    }
    if cache is not None:
        cache["cat_refs"] = dict(cats)
    return cats


def _is_cross(ref):
    return len((ref or "").split(".")) == 3


def _split_ref(ref):
    parts = (ref or "").split(".")
    if len(parts) == 3:
        if parts[1] not in ("out", "in"):
            raise ValueError(
                f"ارجاع فیلد «{ref}» نامعتبر است؛ قالب بین‌تبی: key.out.key یا key.in.key"
            )
        return parts[1], f"{parts[0]}.{parts[2]}"
    if len(parts) != 2 or parts[0] not in ("out", "in") or not parts[1]:
        raise ValueError(f"ارجاع فیلد «{ref}» نامعتبر است؛ قالب درست: out.key یا in.key")
    return parts[0], parts[1]


def validate_report_metrics(tab, metrics):
    """اعتبارسنجی متریک‌ها؛ لیست نرمال‌شده برمی‌گرداند."""
    if not isinstance(metrics, list):
        raise ValueError("متریک‌ها باید یک لیست باشند.")
    if len(metrics) > 30:
        raise ValueError("حداکثر ۳۰ متریک در هر گزارش مجاز است.")
    numeric = _field_refs(tab)
    agg_vars = {f"{ref}__{a}" for ref in numeric for a in AGG_STATS}
    keys = [m.get("key") for m in metrics if isinstance(m, dict)]
    if any(not k for k in keys):
        raise ValueError("همه متریک‌ها باید کلید (key) داشته باشند.")
    if len(set(keys)) != len(keys):
        raise ValueError("کلید متریک تکراری مجاز نیست.")
    import re as _re

    for m in metrics:
        if not _re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", m["key"]):
            raise ValueError(f"کلید متریک «{m['key']}» معتبر نیست (حروف/عدد/_).")
    allowed = set(agg_vars) | {"record_count"} | set(keys)
    for m in metrics:
        formula = (m.get("formula") or "").strip()
        if not formula:
            raise ValueError(f"فرمول متریک «{m['key']}» خالی است.")
        try:
            validate_expr(formula)
            analysis = analyze_variables(formula)
            if analysis["lookups"] or analysis.get("aggs"):
                raise ValueError(
                    f"توابع lookup/agg در متریک گزارش «{m['key']}» پشتیبانی نمی‌شود."
                )
        except FormulaError as e:
            raise ValueError(f"فرمول متریک «{m['key']}» نامعتبر است: {e}")
        for v in variables(formula):
            if v not in allowed:
                raise ValueError(
                    f"فرمول متریک «{m['key']}» به «{v}» اشاره دارد؛ "
                    "فقط خروجی/ورودی عددی با پسوند __sum/__avg/__min/__max/__count، "
                    "record_count و کلید متریک‌های دیگر مجاز است."
                )
    by_key = {m["key"]: m for m in metrics}

    def _deps(m):
        try:
            used = set(variables(m["formula"]))
        except FormulaError:
            used = set()
        return {v for v in used if v in by_key and v != m["key"]}

    try:
        _topo_sort(list(by_key), {k: _deps(by_key[k]) for k in by_key})
    except ValueError as e:
        raise ValueError(f"وابستگی دایره‌ای بین متریک‌ها: {e}")
    return [
        {
            "key": m["key"],
            "label": m.get("label") or m["key"],
            "formula": m["formula"].strip(),
            "unit": m.get("unit") or "",
        }
        for m in metrics
    ]


def _r4(value):
    if value is None:
        return None
    if isinstance(value, bool):
        return None
    try:
        return round(float(value), ROUND_DIGITS)
    except (TypeError, ValueError):
        return None


def _aggregate(values, stat):
    vals = [float(v) for v in values if isinstance(v, (int, float)) and not isinstance(v, bool)]
    if stat == "count":
        return len(vals)
    if not vals:
        return None
    if stat == "sum":
        return sum(vals)
    if stat == "avg":
        return sum(vals) / len(vals)
    if stat == "min":
        return min(vals)
    if stat == "max":
        return max(vals)
    raise ValueError(f"تجمیع «{stat}» نامعتبر است.")


def _week_key(d):
    iso = d.isocalendar()
    return f"{iso.year}-W{iso.week:02d}"


def _record_rows(tab, records):
    rows = []
    jcache = {}
    for r in records:
        outputs = r.outputs or {}
        inputs = r.inputs or {}
        d = r.date_from
        d_to = r.date_to or d
        d_lbl = jcache.get(d)
        if d_lbl is None:
            d_lbl = to_jalali(d)
            jcache[d] = d_lbl
        d_to_lbl = jcache.get(d_to)
        if d_to_lbl is None:
            d_to_lbl = to_jalali(d_to)
            jcache[d_to] = d_to_lbl
        rows.append(
            {
                "id": r.id,
                "date": d.isoformat(),
                "date_label": d_lbl,
                "date_to": d_to.isoformat(),
                "date_to_label": d_to_lbl,
                "week": _week_key(d),
                "month": d.strftime("%Y-%m"),
                "hour": r.hour.strftime("%H:00") if r.hour else None,
                "line": r.line.name if r.line else "—",
                "line_id": r.line_id,
                "contractor": r.contractor.name if r.contractor else "بدون پیمانکار",
                "contractor_id": r.contractor_id,
                "note": r.note or "",
                "out": {
                    k: v
                    for k, v in outputs.items()
                    if isinstance(v, (int, float)) and not isinstance(v, bool)
                },
                "out_raw": {k: v for k, v in outputs.items()},
                "in_num": {
                    k: v
                    for k, v in inputs.items()
                    if isinstance(v, (int, float)) and not isinstance(v, bool)
                },
                "cat": {k: str(v) for k, v in inputs.items() if isinstance(v, str)},
            }
        )
    return rows


def _group_key_label(row, group_by, field=None):
    if group_by == "line":
        return (f"line:{row['line_id'] or 0}", row["line"])
    if group_by == "contractor":
        return (f"contractor:{row['contractor_id'] or 0}", row["contractor"])
    if group_by == "date":
        return (f"date:{row['date']}", row["date_label"] or row["date"])
    if group_by == "week":
        return (f"week:{row['week']}", row["week"])
    if group_by == "month":
        return (f"month:{row['month']}", row["month"])
    if group_by == "hour":
        return (f"hour:{row['hour'] or '—'}", row["hour"] or "—")
    if group_by == "field_value":
        source, key = _split_ref(field)
        if source == "out":
            val = row["out"].get(key)
            text = str(val) if val is not None else "—"
        else:
            val = row["in_num"].get(key, row["cat"].get(key))
            text = str(val) if val is not None else "—"
        return (f"field:{text}", text)
    raise ValueError(f"group_by نامعتبر است: «{group_by}»")


def _ref_values(rows, ref):
    parts = (ref or "").split(".")
    if len(parts) == 3:
        tab_key, source, key = parts
        return [row.get(f"cross.{tab_key}.{key}") for row in rows]
    source, key = _split_ref(ref)
    bucket = "out" if source == "out" else "in_num"
    return [row[bucket].get(key) for row in rows]


def _check_ref(ref, numeric, label="فیلد"):
    if ref not in numeric:
        raise ValueError(
            f"{label} «{ref}» در این تب تعریف نشده است (فقط خروجی‌ها و ورودی‌های عددی)."
        )


def _check_stats(stats, allow_empty=False):
    if stats is None:
        stats = [] if allow_empty else ["sum", "avg"]
    else:
        stats = list(stats)
    if (not stats and not allow_empty) or any(s not in AGG_STATS for s in stats):
        raise ValueError(f"stats باید زیرمجموعه‌ای از {list(AGG_STATS)} باشد.")
    return stats


# ── ویجت: KPI ──

KPI_OPS = ("+", "-", "*", "/")
KPI_OP_SOURCES = ("number", "field", "card", "metric", "record_count")
KPI_OP_SCOPES = ("card", "all", "custom")


def _kpi_row_formula_env(row):
    """ساخت محیط متغیرهای یک ردیف برای ارزیابی شرط‌های توابع agg_* در فرمول KPI."""
    env = {
        "meta.line": row.get("line") or "",
        "meta.contractor": row.get("contractor") or "",
        "meta.date": row.get("date") or "",
        "meta.date_to": row.get("date_to") or "",
        "meta.hour": row.get("hour") or "",
        "meta.note": row.get("note") or "",
        "line": row.get("line") or "",
        "contractor": row.get("contractor") or "",
        "date": row.get("date") or "",
    }
    for k, v in (row.get("in_num") or {}).items():
        env[f"in.{k}"] = v
    for k, v in (row.get("cat") or {}).items():
        env.setdefault(f"in.{k}", v)
    for k, v in (row.get("out") or {}).items():
        env[f"out.{k}"] = v
    for k, v in (row.get("out_raw") or {}).items():
        env.setdefault(f"out.{k}", v)
    for k, v in row.items():
        if isinstance(k, str) and k.startswith("cross."):
            parts = k.split(".", 2)
            if len(parts) == 3:
                env[f"{parts[1]}.in.{parts[2]}"] = v
                env[f"{parts[1]}.out.{parts[2]}"] = v
    return env


def _kpi_agg_resolver(base_rows):
    """حل‌کننده توابع agg_sum/agg_avg/agg_min/agg_max/agg_count روی ردیف‌های گزارش KPI."""
    row_envs = None

    def _resolve(fn, args, _outer_env, eval_fn):
        nonlocal row_envs
        if row_envs is None:
            row_envs = [(_kpi_row_formula_env(r), r) for r in base_rows]
        has_target = fn != "agg_count"
        target_ref = args[0].value if (has_target and args) else None
        cond_nodes = args[1:] if has_target else args

        matched_rows = []
        for renv, r in row_envs:
            if cond_nodes:
                ok = True
                for cn in cond_nodes:
                    cval = eval_fn(cn, renv, True)
                    if not isinstance(cval, (int, float)) or isinstance(cval, bool) or cval == 0:
                        ok = False
                        break
                if not ok:
                    continue
            matched_rows.append(r)

        if fn == "agg_count":
            return float(len(matched_rows))

        vals = [
            float(v)
            for v in _ref_values(matched_rows, target_ref)
            if isinstance(v, (int, float)) and not isinstance(v, bool)
        ]
        if fn == "agg_sum":
            return float(sum(vals)) if vals else 0.0
        if not vals:
            raise FormulaError(f"هیچ رکوردی با شرط‌های تعیین‌شده برای تابع «{fn}» یافت نشد.")
        if fn == "agg_avg":
            return float(sum(vals) / len(vals))
        if fn == "agg_min":
            return float(min(vals))
        if fn == "agg_max":
            return float(max(vals))
        raise FormulaError(f"تابع تجمیع ناشناخته «{fn}».")

    return _resolve


def _validate_kpi_display(raw):
    if not raw or not isinstance(raw, dict):
        return None
    layout_mode = raw.get("layout_mode", "grid")
    if layout_mode not in ("grid", "stack", "table"):
        layout_mode = "grid"
    columns = raw.get("columns", "auto")
    if columns not in ("auto", 1, 2, 3, 4, 6):
        try:
            col_int = int(columns)
            columns = col_int if col_int in (1, 2, 3, 4, 6) else "auto"
        except (TypeError, ValueError):
            columns = "auto"
    table_orientation = raw.get("table_orientation", "rows")
    if table_orientation not in ("rows", "columns"):
        table_orientation = "rows"
    show_sub_stats = bool(raw.get("show_sub_stats", True))
    if layout_mode == "grid" and columns == "auto" and table_orientation == "rows" and show_sub_stats:
        return None
    out = {"layout_mode": layout_mode}
    if columns != "auto":
        out["columns"] = columns
    if table_orientation != "rows":
        out["table_orientation"] = table_orientation
    if not show_sub_stats:
        out["show_sub_stats"] = False
    return out


def _validate_kpi(tab, config, metric_keys=None):
    from .factory_tabs import _to_float_or_none

    numeric = _field_refs(tab)
    cat_refs = _cat_refs(tab)
    valid_row_vars = (
        set(numeric)
        | set(cat_refs)
        | {"meta.line", "meta.contractor", "meta.date", "meta.date_to", "meta.hour", "meta.note", "line", "contractor", "date"}
    )

    cards = config.get("cards")
    if not isinstance(cards, list) or not cards:
        raise ValueError("ویجت kpi باید حداقل یک کارت (cards) داشته باشد.")

    w_rules = _validate_filter_rules(tab, config.get("rules") or [], label="فیلتر کلی KPI")
    w_match = "any" if config.get("match") == "any" else "all"
    w_search = str(config.get("search") or "").strip()

    agg_vars = {f"{ref}__{a}" for ref in numeric for a in AGG_STATS}
    global_vars = set(agg_vars) | {"record_count"} | set(metric_keys or [])
    prefixed_all_vars = {f"all.{v}" for v in global_vars if v.count(".") <= 1}

    # اختصاص کلید یکتا به همه کارت‌ها پیش از بررسی ارجاع متقابل بین کارت‌ها
    assigned_keys = []
    seen_keys = set()
    for idx, c in enumerate(cards):
        if not isinstance(c, dict):
            raise ValueError(f"کارت {idx + 1} باید یک شیء باشد.")
        raw_key = str(c.get("key") or f"k{idx + 1}").strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", raw_key) or raw_key in seen_keys:
            ckey = f"k{idx + 1}"
            n_try = idx + 1
            while ckey in seen_keys:
                n_try += 1
                ckey = f"k{n_try}"
        else:
            ckey = raw_key
        seen_keys.add(ckey)
        assigned_keys.append(ckey)
    all_card_keys = set(assigned_keys)

    out = []
    deps_by_key = {ck: set() for ck in assigned_keys}

    for idx, c in enumerate(cards):
        ckey = assigned_keys[idx]
        kind = c.get("kind", "stat")
        c_rules = _validate_filter_rules(tab, c.get("rules") or [], label=f"فیلتر کارت {idx + 1}")
        c_match = "any" if c.get("match") == "any" else "all"
        c_search = str(c.get("search") or "").strip()
        unit = str(c.get("unit") or "").strip()

        if kind == "count":
            entry = {"key": ckey, "kind": "count", "label": c.get("label") or "تعداد رکورد"}
        elif kind == "stat":
            ref = c.get("field") or ""
            _check_ref(ref, numeric, label=f"فیلد کارت {idx + 1}")
            stat = c.get("stat", "sum")
            if stat not in AGG_STATS:
                raise ValueError(f"stat کارت {idx + 1} نامعتبر است.")
            entry = {
                "key": ckey,
                "kind": "stat",
                "label": c.get("label") or numeric[ref],
                "field": ref,
                "stat": stat,
                "sub_stats": _check_stats(c.get("sub_stats", ["avg", "min", "max"]), allow_empty=True),
            }
        elif kind == "metric":
            key = c.get("metric") or ""
            if metric_keys is not None and key not in metric_keys:
                raise ValueError(f"متریک «{key}» در کارت {idx + 1} تعریف نشده است.")
            entry = {"key": ckey, "kind": "metric", "label": c.get("label") or key, "metric": key}
        elif kind == "formula":
            expr = str(c.get("formula") or "").strip()
            if not expr:
                raise ValueError(f"فرمول کارت {idx + 1} خالی است.")
            try:
                validate_expr(expr)
                analysis = analyze_variables(expr)
                if analysis["lookups"]:
                    raise ValueError("تابع lookup در فرمول کارت KPI مجاز نیست.")
            except FormulaError as e:
                raise ValueError(f"فرمول کارت {idx + 1} نامعتبر است: {e}")
            for agg in analysis.get("aggs") or []:
                if agg["target"] and agg["target"] not in numeric:
                    raise ValueError(
                        f"فیلد «{agg['target']}» در تابع «{agg['func']}» کارت {idx + 1} تعریف نشده است."
                    )
                for cv in agg["cond_vars"]:
                    if cv not in valid_row_vars:
                        raise ValueError(
                            f"متغیر شرطی «{cv}» در تابع «{agg['func']}» کارت {idx + 1} نامعتبر است."
                        )
            allowed_local = global_vars | prefixed_all_vars | (all_card_keys - {ckey})
            for v in analysis["direct_vars"]:
                if v == ckey:
                    raise ValueError(f"کارت {idx + 1} («{ckey}») نمی‌تواند در فرمول به خودش ارجاع دهد.")
                if v not in allowed_local:
                    raise ValueError(
                        f"متغیر «{v}» در فرمول کارت {idx + 1} ناشناخته است (باید متغیر گزارش یا کلید سایر کارت‌ها باشد)."
                    )
                if v in all_card_keys:
                    deps_by_key[ckey].add(v)
            entry = {
                "key": ckey,
                "kind": "formula",
                "label": c.get("label") or f"فرمول {ckey}",
                "formula": expr,
            }
        else:
            raise ValueError(f"kind کارت {idx + 1} باید یکی از count/stat/metric/formula باشد.")

        # زنجیره عملیات ریاضی روی نتیجه کارت (× / ÷ / + / −)
        raw_ops = c.get("operations") or []
        if raw_ops:
            if not isinstance(raw_ops, list) or len(raw_ops) > 15:
                raise ValueError(f"عملیات زنجیره‌ای کارت {idx + 1} باید لیستی با حداکثر ۱۵ مرحله باشد.")
            clean_ops = []
            for oi, op_item in enumerate(raw_ops):
                if not isinstance(op_item, dict):
                    raise ValueError(f"مرحله {oi + 1} عملیات کارت {idx + 1} نامعتبر است.")
                op = op_item.get("op")
                if op not in KPI_OPS:
                    raise ValueError(f"عملگر «{op}» در مرحله {oi + 1} کارت {idx + 1} باید یکی از +-*/ باشد.")
                src = op_item.get("source")
                if src not in KPI_OP_SOURCES:
                    raise ValueError(f"منبع عملیات مرحله {oi + 1} کارت {idx + 1} نامعتبر است.")
                step = {"op": op, "source": src}
                if src == "number":
                    num_v = _to_float_or_none(op_item.get("value"))
                    if num_v is None:
                        raise ValueError(f"عدد مرحله {oi + 1} کارت {idx + 1} نامعتبر است.")
                    step["value"] = float(num_v)
                elif src == "field":
                    fref = op_item.get("field") or ""
                    _check_ref(fref, numeric, label=f"فیلد مرحله {oi + 1} کارت {idx + 1}")
                    fstat = op_item.get("stat", "sum")
                    if fstat not in AGG_STATS:
                        raise ValueError(f"تجمیع «{fstat}» در مرحله {oi + 1} کارت {idx + 1} نامعتبر است.")
                    scope = op_item.get("scope") if op_item.get("scope") in KPI_OP_SCOPES else "card"
                    step["field"] = fref
                    step["stat"] = fstat
                    step["scope"] = scope
                    if scope == "custom":
                        s_rules = _validate_filter_rules(
                            tab, op_item.get("rules") or [], label=f"فیلتر مرحله {oi + 1} کارت {idx + 1}"
                        )
                        if s_rules:
                            step["rules"] = s_rules
                            step["match"] = "any" if op_item.get("match") == "any" else "all"
                        s_search = str(op_item.get("search") or "").strip()
                        if s_search:
                            step["search"] = s_search
                elif src == "card":
                    ref_ckey = str(op_item.get("card_key") or "").strip()
                    if ref_ckey not in all_card_keys:
                        raise ValueError(f"کارت «{ref_ckey}» در مرحله {oi + 1} کارت {idx + 1} وجود ندارد.")
                    if ref_ckey == ckey:
                        raise ValueError(f"کارت {idx + 1} («{ckey}») نمی‌تواند به خودش ارجاع دهد.")
                    step["card_key"] = ref_ckey
                    deps_by_key[ckey].add(ref_ckey)
                elif src == "metric":
                    mkey = op_item.get("metric") or ""
                    if metric_keys is not None and mkey not in metric_keys:
                        raise ValueError(f"متریک «{mkey}» در مرحله {oi + 1} کارت {idx + 1} تعریف نشده است.")
                    scope = op_item.get("scope") if op_item.get("scope") in KPI_OP_SCOPES else "card"
                    step["metric"] = mkey
                    step["scope"] = scope
                    if scope == "custom":
                        s_rules = _validate_filter_rules(
                            tab, op_item.get("rules") or [], label=f"فیلتر مرحله {oi + 1} کارت {idx + 1}"
                        )
                        if s_rules:
                            step["rules"] = s_rules
                            step["match"] = "any" if op_item.get("match") == "any" else "all"
                        s_search = str(op_item.get("search") or "").strip()
                        if s_search:
                            step["search"] = s_search
                else:  # record_count
                    scope = op_item.get("scope") if op_item.get("scope") in KPI_OP_SCOPES else "card"
                    step["scope"] = scope
                    if scope == "custom":
                        s_rules = _validate_filter_rules(
                            tab, op_item.get("rules") or [], label=f"فیلتر مرحله {oi + 1} کارت {idx + 1}"
                        )
                        if s_rules:
                            step["rules"] = s_rules
                            step["match"] = "any" if op_item.get("match") == "any" else "all"
                        s_search = str(op_item.get("search") or "").strip()
                        if s_search:
                            step["search"] = s_search
                clean_ops.append(step)
            entry["operations"] = clean_ops

        if kind == "formula" or raw_ops:
            on_err = c.get("on_error") if c.get("on_error") in ("empty", "zero", "custom", "error") else "empty"
            entry["on_error"] = on_err
            if on_err == "custom":
                entry["error_value"] = str(c.get("error_value") or "").strip()
            if on_err == "error":
                err_custom = str(c.get("error_message") or "").strip()
                if err_custom:
                    entry["error_message"] = err_custom

        if c.get("hidden"):
            entry["hidden"] = True
        col_span = c.get("col_span")
        if col_span == 2:
            entry["col_span"] = 2
        if unit:
            entry["unit"] = unit
        if c_rules:
            entry["rules"] = c_rules
            entry["match"] = c_match
        if c_search:
            entry["search"] = c_search
        out.append(entry)

    try:
        _topo_sort(assigned_keys, deps_by_key)
    except ValueError as e:
        raise ValueError(f"وابستگی دایره‌ای بین کارت‌های KPI: {e}")

    res = {"cards": out}
    display = _validate_kpi_display(config.get("display"))
    if display:
        res["display"] = display
    if w_rules:
        res["rules"] = w_rules
        res["match"] = w_match
    if w_search:
        res["search"] = w_search
    return res


def _run_kpi(rows, ctx, config):
    from .factory_tabs import _to_float_or_none

    has_widget_filter = bool(config.get("rules") or config.get("search"))
    base_rows = (
        _filter_rows(rows, config.get("rules") or [], config.get("match") or "all", config.get("search") or "")
        if has_widget_filter
        else rows
    )

    metric_defs = ctx.get("metric_defs") or []
    tab = ctx.get("tab")

    # محیط کلی (روی ردیف‌های پایه ویجت بدون فیلتر هر کارت)
    if has_widget_filter and tab is not None:
        all_env = _build_row_env(base_rows, tab)
        all_metrics = {m["key"]: m for m in _compute_metrics(metric_defs, dict(all_env))} if metric_defs else {}
        for mk, mv in all_metrics.items():
            if mv.get("value") is not None:
                all_env[mk] = mv["value"]
    else:
        all_env = dict(ctx["env"])
        all_metrics = dict(ctx.get("metrics") or {})

    prefixed_all_env = {f"all.{k}": v for k, v in all_env.items() if k.count(".") <= 1}
    agg_resolver = _kpi_agg_resolver(base_rows)

    cards_cfg = config["cards"]
    card_by_key = {}
    keys_order = []
    deps_by_key = {}
    for idx, c in enumerate(cards_cfg):
        ckey = c.get("key") or f"k{idx + 1}"
        card_by_key[ckey] = c
        keys_order.append(ckey)
        deps = set()
        if c["kind"] == "formula":
            try:
                for v in analyze_variables(c["formula"])["direct_vars"]:
                    if v != ckey and v in cards_cfg_keys_set(cards_cfg):
                        deps.add(v)
            except FormulaError:
                pass
        for st in c.get("operations") or []:
            if st.get("source") == "card" and st.get("card_key") and st["card_key"] != ckey:
                deps.add(st["card_key"])
        deps_by_key[ckey] = deps

    # پاک‌سازی deps نسبت به کلیدهای واقعی کارت‌ها
    all_key_set = set(keys_order)
    for ck in deps_by_key:
        deps_by_key[ck] = deps_by_key[ck] & all_key_set

    eval_order = _topo_sort(keys_order, deps_by_key)
    card_env = {}
    results_by_key = {}

    def _scope_rows(step, card_rows):
        sc = step.get("scope") or "card"
        if sc == "all":
            return base_rows
        if sc == "custom":
            return _filter_rows(base_rows, step.get("rules") or [], step.get("match") or "all", step.get("search") or "")
        return card_rows

    def _resolve_op_rhs(step, card_rows):
        src = step["source"]
        if src == "number":
            return float(step["value"])
        if src == "card":
            ck = step["card_key"]
            if ck not in card_env or card_env[ck] is None:
                raise FormulaError(f"مقدار کارت «{ck}» برای عملیات محاسباتی در دسترس نیست.")
            return float(card_env[ck])
        target_rows = _scope_rows(step, card_rows)
        if src == "record_count":
            return float(len(target_rows))
        if src == "field":
            stat = step.get("stat") or "sum"
            vals = _ref_values(target_rows, step["field"])
            agg_v = _aggregate(vals, stat)
            if agg_v is None:
                if stat == "sum":
                    return 0.0
                raise FormulaError(f"مقدار فیلد «{step['field']}» برای عملیات محاسباتی خالی است.")
            return float(agg_v)
        if src == "metric":
            mkey = step["metric"]
            if tab is not None and (step.get("scope") != "card" or has_widget_filter):
                s_env = _build_row_env(target_rows, tab)
                s_metrics = {m["key"]: m for m in _compute_metrics(metric_defs, dict(s_env))}
                mv = (s_metrics.get(mkey) or {}).get("value")
            else:
                mv = (ctx.get("metrics") or {}).get(mkey, {}).get("value")
            if mv is None:
                raise FormulaError(f"مقدار متریک «{mkey}» خالی است.")
            return float(mv)
        raise FormulaError("منبع عملیات نامعتبر است.")

    def _apply_error_policy(c, exc):
        on_err = c.get("on_error") or "empty"
        if on_err == "zero":
            return 0.0, None
        if on_err == "custom":
            raw_custom = c.get("error_value") or ""
            num_custom = _to_float_or_none(raw_custom)
            return (round(float(num_custom), 4) if num_custom is not None else (raw_custom or "—")), None
        if on_err == "error":
            return None, (c.get("error_message") or str(exc))
        return None, None

    for ckey in eval_order:
        c = card_by_key[ckey]
        has_card_filter = bool(c.get("rules") or c.get("search"))
        card_rows = (
            _filter_rows(base_rows, c.get("rules") or [], c.get("match") or "all", c.get("search") or "")
            if has_card_filter
            else base_rows
        )
        is_filtered = has_widget_filter or has_card_filter
        unit = c.get("unit") or ""
        err_msg = None
        sub = {}
        ops = c.get("operations") or []

        try:
            if c["kind"] == "count":
                val = float(len(card_rows))
            elif c["kind"] == "stat":
                vals = _ref_values(card_rows, c["field"])
                raw_agg = _aggregate(vals, c["stat"])
                val = _r4(raw_agg)
                if not ops:
                    sub = {s: _r4(_aggregate(vals, s)) for s in c["sub_stats"]}
            elif c["kind"] == "metric":
                if is_filtered and tab is not None:
                    sub_env = _build_row_env(card_rows, tab)
                    sub_metrics = {m["key"]: m for m in _compute_metrics(metric_defs, sub_env)}
                    m = sub_metrics.get(c["metric"], {})
                else:
                    m = ctx["metrics"].get(c["metric"], {})
                val = m.get("value")
                if not unit and m.get("unit"):
                    unit = m["unit"]
            else:
                if is_filtered and tab is not None:
                    f_env = _build_row_env(card_rows, tab)
                    if metric_defs:
                        for m in _compute_metrics(metric_defs, dict(f_env)):
                            if m.get("value") is not None:
                                f_env[m["key"]] = m["value"]
                else:
                    f_env = dict(all_env)
                f_env.update(prefixed_all_env)
                f_env.update(card_env)
                val = _r4(float(evaluate(c["formula"], f_env, lookup_resolver=agg_resolver)))

            if ops:
                if val is None:
                    if c["kind"] == "stat" and c.get("stat") == "sum":
                        acc = 0.0
                    else:
                        raise FormulaError("مقدار پایه کارت برای اعمال عملیات ریاضی خالی است.")
                else:
                    acc = float(val)
                for step in ops:
                    rhs = _resolve_op_rhs(step, card_rows)
                    op = step["op"]
                    if op == "+":
                        acc = acc + rhs
                    elif op == "-":
                        acc = acc - rhs
                    elif op == "*":
                        acc = acc * rhs
                    elif op == "/":
                        if rhs == 0:
                            raise FormulaError("تقسیم بر صفر در محاسبه KPI.")
                        acc = acc / rhs
                val = _r4(acc)
            elif c["kind"] == "count":
                val = int(val)
        except FormulaError as e:
            val, err_msg = _apply_error_policy(c, e)

        if ckey and isinstance(val, (int, float)) and not isinstance(val, bool):
            card_env[ckey] = float(val)

        results_by_key[ckey] = {
            "key": ckey,
            "label": c["label"],
            "value": val,
            "unit": unit,
            "sub": sub,
            "filtered": is_filtered,
            "matched_count": len(card_rows),
            "error": err_msg,
            "hidden": bool(c.get("hidden", False)),
            "col_span": c.get("col_span", 1),
        }

    display_out = dict(config.get("display") or {})
    display_out.setdefault("layout_mode", "grid")
    display_out.setdefault("columns", "auto")
    display_out.setdefault("table_orientation", "rows")
    show_sub_stats = display_out.get("show_sub_stats", True)
    display_out["show_sub_stats"] = bool(show_sub_stats)

    if not display_out["show_sub_stats"]:
        for card_res in results_by_key.values():
            card_res["sub"] = {}

    return {
        "cards": [results_by_key[ck] for ck in keys_order],
        "display": display_out,
    }


def cards_cfg_keys_set(cards_cfg):
    return {c.get("key") or f"k{i + 1}" for i, c in enumerate(cards_cfg)}


# ── ویجت: جدول آماری هر فیلد ──

def _ref_source(ref):
    """منبع یک ارجاع (out/in) برای چک sources — بین‌تبی هم پشتیبانی می‌شود."""
    parts = (ref or "").split(".")
    if len(parts) == 3:
        if parts[1] not in ("out", "in"):
            raise ValueError(f"ارجاع فیلد «{ref}» نامعتبر است.")
        return parts[1]
    return parts[0]


def _validate_stat_table(tab, config, metric_keys=None):
    numeric = _field_refs(tab)
    sources = config.get("sources", ["out"])
    if not isinstance(sources, list) or not sources or any(s not in ("out", "in") for s in sources):
        raise ValueError("sources باید زیرمجموعه‌ای از [out, in] باشد.")
    fields = config.get("fields")
    if fields is None:
        fields = [r for r in numeric if _ref_source(r) in sources]
    if not isinstance(fields, list) or not fields or len(fields) > 50:
        raise ValueError("fields باید لیستی از ۱ تا ۵۰ ارجاع فیلد باشد.")
    for f in fields:
        _check_ref(f, numeric)
        if _ref_source(f) not in sources:
            raise ValueError(f"فیلد «{f}» با sources انتخابی سازگار نیست.")
    return {"sources": sources, "fields": fields, "stats": _check_stats(config.get("stats"))}


def _run_stat_table(rows, ctx, config):
    table = []
    for ref in config["fields"]:
        vals = _ref_values(rows, ref)
        entry = {"field": ref, "label": ctx["labels"].get(ref, ref)}
        for s in config["stats"]:
            entry[s] = _r4(_aggregate(vals, s))
        table.append(entry)
    return {"columns": ["field", "label"] + config["stats"], "rows": table}


# ── ویجت: جدول گروه‌بندی ──

_GROUP_SORTS = ("count_desc", "label_asc", "value_desc")


def _validate_group_table(tab, config, metric_keys=None):
    numeric = _field_refs(tab)
    group_by = config.get("group_by")
    if group_by not in GROUP_BYS:
        raise ValueError(f"group_by باید یکی از {list(GROUP_BYS)} باشد.")
    field = config.get("field")
    if group_by == "field_value":
        if not field:
            raise ValueError("برای group_by=field_value باید field مشخص شود.")
        source, key = _split_ref(field)
        cats = _cat_refs(tab)
        if source == "in" and field not in cats and field not in numeric:
            raise ValueError(f"فیلد گروه‌بندی «{field}» ورودی متنی/انتخابی این تب نیست.")
        if source == "out" and field not in numeric:
            raise ValueError(f"فیلد گروه‌بندی «{field}» خروجی این تب نیست.")
    fields = config.get("fields")
    if fields is None:
        fields = list(numeric)
    if not isinstance(fields, list) or not fields or len(fields) > 20:
        raise ValueError("fields باید لیستی از ۱ تا ۲۰ ارجاع فیلد باشد.")
    for f in fields:
        _check_ref(f, numeric)
    sort = config.get("sort", "count_desc")
    if sort not in _GROUP_SORTS:
        raise ValueError(f"sort باید یکی از {list(_GROUP_SORTS)} باشد.")
    sort_field = config.get("sort_field")
    sort_stat = config.get("sort_stat", "sum")
    if sort == "value_desc":
        if not sort_field:
            raise ValueError("برای sort=value_desc باید sort_field مشخص شود.")
        _check_ref(sort_field, numeric, label="sort_field")
        if sort_stat not in AGG_STATS:
            raise ValueError("sort_stat نامعتبر است.")
    limit = config.get("limit", 50)
    if not isinstance(limit, int) or not 1 <= limit <= 200:
        raise ValueError("limit باید عدد صحیح ۱ تا ۲۰۰ باشد.")
    return {
        "group_by": group_by,
        "field": field,
        "fields": fields,
        "stats": _check_stats(config.get("stats", ["sum", "avg"])),
        "sort": sort,
        "sort_field": sort_field,
        "sort_stat": sort_stat,
        "limit": limit,
        "include_total": bool(config.get("include_total", True)),
    }


def _group_rows(rows, group_by, field=None):
    groups = {}
    for row in rows:
        key, label = _group_key_label(row, group_by, field)
        if key not in groups:
            groups[key] = {"key": key, "label": label, "rows": []}
        groups[key]["rows"].append(row)
    return groups


def _run_group_table(rows, ctx, config):
    groups = _group_rows(rows, config["group_by"], config["field"])
    table = []
    for g in groups.values():
        entry = {"key": g["key"], "label": g["label"], "count": len(g["rows"])}
        for ref in config["fields"]:
            vals = _ref_values(g["rows"], ref)
            for s in config["stats"]:
                entry[f"{ref}__{s}"] = _r4(_aggregate(vals, s))
        table.append(entry)
    if config["sort"] == "label_asc":
        table.sort(key=lambda e: e["label"])
    elif config["sort"] == "value_desc":
        col = f"{config['sort_field']}__{config['sort_stat']}"
        table.sort(key=lambda e: (e[col] is None, -(e[col] or 0)))
    else:
        table.sort(key=lambda e: -e["count"])
    table = table[: config["limit"]]
    total = None
    if config["include_total"]:
        total = {"key": "__total__", "label": "جمع کل", "count": len(rows)}
        for ref in config["fields"]:
            vals = _ref_values(rows, ref)
            for s in config["stats"]:
                total[f"{ref}__{s}"] = _r4(_aggregate(vals, s))
    cols = ["label", "count"]
    for ref in config["fields"]:
        cols += [f"{ref}__{s}" for s in config["stats"]]
    return {"columns": cols, "rows": table, "total": total}


# ── ویجت: نمودار ──

def _validate_chart(tab, config, metric_keys=None):
    numeric = _field_refs(tab)
    chart = config.get("chart", "bar")
    if chart not in ("bar", "line", "pie"):
        raise ValueError("chart باید یکی از bar/line/pie باشد.")
    group_by = config.get("group_by", "date")
    if group_by not in GROUP_BYS:
        raise ValueError(f"group_by باید یکی از {list(GROUP_BYS)} باشد.")
    field = config.get("field")
    if group_by == "field_value":
        if not field:
            raise ValueError("برای group_by=field_value باید field مشخص شود.")
        cats = _cat_refs(tab)
        if field not in cats and field not in numeric:
            raise ValueError(f"فیلد گروه‌بندی «{field}» ورودی متنی/انتخابی این تب نیست.")
    value = config.get("value", "count")
    if isinstance(value, dict):
        ref = value.get("field") or ""
        _check_ref(ref, numeric, label="فیلد نمودار")
        stat = value.get("stat", "sum")
        if stat not in AGG_STATS:
            raise ValueError("stat نمودار نامعتبر است.")
        value = {"field": ref, "stat": stat}
    elif value != "count":
        raise ValueError("value نمودار باید count یا {field, stat} باشد.")
    sort = config.get("sort")
    if sort is None:
        sort = "label_asc" if group_by in ("date", "week", "month", "hour") else "value_desc"
    if sort not in _GROUP_SORTS:
        raise ValueError(f"sort باید یکی از {list(_GROUP_SORTS)} باشد.")
    limit = config.get("limit", 12)
    if not isinstance(limit, int) or not 1 <= limit <= 100:
        raise ValueError("limit باید عدد صحیح ۱ تا ۱۰۰ باشد.")
    return {
        "chart": chart,
        "group_by": group_by,
        "field": field,
        "value": value,
        "sort": sort,
        "limit": limit,
    }


def _run_chart(rows, ctx, config):
    groups = _group_rows(rows, config["group_by"], config["field"])
    points = []
    for g in groups.values():
        if config["value"] == "count":
            v = len(g["rows"])
        else:
            vals = _ref_values(g["rows"], config["value"]["field"])
            v = _aggregate(vals, config["value"]["stat"])
        points.append({"x": g["key"], "label": g["label"], "value": _r4(v)})
    if config["sort"] == "label_asc":
        points.sort(key=lambda p: p["x"])
    elif config["sort"] == "count_desc":
        counts = {g["key"]: len(g["rows"]) for g in groups.values()}
        points.sort(key=lambda p: -counts.get(p["x"], 0))
    else:
        points.sort(key=lambda p: (p["value"] is None, -(p["value"] or 0)))
    points = points[: config["limit"]]
    value_label = "تعداد رکورد"
    if config["value"] != "count":
        value_label = f"{ctx['labels'].get(config['value']['field'], config['value']['field'])} ({config['value']['stat']})"
    return {"chart": config["chart"], "value_label": value_label, "points": points}


# ── ابزار مشترک فیلتر ردیف‌ها (مشترک بین لیست فیلترشده و گره‌های فلوشیت) ──

_DIGIT_TRANS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

FILTER_OPS = (
    "eq",
    "neq",
    "in",
    "not_in",
    "contains",
    "not_contains",
    "starts_with",
    "ends_with",
    "gt",
    "gte",
    "lt",
    "lte",
    "between",
    "is_empty",
    "not_empty",
)

_META_FIELD_DEFS = [
    ("meta.date", "تاریخ شروع", "date"),
    ("meta.date_to", "تاریخ پایان", "date"),
    ("meta.line", "خط تولید", "text"),
    ("meta.contractor", "پیمانکار", "text"),
    ("meta.hour", "ساعت", "text"),
    ("meta.note", "توضیحات", "text"),
]
_META_FIELD_MAP = {k: (lbl, tp) for k, lbl, tp in _META_FIELD_DEFS}


def _norm_text(v):
    if v is None:
        return ""
    return str(v).translate(_DIGIT_TRANS).strip().lower()


def _to_num(v):
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).translate(_DIGIT_TRANS).strip().replace(",", "")
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        return None


def _all_tab_columns(tab):
    """ستون‌های قابل انتخاب/فیلتر تب: متادیتا + تمام ورودی‌ها + تمام خروجی‌ها."""
    cache = getattr(tab, "_run_cache", None)
    if cache is not None and "all_cols" in cache:
        return list(cache["all_cols"])

    cols = []
    line_mode = getattr(tab, "line_mode", "required" if getattr(tab, "require_line", True) else "optional")
    contractor_mode = getattr(tab, "contractor_mode", "required" if getattr(tab, "contractor_required", False) else "optional")
    hour_mode = getattr(tab, "hour_mode", "required" if getattr(tab, "record_type", "range") == "daily" else "disabled")

    cols.append({"key": "meta.date", "label": "تاریخ", "type": "date", "unit": "", "default": True})
    if getattr(tab, "record_type", "range") != "daily":
        cols.append({"key": "meta.date_to", "label": "تا تاریخ", "type": "date", "unit": "", "default": False})
    if hour_mode != "disabled":
        cols.append({"key": "meta.hour", "label": "ساعت", "type": "text", "unit": "", "default": True})
    if line_mode != "disabled":
        cols.append({"key": "meta.line", "label": "خط تولید", "type": "text", "unit": "", "default": True})
    if contractor_mode != "disabled":
        cols.append({"key": "meta.contractor", "label": "پیمانکار", "type": "text", "unit": "", "default": True})

    for inp in _tab_inputs_list(tab):
        cols.append({
            "key": f"in.{inp.key}",
            "label": inp.name,
            "type": "number" if inp.input_type == "number" else "text",
            "unit": inp.unit or "",
            "default": True,
        })
    for out in _tab_outputs_list(tab):
        cols.append({
            "key": f"out.{out.key}",
            "label": out.name,
            "type": "number",
            "unit": out.unit or "",
            "default": True,
        })
    cols.append({"key": "meta.note", "label": "توضیحات", "type": "text", "unit": "", "default": True})
    if cache is not None:
        cache["all_cols"] = list(cols)
    return cols


def _all_filterable_refs(tab):
    """نگاشت کلید فیلد -> برچسب برای اعتبارسنجی شرط‌های فیلتر."""
    cache = getattr(tab, "_run_cache", None)
    if cache is not None and "filterable_refs" in cache:
        return dict(cache["filterable_refs"])

    refs = {k: lbl for k, lbl, _ in _META_FIELD_DEFS}
    for inp in _tab_inputs_list(tab):
        refs[f"in.{inp.key}"] = inp.name
    for out in _tab_outputs_list(tab):
        refs[f"out.{out.key}"] = out.name
    refs.update(_field_refs(tab))
    if cache is not None:
        cache["filterable_refs"] = dict(refs)
    return refs


def _row_field_value(row, ref):
    if ref == "meta.date":
        return row.get("date_label") or row.get("date") or ""
    if ref == "meta.date_to":
        return row.get("date_to_label") or row.get("date_to") or ""
    if ref == "meta.line":
        return row.get("line") or "—"
    if ref == "meta.contractor":
        return row.get("contractor") or "—"
    if ref == "meta.hour":
        return row.get("hour") or ""
    if ref == "meta.note":
        return row.get("note") or ""
    parts = (ref or "").split(".")
    if len(parts) == 3:
        return row.get(f"cross.{parts[0]}.{parts[2]}")
    source, key = _split_ref(ref)
    if source == "out":
        v = row["out"].get(key)
        if v is None:
            v = (row.get("out_raw") or {}).get(key)
        return v
    v = row["in_num"].get(key)
    if v is None:
        v = row["cat"].get(key)
    return v


def _row_sort_value(row, ref):
    if ref == "meta.date":
        return row.get("date") or ""
    if ref == "meta.date_to":
        return row.get("date_to") or ""
    return _row_field_value(row, ref)


def _validate_filter_rules(tab, rules, label="فیلتر"):
    if rules is None:
        return []
    if not isinstance(rules, list) or len(rules) > 30:
        raise ValueError(f"{label} باید لیستی با حداکثر ۳۰ شرط باشد.")
    valid_refs = _all_filterable_refs(tab)
    out = []
    for idx, r in enumerate(rules):
        if not isinstance(r, dict):
            raise ValueError(f"شرط {idx + 1} در {label} باید یک شیء باشد.")
        field = r.get("field") or ""
        if field not in valid_refs:
            raise ValueError(f"فیلد شرط {idx + 1} («{field}») در تب تعریف نشده است.")
        op = r.get("op", "eq")
        if op not in FILTER_OPS:
            raise ValueError(f"عملگر «{op}» در شرط {idx + 1} معتبر نیست.")
        entry = {"field": field, "op": op}
        if op in ("in", "not_in"):
            vals = r.get("values")
            if not isinstance(vals, list):
                raise ValueError(f"در شرط {idx + 1} برای عملگر {op} باید لیست values ارسال شود.")
            entry["values"] = [str(v) for v in vals[:200]]
        elif op not in ("is_empty", "not_empty"):
            entry["value"] = "" if r.get("value") is None else str(r.get("value"))
            if op == "between":
                entry["value2"] = "" if r.get("value2") is None else str(r.get("value2"))
        out.append(entry)
    return out


def _is_blank_val(val):
    return val is None or (isinstance(val, str) and val.strip() == "") or val == "—"


def _cmp_values(raw_val, target_str):
    n_val = _to_num(raw_val)
    n_tgt = _to_num(target_str)
    if n_val is not None and n_tgt is not None:
        return (n_val > n_tgt) - (n_val < n_tgt)
    s_val = _norm_text(raw_val).replace("-", "/")
    s_tgt = _norm_text(target_str).replace("-", "/")
    return (s_val > s_tgt) - (s_val < s_tgt)


def _match_rule(row, rule):
    op = rule["op"]
    raw_val = _row_field_value(row, rule["field"])
    if op == "is_empty":
        return _is_blank_val(raw_val)
    if op == "not_empty":
        return not _is_blank_val(raw_val)
    if op in ("in", "not_in"):
        targets = {_norm_text(v) for v in rule.get("values", [])}
        norm_val = _norm_text("" if raw_val is None else raw_val)
        matched = norm_val in targets
        return matched if op == "in" else not matched
    if _is_blank_val(raw_val) and op in ("gt", "gte", "lt", "lte", "between"):
        return False

    tgt = rule.get("value", "")
    if op == "eq":
        n1, n2 = _to_num(raw_val), _to_num(tgt)
        if n1 is not None and n2 is not None:
            return n1 == n2
        return _norm_text(raw_val) == _norm_text(tgt)
    if op == "neq":
        n1, n2 = _to_num(raw_val), _to_num(tgt)
        if n1 is not None and n2 is not None:
            return n1 != n2
        return _norm_text(raw_val) != _norm_text(tgt)
    if op == "contains":
        return _norm_text(tgt) in _norm_text(raw_val)
    if op == "not_contains":
        return _norm_text(tgt) not in _norm_text(raw_val)
    if op == "starts_with":
        return _norm_text(raw_val).startswith(_norm_text(tgt))
    if op == "ends_with":
        return _norm_text(raw_val).endswith(_norm_text(tgt))
    if op == "gt":
        return _cmp_values(raw_val, tgt) > 0
    if op == "gte":
        return _cmp_values(raw_val, tgt) >= 0
    if op == "lt":
        return _cmp_values(raw_val, tgt) < 0
    if op == "lte":
        return _cmp_values(raw_val, tgt) <= 0
    if op == "between":
        tgt2 = rule.get("value2", "")
        ok_low = True if tgt == "" else _cmp_values(raw_val, tgt) >= 0
        ok_high = True if tgt2 == "" else _cmp_values(raw_val, tgt2) <= 0
        return ok_low and ok_high
    return True


def _filter_rows(rows, rules, match="all", search=""):
    q = _norm_text(search)
    result = []
    for row in rows:
        if rules:
            checks = (_match_rule(row, r) for r in rules)
            ok = all(checks) if match == "all" else any(checks)
            if not ok:
                continue
        if q:
            haystack = " ".join(
                filter(
                    None,
                    [
                        _norm_text(row.get("date_label")),
                        _norm_text(row.get("date_to_label")),
                        _norm_text(row.get("line")),
                        _norm_text(row.get("contractor")),
                        _norm_text(row.get("hour")),
                        _norm_text(row.get("note")),
                        *(_norm_text(v) for v in (row.get("in_num") or {}).values()),
                        *(_norm_text(v) for v in (row.get("cat") or {}).values()),
                        *(_norm_text(v) for v in (row.get("out") or {}).values()),
                    ],
                )
            )
            if q not in haystack:
                continue
        result.append(row)
    return result


# ── ویجت: لیست فیلترشده رکوردها (فیلتر و جستجوی اکسلی) ──

def _validate_filtered_list(tab, config, metric_keys=None):
    all_cols = _all_tab_columns(tab)
    col_map = {c["key"]: c for c in all_cols}
    columns = config.get("columns")
    if not columns:
        columns = [c["key"] for c in all_cols if c["default"]]
    if not isinstance(columns, list) or not columns or len(columns) > 60:
        raise ValueError("columns باید لیستی از ۱ تا ۶۰ ستون معتبر باشد.")
    for c in columns:
        if c not in col_map:
            raise ValueError(f"ستون «{c}» در این تب تعریف نشده است.")

    rules = _validate_filter_rules(tab, config.get("rules", []), label="قوانین فیلتر")
    match = config.get("match", "all")
    if match not in ("all", "any"):
        raise ValueError("match باید all یا any باشد.")
    search = str(config.get("search") or "")[:200]

    sort_by = config.get("sort_by", "meta.date")
    if sort_by and sort_by not in col_map:
        sort_by = "meta.date"
    sort_dir = config.get("sort_dir", "desc")
    if sort_dir not in ("asc", "desc"):
        raise ValueError("sort_dir باید asc یا desc باشد.")

    limit = config.get("limit", 500)
    if not isinstance(limit, int) or not 1 <= limit <= 2000:
        raise ValueError("limit باید عدد صحیح ۱ تا ۲۰۰۰ باشد.")

    return {
        "columns": columns,
        "rules": rules,
        "match": match,
        "search": search,
        "sort_by": sort_by or "meta.date",
        "sort_dir": sort_dir,
        "limit": limit,
        "show_summary": bool(config.get("show_summary", True)),
    }


def _run_filtered_list(rows, ctx, config):
    tab = ctx["tab"]
    all_cols = {c["key"]: c for c in _all_tab_columns(tab)}
    col_defs = [
        {"key": k, "label": all_cols[k]["label"], "type": all_cols[k]["type"], "unit": all_cols[k]["unit"]}
        for k in config["columns"]
        if k in all_cols
    ]
    matched = _filter_rows(rows, config["rules"], config["match"], config["search"])

    sort_by = config["sort_by"]
    reverse = config["sort_dir"] == "desc"

    def _sort_key(row):
        v = _row_sort_value(row, sort_by)
        n = _to_num(v)
        if n is not None:
            return (0, n, "")
        return (1, 0.0, _norm_text(v))

    matched_sorted = sorted(matched, key=_sort_key, reverse=reverse)

    summary = {}
    if config["show_summary"]:
        for col in col_defs:
            if col["type"] == "number":
                vals = [_row_field_value(r, col["key"]) for r in matched_sorted]
                summary[col["key"]] = {
                    "sum": _r4(_aggregate(vals, "sum")),
                    "avg": _r4(_aggregate(vals, "avg")),
                    "min": _r4(_aggregate(vals, "min")),
                    "max": _r4(_aggregate(vals, "max")),
                    "count": _aggregate(vals, "count"),
                }

    sliced = matched_sorted[: config["limit"]]
    out_rows = []
    for r in sliced:
        cells = {}
        for col in col_defs:
            val = _row_field_value(r, col["key"])
            if isinstance(val, float):
                val = _r4(val)
            cells[col["key"]] = val
        out_rows.append({"id": r["id"], "cells": cells})

    return {
        "columns": col_defs,
        "rows": out_rows,
        "total_records": len(rows),
        "total_matched": len(matched_sorted),
        "truncated": len(matched_sorted) > len(sliced),
        "summary": summary,
        "show_summary": config["show_summary"],
        "rules": config["rules"],
        "match": config["match"],
        "search": config["search"],
        "sort_by": sort_by,
        "sort_dir": config["sort_dir"],
    }


# ── ویجت: فلوشیت گرافیکی خط فرآوری و توقفات تجهیزات ──

_FLOWSHEET_POSITIONS = ("bottom", "top", "left", "right")
_FLOWSHEET_FORMATS = ("number", "hours", "percent")
_FLOWSHEET_HIGHLIGHTS = ("neutral", "danger", "warning", "success", "info")
_FLOWSHEET_EDGE_STYLES = ("solid", "dashed", "dotted")
_FLOWSHEET_ROUTINGS = ("orthogonal", "curved", "straight")
_FLOWSHEET_DL_METRICS = ("downtime_sum", "runtime_sum", "log_count", "efficiency_avg", "useful_pct")


def _validate_flowsheet(tab, config, metric_keys=None):
    import re as _re

    canvas_raw = config.get("canvas") or {}
    if not isinstance(canvas_raw, dict):
        raise ValueError("canvas در فلوشیت باید شیء باشد.")
    width = int(canvas_raw.get("width", 1200))
    height = int(canvas_raw.get("height", 680))
    width = max(600, min(3200, width))
    height = max(400, min(2400, height))
    direction = canvas_raw.get("direction", "rtl")
    if direction not in ("rtl", "ltr"):
        direction = "rtl"
    line_id = canvas_raw.get("line_id")
    canvas = {
        "width": width,
        "height": height,
        "direction": direction,
        "show_grid": bool(canvas_raw.get("show_grid", True)),
        "line_id": int(line_id) if line_id not in (None, "") else None,
    }

    zones_raw = config.get("zones") or []
    if not isinstance(zones_raw, list) or len(zones_raw) > 20:
        raise ValueError("zones باید لیستی با حداکثر ۲۰ ناحیه باشد.")
    zones = []
    for zi, z in enumerate(zones_raw):
        if not isinstance(z, dict):
            continue
        zones.append({
            "id": str(z.get("id") or f"zone_{zi + 1}"),
            "label": str(z.get("label") or "ناحیه"),
            "x": float(z.get("x", 40)),
            "y": float(z.get("y", 40)),
            "width": max(120.0, float(z.get("width", 320))),
            "height": max(100.0, float(z.get("height", 220))),
            "color": str(z.get("color") or "#64748b"),
        })

    nodes_raw = config.get("nodes") or []
    if not isinstance(nodes_raw, list) or not nodes_raw or len(nodes_raw) > 60:
        raise ValueError("فلوشیت باید بین ۱ تا ۶۰ تجهیز (nodes) داشته باشد.")

    numeric = _field_refs(tab)
    agg_vars = {f"{ref}__{a}" for ref in numeric for a in AGG_STATS}
    global_vars = set(agg_vars) | {"record_count"} | set(metric_keys or [])

    nodes = []
    node_ids = set()
    for ni, n in enumerate(nodes_raw):
        if not isinstance(n, dict):
            raise ValueError(f"تجهیز {ni + 1} باید شیء باشد.")
        nid = str(n.get("id") or f"node_{ni + 1}")
        if nid in node_ids:
            raise ValueError(f"شناسه تجهیز تکراری «{nid}» در فلوشیت.")
        node_ids.add(nid)

        node_filters_raw = n.get("filters")
        if node_filters_raw is None and isinstance(n.get("filter"), dict):
            node_filters_raw = [n["filter"]]
        node_filters = _validate_filter_rules(tab, node_filters_raw or [], label=f"فیلتر تجهیز «{n.get('label') or nid}»")

        callout_raw = n.get("callout") or {}
        if not isinstance(callout_raw, dict):
            callout_raw = {}
        c_pos = callout_raw.get("position", "bottom")
        if c_pos not in _FLOWSHEET_POSITIONS:
            c_pos = "bottom"

        rows_raw = callout_raw.get("rows") or []
        if not isinstance(rows_raw, list) or len(rows_raw) > 12:
            raise ValueError(f"باکس اطلاعاتی تجهیز «{n.get('label') or nid}» حداکثر ۱۲ ردیف مجاز دارد.")

        row_keys_seen = set()
        validated_rows = []
        for ri, cr in enumerate(rows_raw):
            if not isinstance(cr, dict):
                raise ValueError(f"ردیف {ri + 1} باکس تجهیز «{nid}» نامعتبر است.")
            rkey = str(cr.get("key") or f"r_{ri + 1}").strip()
            if not _re.match(r"^[A-Za-z_][A-Za-z0-9_]*$", rkey):
                rkey = f"r_{ri + 1}"
            mode = cr.get("mode", "agg")
            if mode not in ("agg", "count", "formula", "device_log", "text"):
                raise ValueError(f"نوع محاسبه «{mode}» در تجهیز «{nid}» نامعتبر است.")

            r_entry = {
                "key": rkey,
                "label": str(cr.get("label") or rkey),
                "mode": mode,
                "unit": str(cr.get("unit") or ""),
                "format": cr.get("format") if cr.get("format") in _FLOWSHEET_FORMATS else "number",
                "highlight": cr.get("highlight") if cr.get("highlight") in _FLOWSHEET_HIGHLIGHTS else "neutral",
                "warn_above": _to_num(cr.get("warn_above")),
                "danger_above": _to_num(cr.get("danger_above")),
            }

            if mode == "agg":
                fref = cr.get("field") or ""
                _check_ref(fref, numeric, label=f"فیلد ردیف {ri + 1} در تجهیز «{n.get('label') or nid}»")
                stat = cr.get("stat", "sum")
                if stat not in AGG_STATS:
                    raise ValueError(f"تجمیع «{stat}» نامعتبر است.")
                r_filters_raw = cr.get("filters")
                if r_filters_raw is None and isinstance(cr.get("filter"), dict):
                    r_filters_raw = [cr["filter"]]
                r_entry["field"] = fref
                r_entry["stat"] = stat
                r_entry["filters"] = _validate_filter_rules(tab, r_filters_raw or [], label=f"شرط ردیف {ri + 1}")
            elif mode == "count":
                r_filters_raw = cr.get("filters")
                if r_filters_raw is None and isinstance(cr.get("filter"), dict):
                    r_filters_raw = [cr["filter"]]
                r_entry["filters"] = _validate_filter_rules(tab, r_filters_raw or [], label=f"شرط شمارش ردیف {ri + 1}")
            elif mode == "formula":
                expr = (cr.get("formula") or "").strip()
                if not expr:
                    raise ValueError(f"فرمول ردیف «{r_entry['label']}» خالی است.")
                try:
                    validate_expr(expr)
                    f_analysis = analyze_variables(expr)
                    if f_analysis["lookups"] or f_analysis.get("aggs"):
                        raise ValueError("توابع lookup/agg در فرمول گره فلوشیت مجاز نیست.")
                except FormulaError as e:
                    raise ValueError(f"فرمول ردیف «{r_entry['label']}» نامعتبر است: {e}")
                allowed_local = global_vars | row_keys_seen | {"node_record_count"}
                for v in variables(expr):
                    if v not in allowed_local:
                        raise ValueError(
                            f"متغیر «{v}» در فرمول «{r_entry['label']}» ناشناخته است (باید کلید ردیف‌های قبلی همین تجهیز یا متغیر گزارش باشد)."
                        )
                r_entry["formula"] = expr
            elif mode == "device_log":
                dlm = cr.get("dl_metric", "downtime_sum")
                if dlm not in _FLOWSHEET_DL_METRICS:
                    raise ValueError(f"متریک لاگ دستگاه «{dlm}» نامعتبر است.")
                r_entry["dl_metric"] = dlm
            else:
                r_entry["text"] = str(cr.get("text") or "—")

            row_keys_seen.add(rkey)
            validated_rows.append(r_entry)

        dev_id = n.get("device_id")
        nodes.append({
            "id": nid,
            "label": str(n.get("label") or f"دستگاه {ni + 1}"),
            "code": str(n.get("code") or ""),
            "icon": str(n.get("icon") or "generic_machine"),
            "stage": str(n.get("stage") or "general"),
            "color": str(n.get("color") or "#0f2040"),
            "x": float(n.get("x", 100 + (ni % 4) * 240)),
            "y": float(n.get("y", 100 + (ni // 4) * 220)),
            "device_id": int(dev_id) if dev_id not in (None, "") else None,
            "filters": node_filters,
            "callout": {
                "enabled": bool(callout_raw.get("enabled", True)),
                "position": c_pos,
                "title": str(callout_raw.get("title") or ""),
                "rows": validated_rows,
            },
        })

    edges_raw = config.get("edges") or []
    if not isinstance(edges_raw, list) or len(edges_raw) > 120:
        raise ValueError("edges باید لیستی با حداکثر ۱۲۰ اتصال باشد.")
    edges = []
    for ei, e in enumerate(edges_raw):
        if not isinstance(e, dict):
            continue
        frm = str(e.get("from") or "")
        to = str(e.get("to") or "")
        if frm not in node_ids or to not in node_ids:
            raise ValueError(f"اتصال {ei + 1} به تجهیز نامعتبر اشاره دارد ({frm} -> {to}).")
        edges.append({
            "id": str(e.get("id") or f"edge_{ei + 1}"),
            "from": frm,
            "to": to,
            "from_port": str(e.get("from_port") or "left"),
            "to_port": str(e.get("to_port") or "right"),
            "style": e.get("style") if e.get("style") in _FLOWSHEET_EDGE_STYLES else "solid",
            "routing": e.get("routing") if e.get("routing") in _FLOWSHEET_ROUTINGS else "orthogonal",
            "color": str(e.get("color") or "#475569"),
            "label": str(e.get("label") or ""),
            "animated": bool(e.get("animated", False)),
        })

    return {"canvas": canvas, "zones": zones, "nodes": nodes, "edges": edges}


def _fetch_device_log_stats(tab, device_ids, filters):
    if not device_ids:
        return {}
    from django.db.models import Count, Sum
    from .models import DeviceLog

    qs = DeviceLog.objects.filter(line__factory_id=tab.factory_id, device_id__in=device_ids)
    if filters.get("date_from"):
        qs = qs.filter(date__gte=filters["date_from"])
    if filters.get("date_to"):
        qs = qs.filter(date__lte=filters["date_to"])
    if filters.get("line"):
        qs = qs.filter(line_id=filters["line"])
    agg = qs.values("device_id").annotate(
        downtime_sum=Sum("downtime_hours"),
        runtime_sum=Sum("runtime_hours"),
        feed_sum=Sum("feed_tonnage"),
        product_sum=Sum("product_tonnage"),
        log_count=Count("id"),
    )
    out = {}
    for item in agg:
        dt = float(item["downtime_sum"] or 0.0)
        rt = float(item["runtime_sum"] or 0.0)
        fd = float(item["feed_sum"] or 0.0)
        pr = float(item["product_sum"] or 0.0)
        tot = dt + rt
        out[item["device_id"]] = {
            "downtime_sum": _r4(dt),
            "runtime_sum": _r4(rt),
            "log_count": int(item["log_count"] or 0),
            "efficiency_avg": _r4((pr / fd) * 100.0) if fd > 0 else None,
            "useful_pct": _r4((rt / tot) * 100.0) if tot > 0 else None,
        }
    return out


def _run_flowsheet(rows, ctx, config):
    tab = ctx["tab"]
    dev_ids = {n["device_id"] for n in config["nodes"] if n.get("device_id") is not None}
    dl_stats = _fetch_device_log_stats(tab, dev_ids, ctx.get("filters") or {})

    evaluated_nodes = []
    for n in config["nodes"]:
        node_rows = _filter_rows(rows, n.get("filters") or [], match="all")
        local_env = dict(ctx.get("env") or {})
        local_env["node_record_count"] = len(node_rows)

        items = []
        for cr in n["callout"]["rows"]:
            mode = cr["mode"]
            val = None
            err = None
            if mode == "agg":
                sub_rows = _filter_rows(node_rows, cr.get("filters") or [], match="all")
                vals = _ref_values(sub_rows, cr["field"])
                val = _r4(_aggregate(vals, cr["stat"]))
            elif mode == "count":
                sub_rows = _filter_rows(node_rows, cr.get("filters") or [], match="all")
                val = len(sub_rows)
            elif mode == "device_log":
                st = dl_stats.get(n.get("device_id"), {})
                val = st.get(cr["dl_metric"], 0 if cr["dl_metric"] in ("downtime_sum", "runtime_sum", "log_count") else None)
            elif mode == "formula":
                try:
                    val = _r4(float(evaluate(cr["formula"], local_env)))
                except FormulaError as e:
                    val = None
                    err = str(e)
            else:
                val = cr.get("text", "—")

            if isinstance(val, (int, float)) and not isinstance(val, bool):
                local_env[cr["key"]] = float(val)

            status = "normal"
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                if cr.get("danger_above") is not None and val >= cr["danger_above"]:
                    status = "danger"
                elif cr.get("warn_above") is not None and val >= cr["warn_above"]:
                    status = "warning"

            items.append({
                "key": cr["key"],
                "label": cr["label"],
                "value": val,
                "unit": cr["unit"],
                "format": cr["format"],
                "highlight": cr["highlight"],
                "status": status,
                "error": err,
            })

        evaluated_nodes.append({
            "id": n["id"],
            "label": n["label"],
            "code": n["code"],
            "icon": n["icon"],
            "stage": n["stage"],
            "color": n["color"],
            "x": n["x"],
            "y": n["y"],
            "device_id": n["device_id"],
            "matched_records": len(node_rows),
            "callout": {
                "enabled": n["callout"]["enabled"],
                "position": n["callout"]["position"],
                "title": n["callout"]["title"],
                "items": items,
            },
        })

    return {
        "canvas": config["canvas"],
        "zones": config["zones"],
        "nodes": evaluated_nodes,
        "edges": config["edges"],
    }


WIDGET_TYPES = {
    "kpi": {"label": "شاخص‌ها (KPI)", "validate": _validate_kpi, "run": _run_kpi},
    "stat_table": {"label": "جدول آماری فیلدها", "validate": _validate_stat_table, "run": _run_stat_table},
    "group_table": {"label": "جدول گروه‌بندی", "validate": _validate_group_table, "run": _run_group_table},
    "chart": {"label": "نمودار", "validate": _validate_chart, "run": _run_chart},
    "filtered_list": {"label": "لیست فیلترشده رکوردها (اکسلی)", "validate": _validate_filtered_list, "run": _run_filtered_list},
    "flowsheet": {"label": "فلوشیت گرافیکی خط و تجهیزات", "validate": _validate_flowsheet, "run": _run_flowsheet},
}


def _validate_layout(raw):
    """اعتبارسنجی تنظیمات دسته‌بندی، زیرمجموعه و عرض نمایشی یک ویجت."""
    if not raw or not isinstance(raw, dict):
        return None
    section = str(raw.get("section") or "").strip()[:80]
    parent_id_raw = raw.get("parent_id")
    parent_id = None
    if parent_id_raw not in (None, "", 0, "0"):
        try:
            pid = int(parent_id_raw)
            if pid > 0:
                parent_id = pid
        except (TypeError, ValueError):
            raise ValueError("شناسه ویجت والد (parent_id) نامعتبر است.")
    col_span = raw.get("col_span", "full")
    if col_span not in ("full", "half", "third"):
        col_span = "full"
    collapsible = bool(raw.get("collapsible", False))
    collapsed = bool(raw.get("collapsed", False)) if collapsible else False
    out = {}
    if section:
        out["section"] = section
    if parent_id is not None:
        out["parent_id"] = parent_id
    if col_span != "full":
        out["col_span"] = col_span
    if collapsible:
        out["collapsible"] = True
    if collapsed:
        out["collapsed"] = True
    return out or None


def validate_widget_config(tab, widget_type, config, metric_keys=None):
    """اعتبارسنجی config یک ویجت؛ config نرمال‌شده برمی‌گرداند."""
    entry = WIDGET_TYPES.get(widget_type)
    if entry is None:
        raise ValueError(
            f"نوع ویجت «{widget_type}» ناشناخته است؛ انواع مجاز: {sorted(WIDGET_TYPES)}"
        )
    if not isinstance(config, dict):
        raise ValueError("config ویجت باید یک شیء باشد.")
    cleaned = entry["validate"](tab, config, metric_keys)
    layout = _validate_layout(config.get("layout"))
    if layout:
        cleaned["layout"] = layout
    return cleaned


def _first(value):
    """اولین مقدار از QueryDict/list/tuple، وگرنه خود مقدار."""
    if isinstance(value, (list, tuple)):
        return value[0] if value else None
    return value


def _apply_params(qs, params, allowed):
    line = _first(params.get("line"))
    lines = _first(params.get("lines"))
    ids = set()
    for raw in (str(lines).split(",") if isinstance(lines, str) and lines else []) + (
        [line] if line not in (None, "") else []
    ):
        try:
            ids.add(int(str(raw).strip()))
        except (TypeError, ValueError):
            raise ValueError(f"شناسه خط «{raw}» نامعتبر است.")
    if ids and "line" in allowed:
        qs = qs.filter(line_id__in=ids)
    contractor = _first(params.get("contractor"))
    if contractor not in (None, "") and "contractor" in allowed:
        try:
            qs = qs.filter(contractor_id=int(str(contractor).strip()))
        except (TypeError, ValueError):
            raise ValueError(f"شناسه پیمانکار «{contractor}» نامعتبر است.")
    date_from = _first(params.get("date_from"))
    date_to = _first(params.get("date_to"))
    parsed_from = parsed_to = None
    if date_from and "date_from" in allowed:
        try:
            parsed_from = datetime.strptime(str(date_from), "%Y-%m-%d").date()
        except ValueError:
            raise ValueError("فرمت date_from باید YYYY-MM-DD باشد.")
        qs = qs.filter(date_to__gte=parsed_from)
    if date_to and "date_to" in allowed:
        try:
            parsed_to = datetime.strptime(str(date_to), "%Y-%m-%d").date()
        except ValueError:
            raise ValueError("فرمت date_to باید YYYY-MM-DD باشد.")
        qs = qs.filter(date_from__lte=parsed_to)
    if parsed_from and parsed_to and parsed_to < parsed_from:
        raise ValueError("date_to نمی‌تواند قبل از date_from باشد.")
    return qs


def _compute_metrics(metrics, env):
    by_key = {m["key"]: m for m in metrics}

    def _deps(m):
        try:
            used = set(variables(m["formula"]))
        except FormulaError:
            used = set()
        return {v for v in used if v in by_key and v != m["key"]}

    order = _topo_sort(list(by_key), {k: _deps(by_key[k]) for k in by_key})
    results = {}
    errors = {}
    for key in order:
        m = by_key[key]
        try:
            value = round(float(evaluate(m["formula"], env)), ROUND_DIGITS)
            results[key] = value
            env[key] = value
        except FormulaError as e:
            results[key] = None
            errors[key] = str(e)
    return [
        {
            "key": m["key"],
            "label": m["label"],
            "unit": m.get("unit") or "",
            "value": results[m["key"]],
            "error": errors.get(m["key"]),
        }
        for m in metrics
    ]


def _build_row_env(rows, tab, numeric=None):
    """ساخت محیط عددی تجمیعی از سطرهای نرمال‌شده برای محاسبه متریک‌ها و KPI."""
    numeric = numeric if numeric is not None else _field_refs(tab)
    env = {"record_count": len(rows)}
    for ref in numeric:
        vals = _ref_values(rows, ref)
        for stat in AGG_STATS:
            v = _aggregate(vals, stat)
            if v is not None:
                env[f"{ref}__{stat}"] = v
    return env


def _execute_report_on_rows(tab, report, rows, applied, tab_meta):
    """اجرای مشترک متریک‌ها و ویجت‌ها روی سطرهای نرمال‌شده (مشترک بین تب و توقفات)."""
    prev_cache = getattr(tab, "_run_cache", None)
    tab._run_cache = {}
    try:
        return _execute_report_on_rows_inner(tab, report, rows, applied, tab_meta)
    finally:
        if prev_cache is None:
            try:
                delattr(tab, "_run_cache")
            except AttributeError:
                pass
        else:
            tab._run_cache = prev_cache


def _execute_report_on_rows_inner(tab, report, rows, applied, tab_meta):
    numeric = _field_refs(tab)
    labels = dict(numeric)
    for m in report.metrics or []:
        labels[m["key"]] = m.get("label") or m["key"]

    env = _build_row_env(rows, tab, numeric=numeric)
    computed_metrics = _compute_metrics(report.metrics or [], dict(env))
    metrics_map = {m["key"]: m for m in computed_metrics}

    full_env = dict(env)
    for m in computed_metrics:
        if m.get("value") is not None:
            full_env[m["key"]] = m["value"]

    ctx = {
        "record_count": len(rows),
        "labels": labels,
        "metrics": metrics_map,
        "metric_defs": report.metrics or [],
        "tab": tab,
        "env": full_env,
        "filters": applied,
    }

    widgets = []
    metric_keys = [m.get("key") for m in (report.metrics or []) if isinstance(m, dict)]
    for w in report.widgets.filter(is_active=True).order_by("order", "id"):
        entry = WIDGET_TYPES.get(w.widget_type)
        if entry is None:
            widgets.append(
                {"id": w.id, "type": w.widget_type, "title": w.title,
                 "error": f"نوع ویجت «{w.widget_type}» پشتیبانی نمی‌شود."}
            )
            continue
        try:
            cfg = validate_widget_config(
                tab, w.widget_type, w.config or {}, metric_keys=metric_keys
            )
            data = entry["run"](rows, ctx, cfg)
            item_out = {
                "id": w.id,
                "type": w.widget_type,
                "title": w.title,
                "order": w.order,
                "data": data,
            }
            if isinstance(cfg, dict) and cfg.get("layout"):
                item_out["layout"] = cfg["layout"]
            widgets.append(item_out)
        except (ValueError, FormulaError) as e:
            err_out = {
                "id": w.id,
                "type": w.widget_type,
                "title": w.title,
                "order": w.order,
                "error": str(e),
            }
            if isinstance(w.config, dict) and w.config.get("layout"):
                err_out["layout"] = w.config.get("layout")
            widgets.append(err_out)

    return {
        "report": {
            "id": report.id,
            "name": report.name,
            "tab": tab_meta,
        },
        "filters_applied": applied,
        "record_count": len(rows),
        "metrics": computed_metrics,
        "widgets": widgets,
    }


def run_report(tab, report, base_qs, params):
    """اجرای گزارش تب کارخانه: فیلتر → تجمیع → متریک‌ها → ویجت‌ها."""
    allowed = set(report.filters) if report.filters else set(ALLOWED_REPORT_FILTERS)
    params = dict(params.lists()) if hasattr(params, "lists") else dict(params or {})
    qs = _apply_params(base_qs.filter(tab=tab), params, allowed)
    total = qs.count()
    if total > REPORT_MAX_RECORDS:
        raise ValueError(
            f"تعداد رکوردها ({total}) بیش از سقف گزارش ({REPORT_MAX_RECORDS}) است؛ بازه را محدود کنید."
        )
    records = list(qs.select_related("line", "contractor").order_by("-date_from", "-created_at"))
    rows = _record_rows(tab, records)
    applied = {}
    for k in sorted(allowed):
        v = _first(params.get(k))
        if v not in (None, ""):
            applied[k] = str(v)
    return _execute_report_on_rows(
        tab,
        report,
        rows,
        applied,
        {"id": tab.id, "key": tab.key, "name": tab.name},
    )


# ── آداپتور گزارش‌ساز و ویجت‌ها برای بخش «توقفات خط تولید» (DeviceLog) ──

class _FieldDefProxy:
    def __init__(self, key, name, input_type="number", unit="", options=None, formula=""):
        self.key = key
        self.name = name
        self.input_type = input_type
        self.unit = unit
        self.options = options or []
        self.formula = formula


class _QueryListProxy:
    def __init__(self, items):
        self._items = list(items)

    def all(self):
        return list(self._items)

    def filter(self, **kwargs):
        res = list(self._items)
        if "input_type" in kwargs:
            t = kwargs["input_type"]
            res = [x for x in res if x.input_type == t]
        if "input_type__in" in kwargs:
            ts = set(kwargs["input_type__in"])
            res = [x for x in res if x.input_type in ts]
        return res


class DowntimeTabProxy:
    """پروکسی سازگار با FactoryTab برای اجرای تمام ۶ ویجت روی رکوردهای DeviceLog."""

    def __init__(self, factory):
        from .models import Device, FailureReason, Shift

        self.pk = None
        self.id = None
        self.factory = factory
        self.factory_id = factory.id if factory else None
        self.key = "downtime"
        self.name = "توقفات خط تولید"
        self.record_type = "daily"
        self.line_mode = "required"
        self.contractor_mode = "disabled"
        self.hour_mode = "disabled"
        self.require_line = True
        self.contractor_required = False

        dev_names = []
        shift_names = []
        cause_names = list(FailureReason.objects.order_by("title").values_list("title", flat=True))
        if factory:
            dev_names = list(
                Device.objects.filter(line__factory_id=factory.id)
                .order_by("name")
                .values_list("name", flat=True)
                .distinct()
            )
            shift_names = list(
                Shift.objects.filter(line__factory_id=factory.id)
                .order_by("name")
                .values_list("name", flat=True)
                .distinct()
            )

        self.inputs = _QueryListProxy([
            _FieldDefProxy("downtime_hours", "ساعت توقف", "number", "ساعت"),
            _FieldDefProxy("runtime_hours", "ساعت کارکرد", "number", "ساعت"),
            _FieldDefProxy("feed_tonnage", "تناژ خوراک", "number", "تن"),
            _FieldDefProxy("product_tonnage", "تناژ محصول", "number", "تن"),
            _FieldDefProxy("tailing_tonnage", "تناژ باطله", "number", "تن"),
            _FieldDefProxy("efficiency", "راندمان تناژی", "number", "%"),
            _FieldDefProxy("device", "دستگاه", "select", "", dev_names),
            _FieldDefProxy("device_code", "کد دستگاه", "text", ""),
            _FieldDefProxy("failure_cause", "علت خرابی", "select", "", cause_names),
            _FieldDefProxy("shift", "شیفت", "select", "", shift_names),
            _FieldDefProxy("failure_description", "توضیحات خرابی", "text", ""),
            _FieldDefProxy("repair_description", "اقدامات و تعمیرات", "text", ""),
        ])
        self.outputs = _QueryListProxy([
            _FieldDefProxy("availability_pct", "درصد کارکرد مفید", "number", "%", formula="runtime_hours / (runtime_hours + downtime_hours) * 100"),
        ])


def build_downtime_tab_proxy(factory):
    return DowntimeTabProxy(factory)


def _apply_downtime_params(qs, params, allowed):
    line = _first(params.get("line"))
    lines = _first(params.get("lines"))
    ids = set()
    for raw in (str(lines).split(",") if isinstance(lines, str) and lines else []) + (
        [line] if line not in (None, "") else []
    ):
        try:
            ids.add(int(str(raw).strip()))
        except (TypeError, ValueError):
            raise ValueError(f"شناسه خط «{raw}» نامعتبر است.")
    if ids and "line" in allowed:
        qs = qs.filter(line_id__in=ids)

    for param_key, field_name, label in (
        ("shift", "shift_id", "شیفت"),
        ("device", "device_id", "دستگاه"),
        ("failure_cause", "failure_cause_id", "علت خرابی"),
    ):
        val = _first(params.get(param_key))
        if val not in (None, "") and param_key in allowed:
            try:
                qs = qs.filter(**{field_name: int(str(val).strip())})
            except (TypeError, ValueError):
                raise ValueError(f"شناسه {label} «{val}» نامعتبر است.")

    date_from = _first(params.get("date_from"))
    date_to = _first(params.get("date_to"))
    parsed_from = parsed_to = None
    if date_from and "date_from" in allowed:
        try:
            parsed_from = datetime.strptime(str(date_from), "%Y-%m-%d").date()
        except ValueError:
            raise ValueError("فرمت date_from باید YYYY-MM-DD باشد.")
        qs = qs.filter(date__gte=parsed_from)
    if date_to and "date_to" in allowed:
        try:
            parsed_to = datetime.strptime(str(date_to), "%Y-%m-%d").date()
        except ValueError:
            raise ValueError("فرمت date_to باید YYYY-MM-DD باشد.")
        qs = qs.filter(date__lte=parsed_to)
    if parsed_from and parsed_to and parsed_to < parsed_from:
        raise ValueError("date_to نمی‌تواند قبل از date_from باشد.")
    return qs


def _downtime_rows(logs):
    rows = []
    jcache = {}
    for l in logs:
        d = l.date
        d_lbl = jcache.get(d)
        if d_lbl is None:
            d_lbl = to_jalali(d)
            jcache[d] = d_lbl
        dt = float(l.downtime_hours or 0.0)
        rt = float(l.runtime_hours or 0.0)
        tot = dt + rt
        avail = round((rt / tot) * 100.0, ROUND_DIGITS) if tot > 0 else None
        in_num = {
            "downtime_hours": dt,
            "runtime_hours": rt,
            "feed_tonnage": float(l.feed_tonnage or 0.0),
            "product_tonnage": float(l.product_tonnage or 0.0),
            "tailing_tonnage": float(l.tailing_tonnage or 0.0),
        }
        if l.efficiency is not None:
            in_num["efficiency"] = float(l.efficiency)
        out = {}
        if avail is not None:
            out["availability_pct"] = avail
        rows.append(
            {
                "id": l.id,
                "date": d.isoformat(),
                "date_label": d_lbl,
                "date_to": d.isoformat(),
                "date_to_label": d_lbl,
                "week": _week_key(d),
                "month": d.strftime("%Y-%m"),
                "hour": l.shift.start_time.strftime("%H:00") if l.shift and l.shift.start_time else None,
                "line": l.line.name if l.line else "—",
                "line_id": l.line_id,
                "contractor": l.shift.name if l.shift else "—",
                "contractor_id": l.shift_id,
                "note": l.failure_description or "",
                "out": out,
                "out_raw": dict(out),
                "in_num": in_num,
                "cat": {
                    "device": l.device.name if l.device else "توقف کل خط",
                    "device_code": l.device.code if l.device and l.device.code else "",
                    "failure_cause": l.failure_cause.title if l.failure_cause else "نامشخص",
                    "shift": l.shift.name if l.shift else "—",
                    "failure_description": l.failure_description or "",
                    "repair_description": l.repair_description or "",
                },
            }
        )
    return rows


def run_downtime_report(factory, report, base_qs, params):
    """اجرای گزارش ویجت‌دار روی رکوردهای توقف خط تولید (DeviceLog)."""
    from .tab_search import apply_downtime_search

    allowed = set(report.filters) if report.filters else set(ALLOWED_DOWNTIME_FILTERS)
    params = dict(params.lists()) if hasattr(params, "lists") else dict(params or {})
    qs = _apply_downtime_params(base_qs.filter(line__factory_id=factory.id), params, allowed)
    search_q = _first(params.get("search"))
    if search_q:
        qs = apply_downtime_search(qs, search_q, search_field=_first(params.get("search_field")))

    total = qs.count()
    if total > REPORT_MAX_RECORDS:
        raise ValueError(
            f"تعداد رکوردها ({total}) بیش از سقف گزارش ({REPORT_MAX_RECORDS}) است؛ بازه را محدود کنید."
        )
    logs = list(qs.select_related("line", "shift", "device", "failure_cause").order_by("-date", "-id"))
    rows = _downtime_rows(logs)
    applied = {}
    for k in sorted(allowed):
        v = _first(params.get(k))
        if v not in (None, ""):
            applied[k] = str(v)

    tab_proxy = build_downtime_tab_proxy(factory)
    return _execute_report_on_rows(
        tab_proxy,
        report,
        rows,
        applied,
        {"id": 0, "key": "downtime", "name": "توقفات خط تولید"},
    )


def preview_widget(tab, report, rows, widget_type, config):
    """اعتبارسنجی و اجرای پیش‌نمایش یک ویجت (بدون ذخیره) روی داده‌های فعلی گزارش."""
    entry = WIDGET_TYPES.get(widget_type)
    if entry is None:
        raise ValueError(f"نوع ویجت «{widget_type}» ناشناخته است.")
    metric_keys = [m.get("key") for m in (report.metrics or []) if isinstance(m, dict)]
    cfg = validate_widget_config(tab, widget_type, config or {}, metric_keys=metric_keys)
    numeric = _field_refs(tab)
    labels = dict(numeric)
    for m in report.metrics or []:
        labels[m["key"]] = m.get("label") or m["key"]
    env = _build_row_env(rows, tab, numeric=numeric)
    computed_metrics = _compute_metrics(report.metrics or [], dict(env))
    full_env = dict(env)
    for m in computed_metrics:
        if m.get("value") is not None:
            full_env[m["key"]] = m["value"]
    ctx = {
        "record_count": len(rows),
        "labels": labels,
        "metrics": {m["key"]: m for m in computed_metrics},
        "metric_defs": report.metrics or [],
        "tab": tab,
        "env": full_env,
        "filters": {},
    }
    data = entry["run"](rows, ctx, cfg)
    return {"record_count": len(rows), "data": data, "config": cfg}
