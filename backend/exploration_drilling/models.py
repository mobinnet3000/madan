"""مدل‌های پایگاه داده ماژول جامع مدیریت حفاری اکتشافی (Exploration Drilling Management).

تمام موجودیت‌ها به `FactoryTab` (از نوع `exploration_drilling`) متصل هستند تا
در محیط چندکارخانه‌ای سامانه معدنکو ایزولاسیون کامل و هم‌سازگاری با ساختار تب‌ها
و پرمیشن‌های تفکیکی (`tab.<id>.*`) برقرار باشد.
"""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MinValueValidator, MaxValueValidator
from django.db import models
from django.db.models import Max

ZERO = Decimal("0")
HUNDRED = Decimal("100")


def _q2(val: Decimal | None) -> Decimal | None:
    if val is None:
        return None
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _q3(val: Decimal | None) -> Decimal | None:
    if val is None:
        return None
    return val.quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)


class AuditMixin(models.Model):
    """فیلدهای استاندارد ممیزی (Auditability) برای تمام رکوردهای عملیاتی."""

    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="%(app_label)s_%(class)s_created",
        verbose_name="ثبت‌کننده",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="%(app_label)s_%(class)s_updated",
        verbose_name="آخرین ویرایش‌کننده",
    )
    updated_at = models.DateTimeField(auto_now=True, verbose_name="زمان آخرین ویرایش")

    class Meta:
        abstract = True


# ── ۱. پروژه‌های حفاری اکتشافی ──────────────────────────────────────────

PROJECT_STATUS_CHOICES = [
    ("planned", "برنامه‌ریزی شده"),
    ("active", "فعال / در حال اجرا"),
    ("suspended", "متوقف موقت"),
    ("completed", "تکمیل شده"),
    ("archived", "بایگانی شده"),
]


class ExplorationProject(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="drilling_projects",
        verbose_name="تب حفاری اکتشافی",
    )
    code = models.CharField(max_length=50, verbose_name="کد یکتای پروژه")
    name = models.CharField(max_length=200, verbose_name="نام پروژه اکتشافی")
    location = models.CharField(max_length=255, blank=True, verbose_name="محدوده / موقعیت")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    start_date = models.DateField(null=True, blank=True, verbose_name="تاریخ شروع")
    planned_end_date = models.DateField(null=True, blank=True, verbose_name="تاریخ پایان برنامه‌ای")
    actual_end_date = models.DateField(null=True, blank=True, verbose_name="تاریخ پایان واقعی")
    planned_total_meters = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="متراژ برنامه‌ای پروژه (متر)",
    )
    planned_budget = models.DecimalField(
        max_digits=16,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="بودجه برنامه‌ای پروژه",
    )
    currency = models.CharField(max_length=30, default="تومان", verbose_name="واحد پول")
    status = models.CharField(
        max_length=20,
        choices=PROJECT_STATUS_CHOICES,
        default="active",
        db_index=True,
        verbose_name="وضعیت پروژه",
    )
    is_archived = models.BooleanField(default=False, db_index=True, verbose_name="بایگانی شده")
    project_manager_name = models.CharField(max_length=150, blank=True, verbose_name="مدیر پروژه")
    notes = models.TextField(blank=True, verbose_name="یادداشت‌ها")

    class Meta:
        verbose_name = "پروژه حفاری اکتشافی"
        verbose_name_plural = "پروژه‌های حفاری اکتشافی"
        ordering = ["is_archived", "-created_at", "code"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "code"], name="uniq_drilling_project_code_per_tab"),
        ]
        indexes = [
            models.Index(fields=["tab", "status"]),
            models.Index(fields=["tab", "is_archived"]),
        ]

    def __str__(self):
        return f"{self.code} — {self.name}"


# ── ۲. دستگاه‌ها و تجهیزات حفاری ─────────────────────────────────────────

RIG_TYPE_CHOICES = [
    ("diamond_core", "مغزه‌گیری الماسه (Diamond Core)"),
    ("rc", "گردش معکوس (RC)"),
    ("rotary", "دورانی (Rotary)"),
    ("percussion", "ضربه‌ای (Percussion / DTH)"),
    ("auger", "مارپیچی (Auger)"),
    ("other", "سایر"),
]

EQUIPMENT_STATUS_CHOICES = [
    ("active", "فعال"),
    ("maintenance", "در حال تعمیر"),
    ("standby", "آماده‌به‌کار (Standby)"),
    ("decommissioned", "از رده خارج"),
]


