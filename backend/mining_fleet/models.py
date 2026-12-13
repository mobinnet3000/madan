"""مدل‌های پایگاه داده ماژول مدیریت ناوگان معدنی و تحلیل چرخه بارگیری و حمل.

- ایزولاسیون کامل به ازای هر تب (`FactoryTab` از نوع `fleet_haulage`) و کارخانه
- سازگاری کامل با ممیزی (`created_by/at`, `updated_by/at`, وضعیت تأیید و قفل رکورد تأییدشده)
- آمادگی ساختاری برای یکپارچه‌سازی آینده با GPS، تله‌متری، FMS، باسکول و سنسورهای سوخت (`data_source`, `external_source_id`, `telemetry_metadata`) بدون شبیه‌سازی تله‌متری جعلی
- جلوگیری از شمارش مضاعف هزینه‌های ثبت‌شده در مدیریت دارایی‌ها (`already_in_asset_management`, `asset_tab_record`)
"""

from __future__ import annotations

from decimal import Decimal, ROUND_HALF_UP
from django.conf import settings
from django.core.validators import MinValueValidator, MaxValueValidator
from django.db import models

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


DATA_SOURCE_CHOICES = [
    ("manual", "ثبت دستی (Manual)"),
    ("gps_telemetry", "تله‌متری GPS (آینده)"),
    ("fms_import", "سیستم مدیریت ناوگان FMS (آینده)"),
    ("weighbridge", "باسکول (آینده)"),
    ("fuel_sensor", "سنسور سوخت (آینده)"),
    ("plc_sensor", "PLC / سنسور صنعتی (آینده)"),
]

APPROVAL_STATUS_CHOICES = [
    ("draft", "پیش‌نویس"),
    ("submitted", "ارسال شده (در انتظار تأیید)"),
    ("approved", "تأیید شده"),
    ("rejected", "رد شده"),
]


# ── ۱. موقعیت‌های عملیاتی، نقاط بارگیری و تخلیه ──────────────────────────

LOCATION_TYPE_CHOICES = [
    ("area", "محدوده / جبهه کاری (Area)"),
    ("loading_point", "نقطه بارگیری (Loading Point)"),
    ("dumping_point", "نقطه تخلیه (Dumping Point)"),
    ("stockpile", "دپو / استاک‌پایل (Stockpile)"),
    ("processing_plant", "کارخانه فرآوری / سنگ‌شکن"),
]


class OperationalLocation(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_locations",
        verbose_name="تب ناوگان و حمل",
    )
    code = models.CharField(max_length=50, verbose_name="کد موقعیت")
    name = models.CharField(max_length=150, verbose_name="نام موقعیت / نقطه")
    location_type = models.CharField(
        max_length=30, choices=LOCATION_TYPE_CHOICES, default="area", db_index=True, verbose_name="نوع موقعیت"
    )
    parent_area = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="sub_locations",
        verbose_name="محدوده بالادستی",
    )
    nominal_distance_km = models.DecimalField(
        max_digits=8,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مسافت اسمی حمل (کیلومتر)",
    )
    elevation_m = models.DecimalField(
        max_digits=9, decimal_places=2, null=True, blank=True, verbose_name="تراز ارتفاعی (متر)"
    )
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    notes = models.TextField(blank=True, verbose_name="توضیحات")

    class Meta:
        verbose_name = "موقعیت عملیاتی معدن"
        verbose_name_plural = "موقعیت‌های عملیاتی معدن"
        ordering = ["location_type", "code", "name"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "code"], name="uniq_fleet_location_code_per_tab"),
        ]

    def __str__(self):
        return f"{self.code} — {self.name}"


# ── ۲. دسته‌بندی مواد معدنی (Ore / Waste / Low-grade / Custom) ────────────

MATERIAL_CLASS_CHOICES = [
    ("ore", "ماده معدنی / سنگ پرعیار (Ore)"),
    ("waste", "باطله (Waste)"),
    ("low_grade_ore", "ماده معدنی کم‌عیار (Low-grade Ore)"),
    ("other", "سایر مصالح"),
]

DEFAULT_MATERIAL_CATEGORIES = [
    ("ore", "سنگ آهن / ماده معدنی (Ore)", "ore", "#16a34a", 1),
    ("waste", "باطله (Waste)", "waste", "#64748b", 2),
    ("low_grade_ore", "ماده معدنی کم‌عیار (Low-grade Ore)", "low_grade_ore", "#d97706", 3),
    ("other", "سایر مصالح", "other", "#0ea5e9", 4),
]


