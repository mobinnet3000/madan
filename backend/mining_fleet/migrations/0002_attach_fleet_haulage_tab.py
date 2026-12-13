"""اتصال/ارتقای ایمن تب «چرخه بارگیری و حمل» در منوی موجود «استخراج» (Zero-Loss)
و ایجاد ۱۲ دسته استاندارد توقف ناوگان + ۴ دسته استاندارد مواد معدنی.
"""

from django.db import migrations


DEFAULT_DOWNTIME_CATS = [
    ("mechanical_failures", "خرابی مکانیکی", False, "#dc2626", "خرابی موتور، گیربکس، اکسل، ترمز و اجزای مکانیکی", 1),
    ("electrical_failures", "خرابی برقی", False, "#ea580c", "سیستم برق، دینام، باتری، استارت و کنترل الکترونیکی", 2),
    ("hydraulic_failures", "خرابی سیستم هیدرولیک", False, "#b91c1c", "پمپ هیدرولیک، جک‌ها، شلنگ‌ها و شیرآلات هیدرولیک", 3),
    ("planned_maintenance", "تعمیرات برنامه‌ریزی‌شده (PM)", True, "#16a34a", "سرویس دوره‌ای، تعویض روغن، فیلتر و نگهداری پیشگیرانه", 4),
    ("unplanned_maintenance", "تعمیرات اضطراری / غیربرنامه‌ای", False, "#e11d48", "توقف تعمیراتی خارج از برنامه", 5),
    ("operational_waiting", "انتظار عملیاتی", False, "#d97706", "انتظار بارگیری، جابه‌جایی آتشباری یا دستور کار", 6),
    ("fuel_shortage", "کمبود سوخت", False, "#9333ea", "تاخیر سوخت‌رسانی یا کمبود گازوئیل", 7),
    ("spare_parts_shortage", "کمبود قطعات یدکی", False, "#db2777", "انتظار تأمین قطعه یدکی یا لاستیک", 8),
    ("operator_delays", "تاخیرات مرتبط با اپراتور", False, "#0891b2", "عدم حضور اپراتور، جابه‌جایی شیفت و تاخیرات پرسنلی", 9),
    ("environmental_conditions", "شرایط جوی و محیطی", False, "#0d9488", "بارندگی، گردوغبار، مه شدید یا یخبندان", 10),
    ("road_transport_issues", "مشکلات جاده و مسیر حمل", False, "#2563eb", "خرابی جاده دسترسی، رمپ، ترافیک یا گل‌آلود بودن مسیر", 11),
    ("other", "سایر", False, "#64748b", "سایر علل توقف", 12),
]

DEFAULT_MATERIALS = [
    ("ore", "سنگ آهن / ماده معدنی (Ore)", "ore", "#16a34a", 1),
    ("waste", "باطله (Waste)", "waste", "#64748b", 2),
    ("low_grade_ore", "ماده معدنی کم‌عیار (Low-grade Ore)", "low_grade_ore", "#d97706", 3),
    ("other", "سایر مصالح", "other", "#0ea5e9", 4),
]


def _seed_defaults(tab, FleetDowntimeCategory, MaterialCategory):
    existing_dt = set(FleetDowntimeCategory.objects.filter(tab_id=tab.id).values_list("code", flat=True))
    for code, name, is_planned, color, desc, order in DEFAULT_DOWNTIME_CATS:
        if code not in existing_dt:
            FleetDowntimeCategory.objects.create(
                tab_id=tab.id, code=code, name=name, is_planned=is_planned,
                color=color, description=desc, is_system=True, order=order,
            )
    existing_mat = set(MaterialCategory.objects.filter(tab_id=tab.id).values_list("code", flat=True))
    for code, name, cls, color, order in DEFAULT_MATERIALS:
        if code not in existing_mat:
            MaterialCategory.objects.create(
                tab_id=tab.id, code=code, name=name, classification=cls,
                color=color, is_system=True, order=order,
            )


