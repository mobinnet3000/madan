"""مدل‌های دیتابیس ماژول بهینه‌سازی انفجار و آنالیز هوشمند خردایش سنگ (AI Rock Fragmentation).

تمام موجودیت‌های عملیاتی به `FactoryTab` (از نوع `blast_optimization`) متصل هستند تا
ایزولاسیون کامل بین معادن/کارخانه‌ها و دسترسی‌های تفکیکی RBAC سامانه حفظ شود.
"""

from __future__ import annotations

import uuid
from pathlib import Path

from django.conf import settings
from django.core.validators import MaxValueValidator, MinValueValidator
from django.db import models
from django.utils import timezone

from machines.models import FactoryTab


REFERENCE_SHAPE_CHOICES = [
    ("circle", "دایره / کره (توپ، گوی مقیاس)"),
    ("rectangle", "مستطیل / تابلوی مرجع (صفحه شطرنجی، خط‌کش)"),
    ("line", "خطی / میله اندازه‌گیری (متر، شاخص خطی)"),
]

UNIT_CHOICES = [
    ("mm", "میلی‌متر (mm)"),
    ("cm", "سانتی‌متر (cm)"),
    ("m", "متر (m)"),
]

REFERENCE_MODE_CHOICES = [
    ("standard", "شیء مرجع استاندارد از کاتالوگ"),
    ("manual", "تعریف دستی شیء مرجع"),
]

PROCESSING_STATUS_CHOICES = [
    ("pending", "در انتظار پردازش"),
    ("queued", "در صف پردازش پس‌زمینه"),
    ("processing", "در حال تحلیل هوشمند تصویر"),
    ("completed", "تحلیل کامل شد"),
    ("analysis_unavailable", "سرویس مدل هوش مصنوعی در دسترس نیست"),
    ("failed", "خطا در تحلیل"),
]

QUALITY_STATUS_CHOICES = [
    ("high_confidence", "اطمینان بالا (High Confidence)"),
    ("medium_confidence", "اطمینان متوسط (Medium Confidence)"),
    ("low_confidence", "اطمینان پایین (Low Confidence)"),
    ("analysis_unavailable", "تحلیل ناممکن / ناموجود (Analysis Unavailable)"),
]

METHODOLOGY_CHOICES = [
    ("area_weighted_2d", "وزن‌دهی مساحت سطحی دوبعدی (2D Surface-Area Weighted — استاندارد فوتوگرانولومتری)"),
    ("count_weighted_2d", "وزن‌دهی تعدادی دوبعدی (2D Count-Weighted)"),
]

FRAGMENT_SIZE_CLASS_CHOICES = [
    ("fine", "ریزدانه (Fine)"),
    ("medium", "متوسط (Medium)"),
    ("coarse", "درشت‌دانه (Coarse)"),
    ("oversize", "تخته‌سنگ / بیش‌ازحد مجاز (Oversize)"),
]

MODEL_PROVIDER_CHOICES = [
    ("avalai_vision", "AvalAI Vision API (OpenAI-Compatible)"),
    ("gemini_direct", "Google Gemini API (اتصال مستقیم)"),
    ("external_cv_service", "سرویس بینایی ماشین اختصاصی (YOLO-Seg / Mask R-CNN)"),
]

MODEL_STATUS_CHOICES = [
    ("draft", "پیش‌نویس"),
    ("evaluating", "در حال ارزیابی روی مجموعه تست مستقل"),
    ("approved", "تاییدشده (آماده استقرار)"),
    ("active", "فعال (تولید)"),
    ("rolled_back", "بازگردانی‌شده (Rollback)"),
    ("archived", "بایگانی‌شده"),
]

SAMPLE_ELIGIBILITY_CHOICES = [
    ("eligible_unlabeled", "واجد شرایط — بدون برچسب مرجع تاییدشده"),
    ("selected_for_review", "انتخاب خودکار برای بازبینی متخصص"),
    ("expert_validated", "تاییدشده توسط متخصص (آماده آموزش)"),
    ("included_in_dataset", "درج‌شده در نسخه دیتاست آموزشی"),
    ("rejected", "ردشده (کیفیت یا تناسب ناکافی)"),
    ("opted_out", "خارج از چرخه یادگیری مشترک (Opt-Out)"),
]

GROUND_TRUTH_STATUS_CHOICES = [
    ("unverified_prediction", "خروجی مدل تاییدنشده (قابل استفاده مستقیم برای آموزش نیست)"),
    ("pending_expert_label", "در انتظار برچسب‌گذاری/تایید متخصص"),
    ("verified_ground_truth", "برچسب مرجع تاییدشده (Expert Verified)"),
    ("rejected_noisy", "نویزی / نامعتبر برای آموزش"),
]

REPORT_TYPE_CHOICES = [
    ("pdf", "گزارش مهندسی PDF"),
    ("excel", "فایل اکسل تحلیلی (.xlsx)"),
    ("processed_image", "تصویر پردازش‌شده (Read-Only)"),
]


def _original_image_upload_to(instance, filename: str) -> str:
    ext = Path(filename).suffix.lower() or ".jpg"
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        ext = ".jpg"
    return f"blast_optimization/originals/tab_{instance.tab_id}/{uuid.uuid4().hex}{ext}"