class DrillingEquipment(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="drilling_equipments",
        verbose_name="تب حفاری اکتشافی",
    )
    code = models.CharField(max_length=60, verbose_name="کد دستگاه حفاری")
    name = models.CharField(max_length=200, verbose_name="نام دستگاه حفاری")
    rig_type = models.CharField(
        max_length=30,
        choices=RIG_TYPE_CHOICES,
        default="diamond_core",
        verbose_name="نوع دستگاه / روش حفاری",
    )
    manufacturer = models.CharField(max_length=120, blank=True, verbose_name="سازنده")
    model_name = models.CharField(max_length=120, blank=True, verbose_name="مدل")
    serial_number = models.CharField(max_length=120, blank=True, verbose_name="شماره سریال")
    max_depth_capacity_m = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="حداکثر ظرفیت عمق حفاری (متر)",
    )
    contractor = models.ForeignKey(
        "machines.Contractor",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drilling_equipments",
        verbose_name="پیمانکار مالک / بهره‌بردار",
    )
    linked_device = models.ForeignKey(
        "machines.Device",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drilling_rig_links",
        verbose_name="تجهیز مرتبط در سامانه",
    )
    status = models.CharField(
        max_length=20,
        choices=EQUIPMENT_STATUS_CHOICES,
        default="active",
        db_index=True,
        verbose_name="وضعیت دستگاه",
    )
    hourly_operating_cost = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="هزینه ساعتی بهره‌برداری",
    )
    notes = models.TextField(blank=True, verbose_name="مشخصات و توضیحات فنی")

    class Meta:
        verbose_name = "دستگاه حفاری اکتشافی"
        verbose_name_plural = "دستگاه‌های حفاری اکتشافی"
        ordering = ["code", "name"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "code"], name="uniq_drilling_equipment_code_per_tab"),
        ]

    def __str__(self):
        return f"{self.code} — {self.name}"


# ── ۳. گمانه‌های اکتشافی (Drill Holes) ────────────────────────────────────

DRILL_HOLE_STATUS_CHOICES = [
    ("planned", "برنامه‌ریزی شده"),
    ("in_progress", "در حال حفاری"),
    ("completed", "تکمیل شده"),
    ("suspended", "متوقف موقت"),
    ("cancelled", "لغو شده"),
]

DRILLING_METHOD_CHOICES = [
    ("diamond_core", "مغزه‌گیری الماسه (Diamond Core)"),
    ("rc", "گردش معکوس (Reverse Circulation)"),
    ("rotary", "دورانی (Rotary)"),
    ("percussion", "ضربه‌ای (DTH / Percussion)"),
    ("auger", "مارپیچی (Auger)"),
    ("other", "سایر"),
]


class DrillHole(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="drill_holes",
        verbose_name="تب حفاری اکتشافی",
    )
    project = models.ForeignKey(
        ExplorationProject,
        on_delete=models.CASCADE,
        related_name="drill_holes",
        verbose_name="پروژه اکتشافی",
    )
    hole_code = models.CharField(max_length=60, verbose_name="کد شناسه گمانه")
    planned_depth = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="عمق برنامه‌ریزی شده (متر)",
    )
    actual_depth = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="عمق حفاری شده واقعی (متر)",
    )
    coord_x = models.DecimalField(
        max_digits=14, decimal_places=3, null=True, blank=True, verbose_name="مختصات X (شرقی)"
    )
    coord_y = models.DecimalField(
        max_digits=14, decimal_places=3, null=True, blank=True, verbose_name="مختصات Y (شمالی)"
    )
    coord_z = models.DecimalField(
        max_digits=10, decimal_places=3, null=True, blank=True, verbose_name="مختصات Z (ارتفاع)"
    )
    azimuth = models.DecimalField(
        max_digits=6,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("360"))],
        verbose_name="آزیموت (درجه)",
    )
    dip = models.DecimalField(
        max_digits=6,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("-90")), MaxValueValidator(Decimal("90"))],
        verbose_name="شیب گمانه (درجه)",
    )
    start_date = models.DateField(null=True, blank=True, verbose_name="تاریخ شروع حفاری")
    completion_date = models.DateField(null=True, blank=True, verbose_name="تاریخ تکمیل حفاری")
    contractor = models.ForeignKey(
        "machines.Contractor",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drill_holes",
        verbose_name="پیمانکار حفاری",
    )
    equipment = models.ForeignKey(
        DrillingEquipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drill_holes",
        verbose_name="دستگاه حفاری اختصاص‌یافته",
    )
    drilling_method = models.CharField(
        max_length=30,
        choices=DRILLING_METHOD_CHOICES,
        default="diamond_core",
        verbose_name="روش حفاری",
    )
    core_diameter = models.CharField(
        max_length=40, blank=True, verbose_name="قطر مغزه / سایز (مثلاً HQ / NQ / PQ)"
    )
    technical_specs = models.TextField(blank=True, verbose_name="مشخصات فنی تکمیلی")
    status = models.CharField(
        max_length=20,
        choices=DRILL_HOLE_STATUS_CHOICES,
        default="planned",
        db_index=True,
        verbose_name="وضعیت گمانه",
    )
    notes = models.TextField(blank=True, verbose_name="توضیحات")

    class Meta:
        verbose_name = "گمانه اکتشافی"
        verbose_name_plural = "گمانه‌های اکتشافی"
        ordering = ["project", "hole_code"]
        constraints = [
            models.UniqueConstraint(
                fields=["tab", "hole_code"], name="uniq_drill_hole_code_per_tab"
            ),
        ]
        indexes = [
            models.Index(fields=["tab", "project", "status"]),
            models.Index(fields=["tab", "contractor"]),
            models.Index(fields=["tab", "equipment"]),
        ]

    def sync_actual_depth_from_reports(self):
        """همگام‌سازی عمق واقعی گمانه بر اساس بیشترین عمق پایانی گزارش‌های معتبر."""
        agg = self.daily_reports.exclude(status="rejected").aggregate(max_end=Max("end_depth"))
        max_end = agg.get("max_end")
        if max_end is not None and max_end != self.actual_depth:
            self.actual_depth = max_end
            self.save(update_fields=["actual_depth", "updated_at"])

    def __str__(self):
        return f"{self.hole_code} ({self.project.code})"


