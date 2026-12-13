"""سریالایزرهای DRF ماژول مدیریت حفاری اکتشافی با اعتبارسنجی دقیق و تفکیک ورودی دستی از خروجی محاسبه‌شده."""

from __future__ import annotations

from decimal import Decimal
from PIL import Image
from rest_framework import serializers

from machines.jalali import to_jalali as format_jalali_date
from machines.models import Contractor, Device, Shift
from .models import (
    CoreImage,
    CoreRecoveryRecord,
    DailyDrillingReport,
    DrillHole,
    DrillingDowntimeCategory,
    DrillingDowntimeRecord,
    DrillingEquipment,
    DrillingExpense,
    DrillingPlannedBudget,
    ExplorationProject,
    RQDMeasurement,
    ZERO,
)


def _user_display(user) -> str:
    if not user:
        return ""
    full = f"{user.first_name} {user.last_name}".strip()
    return full or user.username


def _jalali_str(dt) -> str:
    if not dt:
        return ""
    try:
        return format_jalali_date(dt)
    except Exception:
        return str(dt)


# ── ۱. پروژه اکتشافی ──────────────────────────────────────────────────────


class ExplorationProjectSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    start_date_jalali = serializers.SerializerMethodField()
    planned_end_date_jalali = serializers.SerializerMethodField()
    actual_end_date_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    updated_by_name = serializers.SerializerMethodField()

    # آمار خلاصه محاسبه‌شده در سطح پروژه (annotate یا محاسبه زنده)
    planned_holes_count = serializers.SerializerMethodField()
    completed_holes_count = serializers.SerializerMethodField()
    active_holes_count = serializers.SerializerMethodField()
    holes_planned_meters = serializers.SerializerMethodField()
    completed_meters = serializers.SerializerMethodField()
    remaining_meters = serializers.SerializerMethodField()
    completion_pct = serializers.SerializerMethodField()

    class Meta:
        model = ExplorationProject
        fields = [
            "id",
            "tab",
            "code",
            "name",
            "location",
            "description",
            "start_date",
            "start_date_jalali",
            "planned_end_date",
            "planned_end_date_jalali",
            "actual_end_date",
            "actual_end_date_jalali",
            "planned_total_meters",
            "planned_budget",
            "currency",
            "status",
            "status_display",
            "is_archived",
            "project_manager_name",
            "notes",
            "planned_holes_count",
            "completed_holes_count",
            "active_holes_count",
            "holes_planned_meters",
            "completed_meters",
            "remaining_meters",
            "completion_pct",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_by",
            "updated_by_name",
            "updated_at",
        ]
        read_only_fields = ["created_by", "created_at", "updated_by", "updated_at"]

    def get_start_date_jalali(self, obj):
        return _jalali_str(obj.start_date)

    def get_planned_end_date_jalali(self, obj):
        return _jalali_str(obj.planned_end_date)

    def get_actual_end_date_jalali(self, obj):
        return _jalali_str(obj.actual_end_date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def get_updated_by_name(self, obj):
        return _user_display(obj.updated_by)

    def _hole_stats(self, obj):
        cache = getattr(obj, "_cached_hole_stats", None)
        if cache is not None:
            return cache
        holes = list(obj.drill_holes.all())
        non_cancelled = [h for h in holes if h.status != "cancelled"]
        planned_h_m = sum((Decimal(h.planned_depth or 0) for h in non_cancelled), ZERO)
        completed_m = sum((Decimal(h.actual_depth or 0) for h in non_cancelled), ZERO)
        target_m = Decimal(obj.planned_total_meters or 0) if Decimal(obj.planned_total_meters or 0) > ZERO else planned_h_m
        remaining_m = max(target_m - completed_m, ZERO)
        pct = round(float(completed_m / target_m * 100), 2) if target_m > ZERO else 0.0
        cache = {
            "planned_holes_count": len(non_cancelled),
            "completed_holes_count": sum(1 for h in holes if h.status == "completed"),
            "active_holes_count": sum(1 for h in holes if h.status == "in_progress"),
            "holes_planned_meters": float(planned_h_m),
            "completed_meters": float(completed_m),
            "remaining_meters": float(remaining_m),
            "completion_pct": min(pct, 999.99),
        }
        obj._cached_hole_stats = cache
        return cache

    def get_planned_holes_count(self, obj):
        return self._hole_stats(obj)["planned_holes_count"]

    def get_completed_holes_count(self, obj):
        return self._hole_stats(obj)["completed_holes_count"]

    def get_active_holes_count(self, obj):
        return self._hole_stats(obj)["active_holes_count"]

    def get_holes_planned_meters(self, obj):
        return self._hole_stats(obj)["holes_planned_meters"]

    def get_completed_meters(self, obj):
        return self._hole_stats(obj)["completed_meters"]

    def get_remaining_meters(self, obj):
        return self._hole_stats(obj)["remaining_meters"]

    def get_completion_pct(self, obj):
        return self._hole_stats(obj)["completion_pct"]

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        code = (attrs.get("code") or getattr(self.instance, "code", "")).strip()
        if not code:
            raise serializers.ValidationError({"code": "کد پروژه الزامی است."})
        attrs["code"] = code
        if tab:
            qs = ExplorationProject.objects.filter(tab=tab, code__iexact=code)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"code": f"پروژه‌ای با کد «{code}» قبلاً ثبت شده است."})
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        planned_end = attrs.get("planned_end_date", getattr(self.instance, "planned_end_date", None))
        if start and planned_end and planned_end < start:
            raise serializers.ValidationError({"planned_end_date": "تاریخ پایان برنامه‌ای نمی‌تواند قبل از تاریخ شروع باشد."})
        return attrs


