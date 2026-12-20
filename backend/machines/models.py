from django.db import models
from django.core.exceptions import ValidationError
from .utils import clean_json_attributes


class Factory(models.Model):
    name = models.CharField(max_length=255, verbose_name="نام کارخانه")
    address = models.TextField(blank=True, verbose_name="آدرس")

    class Meta:
        verbose_name = "کارخانه"
        verbose_name_plural = "کارخانه‌ها"

    def __str__(self):
        return self.name


class Shift(models.Model):
    line = models.ForeignKey(
        "ProductionLine", on_delete=models.CASCADE, related_name="shifts", verbose_name="خط تولید"
    )
    name = models.CharField(max_length=100, verbose_name="نام شیفت")
    start_time = models.TimeField(verbose_name="ساعت شروع")
    end_time = models.TimeField(verbose_name="ساعت پایان")
    is_active = models.BooleanField(default=True, verbose_name="فعال")

    class Meta:
        verbose_name = "شیفت کاری"
        verbose_name_plural = "شیفت‌های کاری"
        constraints = [
            models.UniqueConstraint(
                fields=["line", "name"], name="uniq_shift_per_line"
            ),
        ]
        ordering = ["line", "start_time"]

    def __str__(self):
        return f"{self.name} - {self.line.name}"


class FailureReason(models.Model):
    tab = models.ForeignKey(
        "FactoryTab",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="failure_reasons",
        verbose_name="تب توقفاتی (خالی = عمومی کارخانه)",
    )
    title = models.CharField(max_length=100, verbose_name="عنوان خرابی")

    class Meta:
        verbose_name = "علت خرابی مرجع"
        verbose_name_plural = "لیست علل خرابی"

    def __str__(self):
        return self.title


class ProductionLineAttribute(models.Model):
    name = models.CharField(
        max_length=100, unique=True, verbose_name="نام ویژگی خط تولید"
    )
    unit = models.CharField(max_length=50, blank=True, verbose_name="واحد اندازه‌گیری")

    class Meta:
        verbose_name = "ویژگی فنی خط تولید"
        verbose_name_plural = "ویژگی‌های فنی خط تولید"

    def __str__(self):
        return f"{self.name} ({self.unit})" if self.unit else self.name


class ProductionLineTemplate(models.Model):
    name = models.CharField(max_length=100, verbose_name="نام مدل/تیپ خط تولید")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    available_attributes = models.ManyToManyField(
        ProductionLineAttribute, verbose_name="ویژگی‌های مورد نیاز این خط"
    )

    class Meta:
        verbose_name = "الگوی خط تولید"
        verbose_name_plural = "الگوهای خط تولید"

    def __str__(self):
        return self.name


LINE_TYPE_CHOICES = [
    ("crushing", "خردایش"),
    ("processing", "فرآوری"),
    ("conveying", "انتقال / نوار نقاله"),
    ("other", "سایر"),
]


class ProductionLine(models.Model):
    name = models.CharField(max_length=255, verbose_name="نام خط تولید")
    factory = models.ForeignKey(
        Factory,
        on_delete=models.CASCADE,
        related_name="lines",
        verbose_name="کارخانه مربوطه",
    )
    description = models.TextField(blank=True, verbose_name="توضیحات خط تولید")
    line_type = models.CharField(
        max_length=20,
        choices=LINE_TYPE_CHOICES,
        default="crushing",
        verbose_name="نوع خط",
    )
    template = models.ForeignKey(
        ProductionLineTemplate, on_delete=models.PROTECT, verbose_name="الگوی خط"
    )
    attributes_values = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="مقادیر ویژگی‌های فنی خط",
        help_text='مثال: {"ظرفیت": 1500, "طول": 75}',
    )

    class Meta:
        verbose_name = "خط تولید"
        verbose_name_plural = "خطوط تولید"
        indexes = [models.Index(fields=["factory", "line_type"])]

    def clean(self):
        super().clean()
        if not self.pk or not self.template_id:
            return
        self.attributes_values = clean_json_attributes(
            self.template, self.attributes_values
        )

    def save(self, *args, **kwargs):
        if self.attributes_values is None:
            self.attributes_values = {}
        if self.pk:
            self.attributes_values = clean_json_attributes(
                self.template, self.attributes_values
            )
            self.full_clean()
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} ({self.factory.name})"


class Attribute(models.Model):
    name = models.CharField(max_length=100, unique=True, verbose_name="نام ویژگی")
    unit = models.CharField(max_length=50, blank=True, verbose_name="واحد اندازه‌گیری")

    class Meta:
        verbose_name = "ویژگی فنی"
        verbose_name_plural = "ویژگی‌های فنی"

    def __str__(self):
        return f"{self.name} ({self.unit})" if self.unit else self.name