# ── ۴. دسته‌بندی توقفات حفاری ────────────────────────────────────────────

DEFAULT_DOWNTIME_CATEGORIES = [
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


class DrillingDowntimeCategory(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="drilling_downtime_categories",
        verbose_name="تب حفاری اکتشافی",
    )
    code = models.SlugField(max_length=60, verbose_name="کد دسته")
    name = models.CharField(max_length=120, verbose_name="عنوان دسته توقف")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    color = models.CharField(max_length=20, default="#64748b", verbose_name="رنگ نمایشی")
    is_planned = models.BooleanField(default=False, verbose_name="توقف برنامه‌ریزی‌شده")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    is_system = models.BooleanField(default=False, verbose_name="دسته استاندارد سیستم")
    order = models.PositiveIntegerField(default=100, verbose_name="ترتیب نمایش")

    class Meta:
        verbose_name = "دسته توقف حفاری"
        verbose_name_plural = "دسته‌های توقف حفاری"
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "code"], name="uniq_drilling_dt_cat_code_per_tab"),
            models.UniqueConstraint(fields=["tab", "name"], name="uniq_drilling_dt_cat_name_per_tab"),
        ]

    def __str__(self):
        return self.name


def ensure_default_downtime_categories(tab) -> int:
    """ایجاد ۱۰ دسته استاندارد توقف حفاری برای یک تب در صورت نبود."""
    if not tab or not getattr(tab, "pk", None):
        return 0
    existing = set(
        DrillingDowntimeCategory.objects.filter(tab=tab).values_list("code", flat=True)
    )
    to_create = [
        DrillingDowntimeCategory(
            tab=tab,
            code=code,
            name=name,
            description=desc,
            color=color,
            is_planned=is_planned,
            is_system=True,
            order=order,
        )
        for code, name, desc, color, is_planned, order in DEFAULT_DOWNTIME_CATEGORIES
        if code not in existing
    ]
    if to_create:
        DrillingDowntimeCategory.objects.bulk_create(to_create)
    return len(to_create)


# ── ۵. گزارش عملیات حفاری روزانه (Daily Drilling Operations) ──────────────

REPORT_STATUS_CHOICES = [
    ("draft", "پیش‌نویس"),
    ("submitted", "ارسال شده (در انتظار تأیید)"),
    ("approved", "تأیید شده"),
    ("rejected", "رد شده (نیازمند اصلاح)"),
]