class MaterialCategory(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_material_categories",
        verbose_name="تب ناوگان و حمل",
    )
    code = models.SlugField(max_length=50, verbose_name="کد ماده")
    name = models.CharField(max_length=120, verbose_name="نام دسته ماده")
    classification = models.CharField(
        max_length=25, choices=MATERIAL_CLASS_CHOICES, default="other", db_index=True, verbose_name="طبقه‌بندی استاندارد"
    )
    color = models.CharField(max_length=20, default="#0ea5e9", verbose_name="رنگ نمایشی")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    is_system = models.BooleanField(default=False, verbose_name="دسته استاندارد سیستم")
    order = models.PositiveIntegerField(default=100, verbose_name="ترتیب")

    class Meta:
        verbose_name = "دسته ماده معدنی"
        verbose_name_plural = "دسته‌های مواد معدنی"
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "code"], name="uniq_fleet_mat_code_per_tab"),
            models.UniqueConstraint(fields=["tab", "name"], name="uniq_fleet_mat_name_per_tab"),
        ]

    def __str__(self):
        return self.name


def ensure_default_material_categories(tab) -> int:
    if not tab or not getattr(tab, "pk", None):
        return 0
    existing = set(MaterialCategory.objects.filter(tab=tab).values_list("code", flat=True))
    to_create = [
        MaterialCategory(
            tab=tab, code=code, name=name, classification=cls, color=color, is_system=True, order=order
        )
        for code, name, cls, color, order in DEFAULT_MATERIAL_CATEGORIES
        if code not in existing
    ]
    if to_create:
        MaterialCategory.objects.bulk_create(to_create)
    return len(to_create)


# ── ۳. گروه‌های ناوگان و رجیستری تجهیزات معدنی (Section A) ────────────────


class FleetEquipmentGroup(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_groups",
        verbose_name="تب ناوگان و حمل",
    )
    name = models.CharField(max_length=120, verbose_name="نام گروه ناوگان")
    operating_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="equipment_groups",
        verbose_name="محدوده عملیاتی",
    )
    description = models.TextField(blank=True, verbose_name="توضیحات")
    is_active = models.BooleanField(default=True, verbose_name="فعال")

    class Meta:
        verbose_name = "گروه ناوگان"
        verbose_name_plural = "گروه‌های ناوگان"
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "name"], name="uniq_fleet_group_name_per_tab"),
        ]

    def __str__(self):
        return self.name


EQUIPMENT_CATEGORY_CHOICES = [
    ("haul_truck", "دامپتراک / کامیون حمل (Haul / Dump Truck)"),
    ("excavator", "بیل مکانیکی (Excavator)"),
    ("hydraulic_shovel", "شاوله هیدرولیکی (Hydraulic Shovel)"),
    ("wheel_loader", "لودر چرخ‌لاستیکی (Wheel Loader)"),
    ("bulldozer", "بولدوزر (Bulldozer)"),
    ("motor_grader", "گریدر (Motor Grader)"),
    ("drilling_machine", "دستگاه حفاری (Drilling Machine)"),
    ("other", "سایر ماشین‌آلات معدنی"),
]

LOADER_CATEGORIES = frozenset({"excavator", "hydraulic_shovel", "wheel_loader"})
HAULER_CATEGORIES = frozenset({"haul_truck"})

EQUIPMENT_STATUS_CHOICES = [
    ("active", "فعال (Active)"),
    ("operating", "در حال کار (Operating)"),
    ("idle", "آماده‌به‌کار / بیکار (Idle)"),
    ("under_maintenance", "در حال تعمیر (Under Maintenance)"),
    ("out_of_service", "خارج از سرویس (Out of Service)"),
]


