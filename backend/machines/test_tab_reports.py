"""Testهای گزارش تب کارخانه — ساخت گزارش/ویجت، اعتبارسنجی config و اجرای گزارش."""

from django.test import TestCase

from .tab_reports import (
    AGG_STATS,
    GROUP_BYS,
    WIDGET_TYPES,
    run_report,
    validate_widget_config,
)
from .test_fixtures import FactoryFixtureMixin
from .test_factory_tabs import _tab_payload


def _report_payload(**over):
    payload = {
        "name": "گزارش جامع",
        "description": "",
        "is_default": True,
        "order": 0,
        "is_active": True,
        "filters": ["line", "contractor", "date_from", "date_to"],
        "metrics": [
            {
                "key": "recovery",
                "label": "بازیابی وزنی",
                "formula": "in.product__sum / in.feed__sum * 100",
            },
        ],
    }
    payload.update(over)
    return payload


def _seed_report(test, **over):
    """یک تب با دو خروجی + ۴ رکورد روی دو خط/دو پیمانکار می‌سازد و گزارش نمونه برمی‌گرداند."""
    tab_r = test.client.post(
        "/api/factory-tabs/", {**_tab_payload(), "factory": test.fac1.id}, format="json"
    )
    test.assertEqual(tab_r.status_code, 201, tab_r.content)
    tab_id = tab_r.data["id"]
    payload = _report_payload(tab=tab_id, **over)
    r = test.client.post("/api/factory-tab-reports/", payload, format="json")
    test.assertEqual(r.status_code, 201, r.content)
    report_id = r.data["id"]

    records = [
        ("2026-01-05", test.line1.id, test.c1.id, 100, 60),
        ("2026-01-06", test.line1.id, test.c1.id, 200, 100),
        ("2026-01-07", test.line2.id, test.c2.id, 50, 40),
        ("2026-01-08", test.line2.id, test.c2.id, 150, 60),
    ]
    for date, line, contractor, feed, product in records:
        rr = test.client.post(
            "/api/factory-tab-records/",
            {
                "tab": tab_id,
                "line_id": line,
                "contractor_id": contractor,
                "date_from": date,
                "date_to": date,
                "inputs": {"feed": feed, "product": product},
            },
            format="json",
        )
        test.assertEqual(rr.status_code, 201, rr.content)
    return tab_id, report_id


def _add_widget(test, report_id, **over):
    payload = {"widget_type": "kpi", "title": "شاخص‌ها", "order": 0, "is_active": True,
               "config": {"cards": [{"kind": "count"}]}}
    payload.update(over)
    r = test.client.post(f"/api/factory-tab-reports/{report_id}/widgets/", payload, format="json")
    test.assertEqual(r.status_code, 201, r.content)
    return r.data["id"]


class FactoryTabReportAPITests(FactoryFixtureMixin, TestCase):
    def test_create_report_and_list_by_tab(self):
        tab_r = self.client.post(
            "/api/factory-tabs/", {**_tab_payload(), "factory": self.fac1.id}, format="json"
        )
        tab_id = tab_r.data["id"]
        r = self.client.post(
            "/api/factory-tab-reports/", _report_payload(tab=tab_id), format="json"
        )
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.data["metrics"][0]["key"], "recovery")
        rl = self.client.get(f"/api/factory-tab-reports/?tab={tab_id}")
        self.assertEqual(rl.status_code, 200, rl.content)
        self.assertEqual(len(rl.data), 1)
        rl2 = self.client.get("/api/factory-tab-reports/?tab=999999")
        self.assertEqual(rl2.data, [])

    def test_bad_metric_formula_rejected(self):
        tab_r = self.client.post(
            "/api/factory-tabs/", {**_tab_payload(), "factory": self.fac1.id}, format="json"
        )
        r = self.client.post(
            "/api/factory-tab-reports/",
            _report_payload(tab=tab_r.data["id"], metrics=[
                {"key": "bad", "label": "Bad", "formula": "ghost__sum * 2"}
            ]),
            format="json",
        )
        self.assertEqual(r.status_code, 400, r.content)

    def test_bad_filters_rejected(self):
        tab_r = self.client.post(
            "/api/factory-tabs/", {**_tab_payload(), "factory": self.fac1.id}, format="json"
        )
        r = self.client.post(
            "/api/factory-tab-reports/",
            _report_payload(tab=tab_r.data["id"], filters=["line", "nope"]),
            format="json",
        )
        self.assertEqual(r.status_code, 400, r.content)

    def test_cross_factory_tab_rejected(self):
        # ایزولاسیون: رکورد کارخانه دیگر نباید در گزارش این کارخانه بیاید
        _, report_id = _seed_report(self)
        tab_payload = {**_tab_payload(key="other-tab", name="تب دیگر"), "factory": self.fac2.id}
        tab_r = self.client.post("/api/factory-tabs/", tab_payload, format="json")
        self.assertEqual(tab_r.status_code, 201, tab_r.content)
        rec = self.client.post(
            "/api/factory-tab-records/",
            {
                "tab": tab_r.data["id"],
                "line_id": self.line3.id,
                "date_from": "2026-01-05",
                "date_to": "2026-01-05",
                "inputs": {"feed": 10, "product": 5},
            },
            format="json",
        )
        self.assertEqual(rec.status_code, 201, rec.content)
        r = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data["record_count"], 4)

    def test_types_endpoint(self):
        r = self.client.get("/api/factory-tab-reports/types/")
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(set(r.data["widget_types"]), set(WIDGET_TYPES))
        self.assertEqual(set(r.data["aggregations"]), set(AGG_STATS))
        self.assertEqual(set(r.data["group_bys"]), set(GROUP_BYS))