class DeviceTemplate(models.Model):
    name = models.CharField(max_length=100, verbose_name="نام مدل/تیپ دستگاه")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    available_attributes = models.ManyToManyField(
        Attribute, blank=True, verbose_name="ویژگی‌های مورد نیاز این مدل"
    )

    class Meta:
        verbose_name = "الگوی دستگاه"
        verbose_name_plural = "الگوهای دستگاه"

    def __str__(self):
        return self.name


class Device(models.Model):
    name = models.CharField(max_length=255, verbose_name="نام دستگاه")
    code = models.CharField(
        max_length=100,
        blank=True,
        verbose_name="کد دستگاه",
        help_text="کد/شماره فنی دستگاه (جدا از نام)",
    )
    line = models.ForeignKey(
        ProductionLine,
        on_delete=models.CASCADE,
        related_name="devices",
        verbose_name="خط تولید",
    )
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب در خط")
    template = models.ForeignKey(
        DeviceTemplate, on_delete=models.PROTECT, verbose_name="الگوی مدل"
    )
    attributes_values = models.JSONField(
        default=dict, blank=True, verbose_name="مقادیر ویژگی‌های فنی"
    )
    image = models.ImageField(
        upload_to="devices/", null=True, blank=True, verbose_name="تصویر دستگاه"
    )

    class Meta:
        verbose_name = "دستگاه"
        verbose_name_plural = "دستگاه‌ها"
        ordering = ["line", "order"]

    def clean(self):
        super().clean()
        if not self.pk or not self.template_id:
            return
        self.attributes_values = clean_json_attributes(
            self.template, self.attributes_values
        )

    def save(self, *args, **kwargs):
        if self.attributes_values is None:
            self.attributes_values = {}
        if self.pk:
            self.attributes_values = clean_json_attributes(
                self.template, self.attributes_values
            )
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.name} (خط {self.line.name} - {self.line.factory.name})"


class DeviceLog(models.Model):
    tab = models.ForeignKey(
        "FactoryTab",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="device_logs",
        verbose_name="تب توقفاتی",
    )
    line = models.ForeignKey(
        ProductionLine,
        on_delete=models.CASCADE,
        related_name="logs",
        verbose_name="خط تولید",
    )
    shift = models.ForeignKey(
        Shift, on_delete=models.PROTECT, related_name="device_logs", verbose_name="شیفت"
    )
    date = models.DateField(verbose_name="تاریخ توقف", db_index=True)
    device = models.ForeignKey(
        Device,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="logs",
        verbose_name="دستگاه خراب/مورد نظر",
        help_text="اختیاری: اگر خرابی مربوط به دستگاه خاصی است",
    )
    failure_cause = models.ForeignKey(
        FailureReason,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        verbose_name="علت خرابی (سیستمی)",
    )
    runtime_hours = models.FloatField(default=0, verbose_name="ساعت کارکرد خط")
    downtime_hours = models.FloatField(default=0, verbose_name="ساعت خرابی/توقف")
    failure_description = models.TextField(
        blank=True, verbose_name="توضیحات تکمیلی خرابی"
    )
    repair_description = models.TextField(
        blank=True, verbose_name="شرح اقدامات/تعمیرات"
    )
    feed_tonnage = models.FloatField(default=0, verbose_name="تناژ ورودی (Feed)")
    product_tonnage = models.FloatField(default=0, verbose_name="تناژ محصول/خروجی خط")
    tailing_tonnage = models.FloatField(default=0, verbose_name="تناژ باطله")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")

    class Meta:
        verbose_name = "توقف خط تولید"
        verbose_name_plural = "توقفات خط تولید"
        ordering = ["-date"]
        indexes = [
            models.Index(fields=["line", "date"]),
            models.Index(fields=["date", "shift"]),
            models.Index(fields=["tab", "date"]),
            models.Index(fields=["tab", "line", "date"]),
        ]

    def __str__(self):
        return f"توقف {self.line.name} - {self.date} - {self.shift.name}"

    @property
    def efficiency(self):
        if self.feed_tonnage > 0:
            return round((self.product_tonnage / self.feed_tonnage) * 100, 2)
        return None

    def clean(self):
        super().clean()
        if (self.runtime_hours or 0) + (self.downtime_hours or 0) > 24:
            raise ValidationError(
                "مجموع ساعت کارکرد و توقف نمی‌تواند بیش از ۲۴ ساعت باشد."
            )
        if self.device and self.device.line != self.line:
            raise ValidationError(
                {"device": f"دستگاه '{self.device.name}' متعلق به این خط تولید نیست."}
            )
        if (
            self.shift_id
            and self.line_id
            and self.shift.line_id != self.line_id
        ):
            raise ValidationError(
                {"shift": "شیفت انتخاب‌شده متعلق به این خط تولید نیست."}
            )
        if self.tab_id:
            if self.tab.tab_type != "downtime":
                raise ValidationError(
                    {"tab": "رکورد توقف فقط می‌تواند به یک تب از نوع «توقفاتی» متصل شود."}
                )
            if self.line_id and self.line.factory_id != self.tab.factory_id:
                raise ValidationError(
                    {"line": "خط تولید انتخاب‌شده متعلق به کارخانه‌ی این تب توقفاتی نیست."}
                )
            allowed_lines = (self.tab.type_config or {}).get("allowed_line_ids") or []
            if allowed_lines and self.line_id and self.line_id not in allowed_lines:
                raise ValidationError(
                    {"line": f"خط تولید «{self.line.name}» در فهرست خطوط مجاز این تب توقفاتی نیست."}
                )
            if self.failure_cause_id and self.failure_cause.tab_id and self.failure_cause.tab_id != self.tab_id:
                raise ValidationError(
                    {"failure_cause": "علت خرابی انتخاب‌شده متعلق به این تب توقفاتی نیست."}
                )

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)