class MiningEquipment(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="mining_equipments",
        verbose_name="تب ناوگان و حمل",
    )
    equipment_code = models.CharField(max_length=60, verbose_name="شناسه / کد تجهیز")
    name = models.CharField(max_length=180, verbose_name="نام تجهیز")
    category = models.CharField(
        max_length=30, choices=EQUIPMENT_CATEGORY_CHOICES, default="haul_truck", db_index=True, verbose_name="دسته تجهیز"
    )
    manufacturer = models.CharField(max_length=120, blank=True, verbose_name="سازنده")
    model_name = models.CharField(max_length=120, blank=True, verbose_name="مدل")
    serial_number = models.CharField(max_length=120, blank=True, verbose_name="شماره سریال")
    rated_capacity = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="ظرفیت اسمی (تن یا مترمکعب)",
    )
    capacity_unit = models.CharField(max_length=20, default="تن", verbose_name="واحد ظرفیت")
    max_payload_limit_ton = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="حد مجاز بارگیری / ظرفیت اسمی تناژ (تن)",
    )
    nominal_hourly_capacity_tph = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="ظرفیت ساعتی اسمی (تن/ساعت)",
    )
    operating_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="equipments",
        verbose_name="موقعیت عملیاتی فعلی",
    )
    equipment_group = models.ForeignKey(
        FleetEquipmentGroup,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="equipments",
        verbose_name="گروه ناوگان",
    )
    assigned_loader = models.ForeignKey(
        "self",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_trucks",
        verbose_name="تجهیز بارگیری متصل (برای دامپتراک‌ها)",
    )
    assigned_shift = models.CharField(max_length=80, blank=True, verbose_name="شیفت تخصیصی")
    assigned_operator = models.CharField(max_length=150, blank=True, verbose_name="اپراتور تخصیصی")
    acquisition_date = models.DateField(null=True, blank=True, verbose_name="تاریخ خرید / بهره‌برداری")
    status = models.CharField(
        max_length=25, choices=EQUIPMENT_STATUS_CHOICES, default="active", db_index=True, verbose_name="وضعیت عملیاتی"
    )
    is_archived = models.BooleanField(default=False, db_index=True, verbose_name="بایگانی شده")
    technical_specs = models.TextField(blank=True, verbose_name="مشخصات فنی")
    maintenance_notes = models.TextField(blank=True, verbose_name="سوابق / یادداشت‌های تعمیراتی")
    asset_cost_center_code = models.CharField(
        max_length=80,
        blank=True,
        verbose_name="کد محل مصرف در مدیریت دارایی‌ها / انبار",
    )
    linked_device = models.ForeignKey(
        "machines.Device",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="fleet_equipment_links",
        verbose_name="تجهیز مرتبط در سامانه",
    )
    external_telemetry_id = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="شناسه خارجی GPS / FMS (آماده یکپارچه‌سازی آینده)",
    )

    class Meta:
        verbose_name = "تجهیز ناوگان معدنی"
        verbose_name_plural = "تجهیزات ناوگان معدنی"
        ordering = ["is_archived", "category", "equipment_code"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "equipment_code"], name="uniq_mining_eq_code_per_tab"),
        ]
        indexes = [
            models.Index(fields=["tab", "category", "status"]),
            models.Index(fields=["tab", "is_archived"]),
        ]

    @property
    def is_loader(self) -> bool:
        return self.category in LOADER_CATEGORIES

    @property
    def is_hauler(self) -> bool:
        return self.category in HAULER_CATEGORIES

    def __str__(self):
        return f"{self.equipment_code} — {self.name}"


# ── ۴. دسته‌های توقف ناوگان (Section E — 12 استاندارد) ────────────────────