def _processed_image_upload_to(instance, filename: str) -> str:
    return f"blast_optimization/processed/tab_{instance.tab_id}/{uuid.uuid4().hex}.png"


def _report_file_upload_to(instance, filename: str) -> str:
    ext = Path(filename).suffix.lower() or ".bin"
    return f"blast_optimization/reports/tab_{instance.analysis.tab_id}/{uuid.uuid4().hex}{ext}"


class ReferenceObjectCatalog(models.Model):
    """کاتالوگ اشیاء مرجع استاندارد کالیبراسیون ابعاد (قابل ویرایش در سطح تب)."""

    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="blast_reference_objects",
        verbose_name="تب بهینه‌سازی انفجار",
    )
    code = models.CharField(max_length=60, verbose_name="کد یکتا")
    name = models.CharField(max_length=140, verbose_name="نام شیء مرجع")
    category = models.CharField(max_length=80, default="standard_ball", verbose_name="دسته‌بندی")
    shape = models.CharField(
        max_length=20,
        choices=REFERENCE_SHAPE_CHOICES,
        default="circle",
        verbose_name="شکل هندسی",
    )
    width_mm = models.FloatField(
        validators=[MinValueValidator(5.0), MaxValueValidator(20000.0)],
        verbose_name="قطر یا عرض واقعی (میلی‌متر)",
    )
    height_mm = models.FloatField(
        null=True,
        blank=True,
        validators=[MinValueValidator(5.0), MaxValueValidator(20000.0)],
        verbose_name="ارتفاع واقعی (میلی‌متر — برای اشیاء مستطیلی)",
    )
    default_unit = models.CharField(
        max_length=8,
        choices=UNIT_CHOICES,
        default="cm",
        verbose_name="واحد نمایش پیش‌فرض",
    )
    tolerance_pct = models.FloatField(
        default=3.0,
        validators=[MinValueValidator(0.0), MaxValueValidator(30.0)],
        verbose_name="تلرانس ابعادی معمول (%)",
    )
    visual_cues = models.CharField(
        max_length=300,
        blank=True,
        default="",
        verbose_name="نشانه بصری برای تشخیص خودکار (رنگ/الگو)",
    )
    description = models.TextField(blank=True, default="", verbose_name="توضیحات")
    is_system = models.BooleanField(default=False, verbose_name="پیش‌فرض سیستمی")
    is_active = models.BooleanField(default=True, verbose_name="فعال")
    order = models.PositiveIntegerField(default=100, verbose_name="ترتیب نمایش")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "شیء مرجع کالیبراسیون"
        verbose_name_plural = "کاتالوگ اشیاء مرجع کالیبراسیون"
        unique_together = [("tab", "code")]
        ordering = ["order", "id"]

    def __str__(self) -> str:
        return f"{self.name} ({self.width_mm:g} mm)"


class CrusherAcceptanceProfile(models.Model):
    """پروفیل قابل‌پیکربندی پذیرش خوراک سنگ‌شکن فکی پایین‌دست."""

    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="blast_crusher_profiles",
        verbose_name="تب بهینه‌سازی انفجار",
    )
    name = models.CharField(max_length=150, verbose_name="نام پروفیل سنگ‌شکن")
    crusher_type = models.CharField(
        max_length=80,
        default="سنگ‌شکن فکی اولیه (Primary Jaw Crusher)",
        verbose_name="نوع سنگ‌شکن",
    )
    max_acceptance_size_mm = models.FloatField(
        default=500.0,
        validators=[MinValueValidator(20.0), MaxValueValidator(5000.0)],
        verbose_name="حداکثر ابعاد مجاز خوراک سنگ‌شکن (mm)",
    )
    optimal_min_mm = models.FloatField(
        default=100.0,
        validators=[MinValueValidator(1.0), MaxValueValidator(4000.0)],
        verbose_name="حد پایین بازه مطلوب خوراک (mm)",
    )
    optimal_max_mm = models.FloatField(
        default=350.0,
        validators=[MinValueValidator(10.0), MaxValueValidator(4500.0)],
        verbose_name="حد بالای بازه مطلوب خوراک (mm)",
    )
    fine_threshold_mm = models.FloatField(
        default=100.0,
        validators=[MinValueValidator(1.0), MaxValueValidator(2000.0)],
        verbose_name="آستانه ریزدانه Fine (< mm)",
    )
    coarse_threshold_mm = models.FloatField(
        default=400.0,
        validators=[MinValueValidator(10.0), MaxValueValidator(4000.0)],
        verbose_name="آستانه درشت‌دانه Coarse (> mm)",
    )
    max_oversize_pct = models.FloatField(
        default=10.0,
        validators=[MinValueValidator(0.0), MaxValueValidator(100.0)],
        verbose_name="حداکثر درصد مجاز بیش‌ازحد مجاز (Oversize %)",
    )
    is_default = models.BooleanField(default=False, verbose_name="پروفیل پیش‌فرض")
    notes = models.TextField(blank=True, default="", verbose_name="توضیحات فنی")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "پروفیل پذیرش سنگ‌شکن"
        verbose_name_plural = "پروفیل‌های پذیرش سنگ‌شکن"
        ordering = ["-is_default", "id"]

    def __str__(self) -> str:
        return f"{self.name} (Max {self.max_acceptance_size_mm:g} mm)"