INPUT_TYPE_CHOICES = [
    ("number", "عدد (Number)"),
    ("text", "متن (Text)"),
]

TAB_INPUT_TYPE_CHOICES = [
    ("number", "عدد (Number)"),
    ("text", "متن (Text)"),
    ("select", "انتخابی (Select)"),
]


def normalize_select_options(options, label=""):
    """اعتبارسنجی و نرمال‌سازی گزینه‌های ورودی انتخابی؛ لیست رشته‌ای برمی‌گرداند."""
    prefix = f"«{label}» " if label else ""
    if not isinstance(options, list) or not options:
        raise ValidationError(
            f"{prefix}ورودی انتخابی باید حداقل یک گزینه داشته باشد."
        )
    if len(options) > 50:
        raise ValidationError(f"{prefix}حداکثر ۵۰ گزینه مجاز است.")
    cleaned = []
    for opt in options:
        if isinstance(opt, dict):
            opt = opt.get("value", opt.get("label", ""))
        if not isinstance(opt, (str, int, float)) or isinstance(opt, bool):
            raise ValidationError(f"{prefix}هر گزینه باید متن یا عدد باشد.")
        text = str(opt).strip()
        if not text:
            raise ValidationError(f"{prefix}گزینه خالی مجاز نیست.")
        if len(text) > 100:
            raise ValidationError(f"{prefix}طول هر گزینه حداکثر ۱۰۰ کاراکتر است.")
        if text in cleaned:
            raise ValidationError(f"{prefix}گزینه تکراری «{text}» مجاز نیست.")
        cleaned.append(text)
    return cleaned


class Contractor(models.Model):
    factory = models.ForeignKey(
        Factory,
        on_delete=models.CASCADE,
        related_name="contractors",
        verbose_name="کارخانه",
    )
    name = models.CharField(max_length=255, verbose_name="نام پیمانکار")
    contact_name = models.CharField(
        max_length=255, blank=True, verbose_name="نام مسئول"
    )
    phone = models.CharField(max_length=50, blank=True, verbose_name="شماره تماس")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")

    class Meta:
        verbose_name = "پیمانکار"
        verbose_name_plural = "پیمانکاران"
        ordering = ["factory", "name"]
        constraints = [
            models.UniqueConstraint(
                fields=["factory", "name"], name="uniq_contractor_per_factory"
            ),
        ]

    def __str__(self):
        return f"{self.name} ({self.factory.name})"



TAB_RECORD_TYPE_CHOICES = [
    ("range", "بازه تاریخی (از تاریخ تا تاریخ)"),
    ("daily", "روزانه (چند رکورد در روز با ساعت)"),
]

TAB_ICON_CHOICES = [(k, k) for k in (
    "layers", "truck", "gauge", "flask", "activity", "bar-chart", "trending-up",
    "box", "clipboard-list", "database", "filter", "layers-3", "pie-chart",
    "line-chart", "package", "factory", "scale", "clock", "map-pin", "cpu",
    "wrench", "zap", "droplet", "thermometer", "settings", "target", "grid",
)]

TAB_COLOR_CHOICES = [(k, k) for k in (
    "slate", "orange", "emerald", "violet", "sky", "rose", "teal", "amber",
    "indigo", "lime", "cyan", "fuchsia",
)]


TAB_FIELD_MODE_CHOICES = [
    ("required", "الزامی"),
    ("optional", "اختیاری"),
    ("disabled", "غیرفعال (حذف از تب)"),
]