class FactoryTabWidgetAPITests(FactoryFixtureMixin, TestCase):
    def setUp(self):
        super().setUp()
        _, self.report_id = _seed_report(self, metrics=[])

    def test_add_kpi_widget(self):
        r = self.client.post(
            f"/api/factory-tab-reports/{self.report_id}/widgets/",
            {
                "widget_type": "kpi",
                "title": "شاخص‌ها",
                "order": 0,
                "config": {
                    "cards": [
                        {"kind": "count"},
                        {"kind": "stat", "field": "in.feed", "stat": "sum"},
                        {"kind": "metric", "metric": "x"} if False else {"kind": "stat", "field": "in.product", "stat": "avg"},
                    ]
                },
            },
            format="json",
        )
        self.assertEqual(r.status_code, 201, r.content)
        self.assertEqual(r.data["config"]["cards"][1]["sub_stats"], ["avg", "min", "max"])

    def test_bad_widget_type_rejected(self):
        r = self.client.post(
            f"/api/factory-tab-reports/{self.report_id}/widgets/",
            {"widget_type": "nope", "title": "X", "config": {}},
            format="json",
        )
        self.assertEqual(r.status_code, 400, r.content)

    def test_bad_config_rejected(self):
        r = self.client.post(
            f"/api/factory-tab-reports/{self.report_id}/widgets/",
            {"widget_type": "chart", "title": "X",
             "config": {"chart": "bar", "group_by": "nope", "value": "count"}},
            format="json",
        )
        self.assertEqual(r.status_code, 400, r.content)

    def test_patch_and_delete_widget(self):
        wid = _add_widget(self, self.report_id)
        r = self.client.patch(
            f"/api/factory-tab-reports/{self.report_id}/widgets/{wid}/",
            {"title": "شاخص‌های اصلی"},
            format="json",
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data["title"], "شاخص‌های اصلی")
        d = self.client.delete(f"/api/factory-tab-reports/{self.report_id}/widgets/{wid}/")
        self.assertEqual(d.status_code, 200, d.content)


class FactoryTabReportRunTests(FactoryFixtureMixin, TestCase):
    def test_full_sample_report(self):
        _, report_id = _seed_report(self)
        _add_widget(
            self, report_id,
            widget_type="kpi", title="شاخص‌ها", order=0,
            config={"cards": [
                {"kind": "count"},
                {"kind": "stat", "field": "in.feed", "stat": "sum", "label": "جمع خوراک"},
                {"kind": "metric", "metric": "recovery", "label": "بازیابی وزنی"},
            ]},
        )
        _add_widget(
            self, report_id,
            widget_type="stat_table", title="آمار فیلدها", order=1,
            config={"sources": ["out", "in"], "stats": ["sum", "avg", "min", "max", "count"]},
        )
        _add_widget(
            self, report_id,
            widget_type="group_table", title="به تفکیک خط", order=2,
            config={"group_by": "line", "fields": ["in.feed"], "stats": ["sum", "avg"]},
        )
        _add_widget(
            self, report_id,
            widget_type="chart", title="روند روزانه", order=3,
            config={"chart": "line", "group_by": "date",
                    "value": {"field": "in.feed", "stat": "sum"}},
        )
        r = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(r.status_code, 200, r.content)
        data = r.data
        self.assertEqual(data["record_count"], 4)

        kpi = next(w for w in data["widgets"] if w["type"] == "kpi")
        cards = {c["label"]: c["value"] for c in kpi["data"]["cards"]}
        self.assertEqual(cards["تعداد رکورد"], 4)
        self.assertAlmostEqual(cards["جمع خوراک"], 500.0)
        self.assertAlmostEqual(cards["بازیابی وزنی"], 52.0)

        stat = next(w for w in data["widgets"] if w["type"] == "stat_table")
        by_field = {row["field"]: row for row in stat["data"]["rows"]}
        self.assertAlmostEqual(by_field["in.feed"]["sum"], 500.0)
        self.assertAlmostEqual(by_field["in.feed"]["avg"], 125.0)
        self.assertEqual(by_field["in.feed"]["count"], 4)
        self.assertAlmostEqual(by_field["out.recovery"]["max"], 80.0)

        grp = next(w for w in data["widgets"] if w["type"] == "group_table")
        self.assertEqual(len(grp["data"]["rows"]), 2)
        row1 = next(x for x in grp["data"]["rows"] if x["label"] == "خط ۱")
        self.assertEqual(row1["count"], 2)
        self.assertAlmostEqual(row1["in.feed__sum"], 300.0)
        self.assertEqual(grp["data"]["total"]["count"], 4)

        chart = next(w for w in data["widgets"] if w["type"] == "chart")
        self.assertEqual(chart["data"]["chart"], "line")
        self.assertEqual(len(chart["data"]["points"]), 4)
        self.assertEqual(chart["data"]["points"][0]["value"], 100.0)

    def test_run_with_filters(self):
        _, report_id = _seed_report(self)
        _add_widget(self, report_id)
        r = self.client.get(
            f"/api/factory-tab-reports/{report_id}/run/?line={self.line1.id}"
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data["record_count"], 2)
        self.assertEqual(r.data["filters_applied"], {"line": str(self.line1.id)})

        r2 = self.client.get(
            f"/api/factory-tab-reports/{report_id}/run/?date_from=2026-01-07&date_to=2026-01-08"
        )
        self.assertEqual(r2.data["record_count"], 2)

        r3 = self.client.get(
            f"/api/factory-tab-reports/{report_id}/run/?date_from=2026-02-01"
        )
        self.assertEqual(r3.data["record_count"], 0)

    def test_empty_records_widgets_still_render(self):
        _, report_id = _seed_report(self)
        _add_widget(self, report_id)
        r = self.client.get(
            f"/api/factory-tab-reports/{report_id}/run/?date_from=2030-01-01"
        )
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.data["record_count"], 0)
        kpi = next(w for w in r.data["widgets"] if w["type"] == "kpi")
        self.assertEqual(kpi["data"]["cards"][0]["value"], 0)
        for m in r.data["metrics"]:
            self.assertIsNone(m["value"])

    def test_contractor_pie_and_month_group(self):
        _, report_id = _seed_report(self)
        _add_widget(
            self, report_id,
            widget_type="chart", title="سهم پیمانکار", order=0,
            config={"chart": "pie", "group_by": "contractor", "value": "count"},
        )
        _add_widget(
            self, report_id,
            widget_type="group_table", title="ماهانه", order=1,
            config={"group_by": "month",
                    "fields": ["in.feed"], "stats": ["sum"]},
        )
        r = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        pie = next(w for w in r.data["widgets"] if w["title"] == "سهم پیمانکار")
        self.assertEqual(pie["data"]["chart"], "pie")
        by_label = {p["label"]: p["value"] for p in pie["data"]["points"]}
        self.assertEqual(by_label["پیمانکار A"], 2)
        self.assertEqual(by_label["پیمانکار B"], 2)
        month = next(w for w in r.data["widgets"] if w["title"] == "ماهانه")
        self.assertEqual(len(month["data"]["rows"]), 1)
        self.assertEqual(month["data"]["rows"][0]["label"], "2026-01")

    def test_direct_run_report_service(self):
        from machines.models import FactoryTabRecord, FactoryTabReport

        tab_id, report_id = _seed_report(self)
        from machines.models import FactoryTab

        tab = FactoryTab.objects.get(pk=tab_id)
        report = FactoryTabReport.objects.get(pk=report_id)
        out = run_report(tab, report, FactoryTabRecord.objects.all(), {})
        self.assertEqual(out["record_count"], 4)
        self.assertEqual(out["metrics"][0]["key"], "recovery")