DEFAULT_FLEET_DOWNTIME_CATEGORIES = [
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


class FleetDowntimeCategory(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_downtime_categories",
        verbose_name="تب ناوگان و حمل",
    )
    code = models.SlugField(max_length=60, verbose_name="کد دسته")
    name = models.CharField(max_length=120, verbose_name="عنوان دسته توقف")
    is_planned = models.BooleanField(default=False, verbose_name="توقف برنامه‌ریزی‌شده")
    color = models.CharField(max_length=20, default="#64748b", verbose_name="رنگ")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    is_system = models.BooleanField(default=False, verbose_name="دسته استاندارد سیستم")
    order = models.PositiveIntegerField(default=100, verbose_name="ترتیب")

    class Meta:
        verbose_name = "دسته توقف ناوگان"
        verbose_name_plural = "دسته‌های توقف ناوگان"
        ordering = ["order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "code"], name="uniq_fleet_dt_cat_code_per_tab"),
            models.UniqueConstraint(fields=["tab", "name"], name="uniq_fleet_dt_cat_name_per_tab"),
        ]

    def __str__(self):
        return self.name


def ensure_default_fleet_downtime_categories(tab) -> int:
    if not tab or not getattr(tab, "pk", None):
        return 0
    existing = set(FleetDowntimeCategory.objects.filter(tab=tab).values_list("code", flat=True))
    to_create = [
        FleetDowntimeCategory(
            tab=tab, code=code, name=name, is_planned=is_planned, color=color, description=desc, is_system=True, order=order
        )
        for code, name, is_planned, color, desc, order in DEFAULT_FLEET_DOWNTIME_CATEGORIES
        if code not in existing
    ]
    if to_create:
        FleetDowntimeCategory.objects.bulk_create(to_create)
    return len(to_create)


# ── ۵. گزارش عملکرد روزانه تجهیزات (Section B) ───────────────────────────


class DailyEquipmentReport(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_daily_reports",
        verbose_name="تب ناوگان و حمل",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ")
    shift_name = models.CharField(max_length=80, verbose_name="شیفت کاری")
    equipment = models.ForeignKey(
        MiningEquipment,
        on_delete=models.PROTECT,
        related_name="daily_reports",
        verbose_name="تجهیز",
    )
    assigned_loader = models.ForeignKey(
        MiningEquipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="paired_hauler_reports",
        verbose_name="تجهیز بارگیری همکار (برای دامپتراک)",
    )
    operator_name = models.CharField(max_length=150, verbose_name="نام اپراتور")
    operating_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="daily_reports_area",
        verbose_name="محدوده عملیاتی",
    )
    loading_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="daily_reports_loading",
        verbose_name="نقطه بارگیری",
    )
    dumping_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="daily_reports_dumping",
        verbose_name="نقطه تخلیه",
    )
    material_category = models.ForeignKey(
        MaterialCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="daily_reports",
        verbose_name="نوع ماده معدنی",
    )

    # ── ورودی‌های زمانی (Manual) ──
    scheduled_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات برنامه‌ای شیفت",
    )
    actual_working_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات کارکرد واقعی",
    )
    effective_operating_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات بهره‌برداری مفید",
    )
    planned_maintenance_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات تعمیرات برنامه‌ریزی‌شده",
    )
    unplanned_downtime_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO), MaxValueValidator(Decimal("24.00"))],
        verbose_name="ساعات توقف غیربرنامه‌ای",
    )
    downtime_reasons_summary = models.TextField(blank=True, verbose_name="شرح علل توقف")

    # ── تولید و مصرف سوخت (Manual) ──
    transported_tonnage = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="تناژ جابه‌جاشده / بارگیری‌شده (تن)",
    )
    cycles_count = models.PositiveIntegerField(default=0, verbose_name="تعداد سیکل بارگیری/حمل")
    fuel_consumption_liters = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        default=ZERO,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مصرف سوخت (لیتر)",
    )

    # ── فیلدهای اختصاصی تجهیزات بارگیری و حمل (دقیقه) ──
    avg_loading_time_min = models.DecimalField(
        max_digits=8, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(ZERO)], verbose_name="میانگین زمان بارگیری (دقیقه)"
    )
    avg_truck_waiting_time_min = models.DecimalField(
        max_digits=8, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(ZERO)], verbose_name="میانگین زمان انتظار کامیون (دقیقه)"
    )
    avg_loaded_haul_min = models.DecimalField(
        max_digits=8, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(ZERO)], verbose_name="میانگین زمان حمل پر (دقیقه)"
    )
    avg_empty_return_min = models.DecimalField(
        max_digits=8, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(ZERO)], verbose_name="میانگین زمان بازگشت خالی (دقیقه)"
    )
    avg_queueing_min = models.DecimalField(
        max_digits=8, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(ZERO)], verbose_name="میانگین زمان صف (دقیقه)"
    )
    avg_dumping_min = models.DecimalField(
        max_digits=8, decimal_places=2, null=True, blank=True, validators=[MinValueValidator(ZERO)], verbose_name="میانگین زمان تخلیه (دقیقه)"
    )
    operational_notes = models.TextField(blank=True, verbose_name="یادداشت‌های عملیاتی")

    # ── شاخص‌های محاسبه‌شده خودکار (جدا از ورودی دستی) ──
    total_downtime_hours = models.DecimalField(
        max_digits=5, decimal_places=2, default=ZERO, verbose_name="کل ساعات توقف (محاسبه‌شده)"
    )
    availability_pct = models.DecimalField(
        max_digits=6, decimal_places=2, null=True, blank=True, verbose_name="دسترس‌پذیری Availability (%)"
    )
    utilization_pct = models.DecimalField(
        max_digits=6, decimal_places=2, null=True, blank=True, verbose_name="بهره‌برداری Utilization (%)"
    )
    avg_payload_ton = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, verbose_name="میانگین بار هر سیکل (تن)"
    )
    productivity_tph = models.DecimalField(
        max_digits=10, decimal_places=2, null=True, blank=True, verbose_name="بهره‌وری ساعتی (تن/ساعت)"
    )
    fuel_per_ton = models.DecimalField(
        max_digits=10, decimal_places=4, null=True, blank=True, verbose_name="مصرف سوخت به ازای هر تن (لیتر/تن)"
    )

    # ── منبع داده (آمادگی تله‌متری آینده) ──
    data_source = models.CharField(
        max_length=25, choices=DATA_SOURCE_CHOICES, default="manual", db_index=True, verbose_name="منبع داده"
    )
    external_source_id = models.CharField(max_length=100, blank=True, verbose_name="شناسه سامانه خارجی")
    telemetry_metadata = models.JSONField(default=dict, blank=True, verbose_name="متادیتای تله‌متری")

    # ── گردش‌کار تأیید ──
    status = models.CharField(
        max_length=20, choices=APPROVAL_STATUS_CHOICES, default="submitted", db_index=True, verbose_name="وضعیت تأیید"
    )
    submitted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="submitted_fleet_reports"
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="approved_fleet_reports"
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.TextField(blank=True)

    class Meta:
        verbose_name = "گزارش عملکرد روزانه تجهیز"
        verbose_name_plural = "گزارش‌های عملکرد روزانه تجهیزات"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "equipment", "date"]),
            models.Index(fields=["tab", "status"]),
        ]

    def compute_metrics(self):
        sched = Decimal(self.scheduled_hours or 0)
        eff = Decimal(self.effective_operating_hours or 0)
        dt = Decimal(self.planned_maintenance_hours or 0) + Decimal(self.unplanned_downtime_hours or 0)
        self.total_downtime_hours = _q2(dt)

        if sched > ZERO:
            avail = max(sched - dt, ZERO) / sched * HUNDRED
            self.availability_pct = _q2(min(avail, HUNDRED))
            util = (eff / sched) * HUNDRED
            self.utilization_pct = _q2(min(util, HUNDRED))
        else:
            self.availability_pct = None
            self.utilization_pct = None

        tons = Decimal(self.transported_tonnage or 0)
        if self.cycles_count and self.cycles_count > 0:
            self.avg_payload_ton = _q2(tons / Decimal(self.cycles_count))
        else:
            self.avg_payload_ton = None

        if eff > ZERO and tons > ZERO:
            self.productivity_tph = _q2(tons / eff)
        else:
            self.productivity_tph = None

        fuel = Decimal(self.fuel_consumption_liters or 0)
        if tons > ZERO and fuel > ZERO:
            self.fuel_per_ton = (fuel / tons).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP)
        else:
            self.fuel_per_ton = None

    def save(self, *args, **kwargs):
        if not self.assigned_loader_id and self.equipment_id and self.equipment.assigned_loader_id:
            self.assigned_loader_id = self.equipment.assigned_loader_id
        self.compute_metrics()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.date} | {self.equipment.equipment_code} | {self.shift_name}"


