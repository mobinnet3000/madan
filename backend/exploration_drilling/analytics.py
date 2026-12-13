"""موتور تحلیل، KPI، داشبورد مدیریتی و گزارش‌ساز منعطف ماژول حفاری اکتشافی.

تمامی محاسبات کاملاً از داده‌های واقعی پایگاه داده انجام می‌شوند و هیچ داده جعلی یا
هاردکدشده‌ای تولید نمی‌شود.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Any

from django.db.models import Sum

from machines.jalali import to_jalali as format_jalali_date
from .models import (
    CoreImage,
    CoreRecoveryRecord,
    DailyDrillingReport,
    DrillHole,
    DrillingDowntimeRecord,
    DrillingEquipment,
    DrillingExpense,
    DrillingPlannedBudget,
    EXPENSE_CATEGORY_CHOICES,
    ExplorationProject,
    RQDMeasurement,
    ZERO,
    classify_rqd,
)

EXPENSE_CATEGORY_LABELS = dict(EXPENSE_CATEGORY_CHOICES)


def _f(val) -> float:
    if val is None:
        return 0.0
    return float(val)


def _r2(val: float | None) -> float | None:
    if val is None:
        return None
    return round(float(val), 2)


def _r3(val: float | None) -> float | None:
    if val is None:
        return None
    return round(float(val), 3)


def _parse_int(raw) -> int | None:
    if raw in (None, "", "all"):
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def _parse_date(raw) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(str(raw).strip()[:10])
    except ValueError:
        return None


def parse_common_filters(params) -> dict[str, Any]:
    return {
        "project_id": _parse_int(params.get("project")),
        "drill_hole_id": _parse_int(params.get("drill_hole")),
        "equipment_id": _parse_int(params.get("equipment")),
        "contractor_id": _parse_int(params.get("contractor")),
        "shift_name": (params.get("shift") or "").strip(),
        "date_from": _parse_date(params.get("date_from")),
        "date_to": _parse_date(params.get("date_to")),
        "granularity": (params.get("granularity") or "daily").strip().lower(),
        "include_archived": str(params.get("include_archived", "")).lower() in ("1", "true", "yes"),
    }


def _bucket_key(d: date, granularity: str) -> tuple[str, str]:
    """برگرداندن (کلید مرتب‌سازی، برچسب نمایشی شمسی) بر اساس بازه روزانه/هفتگی/ماهانه."""
    if granularity == "monthly":
        j = format_jalali_date(d)  # YYYY/MM/DD
        ym = j[:7] if len(j) >= 7 else d.strftime("%Y-%m")
        return ym, ym
    if granularity == "weekly":
        # ابتدای هفته (شنبه در تقویم ایرانی: weekday() 5 = شنبه)
        offset = (d.weekday() + 2) % 7
        wk_start = d - timedelta(days=offset)
        return wk_start.isoformat(), f"هفته {format_jalali_date(wk_start)}"
    return d.isoformat(), format_jalali_date(d)


def _filter_projects(tab, f: dict[str, Any]):
    qs = ExplorationProject.objects.filter(tab=tab)
    if not f["include_archived"]:
        qs = qs.filter(is_archived=False)
    if f["project_id"]:
        qs = qs.filter(id=f["project_id"])
    return qs


def _filter_holes(tab, f: dict[str, Any]):
    qs = DrillHole.objects.filter(tab=tab).select_related("project", "contractor", "equipment")
    if not f["include_archived"]:
        qs = qs.filter(project__is_archived=False)
    if f["project_id"]:
        qs = qs.filter(project_id=f["project_id"])
    if f["drill_hole_id"]:
        qs = qs.filter(id=f["drill_hole_id"])
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["contractor_id"]:
        qs = qs.filter(contractor_id=f["contractor_id"])
    return qs


def _filter_reports(tab, f: dict[str, Any]):
    qs = (
        DailyDrillingReport.objects.filter(tab=tab)
        .exclude(status="rejected")
        .select_related("drill_hole", "drill_hole__project", "equipment", "contractor")
    )
    if not f["include_archived"]:
        qs = qs.filter(drill_hole__project__is_archived=False)
    if f["project_id"]:
        qs = qs.filter(drill_hole__project_id=f["project_id"])
    if f["drill_hole_id"]:
        qs = qs.filter(drill_hole_id=f["drill_hole_id"])
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["contractor_id"]:
        qs = qs.filter(contractor_id=f["contractor_id"])
    if f["shift_name"]:
        qs = qs.filter(shift_name__iexact=f["shift_name"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


def _filter_downtimes(tab, f: dict[str, Any]):
    qs = DrillingDowntimeRecord.objects.filter(tab=tab).select_related(
        "category", "equipment", "drill_hole", "drill_hole__project", "contractor"
    )
    if f["project_id"]:
        qs = qs.filter(drill_hole__project_id=f["project_id"])
    if f["drill_hole_id"]:
        qs = qs.filter(drill_hole_id=f["drill_hole_id"])
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["contractor_id"]:
        qs = qs.filter(contractor_id=f["contractor_id"])
    if f["shift_name"]:
        qs = qs.filter(shift_name__iexact=f["shift_name"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


def _filter_expenses(tab, f: dict[str, Any]):
    qs = (
        DrillingExpense.objects.filter(tab=tab)
        .exclude(approval_status="rejected")
        .select_related("project", "drill_hole", "equipment", "contractor")
    )
    if not f["include_archived"]:
        qs = qs.filter(project__is_archived=False)
    if f["project_id"]:
        qs = qs.filter(project_id=f["project_id"])
    if f["drill_hole_id"]:
        qs = qs.filter(drill_hole_id=f["drill_hole_id"])
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["contractor_id"]:
        qs = qs.filter(contractor_id=f["contractor_id"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


def _filter_budgets(tab, f: dict[str, Any]):
    qs = DrillingPlannedBudget.objects.filter(tab=tab).select_related(
        "project", "drill_hole", "equipment", "contractor"
    )
    if not f["include_archived"]:
        qs = qs.filter(project__is_archived=False)
    if f["project_id"]:
        qs = qs.filter(project_id=f["project_id"])
    if f["drill_hole_id"]:
        qs = qs.filter(drill_hole_id=f["drill_hole_id"])
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["contractor_id"]:
        qs = qs.filter(contractor_id=f["contractor_id"])
    return qs


# ── ۱. داشبورد جامع مدیریت اکتشاف (Section F + Section A metrics) ────────


def build_dashboard_analytics(tab, params) -> dict[str, Any]:
    f = parse_common_filters(params)
    granularity = f["granularity"] if f["granularity"] in ("daily", "weekly", "monthly") else "daily"

    projects = list(_filter_projects(tab, f))
    holes = list(_filter_holes(tab, f))
    reports = list(_filter_reports(tab, f).order_by("date", "id"))
    expenses = list(_filter_expenses(tab, f))
    budgets = list(_filter_budgets(tab, f))

    non_cancelled_holes = [h for h in holes if h.status != "cancelled"]
    holes_planned_m = sum((_f(h.planned_depth) for h in non_cancelled_holes), 0.0)
    projects_planned_m = sum((_f(p.planned_total_meters) for p in projects), 0.0)
    # اگر فیلتر گمانه/دستگاه/پیمانکار فعال بود یا بودجه متراژ پروژه صفر بود، از مجموع عمق برنامه‌ای گمانه‌ها استفاده کن
    if f["drill_hole_id"] or f["equipment_id"] or f["contractor_id"] or projects_planned_m <= 0:
        planned_meters = holes_planned_m
    else:
        planned_meters = max(projects_planned_m, holes_planned_m)

    # متراژ حفاری‌شده در بازه فیلترشده
    period_drilled_meters = sum((_f(r.drilled_meters) for r in reports), 0.0)
    cumulative_hole_meters = sum((_f(h.actual_depth) for h in non_cancelled_holes), 0.0)
    has_date_filter = bool(f["date_from"] or f["date_to"] or f["shift_name"])
    total_drilled_meters = period_drilled_meters if (has_date_filter or period_drilled_meters > 0) else cumulative_hole_meters
    remaining_meters = max(planned_meters - total_drilled_meters, 0.0)
    drilling_progress_pct = round((total_drilled_meters / planned_meters) * 100, 2) if planned_meters > 0 else 0.0

    total_effective_hours = sum((_f(r.effective_drilling_hours) for r in reports), 0.0)
    total_scheduled_hours = sum((_f(r.scheduled_hours) for r in reports), 0.0)
    total_operating_hours = sum((_f(r.actual_operating_hours) for r in reports), 0.0)
    total_setup_hours = sum((_f(r.setup_hours) for r in reports), 0.0)
    total_downtime_hours = sum((_f(r.downtime_hours) for r in reports), 0.0)

    avg_drilling_rate = _r3(period_drilled_meters / total_effective_hours) if total_effective_hours > 0 else None
    equipment_utilization_pct = _r2((total_effective_hours / total_scheduled_hours) * 100) if total_scheduled_hours > 0 else None

    # میانگین Core Recovery از رکوردهای مغزه‌گیری (در صورت نبود، از گزارش‌های روزانه)
    cr_qs = CoreRecoveryRecord.objects.filter(tab=tab)
    rqd_qs = RQDMeasurement.objects.filter(tab=tab)
    if f["project_id"]:
        cr_qs = cr_qs.filter(drill_hole__project_id=f["project_id"])
        rqd_qs = rqd_qs.filter(drill_hole__project_id=f["project_id"])
    if f["drill_hole_id"]:
        cr_qs = cr_qs.filter(drill_hole_id=f["drill_hole_id"])
        rqd_qs = rqd_qs.filter(drill_hole_id=f["drill_hole_id"])
    cr_records = list(cr_qs)
    rqd_records = list(rqd_qs)

    if cr_records:
        # میانگین وزنی بر اساس طول بازه
        total_int = sum((_f(c.drilled_interval_length) for c in cr_records), 0.0)
        weighted_cr = sum((_f(c.effective_cr_pct) * _f(c.drilled_interval_length) for c in cr_records), 0.0)
        avg_cr_pct = _r2(weighted_cr / total_int) if total_int > 0 else None
    else:
        total_rec_core = sum((_f(r.recovered_core_length) for r in reports), 0.0)
        avg_cr_pct = _r2((total_rec_core / period_drilled_meters) * 100) if period_drilled_meters > 0 else None

    if rqd_records:
        total_run = sum((_f(m.total_run_length) for m in rqd_records), 0.0)
        weighted_rqd = sum((_f(m.effective_rqd_pct) * _f(m.total_run_length) for m in rqd_records), 0.0)
        avg_rqd_pct = _r2(weighted_rqd / total_run) if total_run > 0 else None
    else:
        avg_rqd_pct = None

    # هزینه‌ها و بودجه
    total_drilling_cost = sum((_f(e.amount) for e in expenses), 0.0)
    cost_per_meter = _r2(total_drilling_cost / total_drilled_meters) if total_drilled_meters > 0 else None
    planned_budget_from_items = sum((_f(b.planned_amount) for b in budgets), 0.0)
    planned_budget_from_projects = sum((_f(p.planned_budget) for p in projects), 0.0)
    planned_budget = planned_budget_from_items if planned_budget_from_items > 0 else planned_budget_from_projects
    budget_variance = _r2(total_drilling_cost - planned_budget) if planned_budget > 0 else None

    # روند تاریخی (روند متراژ، نرخ، توقف و هزینه)
    trend_map: dict[str, dict[str, Any]] = {}
    for r in reports:
        k, lbl = _bucket_key(r.date, granularity)
        b = trend_map.setdefault(
            k,
            {
                "key": k,
                "label": lbl,
                "drilled_meters": 0.0,
                "effective_hours": 0.0,
                "scheduled_hours": 0.0,
                "downtime_hours": 0.0,
                "cost": 0.0,
                "reports_count": 0,
            },
        )
        b["drilled_meters"] += _f(r.drilled_meters)
        b["effective_hours"] += _f(r.effective_drilling_hours)
        b["scheduled_hours"] += _f(r.scheduled_hours)
        b["downtime_hours"] += _f(r.downtime_hours)
        b["reports_count"] += 1

    for e in expenses:
        k, lbl = _bucket_key(e.date, granularity)
        b = trend_map.setdefault(
            k,
            {
                "key": k,
                "label": lbl,
                "drilled_meters": 0.0,
                "effective_hours": 0.0,
                "scheduled_hours": 0.0,
                "downtime_hours": 0.0,
                "cost": 0.0,
                "reports_count": 0,
            },
        )
        b["cost"] += _f(e.amount)

    trends = []
    for k in sorted(trend_map.keys()):
        b = trend_map[k]
        trends.append({
            "key": b["key"],
            "label": b["label"],
            "drilled_meters": _r2(b["drilled_meters"]),
            "downtime_hours": _r2(b["downtime_hours"]),
            "drilling_rate": _r3(b["drilled_meters"] / b["effective_hours"]) if b["effective_hours"] > 0 else 0.0,
            "utilization_pct": _r2((b["effective_hours"] / b["scheduled_hours"]) * 100) if b["scheduled_hours"] > 0 else 0.0,
            "cost": _r2(b["cost"]),
            "reports_count": b["reports_count"],
        })

    # مقایسه برنامه‌ای در برابر واقعی به تفکیک پروژه
    by_project = []
    for p in projects:
        p_holes = [h for h in non_cancelled_holes if h.project_id == p.id]
        p_reports = [r for r in reports if r.drill_hole.project_id == p.id]
        p_plan = _f(p.planned_total_meters) if _f(p.planned_total_meters) > 0 else sum((_f(h.planned_depth) for h in p_holes), 0.0)
        p_actual = sum((_f(r.drilled_meters) for r in p_reports), 0.0) if has_date_filter else sum((_f(h.actual_depth) for h in p_holes), 0.0)
        by_project.append({
            "project_id": p.id,
            "project_code": p.code,
            "project_name": p.name,
            "planned_meters": _r2(p_plan),
            "actual_meters": _r2(p_actual),
            "remaining_meters": _r2(max(p_plan - p_actual, 0.0)),
            "completion_pct": _r2((p_actual / p_plan) * 100) if p_plan > 0 else 0.0,
            "holes_count": len(p_holes),
            "completed_holes": sum(1 for h in p_holes if h.status == "completed"),
        })

    # پیشرفت به تفکیک پیمانکار
    contractor_map: dict[str, dict[str, Any]] = {}
    for h in non_cancelled_holes:
        cid = str(h.contractor_id or 0)
        cname = h.contractor.name if h.contractor_id else "بدون پیمانکار"
        entry = contractor_map.setdefault(
            cid,
            {"contractor_id": h.contractor_id, "name": cname, "planned_meters": 0.0, "actual_meters": 0.0, "holes_count": 0, "downtime_hours": 0.0, "effective_hours": 0.0},
        )
        entry["planned_meters"] += _f(h.planned_depth)
        if not has_date_filter:
            entry["actual_meters"] += _f(h.actual_depth)
        entry["holes_count"] += 1
    for r in reports:
        cid = str(r.contractor_id or 0)
        cname = r.contractor.name if r.contractor_id else "بدون پیمانکار"
        entry = contractor_map.setdefault(
            cid,
            {"contractor_id": r.contractor_id, "name": cname, "planned_meters": 0.0, "actual_meters": 0.0, "holes_count": 0, "downtime_hours": 0.0, "effective_hours": 0.0},
        )
        if has_date_filter:
            entry["actual_meters"] += _f(r.drilled_meters)
        entry["downtime_hours"] += _f(r.downtime_hours)
        entry["effective_hours"] += _f(r.effective_drilling_hours)

    by_contractor = [
        {
            **v,
            "planned_meters": _r2(v["planned_meters"]),
            "actual_meters": _r2(v["actual_meters"]),
            "downtime_hours": _r2(v["downtime_hours"]),
            "drilling_rate": _r3(v["actual_meters"] / v["effective_hours"]) if v["effective_hours"] > 0 else None,
            "completion_pct": _r2((v["actual_meters"] / v["planned_meters"]) * 100) if v["planned_meters"] > 0 else 0.0,
        }
        for v in sorted(contractor_map.values(), key=lambda x: -x["actual_meters"])
    ]

    # پیشرفت و بهره‌وری به تفکیک دستگاه حفاری
    eq_map: dict[int, dict[str, Any]] = {}
    for eq in DrillingEquipment.objects.filter(tab=tab):
        eq_map[eq.id] = {
            "equipment_id": eq.id,
            "code": eq.code,
            "name": eq.name,
            "status": eq.status,
            "planned_meters": 0.0,
            "drilled_meters": 0.0,
            "effective_hours": 0.0,
            "scheduled_hours": 0.0,
            "downtime_hours": 0.0,
            "reports_count": 0,
        }
    for h in non_cancelled_holes:
        if h.equipment_id and h.equipment_id in eq_map:
            eq_map[h.equipment_id]["planned_meters"] += _f(h.planned_depth)
    for r in reports:
        if r.equipment_id in eq_map:
            e = eq_map[r.equipment_id]
            e["drilled_meters"] += _f(r.drilled_meters)
            e["effective_hours"] += _f(r.effective_drilling_hours)
            e["scheduled_hours"] += _f(r.scheduled_hours)
            e["downtime_hours"] += _f(r.downtime_hours)
            e["reports_count"] += 1

    by_equipment = [
        {
            **v,
            "planned_meters": _r2(v["planned_meters"]),
            "drilled_meters": _r2(v["drilled_meters"]),
            "effective_hours": _r2(v["effective_hours"]),
            "scheduled_hours": _r2(v["scheduled_hours"]),
            "downtime_hours": _r2(v["downtime_hours"]),
            "avg_drilling_rate": _r3(v["drilled_meters"] / v["effective_hours"]) if v["effective_hours"] > 0 else None,
            "utilization_pct": _r2((v["effective_hours"] / v["scheduled_hours"]) * 100) if v["scheduled_hours"] > 0 else None,
        }
        for v in eq_map.values()
        if v["reports_count"] > 0 or v["planned_meters"] > 0
    ]
    by_equipment.sort(key=lambda x: -(x["drilled_meters"] or 0))

    currency = projects[0].currency if projects else (tab.type_config or {}).get("default_currency", "تومان")

    return {
        "currency": currency,
        "kpis": {
            "total_drilled_meters": _r2(total_drilled_meters),
            "planned_drilling_meters": _r2(planned_meters),
            "remaining_drilling_meters": _r2(remaining_meters),
            "drilling_progress_pct": _r2(drilling_progress_pct),
            "total_projects": len(projects),
            "planned_drill_holes": len(non_cancelled_holes),
            "active_drill_holes": sum(1 for h in holes if h.status == "in_progress"),
            "completed_drill_holes": sum(1 for h in holes if h.status == "completed"),
            "suspended_drill_holes": sum(1 for h in holes if h.status == "suspended"),
            "avg_drilling_rate": avg_drilling_rate,
            "equipment_utilization_pct": equipment_utilization_pct,
            "total_downtime_hours": _r2(total_downtime_hours),
            "total_effective_hours": _r2(total_effective_hours),
            "total_scheduled_hours": _r2(total_scheduled_hours),
            "total_operating_hours": _r2(total_operating_hours),
            "total_setup_hours": _r2(total_setup_hours),
            "avg_core_recovery_pct": avg_cr_pct,
            "avg_rqd_pct": avg_rqd_pct,
            "avg_rqd_quality_class": classify_rqd(avg_rqd_pct),
            "total_drilling_cost": _r2(total_drilling_cost),
            "avg_cost_per_meter": cost_per_meter,
            "planned_budget": _r2(planned_budget),
            "budget_variance": budget_variance,
            "reports_count": len(reports),
            "pending_approval_count": sum(1 for r in reports if r.status == "submitted"),
        },
        "trends": trends,
        "by_project": by_project,
        "by_contractor": by_contractor,
        "by_equipment": by_equipment,
    }


# ── ۲. تحلیل توقفات و عملکرد تجهیزات (Section C) ──────────────────────────


def build_downtime_analytics(tab, params) -> dict[str, Any]:
    f = parse_common_filters(params)
    granularity = f["granularity"] if f["granularity"] in ("daily", "weekly", "monthly") else "daily"

    dt_records = list(_filter_downtimes(tab, f).order_by("date", "id"))
    reports = list(_filter_reports(tab, f).order_by("date", "id"))
    holes = list(_filter_holes(tab, f))

    by_category_map: dict[int, dict[str, Any]] = {}
    by_equipment_map: dict[int, dict[str, Any]] = {}
    by_project_map: dict[int, dict[str, Any]] = {}
    by_contractor_map: dict[int, dict[str, Any]] = {}
    by_shift_map: dict[str, dict[str, Any]] = {}
    trend_map: dict[str, dict[str, Any]] = {}

    total_dt = 0.0
    for rec in dt_records:
        hrs = _f(rec.duration_hours)
        total_dt += hrs

        c = by_category_map.setdefault(
            rec.category_id,
            {
                "category_id": rec.category_id,
                "name": rec.category.name,
                "color": rec.category.color,
                "is_planned": rec.category.is_planned,
                "hours": 0.0,
                "count": 0,
            },
        )
        c["hours"] += hrs
        c["count"] += 1

        eq = by_equipment_map.setdefault(
            rec.equipment_id,
            {
                "equipment_id": rec.equipment_id,
                "code": rec.equipment.code,
                "name": rec.equipment.name,
                "downtime_hours": 0.0,
                "incidents": 0,
            },
        )
        eq["downtime_hours"] += hrs
        eq["incidents"] += 1

        pid = rec.drill_hole.project_id if rec.drill_hole_id else 0
        pname = rec.drill_hole.project.name if rec.drill_hole_id else "بدون پروژه"
        p = by_project_map.setdefault(pid, {"project_id": pid or None, "name": pname, "hours": 0.0, "count": 0})
        p["hours"] += hrs
        p["count"] += 1

        cid = rec.contractor_id or 0
        cname = rec.contractor.name if rec.contractor_id else "بدون پیمانکار"
        ct = by_contractor_map.setdefault(cid, {"contractor_id": cid or None, "name": cname, "hours": 0.0, "count": 0})
        ct["hours"] += hrs
        ct["count"] += 1

        sh = (rec.shift_name or "نامشخص").strip()
        s = by_shift_map.setdefault(sh, {"shift": sh, "hours": 0.0, "count": 0})
        s["hours"] += hrs
        s["count"] += 1

        tk, tlbl = _bucket_key(rec.date, granularity)
        t = trend_map.setdefault(tk, {"key": tk, "label": tlbl, "hours": 0.0, "planned_hours": 0.0, "unplanned_hours": 0.0, "count": 0})
        t["hours"] += hrs
        if rec.category.is_planned:
            t["planned_hours"] += hrs
        else:
            t["unplanned_hours"] += hrs
        t["count"] += 1

    # اگر رکورد تفکیک‌شده توقف کم بود اما روی گزارش روزانه ساعات توقف ثبت شده باشد، جمع گزارش‌ها را نیز نمایش می‌دهیم
    report_downtime_total = sum((_f(r.downtime_hours) for r in reports), 0.0)

    # عملکرد تجهیزات: میانگین نرخ حفاری، بهره‌وری زمانی، مقایسه برنامه‌ای و واقعی
    perf_map: dict[int, dict[str, Any]] = {}
    for eq in DrillingEquipment.objects.filter(tab=tab):
        perf_map[eq.id] = {
            "equipment_id": eq.id,
            "code": eq.code,
            "name": eq.name,
            "planned_meters": 0.0,
            "drilled_meters": 0.0,
            "effective_hours": 0.0,
            "scheduled_hours": 0.0,
            "operating_hours": 0.0,
            "setup_hours": 0.0,
            "downtime_hours": 0.0,
            "reports_count": 0,
        }
    for h in holes:
        if h.status != "cancelled" and h.equipment_id in perf_map:
            perf_map[h.equipment_id]["planned_meters"] += _f(h.planned_depth)
    for r in reports:
        if r.equipment_id in perf_map:
            e = perf_map[r.equipment_id]
            e["drilled_meters"] += _f(r.drilled_meters)
            e["effective_hours"] += _f(r.effective_drilling_hours)
            e["scheduled_hours"] += _f(r.scheduled_hours)
            e["operating_hours"] += _f(r.actual_operating_hours)
            e["setup_hours"] += _f(r.setup_hours)
            e["downtime_hours"] += _f(r.downtime_hours)
            e["reports_count"] += 1

    equipment_performance = []
    for e in perf_map.values():
        if e["reports_count"] == 0 and e["planned_meters"] == 0:
            continue
        equipment_performance.append({
            **e,
            "planned_meters": _r2(e["planned_meters"]),
            "drilled_meters": _r2(e["drilled_meters"]),
            "effective_hours": _r2(e["effective_hours"]),
            "scheduled_hours": _r2(e["scheduled_hours"]),
            "downtime_hours": _r2(e["downtime_hours"]),
            "avg_drilling_rate": _r3(e["drilled_meters"] / e["effective_hours"]) if e["effective_hours"] > 0 else 0.0,
            "utilization_pct": _r2((e["effective_hours"] / e["scheduled_hours"]) * 100) if e["scheduled_hours"] > 0 else 0.0,
            "availability_pct": _r2(((e["scheduled_hours"] - e["downtime_hours"]) / e["scheduled_hours"]) * 100) if e["scheduled_hours"] > 0 else 0.0,
            "plan_achievement_pct": _r2((e["drilled_meters"] / e["planned_meters"]) * 100) if e["planned_meters"] > 0 else 0.0,
        })
    equipment_performance.sort(key=lambda x: -(x["drilled_meters"] or 0))

    by_category = [
        {
            **v,
            "hours": _r2(v["hours"]),
            "share_pct": _r2((v["hours"] / total_dt) * 100) if total_dt > 0 else 0.0,
        }
        for v in sorted(by_category_map.values(), key=lambda x: -x["hours"])
    ]

    return {
        "summary": {
            "categorized_downtime_hours": _r2(total_dt),
            "report_total_downtime_hours": _r2(report_downtime_total),
            "planned_downtime_hours": _r2(sum(v["hours"] for v in by_category_map.values() if v["is_planned"])),
            "unplanned_downtime_hours": _r2(sum(v["hours"] for v in by_category_map.values() if not v["is_planned"])),
            "incidents_count": len(dt_records),
        },
        "by_category": by_category,
        "by_equipment": [
            {**v, "downtime_hours": _r2(v["downtime_hours"])}
            for v in sorted(by_equipment_map.values(), key=lambda x: -x["downtime_hours"])
        ],
        "by_project": [
            {**v, "hours": _r2(v["hours"])}
            for v in sorted(by_project_map.values(), key=lambda x: -x["hours"])
        ],
        "by_contractor": [
            {**v, "hours": _r2(v["hours"])}
            for v in sorted(by_contractor_map.values(), key=lambda x: -x["hours"])
        ],
        "by_shift": [
            {**v, "hours": _r2(v["hours"])}
            for v in sorted(by_shift_map.values(), key=lambda x: -x["hours"])
        ],
        "trend": [
            {
                **trend_map[k],
                "hours": _r2(trend_map[k]["hours"]),
                "planned_hours": _r2(trend_map[k]["planned_hours"]),
                "unplanned_hours": _r2(trend_map[k]["unplanned_hours"]),
            }
            for k in sorted(trend_map.keys())
        ],
        "equipment_performance": equipment_performance,
    }


# ── ۳. تحلیل مغزه‌گیری و RQD (Section D) ───────────────────────────────────


def build_core_rqd_analytics(tab, params) -> dict[str, Any]:
    f = parse_common_filters(params)
    cr_qs = CoreRecoveryRecord.objects.filter(tab=tab).select_related("drill_hole", "drill_hole__project")
    rqd_qs = RQDMeasurement.objects.filter(tab=tab).select_related("drill_hole", "drill_hole__project")
    img_qs = CoreImage.objects.filter(tab=tab).select_related("drill_hole")

    if f["project_id"]:
        cr_qs = cr_qs.filter(drill_hole__project_id=f["project_id"])
        rqd_qs = rqd_qs.filter(drill_hole__project_id=f["project_id"])
        img_qs = img_qs.filter(drill_hole__project_id=f["project_id"])
    if f["drill_hole_id"]:
        cr_qs = cr_qs.filter(drill_hole_id=f["drill_hole_id"])
        rqd_qs = rqd_qs.filter(drill_hole_id=f["drill_hole_id"])
        img_qs = img_qs.filter(drill_hole_id=f["drill_hole_id"])

    cr_list = list(cr_qs.order_by("drill_hole_id", "depth_from"))
    rqd_list = list(rqd_qs.order_by("drill_hole_id", "depth_from"))

    # پروفیل عمقی CR و RQD
    depth_points = []
    # تجمیع بر اساس (drill_hole_id, depth_from, depth_to)
    interval_map: dict[tuple[int, float, float], dict[str, Any]] = {}
    for c in cr_list:
        key = (c.drill_hole_id, _f(c.depth_from), _f(c.depth_to))
        pt = interval_map.setdefault(
            key,
            {
                "drill_hole_id": c.drill_hole_id,
                "hole_code": c.drill_hole.hole_code,
                "depth_from": _f(c.depth_from),
                "depth_to": _f(c.depth_to),
                "depth_mid": _r2((_f(c.depth_from) + _f(c.depth_to)) / 2),
                "depth_label": f"{_f(c.depth_from):.1f}-{_f(c.depth_to):.1f}m",
                "cr_pct": None,
                "rqd_pct": None,
                "lithology": c.lithology,
            },
        )
        pt["cr_pct"] = _r2(_f(c.effective_cr_pct))
    for m in rqd_list:
        key = (m.drill_hole_id, _f(m.depth_from), _f(m.depth_to))
        pt = interval_map.setdefault(
            key,
            {
                "drill_hole_id": m.drill_hole_id,
                "hole_code": m.drill_hole.hole_code,
                "depth_from": _f(m.depth_from),
                "depth_to": _f(m.depth_to),
                "depth_mid": _r2((_f(m.depth_from) + _f(m.depth_to)) / 2),
                "depth_label": f"{_f(m.depth_from):.1f}-{_f(m.depth_to):.1f}m",
                "cr_pct": None,
                "rqd_pct": None,
                "lithology": "",
            },
        )
        pt["rqd_pct"] = _r2(_f(m.effective_rqd_pct))

    depth_points = sorted(interval_map.values(), key=lambda x: (x["hole_code"], x["depth_from"]))

    # مقایسه کیفیت مغزه بین گمانه‌ها
    hole_comp_map: dict[int, dict[str, Any]] = {}
    for c in cr_list:
        hc = hole_comp_map.setdefault(
            c.drill_hole_id,
            {
                "drill_hole_id": c.drill_hole_id,
                "hole_code": c.drill_hole.hole_code,
                "project_name": c.drill_hole.project.name,
                "cr_weighted_sum": 0.0,
                "cr_len_sum": 0.0,
                "rqd_weighted_sum": 0.0,
                "rqd_len_sum": 0.0,
                "cr_count": 0,
                "rqd_count": 0,
            },
        )
        ln = _f(c.drilled_interval_length)
        hc["cr_weighted_sum"] += _f(c.effective_cr_pct) * ln
        hc["cr_len_sum"] += ln
        hc["cr_count"] += 1
    for m in rqd_list:
        hc = hole_comp_map.setdefault(
            m.drill_hole_id,
            {
                "drill_hole_id": m.drill_hole_id,
                "hole_code": m.drill_hole.hole_code,
                "project_name": m.drill_hole.project.name,
                "cr_weighted_sum": 0.0,
                "cr_len_sum": 0.0,
                "rqd_weighted_sum": 0.0,
                "rqd_len_sum": 0.0,
                "cr_count": 0,
                "rqd_count": 0,
            },
        )
        ln = _f(m.total_run_length)
        hc["rqd_weighted_sum"] += _f(m.effective_rqd_pct) * ln
        hc["rqd_len_sum"] += ln
        hc["rqd_count"] += 1

    hole_comparison = []
    for hc in hole_comp_map.values():
        avg_cr = _r2(hc["cr_weighted_sum"] / hc["cr_len_sum"]) if hc["cr_len_sum"] > 0 else None
        avg_rqd = _r2(hc["rqd_weighted_sum"] / hc["rqd_len_sum"]) if hc["rqd_len_sum"] > 0 else None
        hole_comparison.append({
            "drill_hole_id": hc["drill_hole_id"],
            "hole_code": hc["hole_code"],
            "project_name": hc["project_name"],
            "avg_cr_pct": avg_cr,
            "avg_rqd_pct": avg_rqd,
            "rqd_quality_class": classify_rqd(avg_rqd),
            "measured_cr_meters": _r2(hc["cr_len_sum"]),
            "measured_rqd_meters": _r2(hc["rqd_len_sum"]),
            "cr_count": hc["cr_count"],
            "rqd_count": hc["rqd_count"],
        })
    hole_comparison.sort(key=lambda x: x["hole_code"])

    # توزیع کلاس کیفی RQD
    class_counts: dict[str, int] = defaultdict(int)
    for m in rqd_list:
        class_counts[m.quality_class] += 1

    total_cr_len = sum((_f(c.drilled_interval_length) for c in cr_list), 0.0)
    overall_cr = (
        _r2(sum((_f(c.effective_cr_pct) * _f(c.drilled_interval_length) for c in cr_list), 0.0) / total_cr_len)
        if total_cr_len > 0
        else None
    )
    total_rqd_len = sum((_f(m.total_run_length) for m in rqd_list), 0.0)
    overall_rqd = (
        _r2(sum((_f(m.effective_rqd_pct) * _f(m.total_run_length) for m in rqd_list), 0.0) / total_rqd_len)
        if total_rqd_len > 0
        else None
    )

    return {
        "summary": {
            "avg_cr_pct": overall_cr,
            "avg_rqd_pct": overall_rqd,
            "rqd_quality_class": classify_rqd(overall_rqd),
            "cr_records_count": len(cr_list),
            "rqd_measurements_count": len(rqd_list),
            "core_images_count": img_qs.count(),
            "pending_review_count": sum(1 for c in cr_list if c.review_status == "pending")
            + sum(1 for m in rqd_list if m.review_status == "pending"),
            "cv_integration_available": False,
            "cv_integration_note": (
                "الگوریتم پردازش تصویر خودکار RQD در این سامانه نصب نیست؛ "
                "بنابراین مقادیر جعلی تولید نمی‌شوند. ثبت عکس، کالیبراسیون مقیاس، "
                "اندازه‌گیری قطعه‌به‌قطعه RQD و بازبینی مهندسی به صورت کامل فعال است."
            ),
        },
        "depth_profile": depth_points,
        "hole_comparison": hole_comparison,
        "rqd_distribution": [{"label": k, "count": v} for k, v in class_counts.items()],
    }


# ── ۴. تحلیل هزینه‌ها و بودجه حفاری (Section E) ───────────────────────────


def build_cost_analytics(tab, params) -> dict[str, Any]:
    f = parse_common_filters(params)
    granularity = f["granularity"] if f["granularity"] in ("daily", "weekly", "monthly") else "monthly"

    expenses = list(_filter_expenses(tab, f).order_by("date", "id"))
    budgets = list(_filter_budgets(tab, f))
    reports = list(_filter_reports(tab, f))
    holes = list(_filter_holes(tab, f))
    projects = list(_filter_projects(tab, f))

    total_actual_cost = sum((_f(e.amount) for e in expenses), 0.0)
    total_drilled_meters = sum((_f(r.drilled_meters) for r in reports), 0.0)
    if total_drilled_meters == 0 and not (f["date_from"] or f["date_to"]):
        total_drilled_meters = sum((_f(h.actual_depth) for h in holes if h.status != "cancelled"), 0.0)

    planned_from_budgets = sum((_f(b.planned_amount) for b in budgets), 0.0)
    planned_from_projects = sum((_f(p.planned_budget) for p in projects), 0.0)
    total_planned_cost = planned_from_budgets if planned_from_budgets > 0 else planned_from_projects
    budget_variance = _r2(total_actual_cost - total_planned_cost) if total_planned_cost > 0 else None
    cost_per_meter = _r2(total_actual_cost / total_drilled_meters) if total_drilled_meters > 0 else None

    # تفکیک بر اساس سرفصل هزینه
    by_cat_map: dict[str, dict[str, Any]] = {}
    for code, label in EXPENSE_CATEGORY_CHOICES:
        by_cat_map[code] = {"category": code, "label": label, "actual_cost": 0.0, "planned_cost": 0.0, "count": 0}
    for e in expenses:
        c = by_cat_map.setdefault(
            e.category,
            {"category": e.category, "label": EXPENSE_CATEGORY_LABELS.get(e.category, e.category), "actual_cost": 0.0, "planned_cost": 0.0, "count": 0},
        )
        c["actual_cost"] += _f(e.amount)
        c["count"] += 1
    for b in budgets:
        if b.category in by_cat_map:
            by_cat_map[b.category]["planned_cost"] += _f(b.planned_amount)

    by_category = [
        {
            **v,
            "actual_cost": _r2(v["actual_cost"]),
            "planned_cost": _r2(v["planned_cost"]),
            "variance": _r2(v["actual_cost"] - v["planned_cost"]) if v["planned_cost"] > 0 else None,
            "share_pct": _r2((v["actual_cost"] / total_actual_cost) * 100) if total_actual_cost > 0 else 0.0,
        }
        for v in by_cat_map.values()
        if v["actual_cost"] > 0 or v["planned_cost"] > 0
    ]
    by_category.sort(key=lambda x: -(x["actual_cost"] or 0))

    # هزینه به تفکیک پروژه (Planned vs Actual)
    by_project = []
    for p in projects:
        p_actual = sum((_f(e.amount) for e in expenses if e.project_id == p.id), 0.0)
        p_b_items = sum((_f(b.planned_amount) for b in budgets if b.project_id == p.id), 0.0)
        p_planned = p_b_items if p_b_items > 0 else _f(p.planned_budget)
        p_meters = sum((_f(r.drilled_meters) for r in reports if r.drill_hole.project_id == p.id), 0.0)
        if p_meters == 0 and not (f["date_from"] or f["date_to"]):
            p_meters = sum((_f(h.actual_depth) for h in holes if h.project_id == p.id and h.status != "cancelled"), 0.0)
        by_project.append({
            "project_id": p.id,
            "project_code": p.code,
            "project_name": p.name,
            "planned_cost": _r2(p_planned),
            "actual_cost": _r2(p_actual),
            "variance": _r2(p_actual - p_planned) if p_planned > 0 else None,
            "drilled_meters": _r2(p_meters),
            "cost_per_meter": _r2(p_actual / p_meters) if p_meters > 0 else None,
        })

    # هزینه به تفکیک گمانه
    hole_cost_map: dict[int, dict[str, Any]] = {}
    for h in holes:
        hole_cost_map[h.id] = {
            "drill_hole_id": h.id,
            "hole_code": h.hole_code,
            "project_name": h.project.name,
            "actual_cost": 0.0,
            "planned_cost": 0.0,
            "drilled_meters": _f(h.actual_depth),
        }
    for e in expenses:
        if e.drill_hole_id and e.drill_hole_id in hole_cost_map:
            hole_cost_map[e.drill_hole_id]["actual_cost"] += _f(e.amount)
    for b in budgets:
        if b.drill_hole_id and b.drill_hole_id in hole_cost_map:
            hole_cost_map[b.drill_hole_id]["planned_cost"] += _f(b.planned_amount)
    by_drill_hole = [
        {
            **v,
            "actual_cost": _r2(v["actual_cost"]),
            "planned_cost": _r2(v["planned_cost"]),
            "variance": _r2(v["actual_cost"] - v["planned_cost"]) if v["planned_cost"] > 0 else None,
            "drilled_meters": _r2(v["drilled_meters"]),
            "cost_per_meter": _r2(v["actual_cost"] / v["drilled_meters"]) if v["drilled_meters"] > 0 else None,
        }
        for v in hole_cost_map.values()
        if v["actual_cost"] > 0 or v["planned_cost"] > 0
    ]
    by_drill_hole.sort(key=lambda x: -(x["actual_cost"] or 0))

    # هزینه به تفکیک دستگاه
    eq_cost_map: dict[int, dict[str, Any]] = {}
    for e in expenses:
        if not e.equipment_id:
            continue
        item = eq_cost_map.setdefault(
            e.equipment_id,
            {"equipment_id": e.equipment_id, "code": e.equipment.code, "name": e.equipment.name, "actual_cost": 0.0, "drilled_meters": 0.0},
        )
        item["actual_cost"] += _f(e.amount)
    for r in reports:
        if r.equipment_id in eq_cost_map:
            eq_cost_map[r.equipment_id]["drilled_meters"] += _f(r.drilled_meters)
    by_equipment = [
        {
            **v,
            "actual_cost": _r2(v["actual_cost"]),
            "drilled_meters": _r2(v["drilled_meters"]),
            "cost_per_meter": _r2(v["actual_cost"] / v["drilled_meters"]) if v["drilled_meters"] > 0 else None,
        }
        for v in sorted(eq_cost_map.values(), key=lambda x: -x["actual_cost"])
    ]

    # هزینه به تفکیک پیمانکار
    ct_cost_map: dict[int, dict[str, Any]] = {}
    for e in expenses:
        if not e.contractor_id:
            continue
        item = ct_cost_map.setdefault(
            e.contractor_id,
            {"contractor_id": e.contractor_id, "name": e.contractor.name, "actual_cost": 0.0, "drilled_meters": 0.0},
        )
        item["actual_cost"] += _f(e.amount)
    for r in reports:
        if r.contractor_id in ct_cost_map:
            ct_cost_map[r.contractor_id]["drilled_meters"] += _f(r.drilled_meters)
    by_contractor = [
        {
            **v,
            "actual_cost": _r2(v["actual_cost"]),
            "drilled_meters": _r2(v["drilled_meters"]),
            "cost_per_meter": _r2(v["actual_cost"] / v["drilled_meters"]) if v["drilled_meters"] > 0 else None,
        }
        for v in sorted(ct_cost_map.values(), key=lambda x: -x["actual_cost"])
    ]

    # روند هزینه در طول زمان
    trend_map: dict[str, dict[str, Any]] = {}
    for e in expenses:
        tk, tlbl = _bucket_key(e.date, granularity)
        t = trend_map.setdefault(tk, {"key": tk, "label": tlbl, "amount": 0.0, "count": 0})
        t["amount"] += _f(e.amount)
        t["count"] += 1
    trends = [
        {**trend_map[k], "amount": _r2(trend_map[k]["amount"])}
        for k in sorted(trend_map.keys())
    ]

    currency = projects[0].currency if projects else (tab.type_config or {}).get("default_currency", "تومان")

    return {
        "currency": currency,
        "summary": {
            "total_actual_cost": _r2(total_actual_cost),
            "total_planned_cost": _r2(total_planned_cost),
            "budget_variance": budget_variance,
            "budget_utilization_pct": _r2((total_actual_cost / total_planned_cost) * 100) if total_planned_cost > 0 else None,
            "total_drilled_meters": _r2(total_drilled_meters),
            "cost_per_meter": cost_per_meter,
            "expenses_count": len(expenses),
            "budgets_count": len(budgets),
        },
        "by_category": by_category,
        "by_project": by_project,
        "by_drill_hole": by_drill_hole,
        "by_equipment": by_equipment,
        "by_contractor": by_contractor,
        "trends": trends,
    }


# ── ۵. گزارش‌ساز منعطف با شاخص‌های انتخابی (Section 4) ────────────────────

REPORT_INDICATORS = [
    ("drilled_meters", "متراژ حفاری‌شده (متر)"),
    ("drilling_rate", "نرخ حفاری (متر/ساعت)"),
    ("time_utilization_pct", "بهره‌وری زمانی (٪)"),
    ("downtime_hours", "ساعات توقف"),
    ("core_recovery_pct", "درصد مغزه‌گیری (CR %)"),
    ("rqd_pct", "شاخص کیفیت مغزه (RQD %)"),
    ("total_cost", "هزینه حفاری"),
    ("cost_per_meter", "هزینه به ازای هر متر"),
]


def build_flexible_report(tab, params) -> dict[str, Any]:
    raw_ind = params.get("indicators", "")
    selected_indicators = [x.strip() for x in raw_ind.split(",") if x.strip()] if raw_ind else [k for k, _ in REPORT_INDICATORS]
    valid_codes = {k for k, _ in REPORT_INDICATORS}
    selected_indicators = [k for k in selected_indicators if k in valid_codes] or [k for k, _ in REPORT_INDICATORS]

    dashboard = build_dashboard_analytics(tab, params)
    downtime = build_downtime_analytics(tab, params)
    core = build_core_rqd_analytics(tab, params)
    costs = build_cost_analytics(tab, params)

    f = parse_common_filters(params)
    reports = list(_filter_reports(tab, f).order_by("-date", "-id")[:500])

    # نقشه میانگین RQD و هزینه به ازای هر گمانه برای نمایش غنی‌تر در ردیف‌های گزارش
    hole_rqd = {h["drill_hole_id"]: h["avg_rqd_pct"] for h in core["hole_comparison"]}
    hole_cost = {h["drill_hole_id"]: h["actual_cost"] for h in costs["by_drill_hole"]}
    hole_cpm = {h["drill_hole_id"]: h["cost_per_meter"] for h in costs["by_drill_hole"]}

    rows = []
    for r in reports:
        row: dict[str, Any] = {
            "id": r.id,
            "date": r.date.isoformat(),
            "date_jalali": format_jalali_date(r.date),
            "shift": r.shift_name,
            "project_code": r.drill_hole.project.code,
            "project_name": r.drill_hole.project.name,
            "hole_code": r.drill_hole.hole_code,
            "equipment_code": r.equipment.code,
            "equipment_name": r.equipment.name,
            "contractor": r.contractor.name if r.contractor_id else "—",
            "operator": r.operator_name,
            "start_depth": _f(r.start_depth),
            "end_depth": _f(r.end_depth),
            "status": r.get_status_display(),
        }
        if "drilled_meters" in selected_indicators:
            row["drilled_meters"] = _f(r.drilled_meters)
        if "drilling_rate" in selected_indicators:
            row["drilling_rate"] = _f(r.drilling_rate) if r.drilling_rate is not None else None
        if "time_utilization_pct" in selected_indicators:
            row["time_utilization_pct"] = _f(r.time_utilization_pct) if r.time_utilization_pct is not None else None
        if "downtime_hours" in selected_indicators:
            row["downtime_hours"] = _f(r.downtime_hours)
        if "core_recovery_pct" in selected_indicators:
            row["core_recovery_pct"] = _f(r.core_recovery_pct) if r.core_recovery_pct is not None else None
        if "rqd_pct" in selected_indicators:
            row["rqd_pct"] = hole_rqd.get(r.drill_hole_id)
        if "total_cost" in selected_indicators:
            row["total_cost"] = hole_cost.get(r.drill_hole_id)
        if "cost_per_meter" in selected_indicators:
            row["cost_per_meter"] = hole_cpm.get(r.drill_hole_id)
        rows.append(row)

    return {
        "currency": dashboard["currency"],
        "selected_indicators": selected_indicators,
        "available_indicators": [{"key": k, "label": lbl} for k, lbl in REPORT_INDICATORS],
        "kpis": dashboard["kpis"],
        "downtime_summary": downtime["summary"],
        "core_summary": core["summary"],
        "cost_summary": costs["summary"],
        "rows_count": len(rows),
        "rows": rows,
    }
