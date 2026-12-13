"""سریالایزرهای DRF ماژول مدیریت ناوگان معدنی و تحلیل چرخه بارگیری و حمل."""

from __future__ import annotations

import re
import uuid
from decimal import Decimal
from rest_framework import serializers

from machines.jalali import to_jalali
from .models import (
    DailyEquipmentReport,
    FleetDowntimeCategory,
    FleetDowntimeRecord,
    FleetEquipmentGroup,
    FleetOperationalExpense,
    HaulageCycleRecord,
    LOADER_CATEGORIES,
    MaterialCategory,
    MaterialMovementRecord,
    MiningEquipment,
    MiningProductionTarget,
    OperationalLocation,
    ZERO,
)


def _user_display(user) -> str:
    if not user:
        return ""
    full = f"{user.first_name} {user.last_name}".strip()
    return full or user.username


def _jdate(d) -> str:
    if not d:
        return ""
    try:
        return to_jalali(d)
    except Exception:
        return str(d)


class OperationalLocationSerializer(serializers.ModelSerializer):
    location_type_display = serializers.CharField(source="get_location_type_display", read_only=True)
    parent_area_name = serializers.CharField(source="parent_area.name", read_only=True, default="")

    class Meta:
        model = OperationalLocation
        fields = [
            "id",
            "tab",
            "code",
            "name",
            "location_type",
            "location_type_display",
            "parent_area",
            "parent_area_name",
            "nominal_distance_km",
            "elevation_m",
            "is_active",
            "notes",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        code = (attrs.get("code") or getattr(self.instance, "code", "")).strip()
        if not code:
            raise serializers.ValidationError({"code": "کد موقعیت الزامی است."})
        attrs["code"] = code
        if tab:
            qs = OperationalLocation.objects.filter(tab=tab, code__iexact=code)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"code": f"موقعیتی با کد «{code}» قبلاً ثبت شده است."})
        return attrs


class MaterialCategorySerializer(serializers.ModelSerializer):
    classification_display = serializers.CharField(source="get_classification_display", read_only=True)

    class Meta:
        model = MaterialCategory
        fields = [
            "id",
            "tab",
            "code",
            "name",
            "classification",
            "classification_display",
            "color",
            "is_active",
            "is_system",
            "order",
        ]
        read_only_fields = ["is_system"]

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        name = (attrs.get("name") or getattr(self.instance, "name", "")).strip()
        code = (attrs.get("code") or getattr(self.instance, "code", "")).strip()
        if not name:
            raise serializers.ValidationError({"name": "نام دسته ماده الزامی است."})
        if not code:
            slug = re.sub(r"[^a-z0-9_]+", "_", name.lower()).strip("_")
            code = slug or f"mat_{uuid.uuid4().hex[:6]}"
        attrs["name"] = name
        attrs["code"] = code
        if tab:
            qs = MaterialCategory.objects.filter(tab=tab, name=name)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"name": "این دسته ماده قبلاً تعریف شده است."})
        return attrs


class FleetEquipmentGroupSerializer(serializers.ModelSerializer):
    operating_location_name = serializers.CharField(source="operating_location.name", read_only=True, default="")
    equipment_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = FleetEquipmentGroup
        fields = [
            "id",
            "tab",
            "name",
            "operating_location",
            "operating_location_name",
            "description",
            "is_active",
            "equipment_count",
        ]


class MiningEquipmentSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source="get_category_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    operating_location_name = serializers.CharField(source="operating_location.name", read_only=True, default="")
    equipment_group_name = serializers.CharField(source="equipment_group.name", read_only=True, default="")
    assigned_loader_code = serializers.CharField(source="assigned_loader.equipment_code", read_only=True, default="")
    assigned_loader_name = serializers.CharField(source="assigned_loader.name", read_only=True, default="")
    linked_device_name = serializers.CharField(source="linked_device.name", read_only=True, default="")
    acquisition_date_jalali = serializers.SerializerMethodField()
    is_loader = serializers.BooleanField(read_only=True)
    is_hauler = serializers.BooleanField(read_only=True)
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = MiningEquipment
        fields = [
            "id",
            "tab",
            "equipment_code",
            "name",
            "category",
            "category_display",
            "is_loader",
            "is_hauler",
            "manufacturer",
            "model_name",
            "serial_number",
            "rated_capacity",
            "capacity_unit",
            "max_payload_limit_ton",
            "nominal_hourly_capacity_tph",
            "operating_location",
            "operating_location_name",
            "equipment_group",
            "equipment_group_name",
            "assigned_loader",
            "assigned_loader_code",
            "assigned_loader_name",
            "assigned_shift",
            "assigned_operator",
            "acquisition_date",
            "acquisition_date_jalali",
            "status",
            "status_display",
            "is_archived",
            "technical_specs",
            "maintenance_notes",
            "asset_cost_center_code",
            "linked_device",
            "linked_device_name",
            "external_telemetry_id",
            "created_by",
            "created_by_name",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_by", "created_at", "updated_at"]

    def get_acquisition_date_jalali(self, obj):
        return _jdate(obj.acquisition_date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        code = (attrs.get("equipment_code") or getattr(self.instance, "equipment_code", "")).strip()
        if not code:
            raise serializers.ValidationError({"equipment_code": "شناسه / کد تجهیز الزامی است."})
        attrs["equipment_code"] = code
        if tab:
            qs = MiningEquipment.objects.filter(tab=tab, equipment_code__iexact=code)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"equipment_code": f"تجهیزی با کد «{code}» قبلاً ثبت شده است."})
            loader = attrs.get("assigned_loader")
            if loader:
                if loader.tab_id != tab.id:
                    raise serializers.ValidationError({"assigned_loader": "تجهیز بارگیری متعلق به این تب نیست."})
                if self.instance and loader.id == self.instance.id:
                    raise serializers.ValidationError({"assigned_loader": "تجهیز نمی‌تواند به خودش متصل شود."})
                if loader.category not in LOADER_CATEGORIES:
                    raise serializers.ValidationError({"assigned_loader": "تجهیز انتخاب‌شده از نوع بارگیری (بیل/شاوله/لودر) نیست."})
            linked_dev = attrs.get("linked_device")
            if linked_dev and linked_dev.line.factory_id != tab.factory_id:
                raise serializers.ValidationError({"linked_device": "تجهیز مرتبط متعلق به این کارخانه نیست."})
        return attrs


class FleetDowntimeCategorySerializer(serializers.ModelSerializer):
    records_count = serializers.IntegerField(read_only=True, default=0)

    class Meta:
        model = FleetDowntimeCategory
        fields = [
            "id",
            "tab",
            "code",
            "name",
            "is_planned",
            "color",
            "description",
            "is_active",
            "is_system",
            "order",
            "records_count",
        ]
        read_only_fields = ["is_system"]

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        name = (attrs.get("name") or getattr(self.instance, "name", "")).strip()
        code = (attrs.get("code") or getattr(self.instance, "code", "")).strip()
        if not name:
            raise serializers.ValidationError({"name": "عنوان دسته توقف الزامی است."})
        if not code:
            slug = re.sub(r"[^a-z0-9_]+", "_", name.lower()).strip("_")
            code = slug or f"fdt_{uuid.uuid4().hex[:6]}"
        attrs["name"] = name
        attrs["code"] = code
        if tab:
            qs = FleetDowntimeCategory.objects.filter(tab=tab, name=name)
            if self.instance:
                qs = qs.exclude(pk=self.instance.pk)
            if qs.exists():
                raise serializers.ValidationError({"name": "دسته توقفی با این عنوان قبلاً ثبت شده است."})
        return attrs


class FleetDowntimeItemInputSerializer(serializers.Serializer):
    category = serializers.PrimaryKeyRelatedField(queryset=FleetDowntimeCategory.objects.all())
    duration_hours = serializers.DecimalField(max_digits=5, decimal_places=2, min_value=Decimal("0.01"), max_value=Decimal("24.00"))
    description = serializers.CharField(required=False, allow_blank=True, default="")
    corrective_action = serializers.CharField(required=False, allow_blank=True, default="")