# ── ۶. تحلیل چرخه بارگیری و حمل ۶ مرحله‌ای (Section C) ───────────────────


class HaulageCycleRecord(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="haulage_cycles",
        verbose_name="تب ناوگان و حمل",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ")
    shift_name = models.CharField(max_length=80, verbose_name="شیفت")
    truck = models.ForeignKey(
        MiningEquipment,
        on_delete=models.PROTECT,
        related_name="truck_cycles",
        verbose_name="دامپتراک / کامیون حمل",
    )
    loader = models.ForeignKey(
        MiningEquipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="loader_cycles",
        verbose_name="تجهیز بارگیری (بیل/لودر/شاوله)",
    )
    operator_name = models.CharField(max_length=150, blank=True, verbose_name="اپراتور")
    loading_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="cycles_loading",
        verbose_name="نقطه بارگیری",
    )
    dumping_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="cycles_dumping",
        verbose_name="نقطه تخلیه",
    )
    material_category = models.ForeignKey(
        MaterialCategory,
        on_delete=models.PROTECT,
        related_name="haulage_cycles",
        verbose_name="نوع ماده",
    )
    payload_tonnage = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="وزن بار حمل‌شده (تن)",
    )
    haul_distance_km = models.DecimalField(
        max_digits=8,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مسافت حمل (کیلومتر)",
    )

    # ── ۶ مرحله چرخه حمل (دقیقه) ──
    queueing_min = models.DecimalField(
        max_digits=8, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="۱. زمان صف در نقطه بارگیری (دقیقه)"
    )
    loading_min = models.DecimalField(
        max_digits=8, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="۲. زمان بارگیری (دقیقه)"
    )
    loaded_haul_min = models.DecimalField(
        max_digits=8, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="۳. زمان حمل پر (دقیقه)"
    )
    dumping_min = models.DecimalField(
        max_digits=8, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="۴. زمان تخلیه (دقیقه)"
    )
    empty_return_min = models.DecimalField(
        max_digits=8, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="۵. زمان بازگشت خالی (دقیقه)"
    )
    next_cycle_wait_min = models.DecimalField(
        max_digits=8, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="۶. انتظار برای سیکل بعدی (دقیقه)"
    )

    # ── محاسبه‌شده خودکار ──
    # Total Cycle Time = Queueing + Loading + Loaded Haul + Dumping + Empty Return
    total_cycle_min = models.DecimalField(
        max_digits=9, decimal_places=2, default=ZERO, verbose_name="مدت کل چرخه استاندارد (دقیقه)"
    )
    total_cycle_with_wait_min = models.DecimalField(
        max_digits=9, decimal_places=2, default=ZERO, verbose_name="مدت کل شامل انتظار بعدی (دقیقه)"
    )
    is_valid_cycle = models.BooleanField(default=True, db_index=True, verbose_name="سیکل معتبر")

    # ── تفکیک شفاف داده دستی از تله‌متری ──
    data_source = models.CharField(
        max_length=25, choices=DATA_SOURCE_CHOICES, default="manual", db_index=True, verbose_name="منبع ثبت داده"
    )
    external_source_id = models.CharField(max_length=100, blank=True, verbose_name="شناسه تله‌متری/FMS")
    telemetry_metadata = models.JSONField(default=dict, blank=True, verbose_name="متادیتای تله‌متری")
    notes = models.TextField(blank=True, verbose_name="توضیحات")

    class Meta:
        verbose_name = "رکورد چرخه حمل"
        verbose_name_plural = "رکوردهای چرخه حمل"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "truck", "date"]),
            models.Index(fields=["tab", "loader", "date"]),
            models.Index(fields=["tab", "data_source"]),
        ]

    def save(self, *args, **kwargs):
        base = (
            Decimal(self.queueing_min or 0)
            + Decimal(self.loading_min or 0)
            + Decimal(self.loaded_haul_min or 0)
            + Decimal(self.dumping_min or 0)
            + Decimal(self.empty_return_min or 0)
        )
        self.total_cycle_min = _q2(base)
        self.total_cycle_with_wait_min = _q2(base + Decimal(self.next_cycle_wait_min or 0))
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.date} | {self.truck.equipment_code} | {self.total_cycle_min}m | {self.payload_tonnage}t"


