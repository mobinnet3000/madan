"""ماژول ۱: تب ساده — همان سیستم تب داینامیک با ورودی‌ها، خروجی‌های فرمولی و رکوردها."""

from __future__ import annotations

import copy
from typing import Any

from machines.tab_modules.base import BaseTabModule


class SimpleTabModule(BaseTabModule):
    key = "simple"
    label = "تب ساده"
    badge_label = "ساده"
    description = "تب داینامیک با فرم ورودی دلخواه، خروجی‌های فرمولی، رکوردهای روزانه/بازه‌ای و گزارش‌ساز"
    default_icon = "layers"
    default_color = "slate"
    order = 10
    capabilities = {
        "dynamic_inputs": True,
        "dynamic_outputs": True,
        "reports": True,
        "cross_tab_source": True,
        "line_scoping": False,
        "failure_reasons": False,
    }

    def get_effective_tab(self, tab):
        return tab

    def get_allowed_report_filters(self, tab) -> tuple[str, ...]:
        from machines.tab_reports import ALLOWED_REPORT_FILTERS

        return ALLOWED_REPORT_FILTERS

    def get_report_schema(self, tab) -> dict[str, Any]:
        from machines.factory_tabs import build_schema

        return build_schema(tab)

    def run_report(self, tab, report, params, only_widget_ids=None) -> dict[str, Any]:
        from machines.models import FactoryTabRecord
        from machines.tab_reports import run_report

        base_qs = FactoryTabRecord.objects.filter(tab=tab)
        return run_report(tab, report, base_qs, params, only_widget_ids=only_widget_ids)

    def get_preview_rows(self, tab, report, params) -> tuple[Any, list[dict[str, Any]]]:
        from machines.models import FactoryTabRecord
        from machines.tab_reports import (
            ALLOWED_REPORT_FILTERS,
            REPORT_MAX_RECORDS,
            _apply_params,
            _record_rows,
        )

        allowed = set(report.filters) if report.filters else set(ALLOWED_REPORT_FILTERS)
        qs = _apply_params(FactoryTabRecord.objects.filter(tab=tab), params, allowed)
        records = list(
            qs.select_related("line", "contractor")
            .order_by("-date_from", "-created_at")[:REPORT_MAX_RECORDS]
        )
        return tab, _record_rows(tab, records)

    def get_card_stats(self, tab) -> dict[str, Any]:
        from machines.models import FactoryTabRecord

        qs = FactoryTabRecord.objects.filter(tab=tab)
        count = qs.count()
        last = qs.order_by("-date_from", "-created_at").values_list("date_from", flat=True).first()
        return {
            "count": count,
            "last_date": last.isoformat() if last else None,
        }

    def export_module_data(self, tab) -> dict[str, Any]:
        return {
            "inputs": [
                {
                    "key": inp.key,
                    "name": inp.name,
                    "input_type": inp.input_type,
                    "options": inp.options or [],
                    "unit": inp.unit,
                    "required": inp.required,
                    "order": inp.order,
                    "conditions": inp.conditions or {},
                }
                for inp in tab.inputs.all().order_by("order", "id")
            ],
            "outputs": [
                {
                    "key": out.key,
                    "name": out.name,
                    "unit": out.unit,
                    "formula": out.formula,
                    "order": out.order,
                    "conditions": out.conditions or {},
                }
                for out in tab.outputs.all().order_by("order", "id")
            ],
        }

    def import_module_data(
        self,
        tab,
        raw_payload: dict[str, Any],
        valid_line_ids: set[int] | None = None,
    ) -> None:
        from machines.models import FactoryTabInput, FactoryTabOutput

        valid_ids = valid_line_ids or set()

        def _sanitize_conditions(cond):
            c = copy.deepcopy(cond) if isinstance(cond, dict) else {}
            if "lines" in c and isinstance(c["lines"], list):
                c["lines"] = [lid for lid in c["lines"] if lid in valid_ids]
                if not c["lines"]:
                    c.pop("lines", None)
            if "line_ids" in c and isinstance(c["line_ids"], list):
                c["line_ids"] = [lid for lid in c["line_ids"] if lid in valid_ids]
                if not c["line_ids"]:
                    c.pop("line_ids", None)
            return c

        for idx, inp in enumerate(raw_payload.get("inputs") or []):
            if not isinstance(inp, dict) or not inp.get("key") or not inp.get("name"):
                continue
            FactoryTabInput.objects.create(
                tab=tab,
                key=str(inp["key"]),
                name=str(inp["name"]),
                input_type=inp.get("input_type") or "number",
                options=inp.get("options") if isinstance(inp.get("options"), list) else [],
                unit=str(inp.get("unit") or ""),
                required=bool(inp.get("required", True)),
                order=int(inp.get("order") if inp.get("order") is not None else idx),
                conditions=_sanitize_conditions(inp.get("conditions")),
            )

        for idx, out in enumerate(raw_payload.get("outputs") or []):
            if not isinstance(out, dict) or not out.get("key") or not out.get("name"):
                continue
            FactoryTabOutput.objects.create(
                tab=tab,
                key=str(out["key"]),
                name=str(out["name"]),
                unit=str(out.get("unit") or ""),
                formula=str(out.get("formula") or "0"),
                order=int(out.get("order") if out.get("order") is not None else idx),
                conditions=_sanitize_conditions(out.get("conditions")),
            )