class FilteredListAndFlowsheetWidgetTests(FactoryFixtureMixin, TestCase):
    def _setup_downtime_tab(self):
        from .models import Device, DeviceLog, DeviceTemplate, FactoryTab, FactoryTabInput, FactoryTabOutput, Shift

        tab = FactoryTab.objects.create(
            factory=self.fac1,
            key="line-downtimes",
            name="توقفات خط فرآوری",
            require_line=True,
        )
        FactoryTabInput.objects.create(
            tab=tab, key="device", name="دستگاه", input_type="select",
            options=["فکی", "سرند", "هیدروکن"],
        )
        FactoryTabInput.objects.create(
            tab=tab, key="cause_type", name="منشأ توقف", input_type="select",
            options=["خرابی خود دستگاه", "سایر بخش‌ها"],
        )
        FactoryTabInput.objects.create(
            tab=tab, key="stop_hours", name="ساعت توقف", input_type="number", unit="ساعت",
        )
        FactoryTabInput.objects.create(
            tab=tab, key="useful_hours", name="کارکرد مفید", input_type="number", unit="ساعت",
        )
        FactoryTabOutput.objects.create(
            tab=tab, key="total_hours", name="کل ساعت شیفت", formula="stop_hours + useful_hours",
        )

        rows = [
            ("2026-04-01", self.line1, self.c1, "هیدروکن", "خرابی خود دستگاه", 4.0, 8.0, "تعویض منتل"),
            ("2026-04-02", self.line1, self.c1, "هیدروکن", "سایر بخش‌ها", 2.0, 10.0, "پرشدن سرند"),
            ("2026-04-03", self.line1, self.c2, "فکی", "خرابی خود دستگاه", 6.0, 6.0, "گرفتگی فک"),
            ("2026-04-04", self.line2, self.c2, "سرند", "سایر بخش‌ها", 1.5, 10.5, "قطع برق"),
        ]
        for dt, line, ctr, dev, cause, st, us, note in rows:
            r = self.client.post(
                "/api/factory-tab-records/",
                {
                    "tab": tab.id,
                    "line_id": line.id,
                    "contractor_id": ctr.id,
                    "date_from": dt,
                    "date_to": dt,
                    "inputs": {
                        "device": dev,
                        "cause_type": cause,
                        "stop_hours": st,
                        "useful_hours": us,
                    },
                    "note": note,
                },
                format="json",
            )
            self.assertEqual(r.status_code, 201, r.content)

        tpl = DeviceTemplate.objects.create(name="سنگ‌شکن مخروطی")
        dev = Device.objects.create(name="هیدروکن ۱", code="HC-01", line=self.line1, order=1, template=tpl)
        shift = Shift.objects.create(line=self.line1, name="شیفت صبح", start_time="06:00", end_time="14:00")
        DeviceLog.objects.create(
            line=self.line1, shift=shift, date="2026-04-01", device=dev,
            runtime_hours=18.0, downtime_hours=6.0,
        )

        rep = self.client.post(
            "/api/factory-tab-reports/",
            {"tab": tab.id, "name": "گزارش توقفات", "filters": ["line", "contractor", "date_from", "date_to"], "metrics": []},
            format="json",
        )
        self.assertEqual(rep.status_code, 201, rep.content)
        return tab, rep.data["id"], dev

    def test_filtered_list_widget_rules_and_search(self):
        _, report_id, _ = self._setup_downtime_tab()
        w1 = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "filtered_list",
                "title": "توقفات بالای ۲ ساعت",
                "order": 0,
                "config": {
                    "columns": ["meta.date", "in.device", "in.cause_type", "in.stop_hours", "meta.note"],
                    "rules": [
                        {"field": "in.stop_hours", "op": "gt", "value": "2"},
                        {"field": "in.device", "op": "in", "values": ["هیدروکن", "فکی"]},
                    ],
                    "match": "all",
                    "sort_by": "in.stop_hours",
                    "sort_dir": "desc",
                    "limit": 100,
                    "show_summary": True,
                },
            },
            format="json",
        )
        self.assertEqual(w1.status_code, 201, w1.content)

        w2 = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "filtered_list",
                "title": "جستجوی متنی",
                "order": 1,
                "config": {
                    "search": "منتل",
                    "rules": [],
                },
            },
            format="json",
        )
        self.assertEqual(w2.status_code, 201, w2.content)

        run = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(run.status_code, 200, run.content)

        res1 = run.data["widgets"][0]["data"]
        self.assertEqual(res1["total_records"], 4)
        self.assertEqual(res1["total_matched"], 2)
        self.assertEqual(res1["rows"][0]["cells"]["in.device"], "فکی")
        self.assertEqual(res1["rows"][1]["cells"]["in.device"], "هیدروکن")
        self.assertAlmostEqual(res1["summary"]["in.stop_hours"]["sum"], 10.0)

        res2 = run.data["widgets"][1]["data"]
        self.assertEqual(res2["total_matched"], 1)
        self.assertEqual(res2["rows"][0]["cells"]["meta.note"], "تعویض منتل")

    def test_flowsheet_widget_device_callout_and_formulas(self):
        _, report_id, dev = self._setup_downtime_tab()
        w = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "flowsheet",
                "title": "فلوشیت توقفات ماهانه خط",
                "order": 0,
                "config": {
                    "canvas": {"width": 1200, "height": 680, "direction": "rtl", "show_grid": True},
                    "zones": [{"id": "z1", "label": "مدار خردایش", "x": 40, "y": 40, "width": 700, "height": 400, "color": "#ea580c"}],
                    "nodes": [
                        {
                            "id": "jaw",
                            "label": "سنگ‌شکن فکی",
                            "code": "CR-01",
                            "icon": "jaw_crusher",
                            "x": 800,
                            "y": 120,
                            "filters": [{"field": "in.device", "op": "eq", "value": "فکی"}],
                            "callout": {
                                "enabled": True,
                                "position": "bottom",
                                "title": "آمار توقفات",
                                "rows": [
                                    {"key": "total_stop", "label": "مجموع توقف", "mode": "agg", "field": "in.stop_hours", "stat": "sum", "format": "hours"},
                                ],
                            },
                        },
                        {
                            "id": "hydro",
                            "label": "هیدروکن ثانویه",
                            "code": "HC-01",
                            "icon": "cone_crusher",
                            "device_id": dev.id,
                            "x": 400,
                            "y": 120,
                            "filters": [{"field": "in.device", "op": "eq", "value": "هیدروکن"}],
                            "callout": {
                                "enabled": True,
                                "position": "bottom",
                                "title": "آمار جامع توقفات",
                                "rows": [
                                    {
                                        "key": "own_stop",
                                        "label": "خرابی خود دستگاه",
                                        "mode": "agg",
                                        "field": "in.stop_hours",
                                        "stat": "sum",
                                        "filters": [{"field": "in.cause_type", "op": "eq", "value": "خرابی خود دستگاه"}],
                                    },
                                    {
                                        "key": "cascade_stop",
                                        "label": "توقف ناشی از بخش دیگر",
                                        "mode": "agg",
                                        "field": "in.stop_hours",
                                        "stat": "sum",
                                        "filters": [{"field": "in.cause_type", "op": "eq", "value": "سایر بخش‌ها"}],
                                    },
                                    {
                                        "key": "total_stop",
                                        "label": "مجموع توقفات ماه",
                                        "mode": "formula",
                                        "formula": "own_stop + cascade_stop",
                                    },
                                    {
                                        "key": "useful_run",
                                        "label": "کارکرد مفید",
                                        "mode": "agg",
                                        "field": "in.useful_hours",
                                        "stat": "sum",
                                    },
                                    {
                                        "key": "useful_pct",
                                        "label": "درصد کارکرد مفید",
                                        "mode": "formula",
                                        "formula": "useful_run / (useful_run + total_stop) * 100",
                                        "format": "percent",
                                    },
                                    {
                                        "key": "dl_down",
                                        "label": "لاگ توقف دستگاه",
                                        "mode": "device_log",
                                        "dl_metric": "downtime_sum",
                                    },
                                ],
                            },
                        },
                    ],
                    "edges": [
                        {"id": "e1", "from": "jaw", "to": "hydro", "style": "solid", "routing": "orthogonal", "label": "خوراک"},
                    ],
                },
            },
            format="json",
        )
        self.assertEqual(w.status_code, 201, w.content)

        run = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(run.status_code, 200, run.content)
        fs = run.data["widgets"][0]["data"]
        nodes_by_id = {n["id"]: n for n in fs["nodes"]}

        jaw_items = {it["key"]: it["value"] for it in nodes_by_id["jaw"]["callout"]["items"]}
        self.assertEqual(nodes_by_id["jaw"]["matched_records"], 1)
        self.assertAlmostEqual(jaw_items["total_stop"], 6.0)

        hydro_items = {it["key"]: it["value"] for it in nodes_by_id["hydro"]["callout"]["items"]}
        self.assertEqual(nodes_by_id["hydro"]["matched_records"], 2)
        self.assertAlmostEqual(hydro_items["own_stop"], 4.0)
        self.assertAlmostEqual(hydro_items["cascade_stop"], 2.0)
        self.assertAlmostEqual(hydro_items["total_stop"], 6.0)
        self.assertAlmostEqual(hydro_items["useful_run"], 18.0)
        self.assertAlmostEqual(hydro_items["useful_pct"], 75.0)
        self.assertAlmostEqual(hydro_items["dl_down"], 6.0)

    def test_flowsheet_invalid_edge_rejected(self):
        _, report_id, _ = self._setup_downtime_tab()
        w = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "flowsheet",
                "title": "خراب",
                "config": {
                    "nodes": [{"id": "n1", "label": "A", "callout": {"rows": []}}],
                    "edges": [{"id": "e1", "from": "n1", "to": "ghost"}],
                },
            },
            format="json",
        )
        self.assertEqual(w.status_code, 400, w.content)

    def test_kpi_widget_with_filter_rules_and_search(self):
        _, report_id, _ = self._setup_downtime_tab()
        # رکوردهای _setup_downtime_tab: فکی (6 ساعت) و هیدروکن (4 + 2 ساعت)
        w = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "kpi",
                "title": "شاخص‌های فیلترشده",
                "order": 9,
                "config": {
                    "cards": [
                        {
                            "kind": "stat",
                            "label": "توقف هیدروکن",
                            "field": "in.stop_hours",
                            "stat": "sum",
                            "sub_stats": ["avg", "min", "max"],
                            "rules": [{"field": "in.device", "op": "eq", "value": "هیدروکن"}],
                            "match": "all",
                        },
                        {
                            "kind": "count",
                            "label": "تعداد رکورد خرابی خود دستگاه",
                            "rules": [{"field": "in.cause_type", "op": "eq", "value": "خرابی خود دستگاه"}],
                        },
                        {
                            "kind": "stat",
                            "label": "کارکرد مفید (جستجوی فکی)",
                            "field": "in.useful_hours",
                            "stat": "max",
                            "sub_stats": ["min"],
                            "search": "فکی",
                        },
                        {
                            "key": "share_pct",
                            "kind": "formula",
                            "label": "سهم توقف هیدروکن از کل توقفات",
                            "formula": "k1 / in.stop_hours__sum * 100",
                            "unit": "٪",
                        },
                        {
                            "key": "div_zero_fallback",
                            "kind": "formula",
                            "label": "تست تقسیم بر صفر با مقدار جایگزین",
                            "formula": "k1 / 0",
                            "on_error": "custom",
                            "error_value": "ناممکن",
                        },
                    ]
                },
            },
            format="json",
        )
        self.assertEqual(w.status_code, 201, w.content)

        run_res = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(run_res.status_code, 200, run_res.content)
        cards = run_res.data["widgets"][-1]["data"]["cards"]

        # هیدروکن: 4 و 2 -> sum=6, avg=3, min=2, max=4, matched=2
        self.assertTrue(cards[0]["filtered"])
        self.assertEqual(cards[0]["matched_count"], 2)
        self.assertAlmostEqual(cards[0]["value"], 6.0)
        self.assertAlmostEqual(cards[0]["sub"]["avg"], 3.0)
        self.assertAlmostEqual(cards[0]["sub"]["min"], 2.0)
        self.assertAlmostEqual(cards[0]["sub"]["max"], 4.0)

        self.assertTrue(cards[1]["filtered"])
        self.assertGreaterEqual(cards[1]["value"], 1)

        self.assertTrue(cards[2]["filtered"])
        self.assertEqual(cards[2]["matched_count"], 1)
        self.assertAlmostEqual(cards[2]["value"], 6.0)

        # کارت فرمول: k1=6, مجموع stop_hours کل=4+2+6+1.5=13.5 -> 44.4444%
        self.assertAlmostEqual(cards[3]["value"], round(6.0 / 13.5 * 100, 4), places=3)
        self.assertEqual(cards[3]["unit"], "٪")

        # کارت فرمول خطای تقسیم بر صفر با مقدار دلخواه
        self.assertEqual(cards[4]["value"], "ناممکن")

    def test_kpi_chained_operations_agg_functions_preview_and_widget_layout(self):
        tab, _, _ = self._setup_downtime_tab()
        rep = self.client.post(
            "/api/factory-tab-reports/",
            {"tab": tab.id, "name": "گزارش پیشرفته KPI", "is_default": True},
            format="json",
        )
        self.assertEqual(rep.status_code, 201, rep.content)
        report_id = rep.data["id"]

        # پیش‌نمایش زنده پیش از ذخیره:
        # k1 = (توقف هیدروکن=6) * 60 / (ساعت کارکرد کل=34.5) / k2(=2) -> 5.2174
        # k2 = تعداد توقف فکی+هیدروکن با agg_count -> آزمایش ارجاع رو به جلو (k1 به k2!) و کارت مخفی
        # k3 = نسبت توقف فکی به کل با agg_sum و all.in.stop_hours__sum
        # k4 = عملیات تقسیم بر فیلد شرطی custom با on_error=error
        kpi_cfg = {
            "layout": {"section": "شاخص‌های مهندسی", "col_span": "half", "collapsible": True},
            "display": {"layout_mode": "table", "table_orientation": "rows"},
            "cards": [
                {
                    "key": "k1",
                    "kind": "stat",
                    "label": "شاخص ترکیبی هیدروکن",
                    "field": "in.stop_hours",
                    "stat": "sum",
                    "rules": [{"field": "in.device", "op": "eq", "value": "هیدروکن"}],
                    "operations": [
                        {"op": "*", "source": "number", "value": 60},
                        {"op": "/", "source": "field", "field": "in.useful_hours", "stat": "sum", "scope": "all"},
                        {"op": "/", "source": "card", "card_key": "k2"},
                    ],
                    "on_error": "zero",
                },
                {
                    "key": "k2",
                    "kind": "count",
                    "label": "کمکی تعداد هیدروکن",
                    "rules": [{"field": "in.device", "op": "eq", "value": "هیدروکن"}],
                    "hidden": True,
                },
                {
                    "key": "k3",
                    "kind": "formula",
                    "label": "نسبت توقف فکی (agg_sum)",
                    "formula": 'agg_sum(in.stop_hours, in.device == "فکی") / all.in.stop_hours__sum * 100',
                    "unit": "٪",
                },
                {
                    "key": "k4",
                    "kind": "stat",
                    "label": "خطای تقسیم بر مقدار ناموجود",
                    "field": "in.stop_hours",
                    "stat": "sum",
                    "operations": [
                        {
                            "op": "/",
                            "source": "field",
                            "field": "in.stop_hours",
                            "stat": "sum",
                            "scope": "custom",
                            "rules": [{"field": "in.device", "op": "eq", "value": "ناموجود"}],
                        }
                    ],
                    "on_error": "error",
                    "error_message": "مخرج صفر است",
                },
            ],
        }
        prev = self.client.post(
            f"/api/factory-tab-reports/{report_id}/preview-widget/",
            {"widget_type": "kpi", "config": kpi_cfg},
            format="json",
        )
        self.assertEqual(prev.status_code, 200, prev.content)
        self.assertEqual(prev.data["record_count"], 4)
        pcards = prev.data["data"]["cards"]
        self.assertAlmostEqual(pcards[0]["value"], round((6.0 * 60.0 / 34.5) / 2.0, 4), places=3)
        self.assertTrue(pcards[1]["hidden"])
        self.assertEqual(pcards[1]["value"], 2)
        self.assertAlmostEqual(pcards[2]["value"], round(6.0 / 13.5 * 100, 4), places=3)
        self.assertIsNone(pcards[3]["value"])
        self.assertEqual(pcards[3]["error"], "مخرج صفر است")
        self.assertEqual(prev.data["data"]["display"]["layout_mode"], "table")

        # ذخیره ویجت والد و ساخت یک ویجت فرزند به عنوان زیرمجموعه
        w_parent = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {"widget_type": "kpi", "title": "داشبورد KPI مهندسی", "order": 0, "config": kpi_cfg},
            format="json",
        )
        self.assertEqual(w_parent.status_code, 201, w_parent.content)
        parent_id = w_parent.data["id"]

        w_child = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "stat_table",
                "title": "جزئیات جدولی زیرمجموعه",
                "order": 1,
                "config": {
                    "sources": ["in"],
                    "stats": ["sum"],
                    "layout": {"section": "شاخص‌های مهندسی", "parent_id": parent_id, "col_span": "half"},
                },
            },
            format="json",
        )
        self.assertEqual(w_child.status_code, 201, w_child.content)

        # جلوگیری از زیرمجموعه‌شدن ویجت به خودش
        self_parent = self.client.patch(
            f"/api/factory-tab-reports/{report_id}/widgets/{parent_id}/",
            {"config": {**kpi_cfg, "layout": {"parent_id": parent_id}}},
            format="json",
        )
        self.assertEqual(self_parent.status_code, 400)

        # جلوگیری از حلقه دایره‌ای بین کارت‌های KPI
        cyc = self.client.post(
            f"/api/factory-tab-reports/{report_id}/preview-widget/",
            {
                "widget_type": "kpi",
                "config": {
                    "cards": [
                        {"key": "a", "kind": "formula", "label": "A", "formula": "b + 1"},
                        {"key": "b", "kind": "formula", "label": "B", "formula": "a + 1"},
                    ]
                },
            },
            format="json",
        )
        self.assertEqual(cyc.status_code, 400)

        # تایید بازگشت layout و display در run گزارش
        run_res = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(run_res.status_code, 200, run_res.content)
        w0, w1 = run_res.data["widgets"][0], run_res.data["widgets"][1]
        self.assertEqual(w0["layout"]["section"], "شاخص‌های مهندسی")
        self.assertEqual(w0["layout"]["col_span"], "half")
        self.assertTrue(w0["layout"]["collapsible"])
        self.assertEqual(w1["layout"]["parent_id"], parent_id)

        # کنترل نمایش / عدم نمایش آمار تکمیلی (جمع کل و میانگین) و حفظ sub_stats خالی
        sub_off = self.client.post(
            f"/api/factory-tab-reports/{report_id}/preview-widget/",
            {
                "widget_type": "kpi",
                "config": {
                    "display": {"layout_mode": "grid", "show_sub_stats": False},
                    "cards": [
                        {"key": "s1", "kind": "stat", "label": "کل توقف", "field": "in.stop_hours", "stat": "sum", "sub_stats": []},
                    ],
                },
            },
            format="json",
        )
        self.assertEqual(sub_off.status_code, 200, sub_off.content)
        self.assertEqual(sub_off.data["config"]["cards"][0]["sub_stats"], [])
        self.assertFalse(sub_off.data["data"]["display"]["show_sub_stats"])
        self.assertEqual(sub_off.data["data"]["cards"][0]["sub"], {})

        # کپی ویجت به گزارش دیگر: parent_id گزارش مبدأ باید در مقصد رد شود، اما بدون parent_id ثبت شود
        rep2 = self.client.post(
            "/api/factory-tab-reports/",
            {"tab": tab.id, "name": "گزارش مقصد کپی", "is_default": False},
            format="json",
        )
        self.assertEqual(rep2.status_code, 201, rep2.content)
        bad_cross_parent = self.client.post(
            f"/api/factory-tab-reports/{rep2.data['id']}/widgets/",
            {
                "widget_type": "stat_table",
                "title": w_child.data["title"],
                "config": w_child.data["config"],
            },
            format="json",
        )
        self.assertEqual(bad_cross_parent.status_code, 400)
        clean_cfg = dict(w_child.data["config"])
        clean_lay = dict(clean_cfg.get("layout") or {})
        clean_lay.pop("parent_id", None)
        clean_cfg["layout"] = clean_lay
        good_paste = self.client.post(
            f"/api/factory-tab-reports/{rep2.data['id']}/widgets/",
            {"widget_type": "stat_table", "title": w_child.data["title"], "config": clean_cfg},
            format="json",
        )
        self.assertEqual(good_paste.status_code, 201, good_paste.content)

        # نبود محدودیت تعداد کارت در ویجت KPI (بیش از ۱۲ کارت، مثلاً ۱۵ کارت)
        many_cards = [
            {"key": f"m{i}", "kind": "count", "label": f"کارت {i}"}
            for i in range(1, 16)
        ]
        unlimited = self.client.post(
            f"/api/factory-tab-reports/{rep2.data['id']}/preview-widget/",
            {"widget_type": "kpi", "config": {"cards": many_cards}},
            format="json",
        )
        self.assertEqual(unlimited.status_code, 200, unlimited.content)
        self.assertEqual(len(unlimited.data["data"]["cards"]), 15)

    def test_cross_widget_charts_power_bi_modes(self):
        _, report_id, _ = self._setup_downtime_tab()
        # رکوردهای _setup_downtime_tab: فکی (stop=6, useful=18) و هیدروکن (stop=4+2=6, useful=20+22=42)

        kpi1 = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "kpi",
                "title": "شاخص توقف",
                "order": 10,
                "config": {
                    "cards": [
                        {"key": "k_stop", "kind": "stat", "label": "کل توقف", "field": "in.stop_hours", "stat": "sum"}
                    ]
                },
            },
            format="json",
        )
        self.assertEqual(kpi1.status_code, 201, kpi1.content)
        kpi1_id = kpi1.data["id"]

        kpi2 = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "kpi",
                "title": "شاخص کارکرد",
                "order": 11,
                "config": {
                    "cards": [
                        {"key": "k_use", "kind": "stat", "label": "کل کارکرد مفید", "field": "in.useful_hours", "stat": "sum"}
                    ]
                },
            },
            format="json",
        )
        self.assertEqual(kpi2.status_code, 201, kpi2.content)
        kpi2_id = kpi2.data["id"]

        grp_tbl = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "group_table",
                "title": "جدول به تفکیک دستگاه",
                "order": 12,
                "config": {
                    "group_by": "field_value",
                    "field": "in.device",
                    "fields": ["in.stop_hours", "in.useful_hours"],
                    "stats": ["sum"],
                    "sort": "label_asc",
                },
            },
            format="json",
        )
        self.assertEqual(grp_tbl.status_code, 201, grp_tbl.content)
        grp_id = grp_tbl.data["id"]

        flist = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "filtered_list",
                "title": "فقط هیدروکن",
                "order": 13,
                "config": {
                    "columns": ["meta.date", "in.device", "in.stop_hours"],
                    "rules": [{"field": "in.device", "op": "eq", "value": "هیدروکن"}],
                },
            },
            format="json",
        )
        self.assertEqual(flist.status_code, 201, flist.content)
        flist_id = flist.data["id"]

        c_kpi = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "chart",
                "title": "مقایسه توقف و کارکرد از دو KPI",
                "order": 0,
                "config": {
                    "chart": "donut",
                    "source_mode": "widget_kpi",
                    "widget_items": [
                        {"widget_id": kpi1_id, "card_key": "k_stop", "label": "توقف", "color": "#c92127"},
                        {"widget_id": kpi2_id, "card_key": "k_use", "label": "کارکرد", "color": "#10b981"},
                    ],
                },
            },
            format="json",
        )
        self.assertEqual(c_kpi.status_code, 201, c_kpi.content)

        c_tbl = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "chart",
                "title": "نمودار از جدول دستگاه‌ها",
                "order": 1,
                "config": {
                    "chart": "composed",
                    "source_mode": "widget_table",
                    "source_widget_id": grp_id,
                    "source_columns": [
                        {"col_key": "in.stop_hours__sum", "label": "توقف", "kind": "bar"},
                        {"col_key": "in.useful_hours__sum", "label": "کارکرد", "kind": "line"},
                    ],
                    "sort": "label_asc",
                },
            },
            format="json",
        )
        self.assertEqual(c_tbl.status_code, 201, c_tbl.content)

        c_fl = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "chart",
                "title": "نمودار فقط هیدروکن",
                "order": 2,
                "config": {
                    "chart": "bar",
                    "source_mode": "widget_filtered",
                    "source_widget_id": flist_id,
                    "group_by": "field_value",
                    "field": "in.device",
                    "series": [{"field": "in.stop_hours", "stat": "sum", "label": "توقف هیدروکن"}],
                },
            },
            format="json",
        )
        self.assertEqual(c_fl.status_code, 201, c_fl.content)

        c_comb = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "chart",
                "title": "ترکیب دو ویجت",
                "order": 3,
                "config": {
                    "chart": "bar",
                    "source_mode": "widget_combine",
                    "combine_sources": [
                        {"widget_id": grp_id, "col_key": "in.stop_hours__sum", "label": "توقف کل"},
                        {"widget_id": c_fl.data["id"], "col_key": "s0", "label": "توقف فیلترشده"},
                    ],
                },
            },
            format="json",
        )
        self.assertEqual(c_comb.status_code, 201, c_comb.content)

        run_res = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(run_res.status_code, 200, run_res.content)
        by_title = {w["title"]: w for w in run_res.data["widgets"]}

        # Visual order must still follow user `order` (0..3 first) even though execution ran deps (10..13) first
        titles_in_order = [w["title"] for w in run_res.data["widgets"]]
        self.assertEqual(
            titles_in_order[:4],
            ["مقایسه توقف و کارکرد از دو KPI", "نمودار از جدول دستگاه‌ها", "نمودار فقط هیدروکن", "ترکیب دو ویجت"],
        )

        kpi_pts = {p["label"]: p["value"] for p in by_title["مقایسه توقف و کارکرد از دو KPI"]["data"]["points"]}
        self.assertAlmostEqual(kpi_pts["توقف"], 13.5)
        self.assertAlmostEqual(kpi_pts["کارکرد"], 34.5)

        tbl_pts = {p["label"]: p for p in by_title["نمودار از جدول دستگاه‌ها"]["data"]["points"]}
        self.assertAlmostEqual(tbl_pts["هیدروکن"]["s0"], 6.0)
        self.assertAlmostEqual(tbl_pts["هیدروکن"]["s1"], 18.0)

        fl_pts = by_title["نمودار فقط هیدروکن"]["data"]["points"]
        self.assertEqual(len(fl_pts), 1)
        self.assertEqual(fl_pts[0]["label"], "هیدروکن")
        self.assertAlmostEqual(fl_pts[0]["value"], 6.0)

        comb_pts = {p["label"]: p for p in by_title["ترکیب دو ویجت"]["data"]["points"]}
        self.assertAlmostEqual(comb_pts["هیدروکن"]["s0"], 6.0)
        self.assertAlmostEqual(comb_pts["هیدروکن"]["s1"], 6.0)
        self.assertAlmostEqual(comb_pts["فکی"]["s0"], 6.0)
        self.assertAlmostEqual(comb_pts["فکی"]["s1"], 0.0)
        self.assertAlmostEqual(comb_pts["سرند"]["s0"], 1.5)
        self.assertAlmostEqual(comb_pts["سرند"]["s1"], 0.0)


