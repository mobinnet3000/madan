"""تبدیل ایمن تب موجود «حفاری اکتشافی» (در صورت خالی بودن) به نوع ماژولار `exploration_drilling`
و ایجاد ۱۰ دسته استاندارد توقف حفاری برای آن (Zero-Loss Data Migration).
"""

from django.db import migrations


DEFAULT_CATEGORIES = [
    ("mechanical_failures", "خرابی مکانیکی", "خرابی موتور، پمپ گل، گیربکس، هد حفاری و اجزای مکانیکی", "#dc2626", False, 1),
    ("electrical_failures", "خرابی برقی", "قطعی برق، تابلو برق، ژنراتور و سیستم‌های کنترلی", "#ea580c", False, 2),
    ("operational_delays", "تاخیرات عملیاتی", "تاخیرات حین عملیات، انتظار دستور کار، آزمایش‌ها و تغییرات لوله‌گذاری", "#d97706", False, 3),
    ("equipment_relocation", "جابه‌جایی دستگاه", "تجهیز کارگاه، دمونتاژ، انتقال و استقرار مجدد دستگاه روی گمانه جدید", "#2563eb", False, 4),
    ("geological_conditions", "شرایط زمین‌شناسی و حفاری", "ریزش دیواره، گیرکردن راد/مته، هرزروی گل و شکستگی‌های شدید زمین", "#7c3aed", False, 5),
    ("material_shortages", "کمبود مواد و اقلام مصرفی", "کمبود سوخت، آب، مته، راد، بنتونیت، جعبه‌مغزه و قطعات مصرفی", "#db2777", False, 6),
    ("personnel_delays", "تاخیرات پرسنلی", "نبود اپراتور، جابه‌جایی شیفت، آموزش یا مسائل ایمنی نیروی انسانی", "#0891b2", False, 7),
    ("environmental_conditions", "شرایط جوی و محیطی", "طوفان، بارندگی شدید، یخبندان، سیلاب و محدودیت‌های زیست‌محیطی", "#0d9488", False, 8),
    ("planned_maintenance", "تعمیرات برنامه‌ریزی‌شده", "سرویس دوره‌ای، تعویض روغن، کالیبراسیون و نگهداری پیشگیرانه (PM)", "#16a34a", True, 9),
    ("other", "سایر", "سایر علل توقف خارج از دسته‌های استاندارد", "#64748b", False, 10),
]


def upgrade_existing_exploration_drilling_tab(apps, schema_editor):
    FactoryTab = apps.get_model("machines", "FactoryTab")
    FactoryTabInput = apps.get_model("machines", "FactoryTabInput")
    FactoryTabRecord = apps.get_model("machines", "FactoryTabRecord")
    DrillingDowntimeCategory = apps.get_model("exploration_drilling", "DrillingDowntimeCategory")

    candidates = FactoryTab.objects.filter(
        tab_type="simple",
        key="expdrilling",
    ) | FactoryTab.objects.filter(
        tab_type="simple",
        name="حفاری اکتشافی",
        parent__key="exploration",
    )

    for tab in candidates.distinct():
        # فقط تب‌هایی که هیچ رکورد یا ورودی ساده‌ای ندارند ارتقا داده می‌شوند (Zero-Loss)
        has_inputs = FactoryTabInput.objects.filter(tab_id=tab.id).exists()
        has_records = FactoryTabRecord.objects.filter(tab_id=tab.id).exists()
        if has_inputs or has_records:
            continue
        tab.tab_type = "exploration_drilling"
        tab.type_config = {
            "default_currency": "تومان",
            "require_report_approval": True,
        }
        if not tab.description:
            tab.description = (
                "مدیریت جامع پروژه‌ها و گمانه‌های اکتشافی، گزارش روزانه عملیات حفاری، "
                "تحلیل توقفات و تجهیزات، مغزه‌گیری و RQD، مدیریت هزینه‌ها و داشبورد اکتشاف"
            )
        tab.save(update_fields=["tab_type", "type_config", "description"])

        existing_codes = set(
            DrillingDowntimeCategory.objects.filter(tab_id=tab.id).values_list("code", flat=True)
        )
        for code, name, desc, color, is_planned, order in DEFAULT_CATEGORIES:
            if code not in existing_codes:
                DrillingDowntimeCategory.objects.create(
                    tab_id=tab.id,
                    code=code,
                    name=name,
                    description=desc,
                    color=color,
                    is_planned=is_planned,
                    is_system=True,
                    order=order,
                )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("exploration_drilling", "0001_initial"),
        ("machines", "0027_modular_tab_types"),
    ]

    operations = [
        migrations.RunPython(upgrade_existing_exploration_drilling_tab, noop_reverse),
    ]