class DailyDrillingReport(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="daily_drilling_reports",
        verbose_name="تب حفاری اکتشافی",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ گزارش")
    shift_name = models.CharField(max_length=80, verbose_name="شیفت کاری")
    shift = models.ForeignKey(
        "machines.Shift",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drilling_reports",
        verbose_name="شیفت مرجع کارخانه (اختیاری)",
    )
    equipment = models.ForeignKey(
        DrillingEquipment,
        on_delete=models.PROTECT,
        related_name="daily_reports",
        verbose_name="دستگاه حفاری",
    )
    drill_hole = models.ForeignKey(
        DrillHole,
        on_delete=models.PROTECT,
        related_name="daily_reports",
        verbose_name="گمانه اکتشافی",
    )
    contractor = models.ForeignKey(
        "machines.Contractor",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="daily_drilling_reports",
        verbose_name="پیمانکار",
    )
    operator_name = models.CharField(max_length=150, verbose_name="نام اپراتور")

    # ── ورودی‌های دستی (Manual Entries) ──
    start_depth = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="عمق شروع (متر)"
    )
    end_depth = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="عمق پایان (متر)"
    )
    scheduled_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات کاری برنامه‌ای",
    )
    actual_operating_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات کارکرد واقعی",
    )
    effective_drilling_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات حفاری مفید",
    )
    setup_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات آماده‌سازی و راه‌اندازی",
    )
    downtime_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات توقف",
    )
    downtime_reasons_summary = models.TextField(blank=True, verbose_name="شرح علل توقف")
    recovered_core_length = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="طول مغزه بازیابی‌شده (متر)",
    )
    operational_notes = models.TextField(blank=True, verbose_name="یادداشت‌های عملیاتی")

    # ── مقادیر محاسبه‌شده خودکار (Automatically Calculated) ──
    drilled_meters = models.DecimalField(
        max_digits=10, decimal_places=2, default=ZERO, verbose_name="متراژ حفاری‌شده (محاسبه‌شده)"
    )
    drilling_rate = models.DecimalField(
        max_digits=10, decimal_places=3, null=True, blank=True, verbose_name="نرخ حفاری (متر/ساعت)"
    )
    time_utilization_pct = models.DecimalField(
        max_digits=6, decimal_places=2, null=True, blank=True, verbose_name="بهره‌وری زمانی (٪)"
    )
    core_recovery_pct = models.DecimalField(
        max_digits=6, decimal_places=2, null=True, blank=True, verbose_name="درصد مغزه‌گیری (٪)"
    )

    # ── گردش‌کار تأیید و ممیزی ──
    status = models.CharField(
        max_length=20,
        choices=REPORT_STATUS_CHOICES,
        default="submitted",
        db_index=True,
        verbose_name="وضعیت تأیید",
    )
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="submitted_drilling_reports",
        verbose_name="ثبت‌کننده گزارش",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_drilling_reports",
        verbose_name="تأییدکننده",
    )
    approved_at = models.DateTimeField(null=True, blank=True, verbose_name="زمان تأیید")
    rejection_reason = models.TextField(blank=True, verbose_name="علت رد / بازگشایی")

    class Meta:
        verbose_name = "گزارش روزانه حفاری"
        verbose_name_plural = "گزارش‌های روزانه حفاری"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "drill_hole", "date"]),
            models.Index(fields=["tab", "equipment", "date"]),
            models.Index(fields=["tab", "status"]),
        ]

    def compute_metrics(self):
        """محاسبه دقیق شاخص‌های خودکار از روی ورودی‌های دستی."""
        dm = Decimal(self.end_depth) - Decimal(self.start_depth)
        self.drilled_meters = _q2(max(dm, ZERO))

        eff = Decimal(self.effective_drilling_hours)
        if eff > ZERO:
            self.drilling_rate = _q3(self.drilled_meters / eff)
        else:
            self.drilling_rate = None

        sched = Decimal(self.scheduled_hours)
        if sched > ZERO:
            self.time_utilization_pct = _q2((eff / sched) * HUNDRED)
        else:
            self.time_utilization_pct = None

        if self.drilled_meters > ZERO:
            self.core_recovery_pct = _q2((Decimal(self.recovered_core_length) / self.drilled_meters) * HUNDRED)
        else:
            self.core_recovery_pct = None

    def clean(self):
        super().clean()
        errors = {}
        if self.end_depth is not None and self.start_depth is not None and self.end_depth < self.start_depth:
            errors["end_depth"] = "عمق پایان نمی‌تواند کمتر از عمق شروع باشد."

        if self.scheduled_hours is not None and self.scheduled_hours <= ZERO:
            errors["scheduled_hours"] = "ساعات کاری برنامه‌ای باید بزرگ‌تر از صفر باشد."

        if (
            self.effective_drilling_hours is not None
            and self.actual_operating_hours is not None
            and self.effective_drilling_hours > self.actual_operating_hours
        ):
            errors["effective_drilling_hours"] = "ساعات حفاری مفید نمی‌تواند بیشتر از ساعات کارکرد واقعی باشد."

        if (
            self.effective_drilling_hours is not None
            and self.setup_hours is not None
            and self.actual_operating_hours is not None
            and (self.effective_drilling_hours + self.setup_hours) > (self.actual_operating_hours + Decimal("0.01"))
        ):
            errors["setup_hours"] = "مجموع ساعات حفاری مفید و آماده‌سازی نمی‌تواند از ساعات کارکرد واقعی بیشتر باشد."

        if (
            self.actual_operating_hours is not None
            and self.downtime_hours is not None
            and self.scheduled_hours is not None
            and (self.actual_operating_hours + self.downtime_hours) > (self.scheduled_hours + Decimal("0.01"))
        ):
            errors["downtime_hours"] = "مجموع ساعات کارکرد واقعی و ساعات توقف نمی‌تواند از ساعات برنامه‌ای بیشتر باشد."

        dm = (self.end_depth or ZERO) - (self.start_depth or ZERO)
        if dm == ZERO and (self.recovered_core_length or ZERO) > ZERO:
            errors["recovered_core_length"] = "وقتی متراژ حفاری صفر است، طول مغزه بازیابی‌شده نمی‌تواند مثبت باشد."
        elif dm > ZERO and (self.recovered_core_length or ZERO) > dm * Decimal("1.20"):
            errors["recovered_core_length"] = "طول مغزه بازیابی‌شده بیش از ۱۲۰٪ متراژ حفاری است و نامعتبر می‌باشد."

        if errors:
            raise ValidationError(errors)

    def save(self, *args, **kwargs):
        if not self.contractor_id and self.drill_hole_id and self.drill_hole.contractor_id:
            self.contractor_id = self.drill_hole.contractor_id
        elif not self.contractor_id and self.equipment_id and self.equipment.contractor_id:
            self.contractor_id = self.equipment.contractor_id
        self.compute_metrics()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.date} | {self.drill_hole.hole_code} | {self.equipment.code} ({self.drilled_meters}m)"