class TrainingDatasetVersion(models.Model):
    """نسخه‌بندی مجموعه داده‌های آموزشی تاییدشده برای چرخه یادگیری مشترک."""

    version_code = models.CharField(max_length=60, unique=True, verbose_name="کد نسخه دیتاست")
    name = models.CharField(max_length=160, verbose_name="عنوان مجموعه داده")
    description = models.TextField(blank=True, default="", verbose_name="شرح")
    status = models.CharField(
        max_length=30,
        default="collecting",
        choices=[
            ("collecting", "در حال جمع‌آوری و اعتبارسنجی"),
            ("frozen", "قفل‌شده برای آموزش"),
            ("trained", "استفاده‌شده در آموزش مدل"),
            ("archived", "بایگانی‌شده"),
        ],
        verbose_name="وضعیت",
    )
    sample_count = models.PositiveIntegerField(default=0, verbose_name="تعداد کل نمونه‌ها")
    validated_sample_count = models.PositiveIntegerField(default=0, verbose_name="نمونه‌های دارای برچسب تاییدشده")
    metrics_summary = models.JSONField(default=dict, blank=True, verbose_name="خلاصه توزیع و کیفیت دیتاست")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "نسخه دیتاست آموزشی"
        verbose_name_plural = "نسخه‌های دیتاست آموزشی"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.version_code} — {self.name}"