DEFAULT_PARENT_TABS = [
    ("exploration", "اکتشاف", "map-pin", "amber", 0),
    ("extraction", "استخراج", "layers", "orange", 1),
    ("processing", "فرآوری", "factory", "emerald", 2),
    ("asset-management", "مدیریت دارایی‌ها", "wrench", "slate", 3),
]


class ParentTab(models.Model):
    """تب مادر برای دسته‌بندی تب‌های کارخانه (مثلاً اکتشاف، استخراج، فرآوری، مدیریت دارایی‌ها)."""

    factory = models.ForeignKey(
        Factory,
        on_delete=models.CASCADE,
        related_name="parent_tabs",
        verbose_name="کارخانه",
    )
    key = models.SlugField(max_length=60, verbose_name="کلید (Key)")
    name = models.CharField(max_length=100, verbose_name="نام تب مادر")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    icon = models.CharField(max_length=30, choices=TAB_ICON_CHOICES, default="layers", verbose_name="آیکون")
    color = models.CharField(max_length=20, choices=TAB_COLOR_CHOICES, default="amber", verbose_name="رنگ")
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    disabled_message = models.TextField(
        blank=True,
        default="",
        verbose_name="پیام خطای زمان غیرفعال بودن",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="آخرین ویرایش")

    class Meta:
        verbose_name = "تب مادر"
        verbose_name_plural = "تب‌های مادر"
        ordering = ["factory", "order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["factory", "key"], name="uniq_parent_tab_key_per_factory"
            ),
        ]

    def __str__(self):
        return f"{self.factory.name} - {self.name}"


def ensure_default_parent_tabs(factory):
    """ایجاد تب‌های مادر پیش‌فرض برای کارخانه در صورت نبود."""
    if not factory or not factory.pk:
        return
    if ParentTab.objects.filter(factory=factory).exists():
        return
    ParentTab.objects.bulk_create([
        ParentTab(
            factory=factory,
            key=key,
            name=name,
            icon=icon,
            color=color,
            order=order,
            is_active=True,
        )
        for key, name, icon, color, order in DEFAULT_PARENT_TABS
    ])


class FactoryTab(models.Model):
    """تب بچه داینامیک کارخانه — هویت مشترک و ماژول‌محور (tab_type از رجیستری tab_modules)."""

    factory = models.ForeignKey(
        Factory,
        on_delete=models.CASCADE,
        related_name="report_tabs",
        verbose_name="کارخانه",
    )
    parent = models.ForeignKey(
        ParentTab,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="children",
        verbose_name="تب مادر",
    )
    tab_type = models.CharField(
        max_length=40,
        default="simple",
        db_index=True,
        verbose_name="نوع تب",
    )
    type_config = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="تنظیمات اختصاصی نوع تب",
    )
    key = models.SlugField(max_length=60, verbose_name="کلید (Key)")
    name = models.CharField(max_length=100, verbose_name="نام تب")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    icon = models.CharField(max_length=30, choices=TAB_ICON_CHOICES, default="layers", verbose_name="آیکون")
    color = models.CharField(max_length=20, choices=TAB_COLOR_CHOICES, default="slate", verbose_name="رنگ")
    record_type = models.CharField(
        max_length=20,
        choices=TAB_RECORD_TYPE_CHOICES,
        default="range",
        verbose_name="نوع ثبت رکورد",
    )
    line_mode = models.CharField(
        max_length=20,
        choices=TAB_FIELD_MODE_CHOICES,
        default="required",
        verbose_name="وضعیت خط تولید",
    )
    contractor_mode = models.CharField(
        max_length=20,
        choices=TAB_FIELD_MODE_CHOICES,
        default="optional",
        verbose_name="وضعیت پیمانکار",
    )
    hour_mode = models.CharField(
        max_length=20,
        choices=TAB_FIELD_MODE_CHOICES,
        default="optional",
        verbose_name="وضعیت ساعت ورود",
    )
    require_line = models.BooleanField(default=True, verbose_name="خط تولید الزامی است")
    contractor_required = models.BooleanField(
        default=False, verbose_name="انتخاب پیمانکار الزامی است"
    )
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="آخرین ویرایش")

    class Meta:
        verbose_name = "تب کارخانه"
        verbose_name_plural = "تب‌های کارخانه"
        ordering = ["factory", "order", "id"]
        constraints = [
            models.UniqueConstraint(
                fields=["factory", "key"], name="uniq_tab_key_per_factory"
            ),
        ]

    def __str__(self):
        return f"{self.factory.name} - {self.name}"

    def clean(self):
        super().clean()
        from .tab_modules import get_tab_module, is_valid_tab_type

        if not self.tab_type:
            self.tab_type = "simple"
        if not is_valid_tab_type(self.tab_type):
            raise ValidationError({"tab_type": f"نوع تب «{self.tab_type}» در سیستم ثبت نشده است."})

        module = get_tab_module(self.tab_type)
        try:
            self.type_config = module.validate_type_config(self, self.type_config or {})
        except ValueError as e:
            raise ValidationError({"type_config": str(e)})

        if self.pk and module.capabilities.get("dynamic_outputs"):
            from .factory_tabs import (
                validate_output_formula_for_tab,
                validate_outputs_no_cycle_tab,
            )

            try:
                validate_output_formula_for_tab(self)
                validate_outputs_no_cycle_tab(self)
            except ValueError as e:
                raise ValidationError({"outputs": str(e)})

    def save(self, *args, **kwargs):
        if self.line_mode:
            self.require_line = (self.line_mode == "required")
        elif self.require_line is not None:
            self.line_mode = "required" if self.require_line else "optional"

        if self.contractor_mode:
            self.contractor_required = (self.contractor_mode == "required")
        elif self.contractor_required is not None:
            self.contractor_mode = "required" if self.contractor_required else "optional"

        if not self.hour_mode:
            self.hour_mode = "required" if self.record_type == "daily" else "disabled"

        super().save(*args, **kwargs)