# ── ۶. رکوردهای توقف حفاری (Downtime Records) ────────────────────────────


class DrillingDowntimeRecord(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="drilling_downtime_records",
        verbose_name="تب حفاری اکتشافی",
    )
    daily_report = models.ForeignKey(
        DailyDrillingReport,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="downtime_items",
        verbose_name="گزارش روزانه مرتبط",
    )
    category = models.ForeignKey(
        DrillingDowntimeCategory,
        on_delete=models.PROTECT,
        related_name="records",
        verbose_name="دسته توقف",
    )
    equipment = models.ForeignKey(
        DrillingEquipment,
        on_delete=models.PROTECT,
        related_name="downtime_records",
        verbose_name="دستگاه حفاری",
    )
    drill_hole = models.ForeignKey(
        DrillHole,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="downtime_records",
        verbose_name="گمانه",
    )
    contractor = models.ForeignKey(
        "machines.Contractor",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drilling_downtime_records",
        verbose_name="پیمانکار",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ")
    shift_name = models.CharField(max_length=80, blank=True, verbose_name="شیفت")
    duration_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("24.00"))],
        verbose_name="مدت توقف (ساعت)",
    )
    description = models.TextField(blank=True, verbose_name="شرح علت توقف")
    corrective_action = models.TextField(blank=True, verbose_name="اقدام اصلاحی انجام‌شده")

    class Meta:
        verbose_name = "رکورد توقف حفاری"
        verbose_name_plural = "رکوردهای توقف حفاری"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "category"]),
            models.Index(fields=["tab", "equipment"]),
        ]

    def __str__(self):
        return f"{self.date} | {self.category.name} | {self.duration_hours}h"


# ── ۷. مغزه‌گیری، تصاویر مغزه و RQD ───────────────────────────────────────

REVIEW_STATUS_CHOICES = [
    ("pending", "در انتظار بازبینی"),
    ("reviewed", "تأیید و بازبینی شده"),
    ("corrected", "اصلاح‌شده توسط مهندس"),
]


class CoreRecoveryRecord(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="core_recovery_records",
        verbose_name="تب حفاری اکتشافی",
    )
    drill_hole = models.ForeignKey(
        DrillHole,
        on_delete=models.CASCADE,
        related_name="core_recovery_records",
        verbose_name="گمانه",
    )
    daily_report = models.ForeignKey(
        DailyDrillingReport,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="core_recovery_records",
        verbose_name="گزارش روزانه مرتبط",
    )
    run_number = models.CharField(max_length=50, blank=True, verbose_name="شماره ران (Run)")
    box_number = models.CharField(max_length=50, blank=True, verbose_name="شماره جعبه مغزه")
    depth_from = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="از عمق (متر)"
    )
    depth_to = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="تا عمق (متر)"
    )
    drilled_interval_length = models.DecimalField(
        max_digits=10, decimal_places=2, default=ZERO, verbose_name="طول بازه حفاری‌شده (متر)"
    )
    recovered_core_length = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="طول مغزه بازیابی‌شده (متر)"
    )
    core_recovery_pct = models.DecimalField(
        max_digits=6, decimal_places=2, default=ZERO, verbose_name="درصد مغزه‌گیری محاسبه‌شده (CR %)"
    )
    lithology = models.CharField(max_length=150, blank=True, verbose_name="سنگ‌شناسی (Lithology)")
    alteration_notes = models.TextField(blank=True, verbose_name="یادداشت‌های زمین‌شناسی / دگرسانی")

    # بازبینی و اصلاح مجاز توسط مهندس اکتشاف
    review_status = models.CharField(
        max_length=20, choices=REVIEW_STATUS_CHOICES, default="pending", verbose_name="وضعیت بازبینی"
    )
    override_cr_pct = models.DecimalField(
        max_digits=6,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("120.00"))],
        verbose_name="درصد CR اصلاح‌شده (در صورت بازنگری)",
    )
    review_notes = models.TextField(blank=True, verbose_name="یادداشت بازبینی")
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_core_records",
        verbose_name="بازبینی‌کننده",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True, verbose_name="زمان بازبینی")

    class Meta:
        verbose_name = "رکورد مغزه‌گیری (CR)"
        verbose_name_plural = "رکوردهای مغزه‌گیری (CR)"
        ordering = ["drill_hole", "depth_from", "id"]
        indexes = [
            models.Index(fields=["tab", "drill_hole", "depth_from"]),
        ]

    @property
    def effective_cr_pct(self) -> Decimal:
        return self.override_cr_pct if self.override_cr_pct is not None else self.core_recovery_pct

    def save(self, *args, **kwargs):
        interval = Decimal(self.depth_to) - Decimal(self.depth_from)
        self.drilled_interval_length = _q2(max(interval, ZERO))
        if self.drilled_interval_length > ZERO:
            self.core_recovery_pct = _q2(
                (Decimal(self.recovered_core_length) / self.drilled_interval_length) * HUNDRED
            )
        else:
            self.core_recovery_pct = ZERO
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.drill_hole.hole_code} [{self.depth_from}-{self.depth_to}m] CR={self.effective_cr_pct}%"