class FragmentationModelVersion(models.Model):
    """رجیستری نسخه‌های مدل هوش مصنوعی، ارزیابی مستقل، تایید استقرار و قابلیت Rollback."""

    version_code = models.CharField(max_length=80, unique=True, verbose_name="کد نسخه مدل")
    name = models.CharField(max_length=160, verbose_name="نام مدل")
    provider = models.CharField(
        max_length=40,
        choices=MODEL_PROVIDER_CHOICES,
        default="avalai_vision",
        verbose_name="ارائه‌دهنده / معماری",
    )
    model_identifier = models.CharField(
        max_length=160,
        verbose_name="شناسه مدل (مثلاً gpt-4o-mini / gpt-4o / gemini-2.5-flash)",
    )
    endpoint_url = models.CharField(
        max_length=300,
        blank=True,
        default="",
        verbose_name="آدرس سرویس (اختیاری — برای سرویس‌های اختصاصی CV)",
    )
    status = models.CharField(
        max_length=30,
        choices=MODEL_STATUS_CHOICES,
        default="approved",
        verbose_name="وضعیت چرخه عمر",
    )
    is_shared_model = models.BooleanField(
        default=True,
        verbose_name="مدل مشترک بین معادن مشارکت‌کننده",
    )
    dataset_version = models.ForeignKey(
        TrainingDatasetVersion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="model_versions",
        verbose_name="نسخه دیتاست آموزش",
    )
    validation_metrics = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="شاخص‌های ارزیابی روی مجموعه تست مستقل (mAP / MAE D80 / IoU)",
    )
    supports_vision_segmentation = models.BooleanField(
        default=True,
        verbose_name="پشتیبانی از تحلیل تصویری",
    )
    deployed_at = models.DateTimeField(null=True, blank=True, verbose_name="زمان استقرار")
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
        verbose_name="تاییدکننده استقرار",
    )
    notes = models.TextField(blank=True, default="", verbose_name="یادداشت‌های فنی و ارزیابی")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "نسخه مدل خردایش"
        verbose_name_plural = "رجیستری نسخه‌های مدل خردایش"
        ordering = ["-deployed_at", "-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.version_code} ({self.model_identifier})"


class SharedLearningPolicy(models.Model):
    """سیاست مشارکت داده هر معدن/تب در چرخه بهبود مدل مشترک (با مکانیزم Opt-Out قراردادی)."""

    tab = models.OneToOneField(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="blast_learning_policy",
        verbose_name="تب بهینه‌سازی انفجار",
    )
    participate_in_shared_training = models.BooleanField(
        default=True,
        verbose_name="مشارکت در چرخه آموزش مدل مشترک (بر اساس قرارداد مشتری)",
    )
    auto_select_useful_samples = models.BooleanField(
        default=True,
        verbose_name="انتخاب خودکار نمونه‌های مفید، دشوار و متنوع برای بازبینی",
    )
    require_expert_validation_before_training = models.BooleanField(
        default=True,
        verbose_name="الزام تایید/برچسب‌گذاری متخصص پیش از ورود به دیتاست آموزش",
    )
    contract_reference = models.CharField(
        max_length=160,
        blank=True,
        default="",
        verbose_name="مرجع قرارداد / مجوز استفاده از داده",
    )
    opt_out_reason = models.TextField(
        blank=True,
        default="",
        verbose_name="دلیل عدم مشارکت (در صورت Opt-Out)",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "سیاست یادگیری مشترک معدن"
        verbose_name_plural = "سیاست‌های یادگیری مشترک معادن"

    def __str__(self) -> str:
        state = "فعال" if self.participate_in_shared_training else "Opt-Out"
        return f"{self.tab.factory.name} / {self.tab.name} ({state})"


class FragmentationAnalysis(models.Model):
    """رکورد اصلی تحلیل خردایش سنگ ناشی از انفجار."""

    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="blast_analyses",
        verbose_name="تب بهینه‌سازی انفجار",
    )
    title = models.CharField(max_length=200, verbose_name="عنوان تحلیل")
    analysis_date = models.DateField(default=timezone.localdate, verbose_name="تاریخ تحلیل")
    mine_project = models.CharField(max_length=160, blank=True, default="", verbose_name="نام معدن / پروژه")
    mining_area_bench = models.CharField(max_length=160, blank=True, default="", verbose_name="پله / محدوده استخراجی (Bench)")
    blast_code = models.CharField(max_length=80, blank=True, default="", verbose_name="کد آتشباری / پترن انفجار")
    notes = models.TextField(blank=True, default="", verbose_name="توضیحات مهندسی")

    # ── تصاویر (ذخیره‌سازی امن، خروجی پردازش‌شده صرفاً خواندنی) ──
    original_image = models.ImageField(
        upload_to=_original_image_upload_to,
        verbose_name="تصویر اصلی توده سنگ انفجار",
    )
    processed_image = models.ImageField(
        upload_to=_processed_image_upload_to,
        null=True,
        blank=True,
        verbose_name="تصویر پردازش‌شده با مرزها و شناسه‌ها (فقط خواندنی)",
    )
    image_width = models.PositiveIntegerField(default=0, verbose_name="عرض تصویر (px)")
    image_height = models.PositiveIntegerField(default=0, verbose_name="ارتفاع تصویر (px)")
    image_size_bytes = models.PositiveBigIntegerField(default=0, verbose_name="حجم فایل (بایت)")
    image_sha256 = models.CharField(max_length=64, blank=True, default="", verbose_name="اثرانگشت SHA-256 تصویر")

    # ── شیء مرجع و کالیبراسیون ──
    reference_mode = models.CharField(
        max_length=20,
        choices=REFERENCE_MODE_CHOICES,
        default="standard",
        verbose_name="روش تعریف شیء مرجع",
    )
    reference_catalog = models.ForeignKey(
        ReferenceObjectCatalog,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="analyses",
        verbose_name="شیء مرجع انتخابی از کاتالوگ",
    )
    reference_name = models.CharField(max_length=140, verbose_name="نام شیء مرجع")
    reference_shape = models.CharField(
        max_length=20,
        choices=REFERENCE_SHAPE_CHOICES,
        default="circle",
        verbose_name="شکل شیء مرجع",
    )
    reference_real_width_mm = models.FloatField(
        validators=[MinValueValidator(5.0), MaxValueValidator(20000.0)],
        verbose_name="بُعد/قطر واقعی شیء مرجع (mm)",
    )
    reference_real_height_mm = models.FloatField(
        null=True,
        blank=True,
        validators=[MinValueValidator(5.0), MaxValueValidator(20000.0)],
        verbose_name="ارتفاع واقعی شیء مرجع (mm)",
    )
    reference_unit = models.CharField(
        max_length=8,
        choices=UNIT_CHOICES,
        default="cm",
        verbose_name="واحد واردشده توسط کاربر",
    )
    reference_notes = models.CharField(max_length=300, blank=True, default="", verbose_name="توضیحات کالیبراسیون")
    manual_reference_bbox = models.JSONField(
        null=True,
        blank=True,
        verbose_name="کادر مرجع کنترلی (Fallback نرمال‌شده 0..1)",
    )
    calibration_result = models.JSONField(
        default=dict,
        blank=True,
        verbose_name="نتیجه کالیبراسیون، مقیاس و هشدارهای پرسپکتیو/عمق",
    )

    # ── مدل هوش مصنوعی و وضعیت پردازش ──
    selected_provider = models.CharField(
        max_length=40,
        choices=MODEL_PROVIDER_CHOICES,
        default="avalai_vision",
        verbose_name="سرویس‌دهنده هوش مصنوعی (AvalAI / Gemini مستقیم)",
    )
    selected_model_id = models.CharField(
        max_length=160,
        default="gpt-4o-mini",
        verbose_name="مدل انتخاب‌شده توسط کاربر",
    )
    model_version = models.ForeignKey(
        FragmentationModelVersion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="analyses",
        verbose_name="نسخه مدل ثبت‌شده",
    )
    processing_status = models.CharField(
        max_length=30,
        choices=PROCESSING_STATUS_CHOICES,
        default="pending",
        db_index=True,
        verbose_name="وضعیت پردازش",
    )
    status_message = models.TextField(blank=True, default="", verbose_name="پیام وضعیت")
    error_detail = models.TextField(blank=True, default="", verbose_name="جزئیات خطا")
    processing_started_at = models.DateTimeField(null=True, blank=True)
    processing_completed_at = models.DateTimeField(null=True, blank=True)
    processing_duration_ms = models.PositiveIntegerField(null=True, blank=True)
    raw_ai_metadata = models.JSONField(default=dict, blank=True, verbose_name="متادیتای پاسخ مدل AI")

    # ── خروجی موتور محاسبات مهندسی (کاملاً مجزا از مدل AI) ──
    methodology = models.CharField(
        max_length=40,
        choices=METHODOLOGY_CHOICES,
        default="area_weighted_2d",
        verbose_name="روش محاسبه منحنی تجمعی",
    )
    fragment_count = models.PositiveIntegerField(default=0, verbose_name="تعداد کل قطعات شناسایی‌شده")
    d20_mm = models.FloatField(null=True, blank=True, verbose_name="D20 برآوردی (mm)")
    d50_mm = models.FloatField(null=True, blank=True, verbose_name="D50 برآوردی (mm)")
    d80_mm = models.FloatField(null=True, blank=True, verbose_name="D80 برآوردی (mm)")
    d90_mm = models.FloatField(null=True, blank=True, verbose_name="D90 برآوردی (mm)")
    dmax_mm = models.FloatField(null=True, blank=True, verbose_name="Dmax برآوردی (mm)")
    min_size_mm = models.FloatField(null=True, blank=True, verbose_name="کمینه ابعاد برآوردی (mm)")
    mean_size_mm = models.FloatField(null=True, blank=True, verbose_name="میانگین ابعاد برآوردی (mm)")
    median_size_mm = models.FloatField(null=True, blank=True, verbose_name="میانه ابعاد برآوردی (mm)")
    std_dev_mm = models.FloatField(null=True, blank=True, verbose_name="انحراف معیار (mm)")
    fine_pct = models.FloatField(null=True, blank=True, verbose_name="درصد برآوردی ریزدانه (%)")
    medium_pct = models.FloatField(null=True, blank=True, verbose_name="درصد برآوردی متوسط (%)")
    coarse_pct = models.FloatField(null=True, blank=True, verbose_name="درصد برآوردی درشت‌دانه (%)")
    size_distribution = models.JSONField(default=dict, blank=True, verbose_name="داده‌های هیستوگرام، منحنی تجمعی و کلاس‌ها")
    statistics_detail = models.JSONField(default=dict, blank=True, verbose_name="آمارهای تکمیلی و مستندات روش‌شناسی")

    # ── ارزیابی کیفیت و اعتبار تحلیل ──
    quality_score = models.FloatField(null=True, blank=True, verbose_name="امتیاز کیفیت تحلیل (0-100)")
    quality_status = models.CharField(
        max_length=30,
        choices=QUALITY_STATUS_CHOICES,
        default="analysis_unavailable",
        db_index=True,
        verbose_name="وضعیت اطمینان تحلیل",
    )
    quality_metrics = models.JSONField(default=dict, blank=True, verbose_name="جزئیات معیارهای اندازه‌گیری‌شده کیفیت")

    # ── ارزیابی خوراک سنگ‌شکن ──
    crusher_profile = models.ForeignKey(
        CrusherAcceptanceProfile,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="analyses",
        verbose_name="پروفیل سنگ‌شکن استفاده‌شده",
    )
    crusher_assessment = models.JSONField(default=dict, blank=True, verbose_name="نتیجه ارزیابی خوراک سنگ‌شکن")

    # ── ممیزی ──
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="blast_analyses_created",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "تحلیل خردایش انفجار"
        verbose_name_plural = "تحلیل‌های خردایش انفجار"
        ordering = ["-analysis_date", "-created_at", "-id"]
        indexes = [
            models.Index(fields=["tab", "analysis_date"]),
            models.Index(fields=["tab", "processing_status"]),
            models.Index(fields=["tab", "quality_status"]),
        ]

    def __str__(self) -> str:
        return f"{self.title} ({self.analysis_date})"


class DetectedFragment(models.Model):
    """اندازه‌گیری تک‌تک قطعات سنگ شناسایی‌شده توسط مدل سگمنتیشن (فقط خواندنی برای کاربر عادی)."""

    analysis = models.ForeignKey(
        FragmentationAnalysis,
        on_delete=models.CASCADE,
        related_name="fragments",
        verbose_name="تحلیل مرتبط",
    )
    fragment_index = models.PositiveIntegerField(verbose_name="شناسه یکتای قطعه (#ID)")
    polygon_norm = models.JSONField(default=list, verbose_name="چندضلعی ماسک نرمال‌شده (0..1)")
    bbox_norm = models.JSONField(default=list, verbose_name="کادر محدودکننده نرمال‌شده [x1,y1,x2,y2]")
    centroid_norm = models.JSONField(default=list, verbose_name="مرکز هندسی نرمال‌شده [cx,cy]")
    pixel_area = models.FloatField(default=0.0, verbose_name="مساحت پیکسلی")
    pixel_perimeter = models.FloatField(default=0.0, verbose_name="محیط پیکسلی")
    major_axis_px = models.FloatField(default=0.0, verbose_name="محور بزرگ پیکسلی")
    minor_axis_px = models.FloatField(default=0.0, verbose_name="محور کوچک پیکسلی")
    equivalent_diameter_mm = models.FloatField(default=0.0, verbose_name="قطر معادل برآوردی (mm)")
    major_axis_mm = models.FloatField(default=0.0, verbose_name="محور بزرگ برآوردی (mm)")
    minor_axis_mm = models.FloatField(default=0.0, verbose_name="محور کوچک برآوردی (mm)")
    area_cm2 = models.FloatField(default=0.0, verbose_name="مساحت سطحی قابل‌مشاهده (cm²)")
    size_class = models.CharField(
        max_length=20,
        choices=FRAGMENT_SIZE_CLASS_CHOICES,
        default="medium",
        verbose_name="کلاس ابعادی",
    )
    confidence = models.FloatField(
        default=0.0,
        validators=[MinValueValidator(0.0), MaxValueValidator(1.0)],
        verbose_name="اطمینان تشخیص (0-1)",
    )
    is_partially_occluded = models.BooleanField(default=False, verbose_name="هم‌پوشانی / انسداد جزئی")
    touches_border = models.BooleanField(default=False, verbose_name="تماس با لبه تصویر")
    label_note = models.CharField(max_length=160, blank=True, default="", verbose_name="توضیح مدل")

    class Meta:
        verbose_name = "قطعه سنگ شناسایی‌شده"
        verbose_name_plural = "قطعات سنگ شناسایی‌شده"
        unique_together = [("analysis", "fragment_index")]
        ordering = ["fragment_index"]

    def __str__(self) -> str:
        return f"#{self.fragment_index} — {self.equivalent_diameter_mm:.1f} mm"


class TrainingSampleRecord(models.Model):
    """صف انتخاب خودکار و اعتبارسنجی نمونه‌ها برای چرخه بهبود مدل مشترک.

    تضمین حیاتی: خروجی خام مدل هرگز به‌صورت خودکار به‌عنوان Ground Truth پذیرفته نمی‌شود.
    """

    analysis = models.OneToOneField(
        FragmentationAnalysis,
        on_delete=models.CASCADE,
        related_name="training_sample",
        verbose_name="تحلیل مبدا",
    )
    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="blast_training_samples",
        verbose_name="تب بهینه‌سازی انفجار",
    )
    eligibility_status = models.CharField(
        max_length=30,
        choices=SAMPLE_ELIGIBILITY_CHOICES,
        default="eligible_unlabeled",
        verbose_name="وضعیت واجدشرایطی آموزشی",
    )
    ground_truth_status = models.CharField(
        max_length=30,
        choices=GROUND_TRUTH_STATUS_CHOICES,
        default="unverified_prediction",
        verbose_name="وضعیت برچسب مرجع (Ground Truth)",
    )
    selection_score = models.FloatField(default=0.0, verbose_name="امتیاز ارزش آموزشی (0-100)")
    selection_reasons = models.JSONField(default=list, blank=True, verbose_name="دلایل انتخاب خودکار نمونه")
    dataset_version = models.ForeignKey(
        TrainingDatasetVersion,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="samples",
        verbose_name="نسخه دیتاست تخصیص‌یافته",
    )
    reviewed_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
        verbose_name="متخصص بازبینی‌کننده",
    )
    reviewed_at = models.DateTimeField(null=True, blank=True, verbose_name="زمان بازبینی")
    review_notes = models.TextField(blank=True, default="", verbose_name="یادداشت متخصص")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        verbose_name = "نمونه آموزشی خردایش"
        verbose_name_plural = "صف نمونه‌های آموزشی خردایش"
        ordering = ["-selection_score", "-created_at"]

    def __str__(self) -> str:
        return f"Sample #{self.id} (Analysis {self.analysis_id}) — {self.eligibility_status}"


