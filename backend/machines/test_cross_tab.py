"""تست ارجاع بین‌تبی — فرمول خروجی یک تب می‌تواند به ورودی/خروجی تب‌های دیگر ارجاع دهد."""

from django.test import TestCase

from .factory_tabs import (
    build_cross_context,
    cross_tab_refs,
    formula_variables_for_tab,
    norm_tab_key,
    other_tabs,
    validate_and_compute,
    validate_formula_for_tab,
    validate_output_formula_for_tab,
)
from .tab_reports import _field_refs, _split_ref, run_report, validate_widget_config
from .test_fixtures import FactoryFixtureMixin
from .models import FactoryTab, FactoryTabInput, FactoryTabOutput, FactoryTabRecord


def _make_tab(factory, key, name, inputs, outputs, **kw):
    tab = FactoryTab.objects.create(
        factory=factory, key=key, name=name,
        record_type=kw.get("record_type", "range"),
        require_line=kw.get("require_line", True),
        contractor_required=kw.get("contractor_required", False),
        order=kw.get("order", 0),
    )
    for i, (k, n, itype) in enumerate(inputs):
        FactoryTabInput.objects.create(
            tab=tab, key=k, name=n, input_type=itype,
            options=kw.get("options", {}).get(k, []), order=i,
        )
    for o in outputs:
        FactoryTabOutput.objects.create(
            tab=tab, key=o[0], name=o[1], formula=o[2],
        )
    return tab