class FactoryTabInput(models.Model):
    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="inputs",
        verbose_name="تب",
    )
    key = models.SlugField(max_length=60, verbose_name="کلید (Key)")
    name = models.CharField(max_length=100, verbose_name="نام نمایشی")
    input_type = models.CharField(
        max_length=20, choices=TAB_INPUT_TYPE_CHOICES, default="number", verbose_name="نوع ورودی"
    )
    options = models.JSONField(
        default=list,
        blank=True,
        verbose_name="گزینه‌ها",
        help_text='فقط برای نوع «انتخابی»: لیست گزینه‌ها، مثل ["الف", "ب", "ج"]',
    )
    unit = models.CharField(max_length=50, blank=True, verbose_name="واحد اندازه‌گیری")
    required = models.BooleanField(default=True, verbose_name="الزامی")
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب")
    conditions = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="شرط‌های نمایش",
        help_text='مثال: {"lines": [1, 2]}',
    )

    class Meta:
        verbose_name = "ورودی تب"
        verbose_name_plural = "ورودی‌های تب"
        ordering = ["tab", "order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "key"], name="uniq_tab_input_key_per_tab"),
        ]

    def __str__(self):
        return f"{self.tab.name} - {self.name}"

    def clean(self):
        super().clean()
        if self.options is None:
            self.options = []
        if self.input_type == "select":
            self.options = normalize_select_options(
                self.options, label=self.name or self.key
            )
        else:
            self.options = []


class FactoryTabOutput(models.Model):
    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="outputs",
        verbose_name="تب",
    )
    key = models.SlugField(max_length=60, verbose_name="کلید (Key)")
    name = models.CharField(max_length=100, verbose_name="نام نمایشی")
    unit = models.CharField(max_length=50, blank=True, verbose_name="واحد اندازه‌گیری")
    formula = models.TextField(verbose_name="فرمول")
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب")
    conditions = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="شرط‌های نمایش",
        help_text='مثال: {"lines": [1, 2]}',
    )

    class Meta:
        verbose_name = "خروجی تب"
        verbose_name_plural = "خروجی‌های تب"
        ordering = ["tab", "order", "id"]
        constraints = [
            models.UniqueConstraint(fields=["tab", "key"], name="uniq_tab_output_key_per_tab"),
        ]

    def __str__(self):
        return f"{self.tab.name} - {self.name}"


class FactoryTabBulkBatch(models.Model):
    """دسته ثبت گروهی رکوردهای یک تب برای مشاهده سوابق و حذف یکجا."""

    SOURCE_CHOICES = (
        ("manual", "دستی"),
        ("excel", "اکسل"),
    )

    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="bulk_batches",
        verbose_name="تب",
    )
    created_by = models.ForeignKey(
        "auth.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_tab_bulk_batches",
        verbose_name="ثبت‌کننده",
    )
    source = models.CharField(
        max_length=32,
        choices=SOURCE_CHOICES,
        default="manual",
        verbose_name="منبع",
    )
    label = models.CharField(max_length=200, blank=True, default="", verbose_name="عنوان")
    initial_count = models.PositiveIntegerField(default=0, verbose_name="تعداد اولیه")
    date_from = models.DateField(null=True, blank=True, verbose_name="از تاریخ")
    date_to = models.DateField(null=True, blank=True, verbose_name="تا تاریخ")
    created_at = models.DateTimeField(auto_now_add=True, db_index=True, verbose_name="زمان ثبت")

    class Meta:
        verbose_name = "دسته ثبت گروهی"
        verbose_name_plural = "دسته‌های ثبت گروهی"
        ordering = ["-created_at", "-id"]
        indexes = [
            models.Index(fields=["tab", "-created_at"]),
        ]

    def __str__(self):
        return f"{self.tab.name} — #{self.id} ({self.initial_count})"