class FragmentationComparison(models.Model):
    """مقایسه ذخیره‌شده بین چند تحلیل تاریخی."""

    tab = models.ForeignKey(
        FactoryTab,
        on_delete=models.CASCADE,
        related_name="blast_comparisons",
        verbose_name="تب بهینه‌سازی انفجار",
    )
    title = models.CharField(max_length=180, verbose_name="عنوان مقایسه")
    notes = models.TextField(blank=True, default="", verbose_name="تحلیل و نتیجه‌گیری مهندسی")
    analyses = models.ManyToManyField(
        FragmentationAnalysis,
        related_name="comparisons",
        verbose_name="تحلیل‌های مقایسه‌شده",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "مقایسه تاریخی خردایش"
        verbose_name_plural = "مقایسه‌های تاریخی خردایش"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return self.title


class GeneratedReportFile(models.Model):
    """آرشیو فایل‌های گزارش تولیدشده (PDF / Excel / تصویر پردازش‌شده) برای هر تحلیل."""

    analysis = models.ForeignKey(
        FragmentationAnalysis,
        on_delete=models.CASCADE,
        related_name="report_files",
        verbose_name="تحلیل مرتبط",
    )
    report_type = models.CharField(
        max_length=30,
        choices=REPORT_TYPE_CHOICES,
        verbose_name="نوع خروجی",
    )
    file = models.FileField(upload_to=_report_file_upload_to, verbose_name="فایل گزارش")
    file_name = models.CharField(max_length=220, verbose_name="نام فایل")
    file_size_bytes = models.PositiveBigIntegerField(default=0, verbose_name="حجم فایل (بایت)")
    generated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="+",
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        verbose_name = "فایل گزارش خردایش"
        verbose_name_plural = "آرشیو فایل‌های گزارش خردایش"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.file_name} ({self.report_type})"


