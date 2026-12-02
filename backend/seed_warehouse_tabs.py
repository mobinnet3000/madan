"""
اسکریپت ساخت دو تب «لیست محصولات» و «خروجی روزانه انبار» به همراه داده‌های اکسل نمونه
و گزارش پیش‌فرض خروجی انبار.

اجرا:
    python backend/seed_warehouse_tabs.py
"""

import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(BASE_DIR))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "core.settings")

import django

django.setup()

import jdatetime
from django.contrib.auth import get_user_model

from machines.factory_tabs import validate_and_compute
from machines.models import (
    Factory,
    FactoryTab,
    FactoryTabInput,
    FactoryTabOutput,
    FactoryTabRecord,
    FactoryTabReport,
    FactoryTabWidget,
)
from machines.tab_reports import run_report


def jalali_to_date(jalali_str: str):
    y, m, d = (int(p) for p in jalali_str.strip().split("-"))
    return jdatetime.date(y, m, d).togregorian()


PRODUCTS = [
    ("05021626", "روغن15W40", 1_350_000),
    ("05021642", "روغن هیدرولیکH100", 1_300_000),
    ("08011623", "روغن سرخ کردنی 2/8 گرمی", 4_000_000),
    ("04023711", "فیلتر روغنGS2201", 4_070_000),
    ("05021632", "روغن20W50", 9_335_000),
    ("05021628", "روغن 40", 4_000_000),
    ("05021622", "روغن واسکازین85W140", 3_800_000),
]

WAREHOUSE_ROWS = [
    ("روغن15W40", "125ZL14", "05021626", 24, "1405-01-03", "لودرZL50-14"),
    ("روغن هیدرولیکH100", "105CR03", "05021642", 20, "1405-01-03", "هیدروکن 3"),
    ("روغن سرخ کردنی 2/8 گرمی", "100CA01", "08011623", 5, "1405-01-03", "ارسال به کمپ شماره 1"),
    ("فیلتر روغنGS2201", "125ZL14", "04023711", 1, "1405-01-03", "لودرZL50-14"),
    ("روغن20W50", "135", "05021632", 60, "1405-01-05", "ارسال به رادیکس"),
    ("روغن15W40", "125ZL11", "05021626", 24, "1405-01-08", "لودرZL50-11"),
    ("روغن15W40", "125ZL17", "05021626", 24, "1405-01-08", "لودرZL50-17"),
    ("فیلتر روغنGS2201", "125ZL11", "04023711", 1, "1405-01-08", "لودرZL50-11"),
    ("فیلتر روغنGS2201", "125ZL17", "04023711", 1, "1405-01-08", "لودرZL50-17"),
    ("روغن15W40", "135", "05021626", 20, "1405-01-09", "ارسال به رادیکس"),
    ("فیلتر روغنGS2201", "135", "04023711", 2, "1405-01-09", "ارسال به رادیکس"),
    ("روغن سرخ کردنی 2/8 گرمی", "100CA01", "08011623", 3, "1405-01-10", "ارسال به کمپ شماره 1"),
    ("روغن 40", "100RW01", "05021628", 2, "1405-01-10", "کمپرسود باد تعمیرات"),
    ("روغن واسکازین85W140", "100RW01", "05021622", 7, "1405-01-11", "گیربکس 15 کیلووات رزرو"),
    ("روغن سرخ کردنی 2/8 گرمی", "100SU01", "08011623", 1, "1405-01-12", "آبدارخانه"),
    ("روغن15W40", "125ZL11", "05021626", 24, "1405-01-13", "لودرZL50-11"),
    ("فیلتر روغنGS2201", "125ZL11", "04023711", 1, "1405-01-13", "لودرZL50-11"),
]