# ── ۷. رکوردهای توقف ناوگان (Section E) ───────────────────────────────────


class FleetDowntimeRecord(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_downtime_records",
        verbose_name="تب ناوگان و حمل",
    )
    daily_report = models.ForeignKey(
        DailyEquipmentReport,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="downtime_items",
        verbose_name="گزارش روزانه مرتبط",
    )
    equipment = models.ForeignKey(
        MiningEquipment,
        on_delete=models.PROTECT,
        related_name="downtime_records",
        verbose_name="تجهیز",
    )
    category = models.ForeignKey(
        FleetDowntimeCategory,
        on_delete=models.PROTECT,
        related_name="records",
        verbose_name="دسته توقف",
    )
    operating_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="downtime_records",
        verbose_name="موقعیت",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ")
    shift_name = models.CharField(max_length=80, blank=True, verbose_name="شیفت")
    operator_name = models.CharField(max_length=150, blank=True, verbose_name="اپراتور")
    duration_hours = models.DecimalField(
        max_digits=5,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01")), MaxValueValidator(Decimal("24.00"))],
        verbose_name="مدت توقف (ساعت)",
    )
    description = models.TextField(blank=True, verbose_name="شرح خرابی / توقف")
    corrective_action = models.TextField(blank=True, verbose_name="اقدام اصلاحی")
    data_source = models.CharField(max_length=25, choices=DATA_SOURCE_CHOICES, default="manual")

    class Meta:
        verbose_name = "رکورد توقف ناوگان"
        verbose_name_plural = "رکوردهای توقف ناوگان"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "equipment"]),
            models.Index(fields=["tab", "category"]),
        ]

    def __str__(self):
        return f"{self.date} | {self.equipment.equipment_code} | {self.category.name} ({self.duration_hours}h)"


