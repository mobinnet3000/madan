"""ماژول ۲: تب توقفاتی — ثبت و پایش توقفات خطوط تولید، محدودسازی خطوط، علل خرابی و گزارش‌ساز."""

from __future__ import annotations

from typing import Any

from django.db.models import Q

from machines.tab_modules.base import BaseTabModule

VALID_FAILURE_REASON_SCOPES = ("shared_and_own", "own_only")


class DowntimeTabModule(BaseTabModule):
    key = "downtime"
    label = "تب توقفاتی"
    badge_label = "توقفاتی"
    description = "ثبت و پایش توقفات خطوط و تجهیزات، شیفت‌ها، علل خرابی اختصاصی/مشترک و گزارش‌ساز تحلیلی"
    default_icon = "clipboard-list"
    default_color = "rose"
    order = 20
    capabilities = {
        "dynamic_inputs": False,
        "dynamic_outputs": False,
        "reports": True,
        "cross_tab_source": False,
        "line_scoping": True,
        "failure_reasons": True,
    }

    def default_type_config(self) -> dict[str, Any]:
        return {
            "allowed_line_ids": [],
            "failure_reason_scope": "shared_and_own",
        }

    def validate_type_config(self, tab, config: dict[str, Any] | None) -> dict[str, Any]:
        from machines.models import ProductionLine

        raw = super().validate_type_config(tab, config)
        base = self.default_type_config()

        raw_lines = raw.get("allowed_line_ids", [])
        if raw_lines is None:
            raw_lines = []
        if not isinstance(raw_lines, list):
            raise ValueError("فیلد allowed_line_ids باید لیست شناسه‌های خطوط تولید باشد.")

        cleaned_ids: list[int] = []
        seen: set[int] = set()
        for item in raw_lines:
            try:
                lid = int(item)
            except (TypeError, ValueError):
                raise ValueError(f"شناسه خط تولید «{item}» نامعتبر است.")
            if lid not in seen:
                seen.add(lid)
                cleaned_ids.append(lid)

        if cleaned_ids and getattr(tab, "factory_id", None):
            valid_ids = set(
                ProductionLine.objects.filter(
                    factory_id=tab.factory_id, id__in=cleaned_ids
                ).values_list("id", flat=True)
            )
            invalid = [lid for lid in cleaned_ids if lid not in valid_ids]
            if invalid:
                raise ValueError("برخی خطوط تولید انتخاب‌شده متعلق به این کارخانه نیستند.")

        scope = raw.get("failure_reason_scope") or "shared_and_own"
        if scope not in VALID_FAILURE_REASON_SCOPES:
            raise ValueError(
                f"مقدار failure_reason_scope نامعتبر است؛ مقادیر مجاز: {list(VALID_FAILURE_REASON_SCOPES)}"
            )

        base["allowed_line_ids"] = cleaned_ids
        base["failure_reason_scope"] = scope
        return base

    def sanitize_type_config_for_import(
        self,
        raw_config: dict[str, Any] | None,
        valid_line_ids: set[int] | None = None,
    ) -> dict[str, Any]:
        cfg = self.default_type_config()
        if not isinstance(raw_config, dict):
            return cfg
        vids = valid_line_ids or set()
        raw_lines = raw_config.get("allowed_line_ids") or []
        if isinstance(raw_lines, list):
            cfg["allowed_line_ids"] = [
                int(lid) for lid in raw_lines if isinstance(lid, int) and lid in vids
            ]
        scope = raw_config.get("failure_reason_scope")
        if scope in VALID_FAILURE_REASON_SCOPES:
            cfg["failure_reason_scope"] = scope
        return cfg

    @staticmethod
    def get_allowed_line_ids(tab) -> list[int]:
        cfg = getattr(tab, "type_config", None) or {}
        raw = cfg.get("allowed_line_ids") or []
        out: list[int] = []
        for x in raw:
            try:
                out.append(int(x))
            except (TypeError, ValueError):
                continue
        return out

    @staticmethod
    def get_failure_reason_scope(tab) -> str:
        cfg = getattr(tab, "type_config", None) or {}
        scope = cfg.get("failure_reason_scope")
        return scope if scope in VALID_FAILURE_REASON_SCOPES else "shared_and_own"

    def get_allowed_failure_reasons_qs(self, tab):
        from machines.models import FailureReason

        scope = self.get_failure_reason_scope(tab)
        if scope == "own_only":
            return FailureReason.objects.filter(tab_id=tab.id).order_by("id")
        return FailureReason.objects.filter(Q(tab__isnull=True) | Q(tab_id=tab.id)).order_by("id")

    def get_logs_queryset(self, tab):
        from machines.models import DeviceLog

        qs = DeviceLog.objects.filter(tab_id=tab.id)
        allowed_lines = self.get_allowed_line_ids(tab)
        if allowed_lines:
            qs = qs.filter(line_id__in=allowed_lines)
        return qs

    def get_effective_tab(self, tab):
        from machines.tab_reports import build_downtime_tab_proxy

        return build_downtime_tab_proxy(tab.factory, tab=tab)

    def get_allowed_report_filters(self, tab) -> tuple[str, ...]:
        from machines.tab_reports import ALLOWED_DOWNTIME_FILTERS

        return ALLOWED_DOWNTIME_FILTERS

    def get_report_schema(self, tab) -> dict[str, Any]:
        from machines.tab_reports import ALLOWED_DOWNTIME_FILTERS, build_downtime_tab_proxy

        proxy = build_downtime_tab_proxy(tab.factory, tab=tab)
        return {
            "id": tab.id,
            "key": tab.key,
            "name": tab.name,
            "tab_type": self.key,
            "type_config": tab.type_config or self.default_type_config(),
            "description": tab.description or "گزارش‌ساز و ویجت‌های تب توقفاتی",
            "icon": tab.icon or self.default_icon,
            "color": tab.color or self.default_color,
            "record_type": "daily",
            "line_mode": "required",
            "contractor_mode": "disabled",
            "hour_mode": "disabled",
            "require_line": True,
            "contractor_required": False,
            "order": tab.order,
            "is_active": tab.is_active,
            "allowed_filters": list(ALLOWED_DOWNTIME_FILTERS),
            "inputs": [
                {
                    "id": idx + 1,
                    "key": inp.key,
                    "name": inp.name,
                    "input_type": inp.input_type,
                    "options": inp.options,
                    "unit": inp.unit,
                    "required": False,
                    "order": idx,
                }
                for idx, inp in enumerate(proxy.inputs.all())
            ],
            "outputs": [
                {
                    "id": idx + 1,
                    "key": out.key,
                    "name": out.name,
                    "unit": out.unit,
                    "formula": out.formula,
                    "order": idx,
                }
                for idx, out in enumerate(proxy.outputs.all())
            ],
        }

    def run_report(self, tab, report, params, only_widget_ids=None) -> dict[str, Any]:
        from machines.tab_reports import run_downtime_report

        base_qs = self.get_logs_queryset(tab)
        return run_downtime_report(
            tab.factory,
            report,
            base_qs,
            params,
            only_widget_ids=only_widget_ids,
            tab=tab,
        )

    def get_preview_rows(self, tab, report, params) -> tuple[Any, list[dict[str, Any]]]:
        from machines.tab_reports import (
            ALLOWED_DOWNTIME_FILTERS,
            REPORT_MAX_RECORDS,
            _apply_downtime_params,
            _downtime_rows,
            build_downtime_tab_proxy,
        )

        allowed = set(report.filters) if report.filters else set(ALLOWED_DOWNTIME_FILTERS)
        qs = _apply_downtime_params(
            self.get_logs_queryset(tab).filter(line__factory_id=tab.factory_id),
            params,
            allowed,
        )
        logs = list(
            qs.select_related("line", "shift", "device", "failure_cause")
            .order_by("-date", "-id")[:REPORT_MAX_RECORDS]
        )
        return build_downtime_tab_proxy(tab.factory, tab=tab), _downtime_rows(logs)

    def get_card_stats(self, tab) -> dict[str, Any]:
        qs = self.get_logs_queryset(tab)
        count = qs.count()
        last = qs.order_by("-date", "-id").values_list("date", flat=True).first()
        return {
            "count": count,
            "last_date": last.isoformat() if last else None,
        }

    def export_module_data(self, tab) -> dict[str, Any]:
        from machines.models import FailureReason

        own_reasons = list(
            FailureReason.objects.filter(tab=tab)
            .order_by("id")
            .values_list("title", flat=True)
        )
        return {
            "inputs": [],
            "outputs": [],
            "failure_reasons": own_reasons,
        }

    def import_module_data(
        self,
        tab,
        raw_payload: dict[str, Any],
        valid_line_ids: set[int] | None = None,
    ) -> None:
        from machines.models import FailureReason

        for title in raw_payload.get("failure_reasons") or []:
            t = str(title or "").strip()
            if t and not FailureReason.objects.filter(tab=tab, title=t).exists():
                FailureReason.objects.create(tab=tab, title=t)
