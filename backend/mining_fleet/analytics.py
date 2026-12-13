"""موتور تحلیل ناوگان، چرخه بارگیری و حمل ۶ مرحله‌ای، هماهنگی ناوگان، توقفات، جابه‌جایی مواد و هزینه‌های استخراج."""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta
from typing import Any

from machines.jalali import to_jalali
from machines.models import FactoryTab, FactoryTabRecord
from .models import (
    DailyEquipmentReport,
    EQUIPMENT_CATEGORY_CHOICES,
    FLEET_EXPENSE_CATEGORIES,
    FleetDowntimeRecord,
    FleetOperationalExpense,
    HaulageCycleRecord,
    LOADER_CATEGORIES,
    MaterialMovementRecord,
    MiningEquipment,
    MiningProductionTarget,
)

EQ_CAT_LABELS = dict(EQUIPMENT_CATEGORY_CHOICES)
EXP_CAT_LABELS = dict(FLEET_EXPENSE_CATEGORIES)


def _f(v) -> float:
    return float(v) if v is not None else 0.0


def _r2(v: float | None) -> float | None:
    return round(float(v), 2) if v is not None else None


def _r3(v: float | None) -> float | None:
    return round(float(v), 3) if v is not None else None


def _pint(raw) -> int | None:
    if raw in (None, "", "all"):
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def _pdate(raw) -> date | None:
    if not raw:
        return None
    try:
        return date.fromisoformat(str(raw).strip()[:10])
    except ValueError:
        return None


def parse_fleet_filters(params) -> dict[str, Any]:
    return {
        "equipment_id": _pint(params.get("equipment")),
        "equipment_category": (params.get("equipment_category") or "").strip(),
        "shift_name": (params.get("shift") or "").strip(),
        "operator_name": (params.get("operator") or "").strip(),
        "operating_location_id": _pint(params.get("operating_location")),
        "loading_location_id": _pint(params.get("loading_location")),
        "dumping_location_id": _pint(params.get("dumping_location")),
        "material_id": _pint(params.get("material_category")),
        "date_from": _pdate(params.get("date_from")),
        "date_to": _pdate(params.get("date_to")),
        "granularity": (params.get("granularity") or "daily").strip().lower(),
    }


def _bucket(d: date, granularity: str) -> tuple[str, str]:
    if granularity == "monthly":
        j = to_jalali(d)
        ym = j[:7] if len(j) >= 7 else d.strftime("%Y-%m")
        return ym, ym
    if granularity == "weekly":
        offset = (d.weekday() + 2) % 7
        wk = d - timedelta(days=offset)
        return wk.isoformat(), f"هفته {to_jalali(wk)}"
    return d.isoformat(), to_jalali(d)