CORE_ARRANGEMENT_CHOICES = [
    ("standard_rows", "چیدمان استاندارد ردیفی در جعبه مغزه"),
    ("single_run", "تک‌ران خطی"),
    ("disordered", "نامنظم / جابه‌جاشده"),
    ("unknown", "نامشخص"),
]

IMAGE_QUALITY_CHOICES = [
    ("good", "خوب (واضح و نور مناسب)"),
    ("acceptable", "قابل قبول"),
    ("poor_lighting", "نور نامناسب / سایه‌دار"),
    ("blurry", "تار / خارج از فوکوس"),
    ("obstructed", "دارای مانع یا پوشش ناقص"),
]

CV_STATUS_CHOICES = [
    ("not_available", "پردازش تصویر خودکار نصب نیست — ثبت دستی/مهندسی"),
    ("manual_logged", "اندازه‌گیری دستی ثبت شده"),
    ("reviewed", "تأیید شده توسط زمین‌شناس"),
]


class CoreImage(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="core_images",
        verbose_name="تب حفاری اکتشافی",
    )
    drill_hole = models.ForeignKey(
        DrillHole,
        on_delete=models.CASCADE,
        related_name="core_images",
        verbose_name="گمانه",
    )
    core_record = models.ForeignKey(
        CoreRecoveryRecord,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="images",
        verbose_name="رکورد مغزه‌گیری مرتبط",
    )
    image = models.ImageField(
        upload_to="exploration_drilling/core_images/%Y/%m/",
        verbose_name="تصویر مغزه",
    )
    box_number = models.CharField(max_length=50, blank=True, verbose_name="شماره جعبه")
    depth_from = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="از عمق (متر)"
    )
    depth_to = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="تا عمق (متر)"
    )
    captured_at = models.DateField(null=True, blank=True, verbose_name="تاریخ تصویربرداری")

    # متادیتای فنی کیفیت و کالیبراسیون تصویر (برای جلوگیری از تحلیل غیرمعتبر RQD از عکس ساده)
    image_width_px = models.PositiveIntegerField(null=True, blank=True, verbose_name="عرض تصویر (پیکسل)")
    image_height_px = models.PositiveIntegerField(null=True, blank=True, verbose_name="ارتفاع تصویر (پیکسل)")
    scale_reference_present = models.BooleanField(
        default=False, verbose_name="وجود خط‌کش / مقیاس مرجع در تصویر"
    )
    scale_mm_per_pixel = models.DecimalField(
        max_digits=10,
        decimal_places=4,
        null=True,
        blank=True,
        validators=[MinValueValidator(Decimal("0.0001"))],
        verbose_name="مقیاس کالیبره‌شده (میلی‌متر بر پیکسل)",
    )
    core_arrangement = models.CharField(
        max_length=30,
        choices=CORE_ARRANGEMENT_CHOICES,
        default="standard_rows",
        verbose_name="آرایش مغزه در تصویر",
    )
    image_quality = models.CharField(
        max_length=30,
        choices=IMAGE_QUALITY_CHOICES,
        default="good",
        verbose_name="کیفیت فنی تصویر",
    )
    fracture_distinction_verified = models.BooleanField(
        default=False,
        verbose_name="تفکیک شکستگی طبیعی از شکستگی ناشی از حفاری بررسی شده",
    )
    cv_analysis_status = models.CharField(
        max_length=30,
        choices=CV_STATUS_CHOICES,
        default="not_available",
        verbose_name="وضعیت پردازش تصویر",
    )
    notes = models.TextField(blank=True, verbose_name="توضیحات تصویر")

    class Meta:
        verbose_name = "تصویر مغزه حفاری"
        verbose_name_plural = "تصاویر مغزه حفاری"
        ordering = ["drill_hole", "depth_from", "-created_at"]

    def __str__(self):
        return f"{self.drill_hole.hole_code} | Box {self.box_number or '-'} [{self.depth_from}-{self.depth_to}m]"