def main():
    factory = Factory.objects.order_by("id").first()
    if not factory:
        raise SystemExit("هیچ کارخانه‌ای در دیتابیس یافت نشد.")

    admin = get_user_model().objects.filter(is_superuser=True).first()

    # ── ۱. تب لیست محصولات ──
    FactoryTab.objects.filter(factory=factory, key__in=["products-list", "warehouse-daily-output"]).delete()

    products_tab = FactoryTab.objects.create(
        factory=factory,
        key="products-list",
        name="لیست محصولات",
        description="فهرست محصولات انبار به همراه کد کالا و قیمت واحد",
        icon="package",
        color="indigo",
        record_type="range",
        line_mode="disabled",
        contractor_mode="disabled",
        hour_mode="disabled",
        require_line=False,
        contractor_required=False,
        order=10,
        is_active=True,
    )
    FactoryTabInput.objects.bulk_create(
        [
            FactoryTabInput(tab=products_tab, key="item_code", name="کد کالا در انبار", input_type="text", required=True, order=0),
            FactoryTabInput(tab=products_tab, key="item_name", name="شرح کالا", input_type="text", required=True, order=1),
            FactoryTabInput(tab=products_tab, key="price", name="قیمت", input_type="number", unit="ریال", required=True, order=2),
        ]
    )
    products_tab.full_clean()

    cat_date = jalali_to_date("1405-01-01")
    for code, name, price in PRODUCTS:
        payload = {"item_code": code, "item_name": name, "price": price}
        cleaned, outputs = validate_and_compute(products_tab, {"inputs": payload}, date_from=cat_date, date_to=cat_date)
        FactoryTabRecord.objects.create(
            tab=products_tab,
            date_from=cat_date,
            date_to=cat_date,
            inputs=cleaned,
            outputs=outputs,
            created_by=admin,
        )

    # ── ۲. تب خروجی روزانه انبار ──
    warehouse_tab = FactoryTab.objects.create(
        factory=factory,
        key="warehouse-daily-output",
        name="خروجی روزانه انبار",
        description="ثبت خروج روزانه کالا از انبار با خواندن خودکار قیمت از تب لیست محصولات",
        icon="clipboard-list",
        color="emerald",
        record_type="daily",
        line_mode="disabled",
        contractor_mode="disabled",
        hour_mode="disabled",
        require_line=False,
        contractor_required=False,
        order=11,
        is_active=True,
    )
    FactoryTabInput.objects.bulk_create(
        [
            FactoryTabInput(tab=warehouse_tab, key="item_name", name="شرح کالا خروجی", input_type="text", required=True, order=0),
            FactoryTabInput(tab=warehouse_tab, key="consume_place_code", name="کد محل مصرف", input_type="text", required=True, order=1),
            FactoryTabInput(tab=warehouse_tab, key="item_code", name="کد کالا در انبار", input_type="text", required=True, order=2),
            FactoryTabInput(tab=warehouse_tab, key="qty", name="تعداد", input_type="number", required=True, order=3),
        ]
    )
    FactoryTabOutput.objects.bulk_create(
        [
            FactoryTabOutput(
                tab=warehouse_tab,
                key="unit_price",
                name="قیمت",
                unit="ریال",
                formula="lookup(products_list.price, products_list.item_code == item_code)",
                order=0,
            ),
            FactoryTabOutput(
                tab=warehouse_tab,
                key="total_equipment_price",
                name="قیمت کلی تجهیز",
                unit="ریال",
                formula="unit_price * qty",
                order=1,
            ),
        ]
    )
    warehouse_tab.full_clean()

    for item_name, place_code, item_code, qty, jdate, note in WAREHOUSE_ROWS:
        d = jalali_to_date(jdate)
        payload = {
            "item_name": item_name,
            "consume_place_code": place_code,
            "item_code": item_code,
            "qty": qty,
        }
        cleaned, outputs = validate_and_compute(warehouse_tab, {"inputs": payload}, date_from=d, date_to=d)
        FactoryTabRecord.objects.create(
            tab=warehouse_tab,
            date_from=d,
            date_to=d,
            inputs=cleaned,
            outputs=outputs,
            note=note,
            created_by=admin,
        )

    # ── ۳. گزارش پیش‌فرض خروجی روزانه انبار ──
    report = FactoryTabReport.objects.create(
        tab=warehouse_tab,
        name="گزارش خروجی روزانه انبار",
        description="خلاصه تعداد و هزینه تجهیزات مصرفی بر اساس کد محل مصرف و کالا",
        is_default=True,
        filters=["date_from", "date_to"],
        metrics=[
            {"key": "total_qty", "label": "مجموع تعداد خروجی", "formula": "in.qty__sum", "unit": "عدد"},
            {"key": "total_cost", "label": "مجموع قیمت کلی تجهیز", "formula": "out.total_equipment_price__sum", "unit": "ریال"},
        ],
        order=0,
    )
    FactoryTabWidget.objects.create(
        report=report,
        widget_type="kpi",
        title="شاخص‌های کلیدی انبار",
        order=0,
        config={
            "cards": [
                {"kind": "count", "label": "تعداد حواله‌ها"},
                {"kind": "stat", "field": "in.qty", "stat": "sum", "label": "مجموع تعداد کالا", "sub_stats": ["avg", "max"]},
                {"kind": "stat", "field": "out.total_equipment_price", "stat": "sum", "label": "مجموع قیمت کلی تجهیز", "sub_stats": ["avg", "min", "max"]},
            ]
        },
    )
    FactoryTabWidget.objects.create(
        report=report,
        widget_type="group_table",
        title="هزینه به تفکیک کد محل مصرف",
        order=1,
        config={
            "group_by": "field_value",
            "field": "in.consume_place_code",
            "fields": ["in.qty", "out.total_equipment_price"],
            "stats": ["sum"],
            "sort": "value_desc",
            "sort_field": "out.total_equipment_price",
            "sort_stat": "sum",
            "limit": 50,
        },
    )
    FactoryTabWidget.objects.create(
        report=report,
        widget_type="group_table",
        title="هزینه به تفکیک کالا",
        order=2,
        config={
            "group_by": "field_value",
            "field": "in.item_name",
            "fields": ["in.qty", "out.total_equipment_price"],
            "stats": ["sum"],
            "sort": "value_desc",
            "sort_field": "out.total_equipment_price",
            "sort_stat": "sum",
            "limit": 50,
        },
    )
    FactoryTabWidget.objects.create(
        report=report,
        widget_type="chart",
        title="نمودار هزینه بر اساس محل مصرف",
        order=3,
        config={
            "chart": "bar",
            "group_by": "field_value",
            "field": "in.consume_place_code",
            "value": {"kind": "stat", "field": "out.total_equipment_price", "stat": "sum"},
            "sort": "value_desc",
            "limit": 20,
        },
    )

    rep_out = run_report(warehouse_tab, report, FactoryTabRecord.objects.filter(tab=warehouse_tab), {})
    widget_errors = [w.get("error") for w in rep_out["widgets"] if w.get("error")]

    print(f"Factory: {factory.id} - {factory.name}")
    print(f"Tab 1 (Products): id={products_tab.id}, key={products_tab.key}, records={products_tab.records.count()}")
    print(f"Tab 2 (Warehouse): id={warehouse_tab.id}, key={warehouse_tab.key}, records={warehouse_tab.records.count()}")
    print(f"Report errors: {widget_errors}")
    for r in warehouse_tab.records.order_by("date_from", "id"):
        print(
            f"  {r.date_from} | {r.inputs['item_code']} | {r.inputs['item_name']} | "
            f"qty={r.inputs['qty']} | unit={r.outputs['unit_price']} | total={r.outputs['total_equipment_price']}"
        )


if __name__ == "__main__":
    main()