def _filter_reports(tab, f: dict[str, Any]):
    qs = (
        DailyEquipmentReport.objects.filter(tab=tab)
        .exclude(status="rejected")
        .select_related("equipment", "assigned_loader", "operating_location", "loading_location", "dumping_location", "material_category")
    )
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["equipment_category"]:
        qs = qs.filter(equipment__category=f["equipment_category"])
    if f["shift_name"]:
        qs = qs.filter(shift_name__iexact=f["shift_name"])
    if f["operator_name"]:
        qs = qs.filter(operator_name__icontains=f["operator_name"])
    if f["operating_location_id"]:
        qs = qs.filter(operating_location_id=f["operating_location_id"])
    if f["loading_location_id"]:
        qs = qs.filter(loading_location_id=f["loading_location_id"])
    if f["dumping_location_id"]:
        qs = qs.filter(dumping_location_id=f["dumping_location_id"])
    if f["material_id"]:
        qs = qs.filter(material_category_id=f["material_id"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


def _filter_cycles(tab, f: dict[str, Any]):
    qs = HaulageCycleRecord.objects.filter(tab=tab).select_related(
        "truck", "loader", "loading_location", "dumping_location", "material_category"
    )
    if f["equipment_id"]:
        qs = qs.filter(truck_id=f["equipment_id"]) | qs.filter(loader_id=f["equipment_id"])
    if f["equipment_category"]:
        qs = qs.filter(truck__category=f["equipment_category"])
    if f["shift_name"]:
        qs = qs.filter(shift_name__iexact=f["shift_name"])
    if f["operator_name"]:
        qs = qs.filter(operator_name__icontains=f["operator_name"])
    if f["loading_location_id"]:
        qs = qs.filter(loading_location_id=f["loading_location_id"])
    if f["dumping_location_id"]:
        qs = qs.filter(dumping_location_id=f["dumping_location_id"])
    if f["material_id"]:
        qs = qs.filter(material_category_id=f["material_id"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


def _filter_downtimes(tab, f: dict[str, Any]):
    qs = FleetDowntimeRecord.objects.filter(tab=tab).select_related("equipment", "category", "operating_location")
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["equipment_category"]:
        qs = qs.filter(equipment__category=f["equipment_category"])
    if f["shift_name"]:
        qs = qs.filter(shift_name__iexact=f["shift_name"])
    if f["operator_name"]:
        qs = qs.filter(operator_name__icontains=f["operator_name"])
    if f["operating_location_id"]:
        qs = qs.filter(operating_location_id=f["operating_location_id"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


def _filter_movements(tab, f: dict[str, Any]):
    qs = (
        MaterialMovementRecord.objects.filter(tab=tab)
        .exclude(approval_status="rejected")
        .select_related("equipment", "loader", "loading_location", "dumping_location", "material_category")
    )
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["equipment_category"]:
        qs = qs.filter(equipment__category=f["equipment_category"])
    if f["shift_name"]:
        qs = qs.filter(shift_name__iexact=f["shift_name"])
    if f["loading_location_id"]:
        qs = qs.filter(loading_location_id=f["loading_location_id"])
    if f["dumping_location_id"]:
        qs = qs.filter(dumping_location_id=f["dumping_location_id"])
    if f["material_id"]:
        qs = qs.filter(material_category_id=f["material_id"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


def _filter_expenses(tab, f: dict[str, Any]):
    qs = (
        FleetOperationalExpense.objects.filter(tab=tab)
        .exclude(approval_status="rejected")
        .select_related("equipment", "operating_location", "material_category")
    )
    if f["equipment_id"]:
        qs = qs.filter(equipment_id=f["equipment_id"])
    if f["equipment_category"]:
        qs = qs.filter(equipment__category=f["equipment_category"])
    if f["shift_name"]:
        qs = qs.filter(shift_name__iexact=f["shift_name"])
    if f["operating_location_id"]:
        qs = qs.filter(operating_location_id=f["operating_location_id"])
    if f["material_id"]:
        qs = qs.filter(material_category_id=f["material_id"])
    if f["date_from"]:
        qs = qs.filter(date__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date__lte=f["date_to"])
    return qs


# ── ۱. تحلیل چرخه بارگیری و حمل (Section C) ──────────────────────────────


def build_cycle_analytics(tab, params) -> dict[str, Any]:
    f = parse_fleet_filters(params)
    all_cycles = list(_filter_cycles(tab, f).order_by("date", "id"))
    valid_cycles = [c for c in all_cycles if c.is_valid_cycle]
    reports = list(_filter_reports(tab, f))

    n = len(valid_cycles)
    total_tonnage = sum((_f(c.payload_tonnage) for c in valid_cycles), 0.0)
    total_cycle_sum = sum((_f(c.total_cycle_min) for c in valid_cycles), 0.0)
    avg_cycle = _r2(total_cycle_sum / n) if n > 0 else None
    avg_payload = _r2(total_tonnage / n) if n > 0 else None

    eff_hours = sum((_f(r.effective_operating_hours) for r in reports if r.equipment.is_hauler), 0.0)
    if eff_hours == 0:
        eff_hours = sum((_f(r.effective_operating_hours) for r in reports), 0.0)
    hauling_productivity = _r2(total_tonnage / eff_hours) if eff_hours > 0 and total_tonnage > 0 else None

    # تفکیک ۶ مرحله چرخه (میانگین دقیقه‌ای و سهم درصدی)
    stage_sums = {
        "queueing_min": sum((_f(c.queueing_min) for c in valid_cycles), 0.0),
        "loading_min": sum((_f(c.loading_min) for c in valid_cycles), 0.0),
        "loaded_haul_min": sum((_f(c.loaded_haul_min) for c in valid_cycles), 0.0),
        "dumping_min": sum((_f(c.dumping_min) for c in valid_cycles), 0.0),
        "empty_return_min": sum((_f(c.empty_return_min) for c in valid_cycles), 0.0),
        "next_cycle_wait_min": sum((_f(c.next_cycle_wait_min) for c in valid_cycles), 0.0),
    }
    stage_meta = [
        ("queueing_min", "۱. صف در نقطه بارگیری", "#e11d48"),
        ("loading_min", "۲. زمان بارگیری", "#d97706"),
        ("loaded_haul_min", "۳. حمل پر", "#0ea5e9"),
        ("dumping_min", "۴. زمان تخلیه", "#8b5cf6"),
        ("empty_return_min", "۵. بازگشت خالی", "#10b981"),
        ("next_cycle_wait_min", "۶. انتظار سیکل بعدی", "#64748b"),
    ]
    total_with_wait = total_cycle_sum + stage_sums["next_cycle_wait_min"]
    stage_distribution = [
        {
            "key": k,
            "label": lbl,
            "color": col,
            "avg_min": _r2(stage_sums[k] / n) if n > 0 else 0.0,
            "total_min": _r2(stage_sums[k]),
            "share_pct": _r2((stage_sums[k] / total_with_wait) * 100) if total_with_wait > 0 else 0.0,
        }
        for k, lbl, col in stage_meta
    ]

    # میانگین چرخه و مقایسه به تفکیک کامیون، مسیر، شیفت و بارگیر
    by_truck_map: dict[int, dict[str, Any]] = {}
    by_route_map: dict[str, dict[str, Any]] = {}
    by_shift_map: dict[str, dict[str, Any]] = {}
    by_loader_map: dict[int, dict[str, Any]] = {}
    source_counts: dict[str, int] = defaultdict(int)

    for c in valid_cycles:
        source_counts[c.data_source] += 1

        t = by_truck_map.setdefault(
            c.truck_id,
            {
                "equipment_id": c.truck_id,
                "code": c.truck.equipment_code,
                "name": c.truck.name,
                "cycles": 0,
                "tonnage": 0.0,
                "total_min": 0.0,
                "queue_min": 0.0,
                "loaded_min": 0.0,
                "empty_min": 0.0,
            },
        )
        t["cycles"] += 1
        t["tonnage"] += _f(c.payload_tonnage)
        t["total_min"] += _f(c.total_cycle_min)
        t["queue_min"] += _f(c.queueing_min)
        t["loaded_min"] += _f(c.loaded_haul_min)
        t["empty_min"] += _f(c.empty_return_min)

        rkey = f"{c.loading_location.name if c.loading_location_id else 'نامشخص'} ← {c.dumping_location.name if c.dumping_location_id else 'نامشخص'}"
        rt = by_route_map.setdefault(rkey, {"route": rkey, "cycles": 0, "tonnage": 0.0, "total_min": 0.0, "loaded_min": 0.0, "empty_min": 0.0})
        rt["cycles"] += 1
        rt["tonnage"] += _f(c.payload_tonnage)
        rt["total_min"] += _f(c.total_cycle_min)
        rt["loaded_min"] += _f(c.loaded_haul_min)
        rt["empty_min"] += _f(c.empty_return_min)

        sh = c.shift_name or "نامشخص"
        s = by_shift_map.setdefault(sh, {"shift": sh, "cycles": 0, "tonnage": 0.0, "total_min": 0.0})
        s["cycles"] += 1
        s["tonnage"] += _f(c.payload_tonnage)
        s["total_min"] += _f(c.total_cycle_min)

        if c.loader_id:
            ld = by_loader_map.setdefault(
                c.loader_id,
                {"equipment_id": c.loader_id, "code": c.loader.equipment_code, "name": c.loader.name, "cycles": 0, "tonnage": 0.0, "loading_min": 0.0, "queue_min": 0.0},
            )
            ld["cycles"] += 1
            ld["tonnage"] += _f(c.payload_tonnage)
            ld["loading_min"] += _f(c.loading_min)
            ld["queue_min"] += _f(c.queueing_min)

    by_truck = [
        {
            **v,
            "tonnage": _r2(v["tonnage"]),
            "avg_cycle_min": _r2(v["total_min"] / v["cycles"]),
            "avg_payload_ton": _r2(v["tonnage"] / v["cycles"]),
            "avg_queue_min": _r2(v["queue_min"] / v["cycles"]),
            "avg_loaded_min": _r2(v["loaded_min"] / v["cycles"]),
            "avg_empty_min": _r2(v["empty_min"] / v["cycles"]),
        }
        for v in sorted(by_truck_map.values(), key=lambda x: -x["tonnage"])
    ]
    by_route = [
        {
            **v,
            "tonnage": _r2(v["tonnage"]),
            "avg_cycle_min": _r2(v["total_min"] / v["cycles"]),
            "avg_loaded_min": _r2(v["loaded_min"] / v["cycles"]),
            "avg_empty_min": _r2(v["empty_min"] / v["cycles"]),
        }
        for v in sorted(by_route_map.values(), key=lambda x: -x["cycles"])
    ]
    by_shift = [
        {**v, "tonnage": _r2(v["tonnage"]), "avg_cycle_min": _r2(v["total_min"] / v["cycles"])}
        for v in sorted(by_shift_map.values(), key=lambda x: -x["cycles"])
    ]
    by_loader = [
        {
            **v,
            "tonnage": _r2(v["tonnage"]),
            "avg_loading_min": _r2(v["loading_min"] / v["cycles"]),
            "avg_queue_min": _r2(v["queue_min"] / v["cycles"]),
        }
        for v in sorted(by_loader_map.values(), key=lambda x: -x["tonnage"])
    ]

    # شناسایی خودکار گلوگاه‌های عملیاتی
    bottlenecks = []
    if n > 0 and total_cycle_sum > 0:
        q_share = (stage_sums["queueing_min"] / total_cycle_sum) * 100
        l_share = (stage_sums["loading_min"] / total_cycle_sum) * 100
        d_share = (stage_sums["dumping_min"] / total_cycle_sum) * 100
        if q_share >= 18:
            bottlenecks.append({
                "severity": "high",
                "title": "صف طولانی کامیون‌ها در نقطه بارگیری",
                "detail": f"سهم زمان صف {q_share:.1f}٪ از کل چرخه است (میانگین {stage_sums['queueing_min']/n:.1f} دقیقه)؛ نشانه احتمال مازاد کامیون یا کندی بارگیری است.",
            })
        if l_share >= 25:
            bottlenecks.append({
                "severity": "medium",
                "title": "سهم بالای زمان بارگیری در چرخه",
                "detail": f"زمان بارگیری {l_share:.1f}٪ از کل چرخه را تشکیل می‌دهد (میانگین {stage_sums['loading_min']/n:.1f} دقیقه).",
            })
        if d_share >= 15:
            bottlenecks.append({
                "severity": "medium",
                "title": "کندی در نقطه تخلیه",
                "detail": f"زمان تخلیه {d_share:.1f}٪ از چرخه (میانگین {stage_sums['dumping_min']/n:.1f} دقیقه) است.",
            })
        if stage_sums["empty_return_min"] > stage_sums["loaded_haul_min"] * 1.05 and stage_sums["loaded_haul_min"] > 0:
            bottlenecks.append({
                "severity": "medium",
                "title": "طولانی بودن زمان بازگشت خالی نسبت به حمل پر",
                "detail": "میانگین بازگشت خالی از حمل پر بیشتر است؛ وضعیت جاده‌ها، ترافیک یا توقف‌های حین مسیر بررسی شود.",
            })

    return {
        "summary": {
            "total_cycles": len(all_cycles),
            "valid_cycles": n,
            "total_tonnage": _r2(total_tonnage),
            "avg_cycle_min": avg_cycle,
            "avg_payload_ton": avg_payload,
            "hauling_productivity_tph": hauling_productivity,
            "manual_cycles_count": source_counts.get("manual", 0),
            "telemetry_cycles_count": n - source_counts.get("manual", 0),
        },
        "stage_distribution": stage_distribution,
        "by_truck": by_truck,
        "by_route": by_route,
        "by_shift": by_shift,
        "by_loader": by_loader,
        "bottlenecks": bottlenecks,
    }


# ── ۲. هماهنگی بارگیری و حمل (Section D) ──────────────────────────────────


def build_coordination_analytics(tab, params) -> dict[str, Any]:
    f = parse_fleet_filters(params)
    equipments = list(MiningEquipment.objects.filter(tab=tab, is_archived=False).select_related("assigned_loader", "operating_location", "equipment_group"))
    reports = list(_filter_reports(tab, f))
    cycles = list(_filter_cycles(tab, f).filter(is_valid_cycle=True))

    loaders = [e for e in equipments if e.is_loader]
    haulers = [e for e in equipments if e.is_hauler]

    loader_rows = []
    for ld in loaders:
        assigned_trucks = [h for h in haulers if h.assigned_loader_id == ld.id]
        ld_reports = [r for r in reports if r.equipment_id == ld.id]
        paired_reports = [r for r in reports if r.assigned_loader_id == ld.id]
        ld_cycles = [c for c in cycles if c.loader_id == ld.id]

        tonnage_from_cycles = sum((_f(c.payload_tonnage) for c in ld_cycles), 0.0)
        tonnage_from_reports = sum((_f(r.transported_tonnage) for r in ld_reports), 0.0)
        tonnage = tonnage_from_reports if tonnage_from_reports > 0 else tonnage_from_cycles

        sched_h = sum((_f(r.scheduled_hours) for r in ld_reports), 0.0)
        eff_h = sum((_f(r.effective_operating_hours) for r in ld_reports), 0.0)
        dt_h = sum((_f(r.total_downtime_hours) for r in ld_reports), 0.0)
        loader_idle_h = max(sched_h - eff_h - dt_h, 0.0)
        utilization_pct = _r2((eff_h / sched_h) * 100) if sched_h > 0 else None

        avg_truck_wait = (
            _r2(sum((_f(c.queueing_min) for c in ld_cycles), 0.0) / len(ld_cycles))
            if ld_cycles
            else (
                _r2(sum((_f(r.avg_truck_waiting_time_min) for r in ld_reports if r.avg_truck_waiting_time_min is not None), 0.0) / max(1, sum(1 for r in ld_reports if r.avg_truck_waiting_time_min is not None)))
                if any(r.avg_truck_waiting_time_min is not None for r in ld_reports)
                else None
            )
        )

        # مقایسه ظرفیت بارگیری با ظرفیت حمل ناوگان متصل (Match Factor تقریبی)
        loader_cap = _f(ld.nominal_hourly_capacity_tph)
        haul_cap = sum((_f(t.nominal_hourly_capacity_tph) for t in assigned_trucks), 0.0)
        match_ratio = _r2(haul_cap / loader_cap) if loader_cap > 0 and haul_cap > 0 else None

        if match_ratio is not None:
            if match_ratio < 0.85:
                balance_status = "under_trucked"
                balance_label = "کمبود کامیون (بارگیر بیکار)"
            elif match_ratio > 1.15:
                balance_status = "over_trucked"
                balance_label = "مازاد کامیون (صف در بارگیری)"
            else:
                balance_status = "balanced"
                balance_label = "متعادل"
        elif avg_truck_wait is not None and avg_truck_wait > 5:
            balance_status = "over_trucked"
            balance_label = "احتمال صف کامیون"
        elif loader_idle_h > 2 and len(assigned_trucks) == 0:
            balance_status = "under_trucked"
            balance_label = "بدون کامیون متصل"
        else:
            balance_status = "unknown"
            balance_label = "نیازمند تکمیل ظرفیت اسمی"

        loader_rows.append({
            "loader_id": ld.id,
            "code": ld.equipment_code,
            "name": ld.name,
            "category_display": ld.get_category_display(),
            "location": ld.operating_location.name if ld.operating_location_id else "—",
            "assigned_trucks_count": len(assigned_trucks),
            "assigned_trucks": [{"id": t.id, "code": t.equipment_code, "name": t.name} for t in assigned_trucks],
            "transported_tonnage": _r2(tonnage),
            "paired_reports_count": len(paired_reports),
            "avg_truck_waiting_min": avg_truck_wait,
            "loader_idle_hours": _r2(loader_idle_h),
            "utilization_pct": utilization_pct,
            "loader_capacity_tph": _r2(loader_cap) if loader_cap > 0 else None,
            "haul_capacity_tph": _r2(haul_cap) if haul_cap > 0 else None,
            "capacity_match_ratio": match_ratio,
            "balance_status": balance_status,
            "balance_label": balance_label,
        })

    # بهره‌وری به تفکیک محدوده کاری و شیفت
    area_map: dict[str, dict[str, Any]] = {}
    shift_map: dict[str, dict[str, Any]] = {}
    for r in reports:
        aname = r.operating_location.name if r.operating_location_id else "بدون محدوده"
        a = area_map.setdefault(aname, {"area": aname, "tonnage": 0.0, "effective_hours": 0.0, "scheduled_hours": 0.0, "reports": 0})
        a["tonnage"] += _f(r.transported_tonnage)
        a["effective_hours"] += _f(r.effective_operating_hours)
        a["scheduled_hours"] += _f(r.scheduled_hours)
        a["reports"] += 1

        sh = r.shift_name or "نامشخص"
        s = shift_map.setdefault(sh, {"shift": sh, "tonnage": 0.0, "effective_hours": 0.0, "scheduled_hours": 0.0, "reports": 0})
        s["tonnage"] += _f(r.transported_tonnage)
        s["effective_hours"] += _f(r.effective_operating_hours)
        s["scheduled_hours"] += _f(r.scheduled_hours)
        s["reports"] += 1

    by_area = [
        {
            **v,
            "tonnage": _r2(v["tonnage"]),
            "productivity_tph": _r2(v["tonnage"] / v["effective_hours"]) if v["effective_hours"] > 0 else 0.0,
            "utilization_pct": _r2((v["effective_hours"] / v["scheduled_hours"]) * 100) if v["scheduled_hours"] > 0 else 0.0,
        }
        for v in sorted(area_map.values(), key=lambda x: -x["tonnage"])
    ]
    by_shift = [
        {
            **v,
            "tonnage": _r2(v["tonnage"]),
            "productivity_tph": _r2(v["tonnage"] / v["effective_hours"]) if v["effective_hours"] > 0 else 0.0,
            "utilization_pct": _r2((v["effective_hours"] / v["scheduled_hours"]) * 100) if v["scheduled_hours"] > 0 else 0.0,
        }
        for v in sorted(shift_map.values(), key=lambda x: -x["tonnage"])
    ]

    return {
        "loaders": loader_rows,
        "by_area": by_area,
        "by_shift": by_shift,
    }


# ── ۳. تحلیل توقفات ناوگان + Availability جدا از Utilization (Section E) ─


def build_downtime_analytics(tab, params) -> dict[str, Any]:
    f = parse_fleet_filters(params)
    granularity = f["granularity"] if f["granularity"] in ("daily", "weekly", "monthly") else "daily"

    dts = list(_filter_downtimes(tab, f).order_by("date", "id"))
    reports = list(_filter_reports(tab, f))

    by_reason: dict[int, dict[str, Any]] = {}
    by_eq: dict[int, dict[str, Any]] = {}
    by_eq_cat: dict[str, dict[str, Any]] = {}
    by_shift: dict[str, dict[str, Any]] = {}
    by_operator: dict[str, dict[str, Any]] = {}
    by_location: dict[str, dict[str, Any]] = {}
    trend_map: dict[str, dict[str, Any]] = {}

    total_dt = 0.0
    planned_dt = 0.0
    unplanned_dt = 0.0

    for rec in dts:
        h = _f(rec.duration_hours)
        total_dt += h
        if rec.category.is_planned:
            planned_dt += h
        else:
            unplanned_dt += h

        r = by_reason.setdefault(
            rec.category_id,
            {"category_id": rec.category_id, "name": rec.category.name, "color": rec.category.color, "is_planned": rec.category.is_planned, "hours": 0.0, "count": 0},
        )
        r["hours"] += h
        r["count"] += 1

        eq = by_eq.setdefault(rec.equipment_id, {"equipment_id": rec.equipment_id, "code": rec.equipment.equipment_code, "name": rec.equipment.name, "hours": 0.0, "count": 0})
        eq["hours"] += h
        eq["count"] += 1

        ec = by_eq_cat.setdefault(rec.equipment.category, {"category": rec.equipment.category, "label": EQ_CAT_LABELS.get(rec.equipment.category, rec.equipment.category), "hours": 0.0, "count": 0})
        ec["hours"] += h
        ec["count"] += 1

        sh = by_shift.setdefault(rec.shift_name or "نامشخص", {"shift": rec.shift_name or "نامشخص", "hours": 0.0, "count": 0})
        sh["hours"] += h
        sh["count"] += 1

        op = by_operator.setdefault(rec.operator_name or "نامشخص", {"operator": rec.operator_name or "نامشخص", "hours": 0.0, "count": 0})
        op["hours"] += h
        op["count"] += 1

        loc_name = rec.operating_location.name if rec.operating_location_id else "نامشخص"
        lc = by_location.setdefault(loc_name, {"location": loc_name, "hours": 0.0, "count": 0})
        lc["hours"] += h
        lc["count"] += 1

        tk, tlbl = _bucket(rec.date, granularity)
        t = trend_map.setdefault(tk, {"key": tk, "label": tlbl, "planned_hours": 0.0, "unplanned_hours": 0.0, "total_hours": 0.0})
        t["total_hours"] += h
        if rec.category.is_planned:
            t["planned_hours"] += h
        else:
            t["unplanned_hours"] += h

    # Availability و Utilization کاملاً جداگانه به ازای هر تجهیز (از گزارش‌های عملکرد)
    eq_kpi_map: dict[int, dict[str, Any]] = {}
    for rep in reports:
        e = eq_kpi_map.setdefault(
            rep.equipment_id,
            {"equipment_id": rep.equipment_id, "code": rep.equipment.equipment_code, "name": rep.equipment.name, "scheduled": 0.0, "effective": 0.0, "downtime": 0.0, "planned_dt": 0.0, "unplanned_dt": 0.0},
        )
        e["scheduled"] += _f(rep.scheduled_hours)
        e["effective"] += _f(rep.effective_operating_hours)
        e["downtime"] += _f(rep.total_downtime_hours)
        e["planned_dt"] += _f(rep.planned_maintenance_hours)
        e["unplanned_dt"] += _f(rep.unplanned_downtime_hours)

    equipment_availability_utilization = [
        {
            "equipment_id": v["equipment_id"],
            "code": v["code"],
            "name": v["name"],
            "scheduled_hours": _r2(v["scheduled"]),
            "effective_hours": _r2(v["effective"]),
            "downtime_hours": _r2(v["downtime"]),
            "availability_pct": _r2(((v["scheduled"] - v["downtime"]) / v["scheduled"]) * 100) if v["scheduled"] > 0 else 0.0,
            "utilization_pct": _r2((v["effective"] / v["scheduled"]) * 100) if v["scheduled"] > 0 else 0.0,
        }
        for v in sorted(eq_kpi_map.values(), key=lambda x: -x["downtime"])
    ]

    tot_sched = sum((_f(r.scheduled_hours) for r in reports), 0.0)
    tot_eff = sum((_f(r.effective_operating_hours) for r in reports), 0.0)
    tot_rep_dt = sum((_f(r.total_downtime_hours) for r in reports), 0.0)

    return {
        "summary": {
            "categorized_downtime_hours": _r2(total_dt),
            "report_total_downtime_hours": _r2(tot_rep_dt),
            "planned_downtime_hours": _r2(planned_dt),
            "unplanned_downtime_hours": _r2(unplanned_dt),
            "incidents_count": len(dts),
            "fleet_availability_pct": _r2(((tot_sched - tot_rep_dt) / tot_sched) * 100) if tot_sched > 0 else None,
            "fleet_utilization_pct": _r2((tot_eff / tot_sched) * 100) if tot_sched > 0 else None,
        },
        "by_reason": [
            {**v, "hours": _r2(v["hours"]), "share_pct": _r2((v["hours"] / total_dt) * 100) if total_dt > 0 else 0.0}
            for v in sorted(by_reason.values(), key=lambda x: -x["hours"])
        ],
        "most_frequent_failures": [
            {**v, "hours": _r2(v["hours"])}
            for v in sorted(by_reason.values(), key=lambda x: (-x["count"], -x["hours"]))[:6]
        ],
        "by_equipment": [{**v, "hours": _r2(v["hours"])} for v in sorted(by_eq.values(), key=lambda x: -x["hours"])],
        "by_equipment_category": [{**v, "hours": _r2(v["hours"])} for v in sorted(by_eq_cat.values(), key=lambda x: -x["hours"])],
        "by_shift": [{**v, "hours": _r2(v["hours"])} for v in sorted(by_shift.values(), key=lambda x: -x["hours"])],
        "by_operator": [{**v, "hours": _r2(v["hours"])} for v in sorted(by_operator.values(), key=lambda x: -x["hours"])],
        "by_location": [{**v, "hours": _r2(v["hours"])} for v in sorted(by_location.values(), key=lambda x: -x["hours"])],
        "trend": [
            {
                **trend_map[k],
                "planned_hours": _r2(trend_map[k]["planned_hours"]),
                "unplanned_hours": _r2(trend_map[k]["unplanned_hours"]),
                "total_hours": _r2(trend_map[k]["total_hours"]),
            }
            for k in sorted(trend_map.keys())
        ],
        "equipment_availability_utilization": equipment_availability_utilization,
    }


# ── ۴. جابه‌جایی مواد و نسبت باطله‌برداری (Section F) ────────────────────


def build_material_analytics(tab, params) -> dict[str, Any]:
    f = parse_fleet_filters(params)
    movements = list(_filter_movements(tab, f).order_by("date", "id"))
    reports = list(_filter_reports(tab, f))
    targets = list(MiningProductionTarget.objects.filter(tab=tab).select_related("material_category", "operating_location"))

    # اگر رکورد جابه‌جایی مستقیم ثبت شده از آن استفاده می‌کنیم، وگرنه گزارش‌های عملکرد دارای ماده را تجمیع می‌کنیم
    use_movements = len(movements) > 0

    ore_t = 0.0
    waste_t = 0.0
    low_grade_t = 0.0
    other_t = 0.0
    total_t = 0.0

    by_loading: dict[str, float] = defaultdict(float)
    by_dumping: dict[str, float] = defaultdict(float)
    by_dest: dict[str, float] = defaultdict(float)
    by_shift: dict[str, float] = defaultdict(float)
    by_eq: dict[str, float] = defaultdict(float)

    items = movements if use_movements else [r for r in reports if _f(r.transported_tonnage) > 0 and r.material_category_id]
    for it in items:
        ton = _f(it.tonnage if use_movements else it.transported_tonnage)
        cls = it.material_category.classification if it.material_category_id else "other"
        total_t += ton
        if cls == "ore":
            ore_t += ton
        elif cls == "waste":
            waste_t += ton
        elif cls == "low_grade_ore":
            low_grade_t += ton
        else:
            other_t += ton

        by_loading[it.loading_location.name if it.loading_location_id else "نامشخص"] += ton
        by_dumping[it.dumping_location.name if it.dumping_location_id else "نامشخص"] += ton
        dest = getattr(it, "destination", "") or (it.dumping_location.name if it.dumping_location_id else "نامشخص")
        by_dest[dest] += ton
        by_shift[it.shift_name or "نامشخص"] += ton
        by_eq[f"{it.equipment.equipment_code} — {it.equipment.name}"] += ton

    stripping_ratio = _r3(waste_t / ore_t) if ore_t > 0 else None
    planned_tonnage = sum((_f(t.planned_tonnage) for t in targets), 0.0)
    plan_achievement = _r2((total_t / planned_tonnage) * 100) if planned_tonnage > 0 else None

    return {
        "data_origin": "material_movements" if use_movements else "daily_reports_fallback",
        "summary": {
            "total_tonnage": _r2(total_t),
            "ore_tonnage": _r2(ore_t),
            "waste_tonnage": _r2(waste_t),
            "low_grade_ore_tonnage": _r2(low_grade_t),
            "other_tonnage": _r2(other_t),
            "stripping_ratio": stripping_ratio,
            "planned_tonnage": _r2(planned_tonnage),
            "plan_achievement_pct": plan_achievement,
        },
        "by_loading_location": [{"label": k, "tonnage": _r2(v)} for k, v in sorted(by_loading.items(), key=lambda x: -x[1])],
        "by_dumping_location": [{"label": k, "tonnage": _r2(v)} for k, v in sorted(by_dumping.items(), key=lambda x: -x[1])],
        "by_destination": [{"label": k, "tonnage": _r2(v)} for k, v in sorted(by_dest.items(), key=lambda x: -x[1])],
        "by_shift": [{"label": k, "tonnage": _r2(v)} for k, v in sorted(by_shift.items(), key=lambda x: -x[1])],
        "by_equipment": [{"label": k, "tonnage": _r2(v)} for k, v in sorted(by_eq.items(), key=lambda x: -x[1])],
    }


# ── ۵. تحلیل هزینه‌های عملیاتی و اتصال بدون شمارش مضاعف به مدیریت دارایی‌ها (Section G) ──


def _asset_management_reference_summary(tab: FactoryTab, f: dict[str, Any]) -> dict[str, Any]:
    """خلاصه فقط-خواندنی هزینه‌های ثبت‌شده در تب‌های مدیریت دارایی‌ها (ExOAnbar) برای جلوگیری از شمارش مضاعف."""
    asset_tabs = list(
        FactoryTab.objects.filter(factory_id=tab.factory_id, parent__key="asset-management", is_active=True)
    )
    if not asset_tabs:
        return {"connected_tabs": [], "matched_records_count": 0, "matched_total_amount": 0.0}

    eq_codes = set()
    for eq in MiningEquipment.objects.filter(tab=tab, is_archived=False):
        if eq.asset_cost_center_code:
            eq_codes.add(eq.asset_cost_center_code.strip().lower())
        eq_codes.add(eq.equipment_code.strip().lower())

    qs = FactoryTabRecord.objects.filter(tab__in=asset_tabs)
    if f["date_from"]:
        qs = qs.filter(date_from__gte=f["date_from"])
    if f["date_to"]:
        qs = qs.filter(date_from__lte=f["date_to"])

    matched_count = 0
    matched_sum = 0.0
    if eq_codes:
        for rec in qs.only("id", "inputs", "outputs")[:2000]:
            inps = rec.inputs or {}
            outs = rec.outputs or {}
            code_val = str(inps.get("code") or "").strip().lower()
            if code_val and code_val in eq_codes:
                matched_count += 1
                try:
                    matched_sum += float(outs.get("sum") or 0)
                except (TypeError, ValueError):
                    pass

    return {
        "connected_tabs": [{"id": t.id, "name": t.name, "key": t.key} for t in asset_tabs],
        "matched_records_count": matched_count,
        "matched_total_amount": _r2(matched_sum),
    }


def build_cost_analytics(tab, params) -> dict[str, Any]:
    f = parse_fleet_filters(params)
    granularity = f["granularity"] if f["granularity"] in ("daily", "weekly", "monthly") else "monthly"

    all_expenses = list(_filter_expenses(tab, f).order_by("date", "id"))
    # جلوگیری از شمارش مضاعف: هزینه‌هایی که already_in_asset_management=True هستند از جمع خالص جدا می‌شوند
    applicable_expenses = [e for e in all_expenses if not e.already_in_asset_management]
    excluded_dup_amount = sum((_f(e.amount) for e in all_expenses if e.already_in_asset_management), 0.0)

    reports = list(_filter_reports(tab, f))
    mat_analytics = build_material_analytics(tab, params)
    total_tonnage = _f(mat_analytics["summary"]["total_tonnage"])
    ore_tonnage = _f(mat_analytics["summary"]["ore_tonnage"])
    total_fuel = sum((_f(r.fuel_consumption_liters) for r in reports), 0.0)
    if total_fuel == 0:
        total_fuel = sum((_f(e.fuel_liters) for e in applicable_expenses if e.fuel_liters), 0.0)

    total_cost = sum((_f(e.amount) for e in applicable_expenses), 0.0)
    targets = list(MiningProductionTarget.objects.filter(tab=tab))
    planned_cost = sum((_f(t.planned_cost) for t in targets), 0.0)

    cost_per_ton = _r2(total_cost / total_tonnage) if total_tonnage > 0 else None
    cost_per_ore_ton = _r2(total_cost / ore_tonnage) if ore_tonnage > 0 else None
    fuel_per_ton = _r3(total_fuel / total_tonnage) if total_tonnage > 0 and total_fuel > 0 else None

    by_cat: dict[str, float] = defaultdict(float)
    by_eq: dict[str, float] = defaultdict(float)
    by_eq_cat: dict[str, float] = defaultdict(float)
    by_loc: dict[str, float] = defaultdict(float)
    by_shift: dict[str, float] = defaultdict(float)
    by_mat: dict[str, float] = defaultdict(float)
    trend_map: dict[str, dict[str, Any]] = {}

    for e in applicable_expenses:
        amt = _f(e.amount)
        by_cat[e.category] += amt
        if e.equipment_id:
            by_eq[f"{e.equipment.equipment_code} — {e.equipment.name}"] += amt
            by_eq_cat[EQ_CAT_LABELS.get(e.equipment.category, e.equipment.category)] += amt
        else:
            by_eq["هزینه عمومی / تسهیم‌شده ناوگان"] += amt
        by_loc[e.operating_location.name if e.operating_location_id else "کل معدن"] += amt
        by_shift[e.shift_name or "بدون شیفت"] += amt
        by_mat[e.material_category.name if e.material_category_id else "عمومی"] += amt
        tk, tlbl = _bucket(e.date, granularity)
        t = trend_map.setdefault(tk, {"key": tk, "label": tlbl, "amount": 0.0})
        t["amount"] += amt

    currency = (tab.type_config or {}).get("default_currency", "تومان")
    asset_ref = _asset_management_reference_summary(tab, f)

    return {
        "currency": currency,
        "summary": {
            "total_applicable_cost": _r2(total_cost),
            "excluded_asset_duplicate_cost": _r2(excluded_dup_amount),
            "planned_cost": _r2(planned_cost),
            "budget_variance": _r2(total_cost - planned_cost) if planned_cost > 0 else None,
            "total_tonnage": _r2(total_tonnage),
            "ore_tonnage": _r2(ore_tonnage),
            "cost_per_ton": cost_per_ton,
            "cost_per_ore_ton": cost_per_ore_ton,
            "total_fuel_liters": _r2(total_fuel),
            "fuel_per_ton": fuel_per_ton,
        },
        "asset_management_reference": asset_ref,
        "by_category": [
            {"category": k, "label": EXP_CAT_LABELS.get(k, k), "amount": _r2(v), "share_pct": _r2((v / total_cost) * 100) if total_cost > 0 else 0.0}
            for k, v in sorted(by_cat.items(), key=lambda x: -x[1])
        ],
        "by_equipment": [{"label": k, "amount": _r2(v)} for k, v in sorted(by_eq.items(), key=lambda x: -x[1])],
        "by_equipment_category": [{"label": k, "amount": _r2(v)} for k, v in sorted(by_eq_cat.items(), key=lambda x: -x[1])],
        "by_location": [{"label": k, "amount": _r2(v)} for k, v in sorted(by_loc.items(), key=lambda x: -x[1])],
        "by_shift": [{"label": k, "amount": _r2(v)} for k, v in sorted(by_shift.items(), key=lambda x: -x[1])],
        "by_material": [{"label": k, "amount": _r2(v)} for k, v in sorted(by_mat.items(), key=lambda x: -x[1])],
        "trends": [{**trend_map[k], "amount": _r2(trend_map[k]["amount"])} for k in sorted(trend_map.keys())],
    }


# ── ۶. داشبورد مدیریت استخراج و ناوگان (Section H — تمام ۱۳ KPI) ──────────


def build_dashboard_analytics(tab, params) -> dict[str, Any]:
    f = parse_fleet_filters(params)
    granularity = f["granularity"] if f["granularity"] in ("daily", "weekly", "monthly") else "daily"

    equipments = list(MiningEquipment.objects.filter(tab=tab, is_archived=False))
    reports = list(_filter_reports(tab, f).order_by("date", "id"))
    cycles_ana = build_cycle_analytics(tab, params)
    dt_ana = build_downtime_analytics(tab, params)
    mat_ana = build_material_analytics(tab, params)
    cost_ana = build_cost_analytics(tab, params)

    active_units = sum(1 for e in equipments if e.status in ("active", "operating"))

    # روند تاریخی تناژ، بهره‌برداری و توقف
    trend_map: dict[str, dict[str, Any]] = {}
    for r in reports:
        tk, tlbl = _bucket(r.date, granularity)
        b = trend_map.setdefault(
            tk,
            {"key": tk, "label": tlbl, "tonnage": 0.0, "downtime_hours": 0.0, "scheduled_hours": 0.0, "effective_hours": 0.0, "fuel_liters": 0.0},
        )
        b["tonnage"] += _f(r.transported_tonnage)
        b["downtime_hours"] += _f(r.total_downtime_hours)
        b["scheduled_hours"] += _f(r.scheduled_hours)
        b["effective_hours"] += _f(r.effective_operating_hours)
        b["fuel_liters"] += _f(r.fuel_consumption_liters)

    trends = []
    for k in sorted(trend_map.keys()):
        b = trend_map[k]
        trends.append({
            "key": b["key"],
            "label": b["label"],
            "tonnage": _r2(b["tonnage"]),
            "downtime_hours": _r2(b["downtime_hours"]),
            "availability_pct": _r2(((b["scheduled_hours"] - b["downtime_hours"]) / b["scheduled_hours"]) * 100) if b["scheduled_hours"] > 0 else 0.0,
            "utilization_pct": _r2((b["effective_hours"] / b["scheduled_hours"]) * 100) if b["scheduled_hours"] > 0 else 0.0,
            "fuel_liters": _r2(b["fuel_liters"]),
        })

    return {
        "currency": cost_ana["currency"],
        "kpis": {
            "total_material_moved": mat_ana["summary"]["total_tonnage"],
            "total_ore_tonnage": mat_ana["summary"]["ore_tonnage"],
            "total_waste_tonnage": mat_ana["summary"]["waste_tonnage"],
            "low_grade_ore_tonnage": mat_ana["summary"]["low_grade_ore_tonnage"],
            "stripping_ratio": mat_ana["summary"]["stripping_ratio"],
            "active_equipment_units": active_units,
            "total_equipment_units": len(equipments),
            "fleet_availability_pct": dt_ana["summary"]["fleet_availability_pct"],
            "fleet_utilization_pct": dt_ana["summary"]["fleet_utilization_pct"],
            "total_equipment_downtime": dt_ana["summary"]["report_total_downtime_hours"] or dt_ana["summary"]["categorized_downtime_hours"],
            "avg_haulage_cycle_min": cycles_ana["summary"]["avg_cycle_min"],
            "avg_payload_ton": cycles_ana["summary"]["avg_payload_ton"],
            "total_hauling_cycles": cycles_ana["summary"]["valid_cycles"] or sum(r.cycles_count for r in reports),
            "fuel_per_ton": cost_ana["summary"]["fuel_per_ton"],
            "mining_cost_per_ton": cost_ana["summary"]["cost_per_ton"],
            "planned_tonnage": mat_ana["summary"]["planned_tonnage"],
            "plan_achievement_pct": mat_ana["summary"]["plan_achievement_pct"],
            "total_operational_cost": cost_ana["summary"]["total_applicable_cost"],
        },
        "trends": trends,
        "stage_distribution": cycles_ana["stage_distribution"],
        "bottlenecks": cycles_ana["bottlenecks"],
        "by_equipment_category": dt_ana["by_equipment_category"],
    }


# ── ۷. گزارش‌ساز منعطف (Section 4) ───────────────────────────────────────

FLEET_REPORT_INDICATORS = [
    ("transported_tonnage", "تناژ جابه‌جاشده (تن)"),
    ("cycles_count", "تعداد سیکل"),
    ("avg_payload_ton", "میانگین بار هر سیکل (تن)"),
    ("productivity_tph", "بهره‌وری ساعتی (تن/ساعت)"),
    ("availability_pct", "دسترس‌پذیری Availability (%)"),
    ("utilization_pct", "بهره‌برداری Utilization (%)"),
    ("total_downtime_hours", "مجموع توقف (ساعت)"),
    ("fuel_consumption_liters", "مصرف سوخت (لیتر)"),
    ("fuel_per_ton", "سوخت به ازای هر تن (لیتر/تن)"),
]


def build_flexible_report(tab, params) -> dict[str, Any]:
    raw_ind = params.get("indicators", "")
    valid_keys = {k for k, _ in FLEET_REPORT_INDICATORS}
    selected = [x.strip() for x in raw_ind.split(",") if x.strip() in valid_keys] if raw_ind else [k for k, _ in FLEET_REPORT_INDICATORS]
    if not selected:
        selected = [k for k, _ in FLEET_REPORT_INDICATORS]

    dashboard = build_dashboard_analytics(tab, params)
    f = parse_fleet_filters(params)
    reports = list(_filter_reports(tab, f).order_by("-date", "-id")[:500])

    rows = []
    for r in reports:
        row: dict[str, Any] = {
            "id": r.id,
            "date_jalali": to_jalali(r.date),
            "shift": r.shift_name,
            "equipment_code": r.equipment.equipment_code,
            "equipment_name": r.equipment.name,
            "equipment_category": r.equipment.get_category_display(),
            "operator": r.operator_name,
            "location": r.operating_location.name if r.operating_location_id else "—",
            "loading_point": r.loading_location.name if r.loading_location_id else "—",
            "dumping_point": r.dumping_location.name if r.dumping_location_id else "—",
            "material": r.material_category.name if r.material_category_id else "—",
            "data_source": r.get_data_source_display(),
            "status": r.get_status_display(),
        }
        if "transported_tonnage" in selected:
            row["transported_tonnage"] = _f(r.transported_tonnage)
        if "cycles_count" in selected:
            row["cycles_count"] = r.cycles_count
        if "avg_payload_ton" in selected:
            row["avg_payload_ton"] = _f(r.avg_payload_ton) if r.avg_payload_ton is not None else None
        if "productivity_tph" in selected:
            row["productivity_tph"] = _f(r.productivity_tph) if r.productivity_tph is not None else None
        if "availability_pct" in selected:
            row["availability_pct"] = _f(r.availability_pct) if r.availability_pct is not None else None
        if "utilization_pct" in selected:
            row["utilization_pct"] = _f(r.utilization_pct) if r.utilization_pct is not None else None
        if "total_downtime_hours" in selected:
            row["total_downtime_hours"] = _f(r.total_downtime_hours)
        if "fuel_consumption_liters" in selected:
            row["fuel_consumption_liters"] = _f(r.fuel_consumption_liters)
        if "fuel_per_ton" in selected:
            row["fuel_per_ton"] = _f(r.fuel_per_ton) if r.fuel_per_ton is not None else None
        rows.append(row)

    return {
        "currency": dashboard["currency"],
        "selected_indicators": selected,
        "available_indicators": [{"key": k, "label": lbl} for k, lbl in FLEET_REPORT_INDICATORS],
        "kpis": dashboard["kpis"],
        "rows_count": len(rows),
        "rows": rows,
    }