RQD_METHOD_CHOICES = [
    ("manual_tape", "اندازه‌گیری مستقیم با متر روی جعبه مغزه"),
    ("box_log_assisted", "ثبت قطعه به قطعه همراه تصویر مرجع"),
    ("reviewed_override", "بازبینی و اصلاح کارشناسی"),
]


def classify_rqd(pct: Decimal | float | None) -> str:
    if pct is None:
        return "نامشخص"
    val = float(pct)
    if val < 25:
        return "بسیار ضعیف (Very Poor)"
    if val < 50:
        return "ضعیف (Poor)"
    if val < 75:
        return "متوسط (Fair)"
    if val < 90:
        return "خوب (Good)"
    return "عالی (Excellent)"


class RQDMeasurement(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="rqd_measurements",
        verbose_name="تب حفاری اکتشافی",
    )
    drill_hole = models.ForeignKey(
        DrillHole,
        on_delete=models.CASCADE,
        related_name="rqd_measurements",
        verbose_name="گمانه",
    )
    core_record = models.ForeignKey(
        CoreRecoveryRecord,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="rqd_measurements",
        verbose_name="رکورد مغزه‌گیری مرتبط",
    )
    depth_from = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="از عمق (متر)"
    )
    depth_to = models.DecimalField(
        max_digits=10, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="تا عمق (متر)"
    )
    total_run_length = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="طول کل ران اندازه‌گیری‌شده (متر)",
    )
    # لیست طول قطعات سالم به سانتی‌متر — قطعات >= 10 سانتی‌متر به صورت خودکار جمع می‌شوند
    intact_pieces_cm = models.JSONField(
        default=list,
        blank=True,
        verbose_name="طول قطعات مغزه (سانتی‌متر)",
    )
    qualifying_pieces_sum_m = models.DecimalField(
        max_digits=10,
        decimal_places=3,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مجموع طول قطعات ≥ ۱۰ سانتی‌متر (متر)",
    )
    rqd_pct = models.DecimalField(
        max_digits=6, decimal_places=2, default=ZERO, verbose_name="درصد RQD محاسبه‌شده"
    )
    natural_fracture_count = models.PositiveIntegerField(
        null=True, blank=True, verbose_name="تعداد شکستگی‌های طبیعی"
    )
    drilling_induced_fracture_count = models.PositiveIntegerField(
        null=True, blank=True, verbose_name="تعداد شکستگی‌های ناشی از حفاری (حذف‌شده از RQD)"
    )
    measurement_method = models.CharField(
        max_length=30,
        choices=RQD_METHOD_CHOICES,
        default="manual_tape",
        verbose_name="روش اندازه‌گیری",
    )
    review_status = models.CharField(
        max_length=20, choices=REVIEW_STATUS_CHOICES, default="pending", verbose_name="وضعیت بازبینی"
    )
    override_rqd_pct = models.DecimalField(
        max_digits=6,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO), MaxValueValidator(HUNDRED)],
        verbose_name="RQD اصلاح‌شده کارشناسی (٪)",
    )
    review_notes = models.TextField(blank=True, verbose_name="یادداشت بازبینی / تفکیک شکستگی‌ها")
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="reviewed_rqd_measurements",
        verbose_name="بازبینی‌کننده",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True, verbose_name="زمان بازبینی")

    class Meta:
        verbose_name = "اندازه‌گیری RQD"
        verbose_name_plural = "اندازه‌گیری‌های RQD"
        ordering = ["drill_hole", "depth_from", "id"]
        indexes = [
            models.Index(fields=["tab", "drill_hole", "depth_from"]),
        ]

    @property
    def effective_rqd_pct(self) -> Decimal:
        return self.override_rqd_pct if self.override_rqd_pct is not None else self.rqd_pct

    @property
    def quality_class(self) -> str:
        return classify_rqd(self.effective_rqd_pct)

    def save(self, *args, **kwargs):
        if isinstance(self.intact_pieces_cm, list) and len(self.intact_pieces_cm) > 0:
            qualifying_cm = sum(
                (Decimal(str(x)) for x in self.intact_pieces_cm if Decimal(str(x)) >= Decimal("10")),
                ZERO,
            )
            self.qualifying_pieces_sum_m = _q3(qualifying_cm / HUNDRED)
        if self.total_run_length and Decimal(self.total_run_length) > ZERO:
            raw_pct = (Decimal(self.qualifying_pieces_sum_m) / Decimal(self.total_run_length)) * HUNDRED
            self.rqd_pct = _q2(min(raw_pct, HUNDRED))
        else:
            self.rqd_pct = ZERO
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.drill_hole.hole_code} [{self.depth_from}-{self.depth_to}m] RQD={self.effective_rqd_pct}%"


# ── ۸. مدیریت هزینه‌ها و بودجه حفاری ─────────────────────────────────────