class FleetDowntimeRecordSerializer(serializers.ModelSerializer):
    equipment_code = serializers.CharField(source="equipment.equipment_code", read_only=True)
    equipment_name = serializers.CharField(source="equipment.name", read_only=True)
    equipment_category = serializers.CharField(source="equipment.category", read_only=True)
    category_name = serializers.CharField(source="category.name", read_only=True)
    category_color = serializers.CharField(source="category.color", read_only=True)
    category_is_planned = serializers.BooleanField(source="category.is_planned", read_only=True)
    operating_location_name = serializers.CharField(source="operating_location.name", read_only=True, default="")
    date_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = FleetDowntimeRecord
        fields = [
            "id",
            "tab",
            "daily_report",
            "equipment",
            "equipment_code",
            "equipment_name",
            "equipment_category",
            "category",
            "category_name",
            "category_color",
            "category_is_planned",
            "operating_location",
            "operating_location_name",
            "date",
            "date_jalali",
            "shift_name",
            "operator_name",
            "duration_hours",
            "description",
            "corrective_action",
            "data_source",
            "created_by",
            "created_by_name",
            "created_at",
        ]
        read_only_fields = ["created_by", "created_at"]

    def get_date_jalali(self, obj):
        return _jdate(obj.date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        eq = attrs.get("equipment") or getattr(self.instance, "equipment", None)
        cat = attrs.get("category") or getattr(self.instance, "category", None)
        if tab:
            if eq and eq.tab_id != tab.id:
                raise serializers.ValidationError({"equipment": "تجهیز متعلق به این تب نیست."})
            if cat and cat.tab_id != tab.id:
                raise serializers.ValidationError({"category": "دسته توقف متعلق به این تب نیست."})
        return attrs


class DailyEquipmentReportSerializer(serializers.ModelSerializer):
    equipment_code = serializers.CharField(source="equipment.equipment_code", read_only=True)
    equipment_name = serializers.CharField(source="equipment.name", read_only=True)
    equipment_category = serializers.CharField(source="equipment.category", read_only=True)
    equipment_category_display = serializers.CharField(source="equipment.get_category_display", read_only=True)
    assigned_loader_code = serializers.CharField(source="assigned_loader.equipment_code", read_only=True, default="")
    operating_location_name = serializers.CharField(source="operating_location.name", read_only=True, default="")
    loading_location_name = serializers.CharField(source="loading_location.name", read_only=True, default="")
    dumping_location_name = serializers.CharField(source="dumping_location.name", read_only=True, default="")
    material_name = serializers.CharField(source="material_category.name", read_only=True, default="")
    status_display = serializers.CharField(source="get_status_display", read_only=True)
    data_source_display = serializers.CharField(source="get_data_source_display", read_only=True)
    date_jalali = serializers.SerializerMethodField()
    submitted_by_name = serializers.SerializerMethodField()
    approved_by_name = serializers.SerializerMethodField()
    downtime_items = FleetDowntimeRecordSerializer(many=True, read_only=True)
    downtime_entries = FleetDowntimeItemInputSerializer(many=True, write_only=True, required=False)
    computed = serializers.SerializerMethodField()

    class Meta:
        model = DailyEquipmentReport
        fields = [
            "id",
            "tab",
            "date",
            "date_jalali",
            "shift_name",
            "equipment",
            "equipment_code",
            "equipment_name",
            "equipment_category",
            "equipment_category_display",
            "assigned_loader",
            "assigned_loader_code",
            "operator_name",
            "operating_location",
            "operating_location_name",
            "loading_location",
            "loading_location_name",
            "dumping_location",
            "dumping_location_name",
            "material_category",
            "material_name",
            "scheduled_hours",
            "actual_working_hours",
            "effective_operating_hours",
            "planned_maintenance_hours",
            "unplanned_downtime_hours",
            "downtime_reasons_summary",
            "transported_tonnage",
            "cycles_count",
            "fuel_consumption_liters",
            "avg_loading_time_min",
            "avg_truck_waiting_time_min",
            "avg_loaded_haul_min",
            "avg_empty_return_min",
            "avg_queueing_min",
            "avg_dumping_min",
            "operational_notes",
            "total_downtime_hours",
            "availability_pct",
            "utilization_pct",
            "avg_payload_ton",
            "productivity_tph",
            "fuel_per_ton",
            "computed",
            "data_source",
            "data_source_display",
            "external_source_id",
            "downtime_items",
            "downtime_entries",
            "status",
            "status_display",
            "submitted_by_name",
            "approved_by_name",
            "approved_at",
            "rejection_reason",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "total_downtime_hours",
            "availability_pct",
            "utilization_pct",
            "avg_payload_ton",
            "productivity_tph",
            "fuel_per_ton",
            "status",
            "approved_at",
            "rejection_reason",
            "created_at",
            "updated_at",
        ]

    def get_date_jalali(self, obj):
        return _jdate(obj.date)

    def get_submitted_by_name(self, obj):
        return _user_display(obj.submitted_by or obj.created_by)

    def get_approved_by_name(self, obj):
        return _user_display(obj.approved_by)

    def get_computed(self, obj):
        return {
            "total_downtime_hours": float(obj.total_downtime_hours or 0),
            "availability_pct": float(obj.availability_pct) if obj.availability_pct is not None else None,
            "utilization_pct": float(obj.utilization_pct) if obj.utilization_pct is not None else None,
            "avg_payload_ton": float(obj.avg_payload_ton) if obj.avg_payload_ton is not None else None,
            "productivity_tph": float(obj.productivity_tph) if obj.productivity_tph is not None else None,
            "fuel_per_ton": float(obj.fuel_per_ton) if obj.fuel_per_ton is not None else None,
        }

    def validate(self, attrs):
        if self.instance and self.instance.status == "approved":
            raise serializers.ValidationError(
                "گزارش عملکرد تأییدشده قابل ویرایش مستقیم نیست. ابتدا باید توسط سرپرست/مدیر بازگشایی شود."
            )

        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        eq = attrs.get("equipment") or getattr(self.instance, "equipment", None)
        date_val = attrs.get("date") or getattr(self.instance, "date", None)
        shift_name = (attrs.get("shift_name") if "shift_name" in attrs else getattr(self.instance, "shift_name", "")).strip()
        if not shift_name:
            raise serializers.ValidationError({"shift_name": "نام شیفت الزامی است."})
        attrs["shift_name"] = shift_name

        if tab and eq and eq.tab_id != tab.id:
            raise serializers.ValidationError({"equipment": "تجهیز انتخاب‌شده متعلق به این تب نیست."})

        sched = Decimal(attrs.get("scheduled_hours", getattr(self.instance, "scheduled_hours", ZERO)))
        actual = Decimal(attrs.get("actual_working_hours", getattr(self.instance, "actual_working_hours", ZERO)))
        eff = Decimal(attrs.get("effective_operating_hours", getattr(self.instance, "effective_operating_hours", ZERO)))
        pm = Decimal(attrs.get("planned_maintenance_hours", getattr(self.instance, "planned_maintenance_hours", ZERO)))
        udt = Decimal(attrs.get("unplanned_downtime_hours", getattr(self.instance, "unplanned_downtime_hours", ZERO)))
        tons = Decimal(attrs.get("transported_tonnage", getattr(self.instance, "transported_tonnage", ZERO)))
        cycles = int(attrs.get("cycles_count", getattr(self.instance, "cycles_count", 0)) or 0)
        fuel = Decimal(attrs.get("fuel_consumption_liters", getattr(self.instance, "fuel_consumption_liters", ZERO)))
        mat = attrs.get("material_category", getattr(self.instance, "material_category", None))

        for fname, val in [
            ("scheduled_hours", sched),
            ("actual_working_hours", actual),
            ("effective_operating_hours", eff),
            ("planned_maintenance_hours", pm),
            ("unplanned_downtime_hours", udt),
            ("transported_tonnage", tons),
            ("fuel_consumption_liters", fuel),
        ]:
            if val < ZERO:
                raise serializers.ValidationError({fname: "مقدار منفی مجاز نیست."})

        if sched <= ZERO or sched > Decimal("24"):
            raise serializers.ValidationError({"scheduled_hours": "ساعات برنامه‌ای شیفت باید بین ۰.۰۱ تا ۲۴ باشد."})
        if eff > actual:
            raise serializers.ValidationError({"effective_operating_hours": "ساعات بهره‌برداری مفید نمی‌تواند بیشتر از ساعات کارکرد واقعی باشد."})
        if actual + pm + udt > sched + Decimal("0.01"):
            raise serializers.ValidationError(
                {"unplanned_downtime_hours": "مجموع ساعات کارکرد واقعی و توقفات برنامه‌ای و غیربرنامه‌ای از ساعات برنامه‌ای بیشتر است."}
            )
        if tons > ZERO and mat is None:
            raise serializers.ValidationError({"material_category": "وقتی تناژ جابه‌جاشده مثبت است، تعیین نوع ماده معدنی الزامی است."})

        # اعتبارسنجی میانگین بار در برابر ظرفیت مجاز تجهیز
        if eq and eq.max_payload_limit_ton and cycles > 0 and tons > ZERO:
            avg_p = tons / Decimal(cycles)
            max_allowed = Decimal(eq.max_payload_limit_ton) * Decimal("1.25")
            if avg_p > max_allowed:
                raise serializers.ValidationError(
                    {
                        "transported_tonnage": (
                            f"میانگین بار هر سیکل ({avg_p:.1f} تن) بیش از ۱۲۵٪ حد مجاز تجهیز "
                            f"({eq.max_payload_limit_ton} تن) است."
                        )
                    }
                )

        # جلوگیری از ثبت گزارش تکراری (تاریخ + شیفت + تجهیز)
        if tab and date_val and eq:
            dup = DailyEquipmentReport.objects.filter(
                tab=tab, date=date_val, shift_name__iexact=shift_name, equipment=eq
            ).exclude(status="rejected")
            if self.instance:
                dup = dup.exclude(pk=self.instance.pk)
            if dup.exists():
                raise serializers.ValidationError(
                    "گزارش تکراری: برای این تجهیز در این تاریخ و شیفت قبلاً گزارش عملکرد ثبت شده است."
                )

        # بررسی مجموع ردیف‌های توقف تفکیکی
        dt_entries = attrs.get("downtime_entries")
        if dt_entries is not None:
            total_dt = pm + udt
            dt_sum = sum((Decimal(item["duration_hours"]) for item in dt_entries), ZERO)
            if dt_sum > total_dt + Decimal("0.01"):
                raise serializers.ValidationError(
                    {"downtime_entries": f"مجموع ردیف‌های توقف ({dt_sum} ساعت) از کل توقف گزارش ({total_dt} ساعت) بیشتر است."}
                )

        return attrs

    def _sync_dt_items(self, report: DailyEquipmentReport, entries, user):
        if entries is None:
            return
        report.downtime_items.all().delete()
        parts = []
        for item in entries:
            rec = FleetDowntimeRecord.objects.create(
                tab=report.tab,
                daily_report=report,
                equipment=report.equipment,
                category=item["category"],
                operating_location=report.operating_location,
                date=report.date,
                shift_name=report.shift_name,
                operator_name=report.operator_name,
                duration_hours=item["duration_hours"],
                description=item.get("description", ""),
                corrective_action=item.get("corrective_action", ""),
                data_source=report.data_source,
                created_by=user,
                updated_by=user,
            )
            parts.append(f"{rec.category.name} ({rec.duration_hours}h)")
        if parts and not report.downtime_reasons_summary:
            report.downtime_reasons_summary = "، ".join(parts)
            report.save(update_fields=["downtime_reasons_summary"])

    def create(self, validated_data):
        entries = validated_data.pop("downtime_entries", None)
        user = self.context["request"].user
        validated_data["submitted_by"] = user
        validated_data["created_by"] = user
        validated_data["updated_by"] = user
        obj = super().create(validated_data)
        self._sync_dt_items(obj, entries, user)
        return obj

    def update(self, instance, validated_data):
        entries = validated_data.pop("downtime_entries", None)
        user = self.context["request"].user
        validated_data["updated_by"] = user
        obj = super().update(instance, validated_data)
        self._sync_dt_items(obj, entries, user)
        return obj


class HaulageCycleRecordSerializer(serializers.ModelSerializer):
    truck_code = serializers.CharField(source="truck.equipment_code", read_only=True)
    truck_name = serializers.CharField(source="truck.name", read_only=True)
    loader_code = serializers.CharField(source="loader.equipment_code", read_only=True, default="")
    loader_name = serializers.CharField(source="loader.name", read_only=True, default="")
    loading_location_name = serializers.CharField(source="loading_location.name", read_only=True, default="")
    dumping_location_name = serializers.CharField(source="dumping_location.name", read_only=True, default="")
    material_name = serializers.CharField(source="material_category.name", read_only=True)
    material_class = serializers.CharField(source="material_category.classification", read_only=True)
    data_source_display = serializers.CharField(source="get_data_source_display", read_only=True)
    date_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = HaulageCycleRecord
        fields = [
            "id",
            "tab",
            "date",
            "date_jalali",
            "shift_name",
            "truck",
            "truck_code",
            "truck_name",
            "loader",
            "loader_code",
            "loader_name",
            "operator_name",
            "loading_location",
            "loading_location_name",
            "dumping_location",
            "dumping_location_name",
            "material_category",
            "material_name",
            "material_class",
            "payload_tonnage",
            "haul_distance_km",
            "queueing_min",
            "loading_min",
            "loaded_haul_min",
            "dumping_min",
            "empty_return_min",
            "next_cycle_wait_min",
            "total_cycle_min",
            "total_cycle_with_wait_min",
            "is_valid_cycle",
            "data_source",
            "data_source_display",
            "external_source_id",
            "notes",
            "created_by_name",
            "created_at",
        ]
        read_only_fields = ["total_cycle_min", "total_cycle_with_wait_min", "created_at"]

    def get_date_jalali(self, obj):
        return _jdate(obj.date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)

    def validate(self, attrs):
        tab = attrs.get("tab") or getattr(self.instance, "tab", None)
        truck = attrs.get("truck") or getattr(self.instance, "truck", None)
        loader = attrs.get("loader", getattr(self.instance, "loader", None))
        payload = Decimal(attrs.get("payload_tonnage", getattr(self.instance, "payload_tonnage", ZERO)))

        if tab and truck and truck.tab_id != tab.id:
            raise serializers.ValidationError({"truck": "کامیون / دامپتراک متعلق به این تب نیست."})
        if truck and truck.category in LOADER_CATEGORIES:
            raise serializers.ValidationError({"truck": "تجهیز انتخاب‌شده به‌عنوان کامیون حمل، در رده تجهیزات بارگیری است."})
        if loader:
            if tab and loader.tab_id != tab.id:
                raise serializers.ValidationError({"loader": "تجهیز بارگیری متعلق به این تب نیست."})
            if truck and loader.id == truck.id:
                raise serializers.ValidationError({"loader": "کامیون و تجهیز بارگیری نمی‌توانند یکسان باشند."})
            if loader.category not in LOADER_CATEGORIES:
                raise serializers.ValidationError({"loader": "تجهیز بارگیری انتخاب‌شده از نوع بیل/شاوله/لودر نیست."})

        stages = [
            Decimal(attrs.get(k, getattr(self.instance, k, ZERO)))
            for k in ("queueing_min", "loading_min", "loaded_haul_min", "dumping_min", "empty_return_min")
        ]
        if any(s < ZERO for s in stages):
            raise serializers.ValidationError("زمان هیچ مرحله‌ای از چرخه نمی‌تواند منفی باشد.")
        total = sum(stages, ZERO)
        if total <= ZERO:
            raise serializers.ValidationError("مجموع زمان مراحل ۵گانه چرخه باید بزرگ‌تر از صفر باشد.")
        if total > Decimal("360"):
            raise serializers.ValidationError("مدت یک چرخه حمل بیش از ۳۶۰ دقیقه نامعتبر است؛ لطفاً مقادیر را بررسی کنید.")

        if truck and truck.max_payload_limit_ton and payload > Decimal(truck.max_payload_limit_ton) * Decimal("1.25"):
            raise serializers.ValidationError(
                {"payload_tonnage": f"وزن بار ({payload} تن) از ۱۲۵٪ ظرفیت مجاز تجهیز ({truck.max_payload_limit_ton} تن) بیشتر است."}
            )
        return attrs


class MaterialMovementRecordSerializer(serializers.ModelSerializer):
    equipment_code = serializers.CharField(source="equipment.equipment_code", read_only=True)
    equipment_name = serializers.CharField(source="equipment.name", read_only=True)
    loader_code = serializers.CharField(source="loader.equipment_code", read_only=True, default="")
    loading_location_name = serializers.CharField(source="loading_location.name", read_only=True, default="")
    dumping_location_name = serializers.CharField(source="dumping_location.name", read_only=True, default="")
    material_name = serializers.CharField(source="material_category.name", read_only=True)
    material_class = serializers.CharField(source="material_category.classification", read_only=True)
    date_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = MaterialMovementRecord
        fields = [
            "id",
            "tab",
            "date",
            "date_jalali",
            "shift_name",
            "loading_location",
            "loading_location_name",
            "dumping_location",
            "dumping_location_name",
            "destination",
            "equipment",
            "equipment_code",
            "equipment_name",
            "loader",
            "loader_code",
            "material_category",
            "material_name",
            "material_class",
            "tonnage",
            "cycles_count",
            "grade_pct",
            "notes",
            "data_source",
            "approval_status",
            "created_by_name",
            "created_at",
        ]
        read_only_fields = ["created_at"]

    def get_date_jalali(self, obj):
        return _jdate(obj.date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)


class MiningProductionTargetSerializer(serializers.ModelSerializer):
    material_name = serializers.CharField(source="material_category.name", read_only=True, default="کل مواد")
    operating_location_name = serializers.CharField(source="operating_location.name", read_only=True, default="کل معدن")
    period_from_jalali = serializers.SerializerMethodField()
    period_to_jalali = serializers.SerializerMethodField()

    class Meta:
        model = MiningProductionTarget
        fields = [
            "id",
            "tab",
            "title",
            "period_from",
            "period_from_jalali",
            "period_to",
            "period_to_jalali",
            "material_category",
            "material_name",
            "operating_location",
            "operating_location_name",
            "planned_tonnage",
            "planned_stripping_ratio",
            "planned_cost",
            "notes",
        ]

    def get_period_from_jalali(self, obj):
        return _jdate(obj.period_from)

    def get_period_to_jalali(self, obj):
        return _jdate(obj.period_to)

    def validate(self, attrs):
        pf = attrs.get("period_from", getattr(self.instance, "period_from", None))
        pt = attrs.get("period_to", getattr(self.instance, "period_to", None))
        if pf and pt and pt < pf:
            raise serializers.ValidationError({"period_to": "تاریخ پایان نمی‌تواند قبل از تاریخ شروع باشد."})
        return attrs


class FleetOperationalExpenseSerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source="get_category_display", read_only=True)
    allocation_rule_display = serializers.CharField(source="get_allocation_rule_display", read_only=True)
    equipment_code = serializers.CharField(source="equipment.equipment_code", read_only=True, default="")
    equipment_name = serializers.CharField(source="equipment.name", read_only=True, default="")
    operating_location_name = serializers.CharField(source="operating_location.name", read_only=True, default="")
    material_name = serializers.CharField(source="material_category.name", read_only=True, default="")
    date_jalali = serializers.SerializerMethodField()
    created_by_name = serializers.SerializerMethodField()

    class Meta:
        model = FleetOperationalExpense
        fields = [
            "id",
            "tab",
            "date",
            "date_jalali",
            "shift_name",
            "category",
            "category_display",
            "equipment",
            "equipment_code",
            "equipment_name",
            "operating_location",
            "operating_location_name",
            "material_category",
            "material_name",
            "amount",
            "fuel_liters",
            "allocation_rule",
            "allocation_rule_display",
            "already_in_asset_management",
            "asset_tab_record",
            "invoice_number",
            "description",
            "approval_status",
            "created_by_name",
            "created_at",
        ]
        read_only_fields = ["created_at"]

    def get_date_jalali(self, obj):
        return _jdate(obj.date)

    def get_created_by_name(self, obj):
        return _user_display(obj.created_by)