class FactoryTabRecord(models.Model):
    """رکورد ثبت‌شده یک تب — ورودی‌ها + خروجی‌های محاسبه‌شده."""

    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="records",
        verbose_name="تب",
    )
    bulk_batch = models.ForeignKey(
        FactoryTabBulkBatch,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="records",
        verbose_name="دسته ثبت گروهی",
    )
    line = models.ForeignKey(
        ProductionLine,
        on_delete=models.PROTECT,
        null=True,
        blank=True,
        related_name="tab_records",
        verbose_name="خط تولید",
    )
    contractor = models.ForeignKey(
        Contractor,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="tab_records",
        verbose_name="پیمانکار",
    )
    date_from = models.DateField(verbose_name="تاریخ شروع", db_index=True)
    date_to = models.DateField(verbose_name="تاریخ پایان")
    hour = models.TimeField(null=True, blank=True, verbose_name="ساعت ثبت")
    inputs = models.JSONField(default=dict, blank=True, verbose_name="مقادیر ورودی")
    outputs = models.JSONField(default=dict, blank=True, verbose_name="خروجی‌های محاسبه‌شده")
    note = models.TextField(blank=True, verbose_name="توضیحات / ملاحظات")
    linked_records = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="رکوردهای مرجع بین‌تبی",
        help_text='نگاشت کلید تب (زیرخط‌دار) به شناسه رکورد، مثلا {"mega_tonnage": 123} — خالی یعنی میانگین هم‌بازه',
    )
    created_by = models.ForeignKey(
        "auth.User",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="created_tab_records",
        verbose_name="ثبت‌کننده",
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")

    class Meta:
        verbose_name = "رکورد تب"
        verbose_name_plural = "رکوردهای تب"
        ordering = ["-date_from", "-created_at"]
        indexes = [
            models.Index(fields=["tab", "date_from"]),
            models.Index(fields=["tab", "date_to"]),
            models.Index(fields=["line", "date_from"]),
            models.Index(fields=["contractor"]),
        ]

    def __str__(self):
        label = (
            self.date_from
            if self.date_from == self.date_to
            else f"{self.date_from} تا {self.date_to}"
        )
        return f"{self.tab.name} - {label}"

    def clean(self):
        super().clean()
        if self.date_from and self.date_to and self.date_to < self.date_from:
            raise ValidationError(
                {"date_to": "تاریخ پایان بازه نمی‌تواند قبل از تاریخ شروع باشد."}
            )
        if self.tab_id:
            line_mode = getattr(self.tab, "line_mode", "required" if getattr(self.tab, "require_line", True) else "optional")
            contractor_mode = getattr(self.tab, "contractor_mode", "required" if getattr(self.tab, "contractor_required", False) else "optional")
            hour_mode = getattr(self.tab, "hour_mode", "required" if getattr(self.tab, "record_type", "range") == "daily" else "disabled")

            if line_mode == "disabled":
                self.line = None
            elif line_mode == "required" and not self.line_id:
                raise ValidationError({"line": "انتخاب خط تولید برای این تب الزامی است."})

            if contractor_mode == "disabled":
                self.contractor = None
            elif contractor_mode == "required" and not self.contractor_id:
                raise ValidationError({"contractor": "انتخاب پیمانکار برای این تب الزامی است."})

            if hour_mode == "disabled":
                self.hour = None
            elif hour_mode == "required" and not self.hour:
                raise ValidationError({"hour": "ساعت ثبت برای این تب الزامی است."})

            if self.line_id and self.line.factory_id != self.tab.factory_id:
                raise ValidationError(
                    {"line": "خط تولید باید متعلق به کارخانه‌ی همین تب باشد."}
                )
            if self.contractor_id and self.contractor.factory_id != self.tab.factory_id:
                raise ValidationError(
                    {"contractor": "پیمانکار باید متعلق به کارخانه‌ی همین تب باشد."}
                )

    def save(self, *args, **kwargs):
        self.full_clean()
        super().save(*args, **kwargs)


REPORT_SCOPE_CHOICES = [
    ("tab", "تب کارخانه"),
    ("downtime", "توقفات خط تولید"),
]


class FactoryTabReport(models.Model):
    """گزارش قابل‌تنظیم یک تب یا بخش توقفات — Backend منطق Report فرانت را از روی Config اجرا می‌کند."""

    scope = models.CharField(
        max_length=20,
        choices=REPORT_SCOPE_CHOICES,
        default="tab",
        verbose_name="بخش گزارش",
    )
    factory = models.ForeignKey(
        Factory,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="downtime_reports",
        verbose_name="کارخانه",
    )
    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="reports",
        verbose_name="تب",
    )
    name = models.CharField(max_length=100, verbose_name="نام گزارش")
    description = models.TextField(blank=True, verbose_name="توضیحات")
    is_default = models.BooleanField(default=False, verbose_name="پیش‌فرض")
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    filters = models.JSONField(
        default=list,
        blank=True,
        verbose_name="فیلترهای مجاز",
        help_text='زیرمجموعه‌ای از فیلترهای مجاز — خالی یعنی همه.',
    )
    metrics = models.JSONField(
        default=list,
        blank=True,
        verbose_name="متریک‌های محاسباتی",
        help_text='مثل [{"key": "recovery", "label": "بازیابی", "formula": "out.product__sum / out.feed__sum * 100"}]',
    )
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="آخرین ویرایش")

    class Meta:
        verbose_name = "گزارش تب"
        verbose_name_plural = "گزارش‌های تب"
        ordering = ["tab", "order", "id"]

    def __str__(self):
        if self.scope == "downtime":
            fname = self.factory.name if self.factory_id else "—"
            return f"توقفات {fname} - {self.name}"
        tname = self.tab.name if self.tab_id else "—"
        return f"{tname} - {self.name}"

    @property
    def effective_tab(self):
        if self.tab_id:
            from .tab_modules import get_tab_module

            return get_tab_module(self.tab.tab_type).get_effective_tab(self.tab)
        if self.scope == "downtime":
            from .tab_reports import build_downtime_tab_proxy

            return build_downtime_tab_proxy(self.factory)
        return None

    def clean(self):
        super().clean()
        from .tab_modules import get_tab_module
        from .tab_reports import (
            ALLOWED_DOWNTIME_FILTERS,
            normalize_report_filters,
            validate_report_metrics,
        )

        if self.scope == "downtime" and not self.tab_id:
            if not self.factory_id:
                raise ValidationError({"factory": "برای گزارش توقفات، انتخاب کارخانه الزامی است."})
            self.tab = None
            allowed_filters = ALLOWED_DOWNTIME_FILTERS
        else:
            if not self.tab_id:
                raise ValidationError({"tab": "انتخاب تب برای گزارش الزامی است."})
            self.scope = "tab"
            if not self.factory_id and self.tab_id:
                self.factory = self.tab.factory
            allowed_filters = get_tab_module(self.tab.tab_type).get_allowed_report_filters(self.tab)

        if self.filters is None:
            self.filters = []
        if not isinstance(self.filters, list) or any(
            f not in allowed_filters for f in self.filters
        ):
            raise ValidationError(
                {"filters": f"فیلترها باید زیرمجموعه‌ای از {list(allowed_filters)} باشند."}
            )
        self.filters = normalize_report_filters(self.filters, allowed=allowed_filters)
        etab = self.effective_tab
        if etab is not None:
            try:
                self.metrics = validate_report_metrics(etab, self.metrics or [])
            except ValueError as e:
                raise ValidationError({"metrics": str(e)})