# ─────────────────────────────────────────────────────────────────────────────
#  پیش‌فرض‌های استاندارد هنگام ساخت یا ارتقای تب بهینه‌سازی انفجار
# ─────────────────────────────────────────────────────────────────────────────

DEFAULT_REFERENCE_OBJECTS = [
    {
        "code": "basketball_std",
        "name": "توپ بسکتبال استاندارد (سایز ۷)",
        "category": "sports_ball",
        "shape": "circle",
        "width_mm": 242.0,
        "height_mm": 242.0,
        "default_unit": "cm",
        "tolerance_pct": 2.5,
        "visual_cues": "توپ کروی نارنجی/قهوه‌ای با خطوط مشکی (قطر معمول ۲۴.۲ سانتی‌متر — قابل بررسی و تنظیم)",
        "description": "قطر استاندارد توپ بسکتبال سایز ۷ حدود ۲۴.۲ سانتی‌متر است. پیش از تحلیل، ابعاد واقعی نمونه موجود در معدن بررسی شود.",
        "order": 1,
    },
    {
        "code": "football_std",
        "name": "توپ فوتبال استاندارد (سایز ۵)",
        "category": "sports_ball",
        "shape": "circle",
        "width_mm": 220.0,
        "height_mm": 220.0,
        "default_unit": "cm",
        "tolerance_pct": 3.0,
        "visual_cues": "توپ کروی سفید و مشکی یا رنگی پرکنتراست (قطر معمول ۲۲ سانتی‌متر)",
        "description": "قطر استاندارد توپ فوتبال سایز ۵ بین ۲۱.۵ تا ۲۲.۳ سانتی‌متر است. در صورت تفاوت باد یا سایز، مقدار را ویرایش کنید.",
        "order": 2,
    },
    {
        "code": "mining_scale_ball_30",
        "name": "گوی مقیاس معدنی استاندارد (۳۰ سانتی‌متر)",
        "category": "mining_marker",
        "shape": "circle",
        "width_mm": 300.0,
        "height_mm": 300.0,
        "default_unit": "cm",
        "tolerance_pct": 1.0,
        "visual_cues": "گوی رنگی پرکنتراست (زرد/قرمز/نارنجی فلورسنت) مخصوص کالیبراسیون توده سنگ",
        "description": "گوی مقیاس صلب با قطر دقیق ۳۰ سانتی‌متر مناسب توده‌های بزرگ انفجار روباز.",
        "order": 3,
    },
    {
        "code": "survey_checkerboard_50",
        "name": "تابلوی شطرنجی نقشه‌برداری (۵۰×۵۰ سانتی‌متر)",
        "category": "survey_marker",
        "shape": "rectangle",
        "width_mm": 500.0,
        "height_mm": 500.0,
        "default_unit": "cm",
        "tolerance_pct": 0.5,
        "visual_cues": "صفحه مربع سیاه و سفید شطرنجی یا هدف نقشه‌برداری با لبه‌های تیز",
        "description": "شاخص کالیبراسیون دقیق برای پایش پرسپکتیو و مقیاس در سطح توده سنگ.",
        "order": 4,
    },
    {
        "code": "measuring_rod_100",
        "name": "میله مدرج اندازه‌گیری (۱ متر)",
        "category": "measurement_rod",
        "shape": "line",
        "width_mm": 1000.0,
        "height_mm": 50.0,
        "default_unit": "cm",
        "tolerance_pct": 0.5,
        "visual_cues": "میله خط‌کش سفید و قرمز یا زرد و مشکی به طول ۱۰۰ سانتی‌متر",
        "description": "مناسب برای توده‌های با قطعات درشت؛ باید هم‌تراز با صفحه توده سنگ قرار گیرد.",
        "order": 5,
    },
    {
        "code": "safety_helmet_std",
        "name": "کلاه ایمنی معدنی استاندارد",
        "category": "site_object",
        "shape": "rectangle",
        "width_mm": 280.0,
        "height_mm": 220.0,
        "default_unit": "cm",
        "tolerance_pct": 6.0,
        "visual_cues": "کلاه ایمنی زرد/سفید/قرمز روی توده سنگ (طول تقریبی ۲۸ سانتی‌متر)",
        "description": "به‌عنوان مرجع جایگزین اضطراری؛ به دلیل تنوع مدل‌های کلاه، حتماً طول واقعی را اندازه و اصلاح کنید.",
        "order": 6,
    },
]