class CrossTabRefTests(FactoryFixtureMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.src = _make_tab(
            self.fac1, "tonnage-delivery", "تناژ تحویلی",
            [("tonnage", "تناژ", "number"), ("cars", "کامیون", "number")],
            [("avg_per_car", "میانگین هر خودرو", "tonnage / cars")],
        )
        self.dst = _make_tab(
            self.fac1, "line-performance", "عملکرد خط",
            [("feed_t", "خوراک", "number")],
            [("recovery", "بازیابی", "product_t / feed_t * 100"),
             ("ratio", "نسبت", "tonnage_delivery.tonnage / feed_t")],
        )

    def test_norm_key_dash_to_underscore(self):
        self.assertEqual(norm_tab_key("tonnage-delivery"), "tonnage_delivery")
        self.assertEqual(norm_tab_key("plain"), "plain")

    def test_other_tabs_excludes_self(self):
        others = list(other_tabs(self.dst))
        self.assertEqual([t.id for t in others], [self.src.id])
        others_src = list(other_tabs(self.src))
        self.assertEqual([t.id for t in others_src], [self.dst.id])

    def test_other_tabs_empty_when_alone(self):
        from .models import FactoryTab as T
        lonely = T.objects.create(factory=self.fac2, key="lonely", name="تنها")
        self.assertEqual(list(other_tabs(lonely)), [])

    def test_formula_vars_include_other_tab_fields(self):
        vars_ = {v["var"] for v in formula_variables_for_tab(self.dst)}
        self.assertIn("feed_t", vars_)
        self.assertIn("recovery", vars_)
        self.assertIn("tonnage_delivery.tonnage", vars_)
        self.assertIn("tonnage_delivery.avg_per_car", vars_)
        groups = {v["group"] for v in formula_variables_for_tab(self.dst)}
        self.assertTrue(any("تناژ تحویلی" in g for g in groups))

    def test_formula_vars_exclude_non_numeric_inputs(self):
        cat_tab = _make_tab(
            self.fac1, "cat-tab", "دسته‌ای",
            [("txt", "متن", "text"), ("sel", "انتخابی", "select")],
            [],
        )
        vars_ = {v["var"] for v in formula_variables_for_tab(cat_tab)}
        self.assertNotIn("txt", vars_)
        self.assertNotIn("sel", vars_)

    def test_cross_tab_refs_labels(self):
        refs = cross_tab_refs(self.dst)
        self.assertIn("tonnage_delivery.tonnage", refs)
        self.assertIn("تناژ", refs["tonnage_delivery.tonnage"])
        self.assertNotIn("tonnage-delivery.tonnage", refs)

    def test_validate_formula_accepts_cross_ref(self):
        self.assertEqual(validate_formula_for_tab(self.dst, "tonnage_delivery.tonnage * 2"), [])

    def test_validate_formula_rejects_unknown_field_of_other_tab(self):
        errs = validate_formula_for_tab(self.dst, "tonnage_delivery.ghost * 2")
        self.assertTrue(errs)
        self.assertIn("ghost", " ".join(errs))

    def test_validate_formula_rejects_unknown_tab(self):
        errs = validate_formula_for_tab(self.dst, "ghost_tab.feed_t * 2")
        self.assertTrue(errs)

    def test_validate_formula_rejects_select_input(self):
        sel_tab = _make_tab(
            self.fac1, "sel-tab", "انتخابی",
            [("s", "وضعیت", "select")],
            [("x", "متریک", "s * 2")],
        )
        FactoryTabInput.objects.filter(tab=sel_tab, key="s").update(options=["الف", "ب"])
        with self.assertRaises(ValueError):
            validate_output_formula_for_tab(sel_tab)

    def test_split_ref_three_parts(self):
        self.assertEqual(_split_ref("out.feed"), ("out", "feed"))
        self.assertEqual(_split_ref("tonnage_delivery.in.tonnage"), ("in", "tonnage_delivery.tonnage"))
        self.assertEqual(_split_ref("shift_report.out.ratio"), ("out", "shift_report.ratio"))
        with self.assertRaises(ValueError):
            _split_ref("a.mid.c")
        with self.assertRaises(ValueError):
            _split_ref("a.b.c.d")

    def test_field_refs_include_cross(self):
        refs = _field_refs(self.dst)
        self.assertIn("tonnage_delivery.in.tonnage", refs)
        self.assertIn("tonnage_delivery.out.avg_per_car", refs)

    def test_widget_config_accepts_cross_ref_field(self):
        cfg = validate_widget_config(
            self.dst, "stat_table",
            {"sources": ["out", "in"], "fields": ["tonnage_delivery.in.tonnage"], "stats": ["sum"]},
        )
        self.assertEqual(cfg["fields"], ["tonnage_delivery.in.tonnage"])

    def test_widget_config_rejects_bad_cross_ref(self):
        with self.assertRaises(ValueError):
            validate_widget_config(
                self.dst, "kpi",
                {"cards": [{"kind": "stat", "field": "tonnage_delivery.ghost", "stat": "sum"}]},
            )


class CrossTabComputeTests(FactoryFixtureMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.src = _make_tab(
            self.fac1, "tonnage-delivery", "تناژ تحویلی",
            [("tonnage", "تناژ", "number")], [("t2", "دو برابر", "tonnage * 2")],
        )
        self.dst = _make_tab(
            self.fac1, "line-performance", "عملکرد خط",
            [("feed_t", "خوراک", "number")],
            [("ratio", "نسبت", "tonnage_delivery.tonnage / feed_t * 100")],
        )
        for d, t in (("2026-01-01", 100), ("2026-01-02", 300)):
            FactoryTabRecord.objects.create(
                tab=self.src, line=self.line1, date_from=d, date_to=d,
                inputs={"tonnage": t}, outputs={"t2": t * 2},
            )

    def test_cross_context_uses_window_average(self):
        ctx = build_cross_context(self.dst, date_from=None, date_to=None, line=self.line1)
        self.assertAlmostEqual(ctx["tonnage_delivery.tonnage"], 200.0)
        self.assertAlmostEqual(ctx["tonnage_delivery.t2"], 400.0)

    def test_cross_context_respects_line(self):
        ctx = build_cross_context(self.dst, line=self.line2)
        self.assertEqual(ctx, {})

    def test_compute_uses_cross_context(self):
        ctx = build_cross_context(self.dst, line=self.line1)
        _i, outputs = validate_and_compute(
            self.dst, {"inputs": {"feed_t": 50}}, cross_ctx=ctx,
        )
        self.assertAlmostEqual(outputs["ratio"], 200.0 / 50.0 * 100)

    def test_compute_without_cross_context_errors(self):
        with self.assertRaises(ValueError):
            validate_and_compute(self.dst, {"inputs": {"feed_t": 50}})

    def test_run_report_aggregates_cross_tab(self):
        from .models import FactoryTabReport, FactoryTabWidget

        report = FactoryTabReport.objects.create(
            tab=self.dst, name="گزارش", filters=["line"],
            metrics=[{"key": "tot", "label": "جمع خوراک", "formula": "tonnage_delivery.in.tonnage__sum"}],
        )
        FactoryTabWidget.objects.create(
            report=report, widget_type="kpi", title="K",
            config={"cards": [{"kind": "stat", "field": "tonnage_delivery.in.tonnage", "stat": "sum"}]},
        )
        out = run_report(self.dst, report, FactoryTabRecord.objects.filter(tab=self.dst), {})
        self.assertEqual(out["record_count"], 0)
        self.assertEqual(out["widgets"][0]["type"], "kpi")
        kpi = out["widgets"][0]["data"]["cards"][0]
        self.assertIsNone(kpi["value"])


class CrossTabSqlLookupTests(FactoryFixtureMixin, TestCase):
    def setUp(self):
        super().setUp()
        self.goods = _make_tab(
            self.fac1,
            "goods-list",
            "لیست اجناس",
            [("item_name", "نام جنس", "text"), ("price", "قیمت", "number")],
            [],
        )
        self.sales = _make_tab(
            self.fac1,
            "goods-usage",
            "مصرف اجناس",
            [("item_name", "نام جنس", "text"), ("count", "تعداد", "number")],
            [
                (
                    "unit_price",
                    "قیمت واحد",
                    "lookup(goods_list.price, goods_list.item_name == item_name)",
                ),
                (
                    "total_price",
                    "مبلغ کل",
                    "lookup(goods_list.price, goods_list.item_name == item_name) * count",
                ),
            ],
        )
        self.r_cement_old = FactoryTabRecord.objects.create(
            tab=self.goods,
            line=self.line1,
            date_from="2026-01-01",
            date_to="2026-01-01",
            inputs={"item_name": "سیمان", "price": 1000},
            outputs={},
        )
        self.r_iron = FactoryTabRecord.objects.create(
            tab=self.goods,
            line=self.line1,
            date_from="2026-01-01",
            date_to="2026-01-01",
            inputs={"item_name": "آهن", "price": 5000},
            outputs={},
        )

    def test_validate_formula_accepts_lookup_with_text_and_select_in_where(self):
        self.assertEqual(
            validate_formula_for_tab(
                self.sales,
                "lookup(goods_list.price, goods_list.item_name == item_name) * count",
            ),
            [],
        )
        # استفاده مستقیم از فیلد متنی خارج از lookup همچنان باید رد شود
        errs = validate_formula_for_tab(self.sales, "item_name * count")
        self.assertTrue(errs)

    def test_validate_lookup_rejects_bad_refs(self):
        self.assertTrue(
            validate_formula_for_tab(
                self.sales, "lookup(ghost_tab.price, ghost_tab.item_name == item_name)"
            )
        )
        self.assertTrue(
            validate_formula_for_tab(
                self.sales, "lookup(goods_list.item_name, goods_list.item_name == item_name)"
            )
        )
        self.assertTrue(
            validate_formula_for_tab(
                self.sales, "lookup(goods_list.price, goods_list.ghost == item_name)"
            )
        )

    def test_lookup_computes_and_snapshots_price(self):
        _, out1 = validate_and_compute(
            self.sales,
            {"inputs": {"item_name": "سيمان", "count": 4}},
            line=self.line1,
            date_from="2026-02-01",
            date_to="2026-02-01",
        )
        rec1 = FactoryTabRecord.objects.create(
            tab=self.sales,
            line=self.line1,
            date_from="2026-02-01",
            date_to="2026-02-01",
            inputs={"item_name": "سيمان", "count": 4},
            outputs=out1,
        )
        self.assertEqual(rec1.outputs["unit_price"], 1000.0)
        self.assertEqual(rec1.outputs["total_price"], 4000.0)

        # تغییر قیمت در تب لیست اجناس
        self.r_cement_old.inputs = {"item_name": "سیمان", "price": 2500}
        self.r_cement_old.save()

        # رکورد قبلی تغییر نمی‌کند (Snapshot)
        rec1.refresh_from_db()
        self.assertEqual(rec1.outputs["unit_price"], 1000.0)
        self.assertEqual(rec1.outputs["total_price"], 4000.0)

        # رکورد جدید قیمت جدید را می‌خواند
        _, out2 = validate_and_compute(
            self.sales,
            {"inputs": {"item_name": "سیمان", "count": 4}},
            line=self.line1,
            date_from="2026-03-01",
            date_to="2026-03-01",
        )
        self.assertEqual(out2["unit_price"], 2500.0)
        self.assertEqual(out2["total_price"], 10000.0)

    def test_lookup_latest_first_aggregations_and_or(self):
        FactoryTabRecord.objects.create(
            tab=self.goods,
            line=self.line1,
            date_from="2026-05-01",
            date_to="2026-05-01",
            inputs={"item_name": "سیمان", "price": 1800},
            outputs={},
        )
        agg_tab = _make_tab(
            self.fac1,
            "agg-test",
            "تست تجمیع",
            [("item_name", "نام جنس", "text")],
            [
                ("latest_p", "آخرین", "lookup(goods_list.price, goods_list.item_name == item_name)"),
                ("first_p", "اولین", "lookup_first(goods_list.price, goods_list.item_name == item_name)"),
                ("sum_p", "مجموع", "lookup_sum(goods_list.price, goods_list.item_name == item_name)"),
                ("avg_p", "میانگین", "lookup_avg(goods_list.price, goods_list.item_name == item_name)"),
                ("cnt", "تعداد", "lookup_count(goods_list, goods_list.item_name == item_name)"),
                ("safe_p", "پیشفرض", "lookup_or(99, goods_list.price, goods_list.item_name == item_name)"),
            ],
        )
        _, out = validate_and_compute(agg_tab, {"inputs": {"item_name": "سیمان"}})
        self.assertEqual(out["latest_p"], 1800.0)
        self.assertEqual(out["first_p"], 1000.0)
        self.assertEqual(out["sum_p"], 2800.0)
        self.assertEqual(out["avg_p"], 1400.0)
        self.assertEqual(out["cnt"], 2.0)
        self.assertEqual(out["safe_p"], 1800.0)

        # بدون تطابق: lookup_or مقدار پیش‌فرض برمی‌گرداند و lookup معمولی خطا می‌دهد
        with self.assertRaises(ValueError):
            validate_and_compute(agg_tab, {"inputs": {"item_name": "ناموجود"}})

    def test_lookup_date_condition(self):
        FactoryTabRecord.objects.create(
            tab=self.goods,
            line=self.line1,
            date_from="2026-06-01",
            date_to="2026-06-01",
            inputs={"item_name": "سیمان", "price": 2000},
            outputs={},
        )
        dated_tab = _make_tab(
            self.fac1,
            "dated-sales",
            "فروش تاریخ‌دار",
            [("item_name", "نام جنس", "text"), ("count", "تعداد", "number")],
            [
                (
                    "total",
                    "کل",
                    "lookup(goods_list.price, goods_list.item_name == item_name, goods_list.date_from <= date_from) * count",
                )
            ],
        )
        _, out_early = validate_and_compute(
            dated_tab,
            {"inputs": {"item_name": "سیمان", "count": 3}},
            date_from="2026-03-01",
            date_to="2026-03-01",
        )
        self.assertEqual(out_early["total"], 3000.0)

        _, out_late = validate_and_compute(
            dated_tab,
            {"inputs": {"item_name": "سیمان", "count": 3}},
            date_from="2026-06-15",
            date_to="2026-06-15",
        )
        self.assertEqual(out_late["total"], 6000.0)

    def test_lookup_ignores_extra_and_missing_spaces(self):
        # رکورد مرجع با فاصله اضافی و نیم‌فاصله ذخیره شده است
        self.goods.records.create(
            line=self.line1,
            date_from="2026-04-10",
            date_to="2026-04-10",
            inputs={"item_name": " سنگ  شکن\u200c فکی ", "price": 7500},
            outputs={},
        )
        # تست شرط اول (ایندکس O(1)) بدون فاصله
        _, out1 = validate_and_compute(
            self.sales,
            {"inputs": {"item_name": "سنگشکنفکی", "count": 2}},
            line=self.line1,
            date_from="2026-04-10",
            date_to="2026-04-10",
        )
        self.assertEqual(out1["unit_price"], 7500.0)
        self.assertEqual(out1["total_price"], 15000.0)

        # تست شرط دوم غیر ایندکسی (پس از شرط تاریخ) با فاصله متفاوت
        dated_tab = _make_tab(
            self.fac1,
            "dated-space-sales",
            "فروش بدون فاصله",
            [("item_name", "نام جنس", "text"), ("count", "تعداد", "number")],
            [
                (
                    "total",
                    "کل",
                    "lookup(goods_list.price, goods_list.date_from <= date_from, goods_list.item_name == item_name) * count",
                )
            ],
        )
        _, out2 = validate_and_compute(
            dated_tab,
            {"inputs": {"item_name": "سنگ شکن فکی", "count": 4}},
            date_from="2026-04-15",
            date_to="2026-04-15",
        )
        self.assertEqual(out2["total"], 30000.0)

    def test_lookup_store_error_mode_and_propagation(self):
        # حالت پیش‌فرض ("error"): خطا می‌دهد و ثبت را متوقف می‌کند
        with self.assertRaises(ValueError):
            validate_and_compute(
                self.sales,
                {"inputs": {"item_name": "ناموجود", "count": 2}},
            )

        # حالت "store_error": ثبت انجام می‌شود و خطا به‌عنوان مقدار خروجی (و خروجی وابسته) ذخیره می‌شود
        unit_out = self.sales.outputs.get(key="unit_price")
        unit_out.conditions = {"on_error": "store_error"}
        unit_out.save()
        total_out = self.sales.outputs.get(key="total_price")
        total_out.conditions = {"on_error": "store_error"}
        total_out.save()
        FactoryTabOutput.objects.create(
            tab=self.sales,
            key="dep_total",
            name="وابسته",
            formula="unit_price * count",
        )

        _, outputs = validate_and_compute(
            self.sales,
            {"inputs": {"item_name": "ناموجود", "count": 2}},
        )
        self.assertIsInstance(outputs["unit_price"], str)
        self.assertIn("یافت نشد", outputs["unit_price"])
        self.assertEqual(outputs["total_price"], outputs["unit_price"])
        self.assertEqual(outputs["dep_total"], outputs["unit_price"])

        # وقتی شرط برقرار باشد، همچنان عدد درست محاسبه می‌شود
        _, ok_outputs = validate_and_compute(
            self.sales,
            {"inputs": {"item_name": "سیمان", "count": 2}},
        )
        self.assertEqual(ok_outputs["unit_price"], 1000.0)
        self.assertEqual(ok_outputs["total_price"], 2000.0)
        self.assertEqual(ok_outputs["dep_total"], 2000.0)

    def test_bulk_create_endpoint_fast_and_partial_errors(self):
        from django.contrib.auth.models import User
        from rest_framework.test import APIClient
        from accounts.models import UserProfile

        client = self.client

        rows = [
            {
                "line_id": self.line1.id,
                "date_from": "2026-04-01",
                "date_to": "2026-04-01",
                "inputs": {"item_name": "سیمان" if i % 2 == 0 else "آهن", "count": i + 1},
                "note": f"ردیف {i + 1}",
            }
            for i in range(40)
        ]
        # یک ردیف نامعتبر وسط دسته
        rows.append(
            {
                "line_id": self.line1.id,
                "date_from": "2026-04-01",
                "date_to": "2026-04-01",
                "inputs": {"item_name": "ناموجود", "count": 3},
            }
        )

        res = client.post(
            "/api/factory-tab-records/bulk/",
            {"tab": self.sales.id, "rows": rows},
            format="json",
        )
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.data["created_count"], 40)
        self.assertEqual(res.data["failed_count"], 1)
        self.assertFalse(res.data["results"][-1]["ok"])
        self.assertIn("یافت نشد", res.data["results"][-1]["error"])

        saved = FactoryTabRecord.objects.filter(tab=self.sales)
        self.assertEqual(saved.count(), 40)
        first_rec = saved.order_by("id").first()
        self.assertEqual(first_rec.outputs["unit_price"], 1000.0)
        self.assertEqual(first_rec.outputs["total_price"], 1000.0)
        self.assertEqual(first_rec.note, "ردیف 1")

        # کاربر viewer اجازه ثبت گروهی ندارد
        viewer = User.objects.create_user("viewer_bulk", "v@v.ir", "pass1234")
        UserProfile.objects.create(user=viewer, factory=self.fac1, role="viewer")
        v_client = APIClient()
        v_client.force_authenticate(user=viewer)
        denied = v_client.post(
            "/api/factory-tab-records/bulk/",
            {"tab": self.sales.id, "rows": rows[:1]},
            format="json",
        )
        self.assertEqual(denied.status_code, 403)

    def test_output_error_fallback_modes_and_custom_messages(self):
        unit_out = self.sales.outputs.get(key="unit_price")
        total_out = self.sales.outputs.get(key="total_price")

        # ۱) حالت error با پیام دلخواه
        unit_out.conditions = {"on_error": "error", "error_message": "نرخ این کالا در تب مرجع موجود نیست"}
        unit_out.save()
        with self.assertRaises(ValueError) as ctx:
            validate_and_compute(self.sales, {"inputs": {"item_name": "ناموجود", "count": 2}})
        self.assertEqual(str(ctx.exception), "نرخ این کالا در تب مرجع موجود نیست")

        # ۲) حالت zero -> ذخیره صفر و محاسبه درست خروجی وابسته با صفر
        unit_out.conditions = {"on_error": "zero"}
        unit_out.save()
        total_out.conditions = {"on_error": "zero"}
        total_out.save()
        FactoryTabOutput.objects.create(
            tab=self.sales,
            key="dep_zero",
            name="وابسته به صفر",
            formula="unit_price * count",
        )
        _, out_zero = validate_and_compute(self.sales, {"inputs": {"item_name": "ناموجود", "count": 3}})
        self.assertEqual(out_zero["unit_price"], 0.0)
        self.assertEqual(out_zero["total_price"], 0.0)
        self.assertEqual(out_zero["dep_zero"], 0.0)

        # ۳) حالت empty -> ذخیره None برای خروجی خطادار و اجرای سیاست خروجی دوم
        unit_out.conditions = {"on_error": "empty"}
        unit_out.save()
        total_out.conditions = {"on_error": "empty"}
        total_out.save()
        dep_zero = self.sales.outputs.get(key="dep_zero")
        dep_zero.conditions = {"on_error": "empty"}
        dep_zero.save()
        _, out_empty = validate_and_compute(self.sales, {"inputs": {"item_name": "ناموجود", "count": 3}})
        self.assertIsNone(out_empty["unit_price"])
        self.assertIsNone(out_empty["total_price"])
        self.assertIsNone(out_empty["dep_zero"])

        # ۴) حالت custom عددی (با ارقام فارسی) -> ذخیره عدد و استفاده در فرمول بعدی (dep_zero و custom روی total_out)
        unit_out.conditions = {"on_error": "custom", "error_value": "۲۵۰"}
        unit_out.save()
        total_out.conditions = {"on_error": "custom", "error_value": "۱۰۰۰"}
        total_out.save()
        dep_zero.conditions = {}
        dep_zero.save()
        _, out_custom_num = validate_and_compute(self.sales, {"inputs": {"item_name": "ناموجود", "count": 4}})
        self.assertEqual(out_custom_num["unit_price"], 250.0)
        self.assertEqual(out_custom_num["total_price"], 1000.0)
        self.assertEqual(out_custom_num["dep_zero"], 1000.0)

        # ۵) حالت custom متنی و store_error با متن خطای دلخواه
        unit_out.conditions = {"on_error": "custom", "error_value": "نرخ توافقی"}
        unit_out.save()
        total_out.conditions = {"on_error": "store_error", "error_message": "به‌دلیل متنی بودن نرخ، جمع کل محاسبه نشد"}
        total_out.save()
        dep_zero.conditions = {"on_error": "custom", "error_value": "در انتظار قیمت"}
        dep_zero.save()
        _, out_custom_txt = validate_and_compute(self.sales, {"inputs": {"item_name": "ناموجود", "count": 4}})
        self.assertEqual(out_custom_txt["unit_price"], "نرخ توافقی")
        self.assertEqual(out_custom_txt["total_price"], "به‌دلیل متنی بودن نرخ، جمع کل محاسبه نشد")
        self.assertEqual(out_custom_txt["dep_zero"], "در انتظار قیمت")

        # ۶) اعتبارسنجی سریالایزر: custom بدون مقدار جایگزین رد می‌شود
        from .serializers import FactoryTabOutputSerializer
        ser = FactoryTabOutputSerializer(
            data={"key": "x", "name": "تست", "unit": "", "formula": "count", "order": 0, "conditions": {"on_error": "custom", "error_value": ""}}
        )
        self.assertFalse(ser.is_valid())

    def test_lookup_auto_excludes_future_dates(self):
        from .factory_tabs import prepare_tab_compute_cache

        # self.r_cement_old در 2026-01-01 با قیمت 1000 ثبت شده است
        FactoryTabRecord.objects.create(
            tab=self.goods,
            line=self.line1,
            date_from="2026-03-01",
            date_to="2026-03-01",
            inputs={"item_name": "سیمان", "price": 2000},
            outputs={},
        )
        FactoryTabRecord.objects.create(
            tab=self.goods,
            line=self.line1,
            date_from="2026-06-01",
            date_to="2026-06-01",
            inputs={"item_name": "سیمان", "price": 3000},
            outputs={},
        )
        agg_tab = _make_tab(
            self.fac1,
            "auto-date-lookup",
            "لوکاپ خودکار تاریخ",
            [("item_name", "نام جنس", "text"), ("count", "تعداد", "number")],
            [
                ("unit_price", "قیمت واحد", "lookup(goods_list.price, goods_list.item_name == item_name)"),
                ("total", "مبلغ کل", "lookup(goods_list.price, goods_list.item_name == item_name) * count"),
                ("sum_p", "مجموع", "lookup_sum(goods_list.price, goods_list.item_name == item_name)"),
                ("cnt", "تعداد رکورد", "lookup_count(goods_list, goods_list.item_name == item_name)"),
                ("safe_p", "پیش‌فرض", "lookup_or(0, goods_list.price, goods_list.item_name == item_name)"),
            ],
        )

        batch_cache = prepare_tab_compute_cache(agg_tab)

        # بین 01-01 و 03-01 -> نباید رکوردهای 03-01 و 06-01 خوانده شوند؛ آخرین رکورد قبل از آن 1000 است
        _, out_feb = validate_and_compute(
            agg_tab,
            {"inputs": {"item_name": "سیمان", "count": 2}},
            date_from="2026-02-15",
            date_to="2026-02-15",
            batch_cache=batch_cache,
        )
        self.assertEqual(out_feb["unit_price"], 1000.0)
        self.assertEqual(out_feb["total"], 2000.0)
        self.assertEqual(out_feb["sum_p"], 1000.0)
        self.assertEqual(out_feb["cnt"], 1.0)

        # دقیقاً در تاریخ 03-01 -> رکورد همان روز خوانده می‌شود و 06-01 خوانده نمی‌شود
        _, out_mar = validate_and_compute(
            agg_tab,
            {"inputs": {"item_name": "سیمان", "count": 3}},
            date_from="2026-03-01",
            date_to="2026-03-01",
            batch_cache=batch_cache,
        )
        self.assertEqual(out_mar["unit_price"], 2000.0)
        self.assertEqual(out_mar["total"], 6000.0)
        self.assertEqual(out_mar["sum_p"], 3000.0)
        self.assertEqual(out_mar["cnt"], 2.0)

        # قبل از تمام رکوردها -> lookup معمولی خطا می‌دهد و در تب بدون lookup اجباری، lookup_or پیش‌فرض برمی‌گرداند
        with self.assertRaises(ValueError):
            validate_and_compute(
                agg_tab,
                {"inputs": {"item_name": "سیمان", "count": 1}},
                date_from="2025-12-01",
                date_to="2025-12-01",
                batch_cache=batch_cache,
            )

        safe_tab = _make_tab(
            self.fac1,
            "auto-date-safe",
            "لوکاپ امن تاریخ",
            [("item_name", "نام جنس", "text")],
            [
                ("cnt", "تعداد رکورد", "lookup_count(goods_list, goods_list.item_name == item_name)"),
                ("safe_p", "پیش‌فرض", "lookup_or(0, goods_list.price, goods_list.item_name == item_name)"),
            ],
        )
        _, out_before = validate_and_compute(
            safe_tab,
            {"inputs": {"item_name": "سیمان"}},
            date_from="2025-12-01",
            date_to="2025-12-01",
        )
        self.assertEqual(out_before["safe_p"], 0.0)
        self.assertEqual(out_before["cnt"], 0.0)

    def test_bulk_recompute_updates_outputs_by_ids_and_date_range(self):
        from rest_framework.test import APIClient

        # ثبت دو رکورد فروش در تاریخ‌های 2026-02-01 و 2026-04-01
        _, out1 = validate_and_compute(
            self.sales,
            {"inputs": {"item_name": "سیمان", "count": 2}},
            line=self.line1,
            date_from="2026-02-01",
            date_to="2026-02-01",
        )
        rec1 = FactoryTabRecord.objects.create(
            tab=self.sales,
            line=self.line1,
            date_from="2026-02-01",
            date_to="2026-02-01",
            inputs={"item_name": "سیمان", "count": 2},
            outputs=out1,
        )
        _, out2 = validate_and_compute(
            self.sales,
            {"inputs": {"item_name": "سیمان", "count": 5}},
            line=self.line1,
            date_from="2026-04-01",
            date_to="2026-04-01",
        )
        rec2 = FactoryTabRecord.objects.create(
            tab=self.sales,
            line=self.line1,
            date_from="2026-04-01",
            date_to="2026-04-01",
            inputs={"item_name": "سیمان", "count": 5},
            outputs=out2,
        )
        self.assertEqual(rec1.outputs["unit_price"], 1000.0)
        self.assertEqual(rec2.outputs["unit_price"], 1000.0)

        # تغییر قیمت مرجع در تب لیست اجناس
        self.r_cement_old.inputs = {"item_name": "سیمان", "price": 1500}
        self.r_cement_old.save()
        FactoryTabRecord.objects.create(
            tab=self.goods,
            line=self.line1,
            date_from="2026-03-01",
            date_to="2026-03-01",
            inputs={"item_name": "سیمان", "price": 2200},
            outputs={},
        )

        # بروزرسانی با انتخاب ID (فقط rec1)
        resp1 = self.client.post(
            "/api/factory-tab-records/bulk-recompute/",
            {"tab": self.sales.id, "ids": [rec1.id]},
            format="json",
        )
        self.assertEqual(resp1.status_code, 200)
        self.assertEqual(resp1.data["updated_count"], 1)
        rec1.refresh_from_db()
        rec2.refresh_from_db()
        self.assertEqual(rec1.outputs["unit_price"], 1500.0)
        self.assertEqual(rec1.outputs["total_price"], 3000.0)
        self.assertEqual(rec2.outputs["unit_price"], 1000.0)

        # بروزرسانی با بازه تاریخ (فقط rec2)
        resp2 = self.client.post(
            "/api/factory-tab-records/bulk-recompute/",
            {"tab": self.sales.id, "date_from": "2026-03-15", "date_to": "2026-04-30"},
            format="json",
        )
        self.assertEqual(resp2.status_code, 200)
        self.assertEqual(resp2.data["updated_count"], 1)
        rec2.refresh_from_db()
        self.assertEqual(rec2.outputs["unit_price"], 2200.0)
        self.assertEqual(rec2.outputs["total_price"], 11000.0)