class DowntimeSearchAndReportTests(FactoryFixtureMixin, TestCase):
    def setUp(self):
        super().setUp()
        from datetime import date, time, timedelta
        from .models import Device, DeviceLog, DeviceTemplate, FailureReason, Shift

        self.dtpl = DeviceTemplate.objects.create(name="الگوی دستگاه تست")
        self.shift_a = Shift.objects.create(
            line=self.line1, name="شیفت صبح", start_time=time(6, 0), end_time=time(14, 0)
        )
        self.shift_b = Shift.objects.create(
            line=self.line2, name="شیفت شب", start_time=time(22, 0), end_time=time(6, 0)
        )

        self.dev_jaw = Device.objects.create(
            name="سنگ شکن فکی ۱", line=self.line1, code="JAW-01", template=self.dtpl
        )
        self.dev_hydro = Device.objects.create(
            name="هیدروکن ثانویه", line=self.line2, code="HYD-02", template=self.dtpl
        )

        self.reason_mech = FailureReason.objects.create(title="خرابی یاتاقان")
        self.reason_elec = FailureReason.objects.create(title="قطع برق شبکه")

        # 2026-04-01 -> Jalali 1405/01/12 (فروردین)
        d1 = date(2026, 4, 1)
        d2 = d1 + timedelta(days=1)

        self.log1 = DeviceLog.objects.create(
            line=self.line1,
            device=self.dev_jaw,
            shift=self.shift_a,
            date=d1,
            downtime_hours=2.5,
            runtime_hours=5.5,
            failure_cause=self.reason_mech,
            failure_description="تعویض رولبرینگ فکی و تنظیم خط ۱",
            repair_description="باز کردن پوسته و گریس‌کاری توسط رضا محمدی",
            feed_tonnage=120,
            product_tonnage=90,
        )
        self.log2 = DeviceLog.objects.create(
            line=self.line2,
            device=self.dev_hydro,
            shift=self.shift_b,
            date=d2,
            downtime_hours=6.0,
            runtime_hours=2.0,
            failure_cause=self.reason_elec,
            failure_description="خاموشی ترانس و توقف ثانویه",
            repair_description="بررسی فیوز توسط علي كریمی",
            feed_tonnage=100,
            product_tonnage=60,
        )

    def test_downtime_search_normalization_jalali_multiword_numeric_and_field(self):
        # Arabic chars (ك / ي) should normalize to Persian
        res = self.client.get("/api/device-logs/", {"search": "كريمي هيدروكن"})
        self.assertEqual(res.status_code, 200, res.content)
        ids = [r["id"] for r in res.data["results"]]
        self.assertEqual(ids, [self.log2.id])

        # Jalali month / date search with Persian digits
        res_j = self.client.get("/api/device-logs/", {"search": "۱۴۰۵/۰۱/۱۲ فکی"})
        self.assertEqual(res_j.status_code, 200, res_j.content)
        self.assertEqual([r["id"] for r in res_j.data["results"]], [self.log1.id])

        # Numeric comparison
        res_num = self.client.get("/api/device-logs/", {"search": "توقف>4"})
        self.assertEqual(res_num.status_code, 200, res_num.content)
        self.assertEqual([r["id"] for r in res_num.data["results"]], [self.log2.id])

        # Explicit search_field selector limits matching strictly to that field
        res_f = self.client.get("/api/device-logs/", {"search": "یاتاقان", "search_field": "device"})
        self.assertEqual(res_f.status_code, 200, res_f.content)
        self.assertEqual(res_f.data["results"], [])

        res_c = self.client.get("/api/device-logs/", {"search": "یاتاقان", "search_field": "failure_cause"})
        self.assertEqual(res_c.status_code, 200, res_c.content)
        self.assertEqual([r["id"] for r in res_c.data["results"]], [self.log1.id])

    def test_downtime_schema_and_report_with_widgets(self):
        schema_res = self.client.get(f"/api/factory-tab-reports/downtime-schema/?factory={self.fac1.id}")
        self.assertEqual(schema_res.status_code, 200, schema_res.content)
        self.assertEqual(schema_res.data["key"], "downtime")
        in_keys = {f["key"] for f in schema_res.data["inputs"]}
        self.assertTrue({"device", "shift", "failure_cause", "downtime_hours", "runtime_hours"}.issubset(in_keys))
        self.assertIn("line", schema_res.data["allowed_filters"])

        rep_res = self.client.post(
            "/api/factory-tab-reports/",
            {
                "scope": "downtime",
                "factory": self.fac1.id,
                "name": "گزارش توقفات کارخانه ۱",
                "is_default": True,
                "filters": ["line", "shift", "device", "failure_cause", "date_from", "date_to"],
                "metrics": [
                    {
                        "key": "availability_pct",
                        "label": "درصد آماده‌به‌کاری",
                        "formula": "in.runtime_hours__sum / (in.runtime_hours__sum + in.downtime_hours__sum) * 100",
                    }
                ],
            },
            format="json",
        )
        self.assertEqual(rep_res.status_code, 201, rep_res.content)
        report_id = rep_res.data["id"]

        # List scoped downtime reports
        list_res = self.client.get(f"/api/factory-tab-reports/?scope=downtime&factory={self.fac1.id}")
        self.assertEqual(list_res.status_code, 200, list_res.content)
        self.assertEqual([r["id"] for r in list_res.data], [report_id])

        # Add KPI, filtered_list, and flowsheet widgets
        w1 = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "kpi",
                "title": "مجموع توقف",
                "config": {
                    "cards": [
                        {"kind": "stat", "field": "in.downtime_hours", "stat": "sum", "label": "مجموع توقف", "unit": "ساعت"}
                    ]
                },
            },
            format="json",
        )
        self.assertEqual(w1.status_code, 201, w1.content)

        w2 = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "filtered_list",
                "title": "توقفات بالای ۴ ساعت",
                "config": {
                    "rules": [{"field": "in.downtime_hours", "op": "gt", "value": "4"}],
                    "columns": ["meta.date", "in.device", "in.failure_cause", "in.downtime_hours"],
                    "sort_by": "in.downtime_hours",
                    "sort_dir": "desc",
                },
            },
            format="json",
        )
        self.assertEqual(w2.status_code, 201, w2.content)

        w3 = self.client.post(
            f"/api/factory-tab-reports/{report_id}/widgets/",
            {
                "widget_type": "flowsheet",
                "title": "فلوشیت خط تولید",
                "config": {
                    "nodes": [
                        {
                            "id": "n_jaw",
                            "label": "سنگ‌شکن فکی",
                            "icon": "jaw_crusher",
                            "filters": [{"field": "in.device", "op": "contains", "value": "فکی"}],
                            "callout": {
                                "rows": [
                                    {"key": "stop", "label": "مجموع توقف", "mode": "agg", "field": "in.downtime_hours", "stat": "sum"},
                                    {"key": "run", "label": "کارکرد", "mode": "agg", "field": "in.runtime_hours", "stat": "sum"},
                                ]
                            },
                        }
                    ],
                    "edges": [],
                },
            },
            format="json",
        )
        self.assertEqual(w3.status_code, 201, w3.content)

        # Execute report
        run_res = self.client.get(f"/api/factory-tab-reports/{report_id}/run/")
        self.assertEqual(run_res.status_code, 200, run_res.content)
        self.assertEqual(run_res.data["record_count"], 2)
        widgets = run_res.data["widgets"]
        self.assertAlmostEqual(widgets[0]["data"]["cards"][0]["value"], 8.5)
        self.assertEqual(widgets[1]["data"]["total_matched"], 1)
        self.assertEqual(widgets[1]["data"]["rows"][0]["cells"]["in.device"], "هیدروکن ثانویه")
        node_vals = {it["key"]: it["value"] for it in widgets[2]["data"]["nodes"][0]["callout"]["items"]}
        self.assertAlmostEqual(node_vals["stop"], 2.5)
        self.assertAlmostEqual(node_vals["run"], 5.5)
        self.assertAlmostEqual(run_res.data["metrics"][0]["value"], 7.5 / 16.0 * 100, places=2)