EXPENSE_CATEGORY_CHOICES = [
    ("contractor", "هزینه پیمانکار حفاری"),
    ("fuel", "سوخت"),
    ("consumables", "اقلام مصرفی (مته، بنتونیت، جعبه‌مغزه و ...)"),
    ("spare_parts", "قطعات یدکی"),
    ("maintenance", "تعمیرات و نگهداری"),
    ("labor", "دستمزد و نیروی انسانی"),
    ("relocation", "جابه‌جایی و تجهیز کارگاه"),
    ("other", "سایر هزینه‌های مستقیم حفاری"),
]

BUDGET_CATEGORY_CHOICES = [("total", "کل بودجه پروژه / گمانه")] + EXPENSE_CATEGORY_CHOICES


class DrillingPlannedBudget(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="drilling_budgets",
        verbose_name="تب حفاری اکتشافی",
    )
    project = models.ForeignKey(
        ExplorationProject,
        on_delete=models.CASCADE,
        related_name="planned_budgets",
        verbose_name="پروژه اکتشافی",
    )
    drill_hole = models.ForeignKey(
        DrillHole,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="planned_budgets",
        verbose_name="گمانه (اختیاری)",
    )
    equipment = models.ForeignKey(
        DrillingEquipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="planned_budgets",
        verbose_name="دستگاه (اختیاری)",
    )
    contractor = models.ForeignKey(
        "machines.Contractor",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drilling_planned_budgets",
        verbose_name="پیمانکار (اختیاری)",
    )
    category = models.CharField(
        max_length=30,
        choices=BUDGET_CATEGORY_CHOICES,
        default="total",
        verbose_name="سرفصل بودجه",
    )
    planned_amount = models.DecimalField(
        max_digits=16,
        decimal_places=2,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مبلغ بودجه برنامه‌ای",
    )
    planned_cost_per_meter = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="هزینه برنامه‌ای هر متر",
    )
    period_from = models.DateField(null=True, blank=True, verbose_name="از تاریخ")
    period_to = models.DateField(null=True, blank=True, verbose_name="تا تاریخ")
    notes = models.TextField(blank=True, verbose_name="توضیحات")

    class Meta:
        verbose_name = "بودجه برنامه‌ای حفاری"
        verbose_name_plural = "بودجه‌های برنامه‌ای حفاری"
        ordering = ["-created_at", "id"]

    def __str__(self):
        return f"{self.project.code} | {self.get_category_display()} | {self.planned_amount}"


class DrillingExpense(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="drilling_expenses",
        verbose_name="تب حفاری اکتشافی",
    )
    project = models.ForeignKey(
        ExplorationProject,
        on_delete=models.CASCADE,
        related_name="expenses",
        verbose_name="پروژه اکتشافی",
    )
    drill_hole = models.ForeignKey(
        DrillHole,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="expenses",
        verbose_name="گمانه (اختیاری)",
    )
    equipment = models.ForeignKey(
        DrillingEquipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="expenses",
        verbose_name="دستگاه حفاری (اختیاری)",
    )
    contractor = models.ForeignKey(
        "machines.Contractor",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="drilling_expenses",
        verbose_name="پیمانکار (اختیاری)",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ هزینه")
    category = models.CharField(
        max_length=30,
        choices=EXPENSE_CATEGORY_CHOICES,
        db_index=True,
        verbose_name="سرفصل هزینه",
    )
    amount = models.DecimalField(
        max_digits=16,
        decimal_places=2,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مبلغ کل هزینه",
    )
    quantity = models.DecimalField(
        max_digits=12,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مقدار / متراژ",
    )
    unit = models.CharField(max_length=40, blank=True, verbose_name="واحد (متر، لیتر، عدد و ...)")
    unit_cost = models.DecimalField(
        max_digits=14,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="نرخ واحد",
    )
    invoice_number = models.CharField(max_length=80, blank=True, verbose_name="شماره فاکتور / سند")
    description = models.TextField(blank=True, verbose_name="شرح هزینه")
    approval_status = models.CharField(
        max_length=20,
        choices=[("draft", "ثبت اولیه"), ("approved", "تأیید شده"), ("rejected", "رد شده")],
        default="approved",
        db_index=True,
        verbose_name="وضعیت تأیید",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="approved_drilling_expenses",
        verbose_name="تأییدکننده",
    )
    approved_at = models.DateTimeField(null=True, blank=True, verbose_name="زمان تأیید")

    class Meta:
        verbose_name = "هزینه حفاری اکتشافی"
        verbose_name_plural = "هزینه‌های حفاری اکتشافی"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "project", "category"]),
            models.Index(fields=["tab", "drill_hole"]),
            models.Index(fields=["tab", "equipment"]),
            models.Index(fields=["tab", "contractor"]),
        ]

    def __str__(self):
        return f"{self.date} | {self.project.code} | {self.get_category_display()} | {self.amount}"