class FactoryTabWidget(models.Model):
    """ویجت یک گزارش — نوع از رجیستری WIDGET_TYPES، پارامترها در config."""

    report = models.ForeignKey(
        FactoryTabReport,
        on_delete=models.CASCADE,
        related_name="widgets",
        verbose_name="گزارش",
    )
    widget_type = models.CharField(max_length=20, verbose_name="نوع ویجت")
    title = models.CharField(max_length=100, verbose_name="عنوان")
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    config = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="تنظیمات",
        help_text="پارامترهای نوع ویجت (field/group_by/aggregation/...) — مستندات: TAB_REPORTS.md",
    )

    class Meta:
        verbose_name = "ویجت گزارش"
        verbose_name_plural = "ویجت‌های گزارش"
        ordering = ["report", "order", "id"]

    def __str__(self):
        return f"{self.report.name} - {self.title}"

    def clean(self):
        super().clean()
        if self.config is None:
            self.config = {}
        if self.report_id:
            etab = self.report.effective_tab
            if etab is not None:
                from .tab_reports import validate_widget_config

                metrics = self.report.metrics or []
                metric_keys = [m.get("key") for m in metrics if isinstance(m, dict)]
                try:
                    self.config = validate_widget_config(
                        etab,
                        self.widget_type,
                        self.config or {},
                        metric_keys=metric_keys,
                    )
                except ValueError as e:
                    raise ValidationError({"config": str(e)})


from django.db.models.signals import post_save
from django.dispatch import receiver


@receiver(post_save, sender=Factory)
def _seed_default_parent_tabs(sender, instance, created, **kwargs):
    if created:
        ensure_default_parent_tabs(instance)