# ── ۸. جابه‌جایی مواد و اهداف تولید (Section F) ───────────────────────────


class MaterialMovementRecord(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_material_movements",
        verbose_name="تب ناوگان و حمل",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ")
    shift_name = models.CharField(max_length=80, verbose_name="شیفت")
    loading_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="movements_loading",
        verbose_name="نقطه بارگیری",
    )
    dumping_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="movements_dumping",
        verbose_name="نقطه تخلیه",
    )
    destination = models.CharField(
        max_length=150, blank=True, verbose_name="مقصد (دپو / کارخانه فرآوری / باطله)"
    )
    equipment = models.ForeignKey(
        MiningEquipment,
        on_delete=models.PROTECT,
        related_name="material_movements",
        verbose_name="تجهیز حمل‌کننده",
    )
    loader = models.ForeignKey(
        MiningEquipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="loaded_movements",
        verbose_name="تجهیز بارگیری",
    )
    material_category = models.ForeignKey(
        MaterialCategory,
        on_delete=models.PROTECT,
        related_name="movements",
        verbose_name="نوع ماده معدنی",
    )
    tonnage = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.01"))],
        verbose_name="تناژ جابه‌جاشده (تن)",
    )
    cycles_count = models.PositiveIntegerField(default=0, verbose_name="تعداد سرویس / سیکل حمل")
    grade_pct = models.DecimalField(
        max_digits=6,
        decimal_places=3,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO), MaxValueValidator(HUNDRED)],
        verbose_name="عیار (٪ — در صورت وجود)",
    )
    notes = models.TextField(blank=True, verbose_name="توضیحات")
    data_source = models.CharField(max_length=25, choices=DATA_SOURCE_CHOICES, default="manual")
    approval_status = models.CharField(
        max_length=20, choices=APPROVAL_STATUS_CHOICES, default="approved", db_index=True
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="approved_fleet_movements"
    )
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "رکورد جابه‌جایی ماده معدنی"
        verbose_name_plural = "رکوردهای جابه‌جایی مواد معدنی"
        ordering = ["-date", "-id"]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "material_category"]),
        ]

    def __str__(self):
        return f"{self.date} | {self.material_category.name} | {self.tonnage}t"


class MiningProductionTarget(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_production_targets",
        verbose_name="تب ناوگان و حمل",
    )
    title = models.CharField(max_length=150, blank=True, verbose_name="عنوان برنامه / هدف")
    period_from = models.DateField(verbose_name="از تاریخ")
    period_to = models.DateField(verbose_name="تا تاریخ")
    material_category = models.ForeignKey(
        MaterialCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="production_targets",
        verbose_name="نوع ماده (خالی = کل جابه‌جایی)",
    )
    operating_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="production_targets",
        verbose_name="محدوده (اختیاری)",
    )
    planned_tonnage = models.DecimalField(
        max_digits=14, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="تناژ هدف برنامه‌ای (تن)"
    )
    planned_stripping_ratio = models.DecimalField(
        max_digits=8, decimal_places=3, null=True, blank=True, validators=[MinValueValidator(ZERO)], verbose_name="نسبت باطله‌برداری هدف"
    )
    planned_cost = models.DecimalField(
        max_digits=16, decimal_places=2, default=ZERO, validators=[MinValueValidator(ZERO)], verbose_name="بودجه هزینه عملیاتی برنامه‌ای"
    )
    notes = models.TextField(blank=True, verbose_name="توضیحات")

    class Meta:
        verbose_name = "هدف برنامه‌ای تولید و هزینه"
        verbose_name_plural = "اهداف برنامه‌ای تولید و هزینه"
        ordering = ["-period_from", "-id"]

    def __str__(self):
        return f"{self.title or 'هدف تولید'} ({self.period_from} تا {self.period_to})"