DEFAULT_MODEL_VERSIONS = [
    {
        "version_code": "avalai-gpt-4o-mini-v1",
        "name": "AvalAI GPT-4o Mini Vision (سریع و اقتصادی)",
        "provider": "avalai_vision",
        "model_identifier": "gpt-4o-mini",
        "status": "active",
        "notes": "مدل پیش‌فرض چندوجهی AvalAI برای تحلیل سریع تصویر توده سنگ و استخراج پلیگون قطعات.",
    },
    {
        "version_code": "avalai-gpt-4o-v1",
        "name": "AvalAI GPT-4o Vision (دقت بالا)",
        "provider": "avalai_vision",
        "model_identifier": "gpt-4o",
        "status": "approved",
        "notes": "مدل چندوجهی با دقت تفکیک بصری بالاتر برای توده‌های پیچیده و قطعات متراکم.",
    },
    {
        "version_code": "avalai-gpt-4.1-mini-v1",
        "name": "AvalAI GPT-4.1 Mini Vision",
        "provider": "avalai_vision",
        "model_identifier": "gpt-4.1-mini",
        "status": "approved",
        "notes": "نسل جدید مدل سریع OpenAI با دقت بالا در خروجی ساختاریافته JSON.",
    },
    {
        "version_code": "avalai-gpt-4.1-v1",
        "name": "AvalAI GPT-4.1 Vision (تحلیل دقیق مهندسی)",
        "provider": "avalai_vision",
        "model_identifier": "gpt-4.1",
        "status": "approved",
        "notes": "مدل پیشرفته برای تفکیک مرز قطعات و ارزیابی پرسپکتیو و هم‌پوشانی.",
    },
    {
        "version_code": "avalai-gemini-2.5-flash-v1",
        "name": "AvalAI Gemini 2.5 Flash Vision",
        "provider": "avalai_vision",
        "model_identifier": "gemini-2.5-flash",
        "status": "approved",
        "notes": "مدل بینایی سریع گوگل با عملکرد عالی در تشخیص مکانی و کادر/پلیگون اشیاء.",
    },
    {
        "version_code": "avalai-gemini-2.5-pro-v1",
        "name": "AvalAI Gemini 2.5 Pro Vision",
        "provider": "avalai_vision",
        "model_identifier": "gemini-2.5-pro",
        "status": "approved",
        "notes": "مدل پیشرفته گوگل مناسب تصاویر پرتراکم با هم‌پوشانی بالا.",
    },
    {
        "version_code": "gemini-direct-4-hydrogen-v1",
        "name": "Google Gemini 4 Hydrogen (اتصال مستقیم — متعادل و سریع)",
        "provider": "gemini_direct",
        "model_identifier": "gemini-4-hydrogen",
        "status": "approved",
        "notes": "اتصال مستقیم به Google Gemini API با مدل متعادل و چندوجهی Gemini 4 Hydrogen.",
    },
    {
        "version_code": "gemini-direct-4-neon-v1",
        "name": "Google Gemini 4 Neon (اتصال مستقیم — حداکثر دقت و هوشمندی)",
        "provider": "gemini_direct",
        "model_identifier": "gemini-4-neon",
        "status": "approved",
        "notes": "اتصال مستقیم به Google Gemini API با هوشمندی بسیار بالا برای تشخیص دقیق کوه/پس‌زمینه و سنگ‌ها.",
    },
    {
        "version_code": "gemini-direct-2.5-pro-v1",
        "name": "Google Gemini 2.5 Pro (اتصال مستقیم Vertex/Studio)",
        "provider": "gemini_direct",
        "model_identifier": "gemini-2.5-pro",
        "status": "approved",
        "notes": "اتصال مستقیم به Google Gemini / Vertex AI Express.",
    },
    {
        "version_code": "external-yolo-seg-placeholder",
        "name": "سرویس اختصاصی YOLO-Seg / Mask R-CNN (در انتظار استقرار)",
        "provider": "external_cv_service",
        "model_identifier": "yolov8x-seg-mining",
        "status": "draft",
        "supports_vision_segmentation": False,
        "notes": "مرز یکپارچه‌سازی آماده برای اتصال به سرویس استنتاج PyTorch / YOLO-Seg / Mask R-CNN پس از آموزش روی دیتاست اختصاصی معادن.",
    },
]