DASHBOARD_DATE_RANGE_CHOICES = [
    ("today", "امروز"),
    ("7d", "۷ روز اخیر"),
    ("30d", "۳۰ روز اخیر"),
    ("jalali_month", "ماه جاری شمسی"),
    ("custom", "بازه دلخواه"),
    ("all", "همه تاریخ‌ها"),
]

DASHBOARD_COL_SPAN_CHOICES = [
    ("half", "نصف عرض (۱/۲)"),
    ("full", "تمام عرض (۱/۱)"),
    ("third", "یک‌سوم عرض (۱/۳)"),
]


class FactoryDashboardItem(models.Model):
    """آیتم قابل تنظیم داشبورد کارخانه — متصل به گزارش‌ها و ویجت‌های گزارش‌ساز."""

    factory = models.ForeignKey(
        Factory,
        on_delete=models.CASCADE,
        related_name="dashboard_items",
        verbose_name="کارخانه",
    )
    title = models.CharField(max_length=150, blank=True, verbose_name="عنوان نمایشی")
    report = models.ForeignKey(
        FactoryTabReport,
        on_delete=models.CASCADE,
        related_name="dashboard_items",
        verbose_name="گزارش منبع",
    )
    widget = models.ForeignKey(
        FactoryTabWidget,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="dashboard_items",
        verbose_name="ویجت انتخابی (نمودار / جدول)",
    )
    date_range_mode = models.CharField(
        max_length=20,
        choices=DASHBOARD_DATE_RANGE_CHOICES,
        default="30d",
        verbose_name="بازه تاریخی",
    )
    date_from = models.DateField(null=True, blank=True, verbose_name="از تاریخ")
    date_to = models.DateField(null=True, blank=True, verbose_name="تا تاریخ")
    col_span = models.CharField(
        max_length=10,
        choices=DASHBOARD_COL_SPAN_CHOICES,
        default="half",
        verbose_name="عرض در داشبورد",
    )
    target_roles = models.JSONField(
        default=list,
        blank=True,
        verbose_name="نقش‌های مجاز (خالی = همه)",
    )
    target_users = models.ManyToManyField(
        "auth.User",
        blank=True,
        related_name="dashboard_items",
        verbose_name="اکانت‌های مجاز (خالی = همه)",
    )
    order = models.PositiveIntegerField(default=0, verbose_name="ترتیب")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="آخرین ویرایش")

    class Meta:
        verbose_name = "آیتم داشبورد کارخانه"
        verbose_name_plural = "آیتم‌های داشبورد کارخانه"
        ordering = ["factory", "order", "id"]

    def __str__(self):
        label = self.title or (self.widget.title if self.widget_id else self.report.name)
        return f"{self.factory.name} - {label}"


PDF_TEMPLATE_SCOPE_CHOICES = [
    ("all", "همه بخش‌ها و تب‌ها"),
    ("tab", "تب مشخص کارخانه"),
    ("downtime", "توقفات خط تولید"),
]


class PdfReportTemplate(models.Model):
    """قالب پیش‌فرض گزارش خروجی PDF — تعریف‌شده توسط ادمین برای هر کارخانه و بخش."""

    factory = models.ForeignKey(
        Factory,
        on_delete=models.CASCADE,
        related_name="pdf_templates",
        verbose_name="کارخانه",
    )
    scope = models.CharField(
        max_length=20,
        choices=PDF_TEMPLATE_SCOPE_CHOICES,
        default="tab",
        verbose_name="محدوده استفاده",
    )
    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="pdf_templates",
        verbose_name="تب کارخانه (اختیاری)",
    )
    title = models.CharField(max_length=160, verbose_name="عنوان گزارش در هدر PDF")
    subtitle = models.CharField(max_length=250, blank=True, verbose_name="زیرعنوان / توضیحات")
    selected_widgets = models.JSONField(
        default=list,
        blank=True,
        verbose_name="شناسه ویجت‌های پیش‌فرض",
    )
    include_raw_table = models.BooleanField(default=True, verbose_name="شامل جدول رکوردها")
    include_charts = models.BooleanField(default=True, verbose_name="شامل نمودارها")
    is_default = models.BooleanField(default=False, verbose_name="قالب پیش‌فرض")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    created_at = models.DateTimeField(auto_now_add=True, verbose_name="زمان ثبت")
    updated_at = models.DateTimeField(auto_now=True, verbose_name="آخرین ویرایش")

    class Meta:
        verbose_name = "قالب گزارش PDF"
        verbose_name_plural = "قالب‌های گزارش PDF"
        ordering = ["factory", "-is_default", "id"]

    def __str__(self):
        return f"{self.factory.name} - {self.title}"