# ── ۹. تحلیل هزینه‌های عملیاتی استخراج با جلوگیری از شمارش مضاعف (Section G) ──

FLEET_EXPENSE_CATEGORIES = [
    ("fuel", "سوخت"),
    ("equipment_maintenance", "تعمیر و نگهداری تجهیزات"),
    ("spare_parts", "قطعات یدکی"),
    ("labor", "نیروی انسانی و دستمزد"),
    ("contractor_services", "خدمات پیمانکاری"),
    ("equipment_rental", "اجاره ماشین‌آلات"),
    ("transportation", "حمل‌ونقل و لجستیک"),
    ("other", "سایر هزینه‌های عملیاتی"),
]

COST_ALLOCATION_RULES = [
    ("direct_equipment", "تخصیص مستقیم به تجهیز"),
    ("by_tonnage", "تسهیم بر اساس تناژ جابه‌جاشده"),
    ("by_operating_hours", "تسهیم بر اساس ساعات کارکرد"),
    ("shared_fleet", "هزینه عمومی ناوگان"),
]


class FleetOperationalExpense(AuditMixin):
    tab = models.ForeignKey(
        "machines.FactoryTab",
        on_delete=models.CASCADE,
        related_name="fleet_expenses",
        verbose_name="تب ناوگان و حمل",
    )
    date = models.DateField(db_index=True, verbose_name="تاریخ هزینه")
    shift_name = models.CharField(max_length=80, blank=True, verbose_name="شیفت (اختیاری)")
    category = models.CharField(
        max_length=30, choices=FLEET_EXPENSE_CATEGORIES, db_index=True, verbose_name="سرفصل هزینه"
    )
    equipment = models.ForeignKey(
        MiningEquipment,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="expenses",
        verbose_name="تجهیز (اختیاری)",
    )
    operating_location = models.ForeignKey(
        OperationalLocation,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="expenses",
        verbose_name="موقعیت عملیاتی (اختیاری)",
    )
    material_category = models.ForeignKey(
        MaterialCategory,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="expenses",
        verbose_name="نوع ماده (اختیاری)",
    )
    amount = models.DecimalField(
        max_digits=16, decimal_places=2, validators=[MinValueValidator(ZERO)], verbose_name="مبلغ هزینه"
    )
    fuel_liters = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        null=True,
        blank=True,
        validators=[MinValueValidator(ZERO)],
        verbose_name="مقدار سوخت (لیتر — در صورت هزینه سوخت)",
    )
    allocation_rule = models.CharField(
        max_length=30, choices=COST_ALLOCATION_RULES, default="direct_equipment", verbose_name="قاعده تخصیص هزینه"
    )
    # جلوگیری از شمارش مضاعف با ماژول مدیریت دارایی‌ها
    already_in_asset_management = models.BooleanField(
        default=False,
        verbose_name="قبلاً در ماژول مدیریت دارایی‌ها ثبت شده (جلوگیری از شمارش مضاعف)",
    )
    asset_tab_record = models.ForeignKey(
        "machines.FactoryTabRecord",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="linked_fleet_expenses",
        verbose_name="رکورد مرتبط در مدیریت دارایی‌ها (اختیاری)",
    )
    invoice_number = models.CharField(max_length=80, blank=True, verbose_name="شماره سند / فاکتور")
    description = models.TextField(blank=True, verbose_name="شرح هزینه")
    approval_status = models.CharField(
        max_length=20, choices=APPROVAL_STATUS_CHOICES, default="approved", db_index=True
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True, related_name="approved_fleet_expenses"
    )
    approved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        verbose_name = "هزینه عملیاتی ناوگان"
        verbose_name_plural = "هزینه‌های عملیاتی ناوگان"
        ordering = ["-date", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["tab", "asset_tab_record"],
                condition=models.Q(asset_tab_record__isnull=False),
                name="uniq_fleet_expense_asset_record_per_tab",
            ),
        ]
        indexes = [
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "category"]),
            models.Index(fields=["tab", "equipment"]),
        ]

    def __str__(self):
        return f"{self.date} | {self.get_category_display()} | {self.amount}"