def ensure_default_reference_objects(tab: FactoryTab) -> None:
    existing = set(
        ReferenceObjectCatalog.objects.filter(tab=tab).values_list("code", flat=True)
    )
    for item in DEFAULT_REFERENCE_OBJECTS:
        if item["code"] not in existing:
            ReferenceObjectCatalog.objects.create(
                tab=tab,
                is_system=True,
                is_active=True,
                **item,
            )


def ensure_default_crusher_profile(tab: FactoryTab) -> CrusherAcceptanceProfile:
    existing = CrusherAcceptanceProfile.objects.filter(tab=tab).first()
    if existing:
        return existing
    return CrusherAcceptanceProfile.objects.create(
        tab=tab,
        name="سنگ‌شکن فکی اولیه (استاندارد)",
        crusher_type="سنگ‌شکن فکی اولیه (Primary Jaw Crusher)",
        max_acceptance_size_mm=500.0,
        optimal_min_mm=100.0,
        optimal_max_mm=350.0,
        fine_threshold_mm=100.0,
        coarse_threshold_mm=400.0,
        max_oversize_pct=10.0,
        is_default=True,
        notes="مقادیر اولیه بر اساس دهانه ورودی معمول سنگ‌شکن فکی اولیه — توسط مهندس بهره‌برداری قابل تنظیم است.",
    )


def ensure_default_learning_policy(tab: FactoryTab) -> SharedLearningPolicy:
    policy, _ = SharedLearningPolicy.objects.get_or_create(
        tab=tab,
        defaults={
            "participate_in_shared_training": True,
            "auto_select_useful_samples": True,
            "require_expert_validation_before_training": True,
        },
    )
    return policy


def ensure_default_model_versions() -> None:
    existing = set(FragmentationModelVersion.objects.values_list("version_code", flat=True))
    now = timezone.now()
    for item in DEFAULT_MODEL_VERSIONS:
        if item["version_code"] not in existing:
            FragmentationModelVersion.objects.create(
                deployed_at=now if item["status"] == "active" else None,
                **item,
            )