# ── ۲. دستگاه حفاری ───────────────────────────────────────────────────────


class DrillingEquipmentSerializer(serializers.ModelSerializer):
    rig_type_display = serializers.CharField(source="get_rig_type_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    contractor_name = serializers.CharField(source="contractor.name", read_only=True, default="")
    linked_device_name = serializers.CharField(source="linked_device.name", read_only=True, default="")
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DrillingEquipment
        fields = [
            "id",
            "tab",
            "code",
            "name",
            "rig_type",
            "rig_type_display",
            "manufacturer",
            "model_name",
            "serial_number",
            "max_depth_capacity_m",
            "contractor",
            "contractor_name",
            "linked_device",
            "linked_device_name",
            "status",
            "status_display",
            "hourly_operating_cost",
            "notes",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_by", "created_at", "updated_at"]

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        code = (attrs.get("code") or getattr(self.instance, "code", "")).strip()
        if not code:
            raise serializers.ValidationError({"code": "کد دستگاه حفاری الزامی است."})
        attrs["code"] = code
        if tab:
            qs = DrillingEquipment.objects.filter(tab=tab, code__iexact=code)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"code": f"دستگاهی با کد «{code}» قبلاً ثبت شده است."})
            contractor = attrs.get("contractor")
            if contractor and contractor.factory_id != tab.factory_id:
                raise serializers.ValidationError({"contractor": "پیمانکار انتخاب‌شده متعلق به این کارخانه نیست."})
            linked_dev = attrs.get("linked_device")
            if linked_dev and linked_dev.line.factory_id != tab.factory_id:
                raise serializers.ValidationError({"linked_device": "تجهیز مرتبط متعلق به این کارخانه نیست."})
        return attrs


# ── ۳. گمانه اکتشافی ──────────────────────────────────────────────────────


class DrillHoleSerializer(serializers.ModelSerializer):
    project_code = serializers.CharField(source="project.code", read_only=True)
    project_name = serializers.CharField(source="project.name", read_only=True)
    contractor_name = serializers.CharField(source="contractor.name", read_only=True, default="")
    equipment_code = serializers.CharField(source="equipment.code", read_only=True, default="")
    equipment_name = serializers.CharField(source="equipment.name", read_only=True, default="")
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    drilling_method_display = serializers.CharField(source="get_drilling_method_display", read_only=True)
    start_date_jalali = serializers.SerializerMethodField()
    completion_date_jalali = serializers.SerializerMethodField()
    remaining_depth = serializers.SerializerMethodField()
    progress_pct = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DrillHole
        fields = [
            "id",
            "tab",
            "project",
            "project_code",
            "project_name",
            "hole_code",
            "planned_depth",
            "actual_depth",
            "remaining_depth",
            "progress_pct",
            "coord_x",
            "coord_y",
            "coord_z",
            "azimuth",
            "dip",
            "start_date",
            "start_date_jalali",
            "completion_date",
            "completion_date_jalali",
            "contractor",
            "contractor_name",
            "equipment",
            "equipment_code",
            "equipment_name",
            "drilling_method",
            "drilling_method_display",
            "core_diameter",
            "technical_specs",
            "status",
            "status_display",
            "notes",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_by", "created_at", "updated_at"]

    def get_start_date_jalali(self, obj):
        return _jalali_str(obj.start_date)

    def get_completion_date_jalali(self, obj):
        return _jalali_str(obj.completion_date)

    def get_remaining_depth(self, obj):
        rem = max(Decimal(obj.planned_depth or 0) - Decimal(obj.actual_depth or 0), ZERO)
        return float(rem)

    def get_progress_pct(self, obj):
        pd = Decimal(obj.planned_depth or 0)
        if pd <= ZERO:
            return 0.0
        return round(float(Decimal(obj.actual_depth or 0) / pd * 100), 2)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        project = attrs.get("project") or getattr(self.instance, "project", None)
        hole_code = (attrs.get("hole_code") or getattr(self.instance, "hole_code", "")).strip()
        if not hole_code:
            raise serializers.ValidationError({"hole_code": "کد گمانه الزامی است."})
        attrs["hole_code"] = hole_code
        if tab and project and project.tab_id != tab.id:
            raise serializers.ValidationError({"project": "پروژه انتخاب‌شده متعلق به این تب نیست."})
        if tab:
            qs = DrillHole.objects.filter(tab=tab, hole_code__iexact=hole_code)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"hole_code": f"گمانه‌ای با کد «{hole_code}» قبلاً ثبت شده است."})
            equipment = attrs.get("equipment")
            if equipment and equipment.tab_id != tab.id:
                raise serializers.ValidationError({"equipment": "دستگاه انتخاب‌شده متعلق به این تب نیست."})
            contractor = attrs.get("contractor")
            if contractor and contractor.factory_id != tab.factory_id:
                raise serializers.ValidationError({"contractor": "پیمانکار انتخاب‌شده متعلق به این کارخانه نیست."})
        start = attrs.get("start_date", getattr(self.instance, "start_date", None))
        comp = attrs.get("completion_date", getattr(self.instance, "completion_date", None))
        if start and comp and comp < start:
            raise serializers.ValidationError({"completion_date": "تاریخ تکمیل نمی‌تواند قبل از تاریخ شروع باشد."})
        return attrs