def attach_fleet_haulage_tab(apps, schema_editor):
    ParentTab = apps.get_model("machines", "ParentTab")
    FactoryTab = apps.get_model("machines", "FactoryTab")
    FactoryTabInput = apps.get_model("machines", "FactoryTabInput")
    FactoryTabRecord = apps.get_model("machines", "FactoryTabRecord")
    FleetDowntimeCategory = apps.get_model("mining_fleet", "FleetDowntimeCategory")
    MaterialCategory = apps.get_model("mining_fleet", "MaterialCategory")

    desc = (
        "مدیریت ناوگان معدنی، گزارش عملکرد روزانه تجهیزات، تحلیل ۶ مرحله‌ای چرخه بارگیری و حمل، "
        "هماهنگی بارگیری-حمل، توقفات (Availability/Utilization)، جابه‌جایی مواد و هزینه‌های استخراج"
    )

    upgraded_parent_ids = set()
    # ۱) ارتقای تب موجود «چرخه بارگیری و حمل» در صورت وجود (و خالی بودن از رکورد ساده)
    for tab in FactoryTab.objects.select_related("parent").all():
        nm = (tab.name or "").strip().replace("ي", "ی").replace("ك", "ک")
        is_match = (
            "چرخه بارگیری و حمل" in nm
            or tab.key in ("fleet-haulage", "fleet_haulage", "loading-haulage", "haulage")
        )
        if not is_match:
            continue
        if tab.tab_type == "fleet_haulage":
            _seed_defaults(tab, FleetDowntimeCategory, MaterialCategory)
            if tab.parent_id:
                upgraded_parent_ids.add(tab.parent_id)
            continue
        if tab.tab_type == "simple":
            if FactoryTabInput.objects.filter(tab_id=tab.id).exists() or FactoryTabRecord.objects.filter(tab_id=tab.id).exists():
                continue
            tab.tab_type = "fleet_haulage"
            tab.type_config = {"default_currency": "تومان", "require_report_approval": True}
            if not tab.description:
                tab.description = desc
            tab.icon = "truck"
            tab.color = "orange"
            tab.save(update_fields=["tab_type", "type_config", "description", "icon", "color"])
            _seed_defaults(tab, FleetDowntimeCategory, MaterialCategory)
            if tab.parent_id:
                upgraded_parent_ids.add(tab.parent_id)

    # ۲) اگر در تب مادر فعال «استخراج» که تب‌های استخراجی دارد هنوز تب «چرخه بارگیری و حمل» ثبت نشده بود، آن را اضافه کن
    extraction_parents = ParentTab.objects.filter(key="extraction", is_active=True)
    for parent in extraction_parents:
        if parent.id in upgraded_parent_ids:
            continue
        has_existing_extraction_children = FactoryTab.objects.filter(parent_id=parent.id).exists()
        if not has_existing_extraction_children:
            continue
        if FactoryTab.objects.filter(factory_id=parent.factory_id, key="fleet-haulage").exists():
            continue
        new_tab = FactoryTab.objects.create(
            factory_id=parent.factory_id,
            parent_id=parent.id,
            tab_type="fleet_haulage",
            type_config={"default_currency": "تومان", "require_report_approval": True},
            key="fleet-haulage",
            name="چرخه بارگیری و حمل",
            description=desc,
            icon="truck",
            color="orange",
            record_type="daily",
            line_mode="disabled",
            contractor_mode="optional",
            hour_mode="disabled",
            require_line=False,
            contractor_required=False,
            order=7,
            is_active=True,
        )
        _seed_defaults(new_tab, FleetDowntimeCategory, MaterialCategory)


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("mining_fleet", "0001_initial"),
        ("machines", "0027_modular_tab_types"),
    ]

    operations = [
        migrations.RunPython(attach_fleet_haulage_tab, noop_reverse),
    ]