# ── ۴. دسته‌ها و رکوردهای توقف ────────────────────────────────────────────


class DrillingDowntimeCategorySerializer(serializers.ModelSerializer):
    records_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = DrillingDowntimeCategory
        fields = [
            "id",
            "tab",
            "code",
            "name",
            "description",
            "color",
            "is_planned",
            "is_active",
            "is_system",
            "order",
            "records_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["is_system", "created_at", "updated_at"]

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        name = (attrs.get("name") or getattr(self.instance, "name", "")).strip()
        code = (attrs.get("code") or getattr(self.instance, "code", "")).strip()
        if not name:
            raise serializers.ValidationError({"name": "عنوان دسته توقف الزامی است."})
        if not code:
            # تولید خودکار کد انگلیسی معتبر در صورت خالی بودن
            import re, uuid
            slug = re.sub(r"[^a-z0-9_]+", "_", name.lower()).strip("_")
            code = slug or f"cat_{uuid.uuid4().hex[:8]}"
        attrs["name"] = name
        attrs["code"] = code
        if tab:
            qs_name = DrillingDowntimeCategory.objects.filter(tab=tab, name=name)
            qs_code = DrillingDowntimeCategory.objects.filter(tab=tab, code=code)
            if self.instance:
                qs_name = qs_name.exclude(pk=self.instance.pk)
                qs_code = qs_code.exclude(pk=self.instance.pk)
            if qs_name.exists():
                raise serializers.ValidationError({"name": "دسته توقفی با این عنوان قبلاً ثبت شده است."})
            if qs_code.exists():
                raise serializers.ValidationError({"code": "دسته توقفی با این کد قبلاً ثبت شده است."})
        return attrs


class DrillingDowntimeItemInputSerializer(serializers.Serializer):
    """آیتم توقف توکار هنگام ثبت گزارش روزانه."""

    category = serializers.PrimaryKeyRelatedField(queryset=DrillingDowntimeCategory.objects.all())
    duration_hours = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=Decimal("0.01"), max_value=Decimal("24.00"))
    description = serializers.CharField(required=False, allow_blank=True, default="")
    corrective_action = serializers.CharField(required=False, allow_blank=True, default="")


class DrillingDowntimeRecordSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_color = serializers.CharField(source="category.color", read_only=True)
    category_is_planned = serializers.BooleanField(source="category.is_planned", read_only=True)
    equipment_code = serializers.CharField(source="equipment.code", read_only=True)
    equipment_name = serializers.CharField(source="equipment.name", read_only=True)
    drill_hole_code = serializers.CharField(source="drill_hole.hole_code", read_only=True, default="")
    project_id = serializers.IntegerField(source="drill_hole.project_id", read_only=True, default=None)
    project_name = serializers.CharField(source="drill_hole.project.name", read_only=True, default="")
    contractor_name = serializers.CharField(source="contractor.name", read_only=True, default="")
    date_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DrillingDowntimeRecord
        fields = [
            "id",
            "tab",
            "daily_report",
            "category",
            "category_name",
            "category_color",
            "category_is_planned",
            "equipment",
            "equipment_code",
            "equipment_name",
            "drill_hole",
            "drill_hole_code",
            "project_id",
            "project_name",
            "contractor",
            "contractor_name",
            "date",
            "date_jalali",
            "shift_name",
            "duration_hours",
            "description",
            "corrective_action",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_by", "created_at", "updated_at"]

    def get_date_jalali(self, obj):
        return _jalali_str(obj.date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        cat = attrs.get("category") or getattr(self.instance, "category", None)
        eq = attrs.get("equipment") or getattr(self.instance, "equipment", None)
        hole = attrs.get("drill_hole") or getattr(self.instance, "drill_hole", None)
        if tab:
            if cat and cat.tab_id != tab.id:
                raise serializers.ValidationError({"category": "دسته توقف متعلق به این تب نیست."})
            if eq and eq.tab_id != tab.id:
                raise serializers.ValidationError({"equipment": "دستگاه متعلق به این تب نیست."})
            if hole and hole.tab_id != tab.id:
                raise serializers.ValidationError({"drill_hole": "گمانه متعلق به این تب نیست."})
        return attrs


# ── ۵. گزارش روزانه عملیات حفاری ──────────────────────────────────────────


class DailyDrillingReportSerializer(serializers.ModelSerializer):
    project_id = serializers.IntegerField(source="drill_hole.project_id", read_only=True)
    project_code = serializers.CharField(source="drill_hole.project.code", read_only=True)
    project_name = serializers.CharField(source="drill_hole.project.name", read_only=True)
    drill_hole_code = serializers.CharField(source="drill_hole.hole_code", read_only=True)
    equipment_code = serializers.CharField(source="equipment.code", read_only=True)
    equipment_name = serializers.CharField(source="equipment.name", read_only=True)
    contractor_name = serializers.CharField(source="contractor.name", read_only=True, default="")
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    date_jalali = serializers.SerializerMethodField()
    submitted_by_name = serializers.SerializerMethodField()
    approved_by_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    updated_by_name = serializers.SerializerMethodField()
    downtime_items = DrillingDowntimeRecordSerializer(many=True, read_only=True)
    downtime_entries = DrillingDowntimeItemInputSerializer(many=True, write_only=True, required=False)

    # تفکیک شفاف مقادیر محاسبه‌شده خودکار از ورودی‌های دستی
    computed = serializers.SerializerMethodField()

    class Meta:
        model = DailyDrillingReport
        fields = [
            "id",
            "tab",
            "date",
            "date_jalali",
            "shift_name",
            "shift",
            "project_id",
            "project_code",
            "project_name",
            "equipment",
            "equipment_code",
            "equipment_name",
            "drill_hole",
            "drill_hole_code",
            "contractor",
            "contractor_name",
            "operator_name",
            # ورودی‌های دستی
            "start_depth",
            "end_depth",
            "scheduled_hours",
            "actual_operating_hours",
            "effective_drilling_hours",
            "setup_hours",
            "downtime_hours",
            "downtime_reasons_summary",
            "recovered_core_length",
            "operational_notes",
            # خروجی‌های محاسبه‌شده (فقط خواندنی)
            "drilled_meters",
            "drilling_rate",
            "time_utilization_pct",
            "core_recovery_pct",
            "computed",
            # توقف‌های ساختاریافته
            "downtime_items",
            "downtime_entries",
            # تأیید و ممیزی
            "status",
            "status_display",
            "submitted_by",
            "submitted_by_name",
            "approved_by",
            "approved_by_name",
            "approved_at",
            "rejection_reason",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_by",
            "updated_by_name",
            "updated_at",
        ]
        read_only_fields = [
            "drilled_meters",
            "drilling_rate",
            "time_utilization_pct",
            "core_recovery_pct",
            "status",
            "submitted_by",
            "approved_by",
            "approved_at",
            "rejection_reason",
            "created_by",
            "created_at",
            "updated_by",
            "updated_at",
        ]

    def get_date_jalali(self, obj):
        return _jalali_str(obj.date)

    def get_submitted_by_name(self, obj):
        return _user_display(obj.submitted_by or obj.created_by)

    def get_approved_by_name(self, obj):
        return _user_display(obj.approved_by)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def get_updated_by_name(self, obj):
        return _user_display(obj.updated_by)

    def get_computed(self, obj):
        return {
            "drilled_meters": float(obj.drilled_meters) if obj.drilled_meters is not None else 0.0,
            "drilling_rate": float(obj.drilling_rate) if obj.drilling_rate is not None else None,
            "time_utilization_pct": float(obj.time_utilization_pct) if obj.time_utilization_pct is not None else None,
            "core_recovery_pct": float(obj.core_recovery_pct) if obj.core_recovery_pct is not None else None,
        }

    def validate(self, attrs):
        if self.instance and self.instance.status == "approved":
            raise serializers.ValidationError(
                "گزارش روزانه تأییدشده قابل ویرایش مستقیم نیست. در صورت نیاز ابتدا باید توسط سرپرست/مدیر بازگشایی شود."
            )

        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        equipment = attrs.get("equipment") or getattr(self.instance, "equipment", None)
        drill_hole = attrs.get("drill_hole") or getattr(self.instance, "drill_hole", None)
        date_val = attrs.get("date") or getattr(self.instance, "date", None)
        shift_name = (attrs.get("shift_name") if "shift_name" in attrs else getattr(self.instance, "shift_name", "")).strip()
        if not shift_name:
            raise serializers.ValidationError({"shift_name": "نام شیفت کاری الزامی است."})
        attrs["shift_name"] = shift_name

        if tab:
            if equipment and equipment.tab_id != tab.id:
                raise serializers.ValidationError({"equipment": "دستگاه حفاری متعلق به این تب نیست."})
            if drill_hole and drill_hole.tab_id != tab.id:
                raise serializers.ValidationError({"drill_hole": "گمانه متعلق به این تب نیست."})

        start_depth = Decimal(attrs.get("start_depth", getattr(self.instance, "start_depth", ZERO)))
        end_depth = Decimal(attrs.get("end_depth", getattr(self.instance, "end_depth", ZERO)))
        scheduled_hours = Decimal(attrs.get("scheduled_hours", getattr(self.instance, "scheduled_hours", ZERO)))
        actual_operating_hours = Decimal(attrs.get("actual_operating_hours", getattr(self.instance, "actual_operating_hours", ZERO)))
        effective_drilling_hours = Decimal(attrs.get("effective_drilling_hours", getattr(self.instance, "effective_drilling_hours", ZERO)))
        setup_hours = Decimal(attrs.get("setup_hours", getattr(self.instance, "setup_hours", ZERO)))
        downtime_hours = Decimal(attrs.get("downtime_hours", getattr(self.instance, "downtime_hours", ZERO)))
        recovered_core_length = Decimal(attrs.get("recovered_core_length", getattr(self.instance, "recovered_core_length", ZERO)))

        # بررسی مقادیر منفی
        for fname, val in [
            ("start_depth", start_depth),
            ("end_depth", end_depth),
            ("scheduled_hours", scheduled_hours),
            ("actual_operating_hours", actual_operating_hours),
            ("effective_drilling_hours", effective_drilling_hours),
            ("setup_hours", setup_hours),
            ("downtime_hours", downtime_hours),
            ("recovered_core_length", recovered_core_length),
        ]:
            if val < ZERO:
                raise serializers.ValidationError({fname: "مقدار منفی مجاز نیست."})

        if end_depth < start_depth:
            raise serializers.ValidationError({"end_depth": "عمق پایان نمی‌تواند کمتر از عمق شروع باشد."})
        if scheduled_hours <= ZERO or scheduled_hours > Decimal("24"):
            raise serializers.ValidationError({"scheduled_hours": "ساعات برنامه‌ای باید بین ۰.۰۱ تا ۲۴ ساعت باشد."})
        if effective_drilling_hours > actual_operating_hours:
            raise serializers.ValidationError({"effective_drilling_hours": "ساعات حفاری مفید نمی‌تواند بیشتر از ساعات کارکرد واقعی باشد."})
        if effective_drilling_hours + setup_hours > actual_operating_hours + Decimal("0.01"):
            raise serializers.ValidationError({"setup_hours": "مجموع ساعات حفاری مفید و آماده‌سازی از ساعات کارکرد واقعی بیشتر است."})

        # بررسی آیتم‌های توقف تفکیک‌شده
        downtime_entries = attrs.get("downtime_entries")
        if downtime_entries is not None:
            dt_sum = ZERO
            for item in downtime_entries:
                cat = item["category"]
                if tab and cat.tab_id != tab.id:
                    raise serializers.ValidationError({"downtime_entries": "یکی از دسته‌های توقف متعلق به این تب نیست."})
                dt_sum += Decimal(item["duration_hours"])
            if downtime_hours == ZERO and dt_sum > ZERO:
                attrs["downtime_hours"] = dt_sum
                downtime_hours = dt_sum
            elif dt_sum > downtime_hours + Decimal("0.01"):
                raise serializers.ValidationError(
                    {"downtime_entries": f"مجموع ردیف‌های توقف ({dt_sum} ساعت) از کل ساعات توقف گزارش ({downtime_hours} ساعت) بیشتر است."}
                )

        if actual_operating_hours + downtime_hours > scheduled_hours + Decimal("0.01"):
            raise serializers.ValidationError(
                {"downtime_hours": "مجموع ساعات کارکرد واقعی و ساعات توقف نمی‌تواند از ساعات کاری برنامه‌ای بیشتر باشد."}
            )

        drilled_meters = end_depth - start_depth
        if drilled_meters == ZERO and recovered_core_length > ZERO:
            raise serializers.ValidationError({"recovered_core_length": "هنگامی که متراژ حفاری صفر است، طول مغزه بازیابی‌شده نمی‌تواند مثبت باشد."})
        if drilled_meters > ZERO and recovered_core_length > drilled_meters * Decimal("1.20"):
            raise serializers.ValidationError({"recovered_core_length": "طول مغزه بازیابی‌شده بیش از ۱۲۰٪ متراژ حفاری است."})

        # جلوگیری از گزارش تکراری (تاریخ + شیفت + دستگاه + گمانه)
        if tab and date_val and equipment and drill_hole:
            dup_qs = DailyDrillingReport.objects.filter(
                tab=tab,
                date=date_val,
                shift_name__iexact=shift_name,
                equipment=equipment,
                drill_hole=drill_hole,
            ).exclude(status="rejected")
            if self.instance:
                dup_qs = dup_qs.exclude(pk=self.instance.pk)
            if dup_qs.exists():
                raise serializers.ValidationError(
                    "گزارش روزانه تکراری: برای این تاریخ، شیفت، دستگاه و گمانه قبلاً گزارش ثبت شده است."
                )

            # جلوگیری از هم‌پوشانی بازه عمقی در یک گمانه
            if drilled_meters > ZERO:
                overlap_qs = (
                    DailyDrillingReport.objects.filter(
                        tab=tab,
                        drill_hole=drill_hole,
                        start_depth__lt=end_depth,
                        end_depth__gt=start_depth,
                    )
                    .exclude(status="rejected")
                )
                if self.instance:
                    overlap_qs = overlap_qs.exclude(pk=self.instance.pk)
                conflict = overlap_qs.first()
                if conflict:
                    raise serializers.ValidationError(
                        {
                            "start_depth": (
                                f"بازه عمقی [{start_depth} تا {end_depth} متر] با گزارش تاریخ "
                                f"{_jalali_str(conflict.date)} ({conflict.start_depth} تا {conflict.end_depth} متر) هم‌پوشانی دارد."
                            )
                        }
                    )

        return attrs

    def _sync_downtime_items(self, report: DailyDrillingReport, entries, user):
        if entries is None:
            return
        report.downtime_items.all().delete()
        summary_parts = []
        for item in entries:
            rec = DrillingDowntimeRecord.objects.create(
                tab=report.tab,
                daily_report=report,
                category=item["category"],
                equipment=report.equipment,
                drill_hole=report.drill_hole,
                contractor=report.contractor,
                date=report.date,
                shift_name=report.shift_name,
                duration_hours=item["duration_hours"],
                description=item.get("description", ""),
                corrective_action=item.get("corrective_action", ""),
                created_by=user,
                updated_by=user,
            )
            summary_parts.append(f"{rec.category.name} ({rec.duration_hours}h)")
        if summary_parts and not report.downtime_reasons_summary:
            report.downtime_reasons_summary = "، ".join(summary_parts)
            report.save(update_fields=["downtime_reasons_summary"])

    def create(self, validated_data):
        entries = validated_data.pop("downtime_entries", None)
        user = self.context["request"].user
        validated_data["submitted_by"] = user
        validated_data["created_by"] = user
        validated_data["updated_by"] = user
        report = super().create(validated_data)
        self._sync_downtime_items(report, entries, user)
        report.drill_hole.sync_actual_depth_from_reports()
        return report

    def update(self, instance, validated_data):
        entries = validated_data.pop("downtime_entries", None)
        user = self.context["request"].user
        validated_data["updated_by"] = user
        report = super().update(instance, validated_data)
        self._sync_downtime_items(report, entries, user)
        report.drill_hole.sync_actual_depth_from_reports()
        return report


# ── ۶. مغزه‌گیری، تصاویر مغزه و RQD ───────────────────────────────────────


class CoreImageSerializer(serializers.ModelSerializer):
    drill_hole_code = serializers.CharField(source="drill_hole.hole_code", read_only=True)
    project_id = serializers.IntegerField(source="drill_hole.project_id", read_only=True)
    project_name = serializers.CharField(source="drill_hole.project.name", read_only=True)
    image_url = serializers.SerializerMethodField()
    captured_at_jalali = serializers.SerializerMethodField()
    core_arrangement_display = serializers.CharField(source="get_core_arrangement_display", read_only=True)
    image_quality_display = serializers.CharField(source="get_image_quality_display", read_only=True)
    cv_analysis_status_display = serializers.CharField(source="get_cv_analysis_status_display", read_only=True)
    rqd_readiness_warnings = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = CoreImage
        fields = [
            "id",
            "tab",
            "drill_hole",
            "drill_hole_code",
            "project_id",
            "project_name",
            "core_record",
            "image",
            "image_url",
            "box_number",
            "depth_from",
            "depth_to",
            "captured_at",
            "captured_at_jalali",
            "image_width_px",
            "image_height_px",
            "scale_reference_present",
            "scale_mm_per_pixel",
            "core_arrangement",
            "core_arrangement_display",
            "image_quality",
            "image_quality_display",
            "fracture_distinction_verified",
            "cv_analysis_status",
            "cv_analysis_status_display",
            "rqd_readiness_warnings",
            "notes",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["image_width_px", "image_height_px", "created_by", "created_at", "updated_at"]

    def get_image_url(self, obj):
        if not obj.image:
            return None
        req = self.context.get("request")
        try:
            url = obj.image.url
            return req.build_absolute_uri(url) if req else url
        except Exception:
            return None

    def get_captured_at_jalali(self, obj):
        return _jalali_str(obj.captured_at)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def get_rqd_readiness_warnings(self, obj):
        warnings = []
        if not obj.scale_reference_present or not obj.scale_mm_per_pixel:
            warnings.append("مقیاس کالیبره‌شده (خط‌کش / mm-per-pixel) ثبت نشده است؛ اندازه‌گیری خودکار ۱۰ سانتی‌متر بدون مقیاس معتبر نیست.")
        if obj.core_arrangement in ("disordered", "unknown"):
            warnings.append("آرایش مغزه در تصویر نامنظم یا نامشخص است.")
        if obj.image_quality in ("poor_lighting", "blurry", "obstructed"):
            warnings.append(f"کیفیت تصویر ({obj.get_image_quality_display()}) برای تحلیل دقیق کافی نیست.")
        if not obj.fracture_distinction_verified:
            warnings.append("تفکیک شکستگی‌های طبیعی از شکستگی‌های ناشی از حفاری توسط زمین‌شناس تأیید نشده است.")
        return warnings

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        hole = attrs.get("drill_hole") or getattr(self.instance, "drill_hole", None)
        depth_from = attrs.get("depth_from", getattr(self.instance, "depth_from", ZERO))
        depth_to = attrs.get("depth_to", getattr(self.instance, "depth_to", ZERO))
        if depth_to <= depth_from:
            raise serializers.ValidationError({"depth_to": "عمق پایان تصویر باید بزرگ‌تر از عمق شروع باشد."})
        if tab and hole and hole.tab_id != tab.id:
            raise serializers.ValidationError({"drill_hole": "گمانه انتخاب‌شده متعلق به این تب نیست."})
        return attrs

    def _populate_dimensions(self, instance: CoreImage):
        if instance.image:
            try:
                instance.image.seek(0)
                with Image.open(instance.image) as im:
                    w, h = im.size
                if w != instance.image_width_px or h != instance.image_height_px:
                    instance.image_width_px = w
                    instance.image_height_px = h
                    instance.save(update_fields=["image_width_px", "image_height_px"])
            except Exception:
                pass

    def create(self, validated_data):
        user = self.context["request"].user
        validated_data["created_by"] = user
        validated_data["updated_by"] = user
        inst = super().create(validated_data)
        self._populate_dimensions(inst)
        return inst

    def update(self, instance, validated_data):
        validated_data["updated_by"] = self.context["request"].user
        inst = super().update(instance, validated_data)
        self._populate_dimensions(inst)
        return inst


class CoreRecoveryRecordSerializer(serializers.ModelSerializer):
    drill_hole_code = serializers.CharField(source="drill_hole.hole_code", read_only=True)
    project_id = serializers.IntegerField(source="drill_hole.project_id", read_only=True)
    project_name = serializers.CharField(source="drill_hole.project.name", read_only=True)
    effective_cr_pct = serializers.SerializerMethodField()
    review_status_display = serializers.CharField(source="get_review_status_display", read_only=True)
    reviewed_by_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    images_count = serializers.SerializerMethodField()

    class Meta:
        model = CoreRecoveryRecord
        fields = [
            "id",
            "tab",
            "drill_hole",
            "drill_hole_code",
            "project_id",
            "project_name",
            "daily_report",
            "run_number",
            "box_number",
            "depth_from",
            "depth_to",
            "drilled_interval_length",
            "recovered_core_length",
            "core_recovery_pct",
            "effective_cr_pct",
            "lithology",
            "alteration_notes",
            "review_status",
            "review_status_display",
            "override_cr_pct",
            "review_notes",
            "reviewed_by",
            "reviewed_by_name",
            "reviewed_at",
            "images_count",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "drilled_interval_length",
            "core_recovery_pct",
            "reviewed_by",
            "reviewed_at",
            "created_by",
            "created_at",
            "updated_at",
        ]

    def get_effective_cr_pct(self, obj):
        return float(obj.effective_cr_pct)

    def get_reviewed_by_name(self, obj):
        return _user_display(obj.reviewed_by)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def get_images_count(self, obj):
        return obj.images.count()

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        hole = attrs.get("drill_hole") or getattr(self.instance, "drill_hole", None)
        d_from = Decimal(attrs.get("depth_from", getattr(self.instance, "depth_from", ZERO)))
        d_to = Decimal(attrs.get("depth_to", getattr(self.instance, "depth_to", ZERO)))
        rec = Decimal(attrs.get("recovered_core_length", getattr(self.instance, "recovered_core_length", ZERO)))
        if d_to <= d_from:
            raise serializers.ValidationError({"depth_to": "عمق پایان باید بزرگ‌تر از عمق شروع باشد."})
        interval = d_to - d_from
        if rec > interval * Decimal("1.20"):
            raise serializers.ValidationError({"recovered_core_length": "طول مغزه بازیابی‌شده بیش از ۱۲۰٪ طول بازه است."})
        if tab and hole and hole.tab_id != tab.id:
            raise serializers.ValidationError({"drill_hole": "گمانه انتخاب‌شده متعلق به این تب نیست."})
        return attrs


class RQDMeasurementSerializer(serializers.ModelSerializer):
    drill_hole_code = serializers.CharField(source="drill_hole.hole_code", read_only=True)
    project_id = serializers.IntegerField(source="drill_hole.project_id", read_only=True)
    project_name = serializers.CharField(source="drill_hole.project.name", read_only=True)
    effective_rqd_pct = serializers.SerializerMethodField()
    quality_class = serializers.CharField(read_only=True)
    measurement_method_display = serializers.CharField(source="get_measurement_method_display", read_only=True)
    review_status_display = serializers.CharField(source="get_review_status_display", read_only=True)
    reviewed_by_name = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()
    qualifying_pieces_count = serializers.SerializerMethodField()

    class Meta:
        model = RQDMeasurement
        fields = [
            "id",
            "tab",
            "drill_hole",
            "drill_hole_code",
            "project_id",
            "project_name",
            "core_record",
            "depth_from",
            "depth_to",
            "total_run_length",
            "intact_pieces_cm",
            "qualifying_pieces_count",
            "qualifying_pieces_sum_m",
            "rqd_pct",
            "effective_rqd_pct",
            "quality_class",
            "natural_fracture_count",
            "drilling_induced_fracture_count",
            "measurement_method",
            "measurement_method_display",
            "review_status",
            "review_status_display",
            "override_rqd_pct",
            "review_notes",
            "reviewed_by",
            "reviewed_by_name",
            "reviewed_at",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "rqd_pct",
            "reviewed_by",
            "reviewed_at",
            "created_by",
            "created_at",
            "updated_at",
        ]

    def get_effective_rqd_pct(self, obj):
        return float(obj.effective_rqd_pct)

    def get_reviewed_by_name(self, obj):
        return _user_display(obj.reviewed_by)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def get_qualifying_pieces_count(self, obj):
        pieces = obj.intact_pieces_cm or []
        return sum(1 for x in pieces if Decimal(str(x)) >= Decimal("10"))

    def validate_intact_pieces_cm(self, value):
        if value is None:
            return []
        if not isinstance(value, list):
            raise serializers.ValidationError("فیلد طول قطعات باید آرایه‌ای از اعداد (به سانتی‌متر) باشد.")
        cleaned = []
        for idx, item in enumerate(value):
            try:
                num = float(item)
            except (TypeError, ValueError):
                raise serializers.ValidationError(f"قطعه شماره {idx + 1} عدد معتبر نیست.")
            if num <= 0:
                raise serializers.ValidationError(f"طول قطعه شماره {idx + 1} باید مثبت باشد.")
            cleaned.append(round(num, 2))
        return cleaned

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        hole = attrs.get("drill_hole") or getattr(self.instance, "drill_hole", None)
        d_from = Decimal(attrs.get("depth_from", getattr(self.instance, "depth_from", ZERO)))
        d_to = Decimal(attrs.get("depth_to", getattr(self.instance, "depth_to", ZERO)))
        run_len = Decimal(attrs.get("total_run_length", getattr(self.instance, "total_run_length", ZERO)))
        if d_to <= d_from:
            raise serializers.ValidationError({"depth_to": "عمق پایان باید بزرگ‌تر از عمق شروع باشد."})
        if run_len <= ZERO:
            raise serializers.ValidationError({"total_run_length": "طول کل ران باید بزرگ‌تر از صفر باشد."})
        pieces = attrs.get("intact_pieces_cm", getattr(self.instance, "intact_pieces_cm", []))
        if pieces:
            q_sum = sum((Decimal(str(x)) for x in pieces if Decimal(str(x)) >= Decimal("10")), ZERO) / Decimal("100")
        else:
            q_sum = Decimal(attrs.get("qualifying_pieces_sum_m", getattr(self.instance, "qualifying_pieces_sum_m", ZERO)))
        if q_sum > run_len * Decimal("1.05"):
            raise serializers.ValidationError(
                {"qualifying_pieces_sum_m": "مجموع طول قطعات سالم نمی‌تواند از طول کل ران بیشتر باشد."}
            )
        if tab and hole and hole.tab_id != tab.id:
            raise serializers.ValidationError({"drill_hole": "گمانه متعلق به این تب نیست."})
        return attrs


# ── ۷. هزینه‌ها و بودجه حفاری ─────────────────────────────────────────────


class DrillingPlannedBudgetSerializer(serializers.ModelSerializer):
    project_code = serializers.CharField(source="project.code", read_only=True)
    project_name = serializers.CharField(source="project.name", read_only=True)
    drill_hole_code = serializers.CharField(source="drill_hole.hole_code", read_only=True, default="")
    equipment_code = serializers.CharField(source="equipment.code", read_only=True, default="")
    contractor_name = serializers.CharField(source="contractor.name", read_only=True, default="")
    category_display = serializers.CharField(source="get_category_display", read_only=True)
    period_from_jalali = serializers.SerializerMethodField()
    period_to_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DrillingPlannedBudget
        fields = [
            "id",
            "tab",
            "project",
            "project_code",
            "project_name",
            "drill_hole",
            "drill_hole_code",
            "equipment",
            "equipment_code",
            "contractor",
            "contractor_name",
            "category",
            "category_display",
            "planned_amount",
            "planned_cost_per_meter",
            "period_from",
            "period_from_jalali",
            "period_to",
            "period_to_jalali",
            "notes",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_by", "created_at", "updated_at"]

    def get_period_from_jalali(self, obj):
        return _jalali_str(obj.period_from)

    def get_period_to_jalali(self, obj):
        return _jalali_str(obj.period_to)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        project = attrs.get("project") or getattr(self.instance, "project", None)
        if tab and project and project.tab_id != tab.id:
            raise serializers.ValidationError({"project": "پروژه انتخاب‌شده متعلق به این تب نیست."})
        return attrs


class DrillingExpenseSerializer(serializers.ModelSerializer):
    project_code = serializers.CharField(source="project.code", read_only=True)
    project_name = serializers.CharField(source="project.name", read_only=True)
    drill_hole_code = serializers.CharField(source="drill_hole.hole_code", read_only=True, default="")
    equipment_code = serializers.CharField(source="equipment.code", read_only=True, default="")
    equipment_name = serializers.CharField(source="equipment.name", read_only=True, default="")
    contractor_name = serializers.CharField(source="contractor.name", read_only=True, default="")
    category_display = serializers.CharField(source="get_category_display", read_only=True)
    approval_status_display = serializers.CharField(source="get_approval_status_display", read_only=True)
    date_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = DrillingExpense
        fields = [
            "id",
            "tab",
            "project",
            "project_code",
            "project_name",
            "drill_hole",
            "drill_hole_code",
            "equipment",
            "equipment_code",
            "equipment_name",
            "contractor",
            "contractor_name",
            "date",
            "date_jalali",
            "category",
            "category_display",
            "amount",
            "quantity",
            "unit",
            "unit_cost",
            "invoice_number",
            "description",
            "approval_status",
            "approval_status_display",
            "approved_by",
            "approved_at",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["approved_by", "approved_at", "created_by", "created_at", "updated_at"]

    def get_date_jalali(self, obj):
        return _jalali_str(obj.date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        project = attrs.get("project") or getattr(self.instance, "project", None)
        hole = attrs.get("drill_hole") or getattr(self.instance, "drill_hole", None)
        eq = attrs.get("equipment") or getattr(self.instance, "equipment", None)
        if tab:
            if project and project.tab_id != tab.id:
                raise serializers.ValidationError({"project": "پروژه متعلق به این تب نیست."})
            if hole and hole.tab_id != tab.id:
                raise serializers.ValidationError({"drill_hole": "گمانه متعلق به این تب نیست."})
            if hole and project and hole.project_id != project.id:
                raise serializers.ValidationError({"drill_hole": "گمانه انتخاب‌شده متعلق به این پروژه نیست."})
            if eq and eq.tab_id != tab.id:
                raise serializers.ValidationError({"equipment": "دستگاه متعلق به این تب نیست."})
        # محاسبه خودکار مبلغ در صورت ورود مقدار و نرخ واحد و صفر بودن مبلغ
        qty = attrs.get("quantity")
        unit_cost = attrs.get("unit_cost")
        amount = attrs.get("amount")
        if (amount is None or amount == ZERO) and qty and unit_cost:
            attrs["amount"] = (Decimal(qty) * Decimal(unit_cost)).quantize(Decimal("0.01"))
        return attrs
