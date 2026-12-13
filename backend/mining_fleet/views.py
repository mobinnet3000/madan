"""ویوست‌ها و اندپوینت‌های تحلیلی ماژول مدیریت ناوگان معدنی و چرخه بارگیری و حمل."""

from __future__ import annotations

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.services import build_field_diff, log_activity
from machines.models import Device, Shift
from .analytics import (
    FLEET_REPORT_INDICATORS,
    build_coordination_analytics,
    build_cost_analytics,
    build_cycle_analytics,
    build_dashboard_analytics,
    build_downtime_analytics,
    build_flexible_report,
    build_material_analytics,
)
from .models import (
    COST_ALLOCATION_RULES,
    DATA_SOURCE_CHOICES,
    DailyEquipmentReport,
    EQUIPMENT_CATEGORY_CHOICES,
    EQUIPMENT_STATUS_CHOICES,
    FLEET_EXPENSE_CATEGORIES,
    FleetDowntimeCategory,
    FleetDowntimeRecord,
    FleetEquipmentGroup,
    FleetOperationalExpense,
    HaulageCycleRecord,
    LOCATION_TYPE_CHOICES,
    MATERIAL_CLASS_CHOICES,
    MaterialCategory,
    MaterialMovementRecord,
    MiningEquipment,
    MiningProductionTarget,
    OperationalLocation,
    ensure_default_fleet_downtime_categories,
    ensure_default_material_categories,
)
from .permissions import get_fleet_capabilities_for_user, resolve_authorized_tab
from .serializers import (
    DailyEquipmentReportSerializer,
    FleetDowntimeCategorySerializer,
    FleetDowntimeRecordSerializer,
    FleetEquipmentGroupSerializer,
    FleetOperationalExpenseSerializer,
    HaulageCycleRecordSerializer,
    MaterialCategorySerializer,
    MaterialMovementRecordSerializer,
    MiningEquipmentSerializer,
    MiningProductionTargetSerializer,
    OperationalLocationSerializer,
)


class _FleetScopedViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    audit_model_label = ""

    def _perm_for_action(self) -> str:
        if self.action in ("list", "retrieve"):
            return "view"
        if self.action == "create":
            return "create"
        if self.action in ("update", "partial_update"):
            return "edit"
        if self.action == "destroy":
            return "delete"
        return "view"

    def _resolve_tab(self, action_perm: str | None = None):
        perm = action_perm or self._perm_for_action()
        tid = self.request.query_params.get("tab")
        if not tid and isinstance(self.request.data, dict):
            tid = self.request.data.get("tab")
        return resolve_authorized_tab(self.request, tab_id=tid, action=perm)

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            tab = self._resolve_tab("view")
            return qs.filter(tab=tab)
        return qs

    def get_object(self):
        obj = super().get_object()
        resolve_authorized_tab(self.request, tab_id=obj.tab_id, action=self._perm_for_action())
        return obj

    def _snap(self, obj) -> dict:
        out = {}
        for f in obj._meta.fields:
            if f.name in ("created_at", "updated_at", "created_by", "updated_by"):
                continue
            v = getattr(obj, f.name)
            out[f.name] = str(v) if v is not None else ""
        return out

    def perform_create(self, serializer):
        tab = self._resolve_tab("create")
        obj = serializer.save(tab=tab, created_by=self.request.user, updated_by=self.request.user)
        log_activity(
            self.request.user, "create", self.audit_model_label or obj._meta.verbose_name, str(obj),
            request=self.request, description=f"ثبت در ماژول ناوگان و حمل ({tab.name})", factory=tab.factory,
        )

    def perform_update(self, serializer):
        before = self._snap(serializer.instance)
        obj = serializer.save(updated_by=self.request.user)
        diff = build_field_diff(before, self._snap(obj))
        log_activity(
            self.request.user, "update", self.audit_model_label or obj._meta.verbose_name, str(obj),
            request=self.request, description=f"ویرایش در ماژول ناوگان و حمل ({obj.tab.name})",
            factory=obj.tab.factory, details={"changes": diff},
        )

    def perform_destroy(self, instance):
        tab = instance.tab
        label = str(instance)
        instance.delete()
        log_activity(
            self.request.user, "delete", self.audit_model_label or instance._meta.verbose_name, label,
            request=self.request, description=f"حذف در ماژول ناوگان و حمل ({tab.name})", factory=tab.factory,
        )


class OperationalLocationViewSet(_FleetScopedViewSet):
    queryset = OperationalLocation.objects.select_related("parent_area")
    serializer_class = OperationalLocationSerializer
    audit_model_label = "موقعیت عملیاتی معدن"
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        lt = self.request.query_params.get("location_type")
        if lt:
            qs = qs.filter(location_type=lt)
        return qs


class MaterialCategoryViewSet(_FleetScopedViewSet):
    queryset = MaterialCategory.objects.all()
    serializer_class = MaterialCategorySerializer
    audit_model_label = "دسته ماده معدنی"
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            tab = self._resolve_tab("view")
            ensure_default_material_categories(tab)
            qs = MaterialCategory.objects.filter(tab=tab)
        return qs


class FleetEquipmentGroupViewSet(_FleetScopedViewSet):
    queryset = FleetEquipmentGroup.objects.select_related("operating_location").annotate(equipment_count=Count("equipments"))
    serializer_class = FleetEquipmentGroupSerializer
    audit_model_label = "گروه ناوگان"
    pagination_class = None


class MiningEquipmentViewSet(_FleetScopedViewSet):
    queryset = MiningEquipment.objects.select_related(
        "operating_location", "equipment_group", "assigned_loader", "linked_device", "created_by"
    )
    serializer_class = MiningEquipmentSerializer
    audit_model_label = "تجهیز ناوگان معدنی"
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if self.action == "list":
            if qp.get("archived_only") in ("1", "true"):
                qs = qs.filter(is_archived=True)
            elif qp.get("include_archived") not in ("1", "true"):
                qs = qs.filter(is_archived=False)
        if qp.get("category"):
            qs = qs.filter(category=qp["category"])
        if qp.get("status"):
            qs = qs.filter(status=qp["status"])
        if qp.get("search"):
            s = qp["search"].strip()
            qs = qs.filter(
                Q(equipment_code__icontains=s)
                | Q(name__icontains=s)
                | Q(model_name__icontains=s)
                | Q(assigned_operator__icontains=s)
            )
        return qs

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="edit")
        obj.is_archived = True
        obj.status = "out_of_service"
        obj.updated_by = request.user
        obj.save(update_fields=["is_archived", "status", "updated_by", "updated_at"])
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"])
    def unarchive(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="edit")
        obj.is_archived = False
        if obj.status == "out_of_service":
            obj.status = "active"
        obj.updated_by = request.user
        obj.save(update_fields=["is_archived", "status", "updated_by", "updated_at"])
        return Response(self.get_serializer(obj).data)


class FleetDowntimeCategoryViewSet(_FleetScopedViewSet):
    queryset = FleetDowntimeCategory.objects.annotate(records_count=Count("records"))
    serializer_class = FleetDowntimeCategorySerializer
    audit_model_label = "دسته توقف ناوگان"
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            tab = self._resolve_tab("view")
            ensure_default_fleet_downtime_categories(tab)
            qs = FleetDowntimeCategory.objects.filter(tab=tab).annotate(records_count=Count("records"))
        return qs

    def perform_destroy(self, instance):
        if instance.records.exists():
            raise ValidationError("این دسته دارای رکورد توقف است و قابل حذف نیست؛ می‌توانید غیرفعال کنید.")
        super().perform_destroy(instance)


class FleetDowntimeRecordViewSet(_FleetScopedViewSet):
    queryset = FleetDowntimeRecord.objects.select_related("equipment", "category", "operating_location", "created_by")
    serializer_class = FleetDowntimeRecordSerializer
    audit_model_label = "رکورد توقف ناوگان"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("equipment_category"):
            qs = qs.filter(equipment__category=qp["equipment_category"])
        if qp.get("category"):
            qs = qs.filter(category_id=qp["category"])
        if qp.get("shift"):
            qs = qs.filter(shift_name__iexact=qp["shift"].strip())
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        return qs


class DailyEquipmentReportViewSet(_FleetScopedViewSet):
    queryset = (
        DailyEquipmentReport.objects.select_related(
            "equipment", "assigned_loader", "operating_location", "loading_location",
            "dumping_location", "material_category", "submitted_by", "approved_by", "created_by",
        )
        .prefetch_related("downtime_items", "downtime_items__category")
    )
    serializer_class = DailyEquipmentReportSerializer
    audit_model_label = "گزارش عملکرد روزانه تجهیز"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("equipment_category"):
            qs = qs.filter(equipment__category=qp["equipment_category"])
        if qp.get("shift"):
            qs = qs.filter(shift_name__iexact=qp["shift"].strip())
        if qp.get("operator"):
            qs = qs.filter(operator_name__icontains=qp["operator"].strip())
        if qp.get("status"):
            qs = qs.filter(status=qp["status"])
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        return qs

    def perform_create(self, serializer):
        tab = self._resolve_tab("create")
        obj = serializer.save(tab=tab)
        log_activity(
            self.request.user, "create", self.audit_model_label, str(obj),
            request=self.request, description=f"ثبت گزارش عملکرد تجهیز ({obj.equipment.equipment_code})",
            factory=tab.factory,
        )

    def perform_destroy(self, instance):
        if instance.status == "approved":
            raise PermissionDenied("گزارش عملکرد تأییدشده قابل حذف نیست. ابتدا توسط سرپرست/مدیر بازگشایی شود.")
        super().perform_destroy(instance)

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        obj.status = "approved"
        obj.approved_by = request.user
        obj.approved_at = timezone.now()
        obj.rejection_reason = ""
        obj.updated_by = request.user
        obj.save(update_fields=["status", "approved_by", "approved_at", "rejection_reason", "updated_by", "updated_at"])
        log_activity(request.user, "update", self.audit_model_label, str(obj), request=request, description="تأیید گزارش عملکرد تجهیز", factory=obj.tab.factory)
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        if obj.status == "approved":
            raise ValidationError("گزارش تأییدشده را ابتدا بازگشایی کنید.")
        reason = str(request.data.get("reason") or "").strip()
        if not reason:
            raise ValidationError({"reason": "علت رد گزارش الزامی است."})
        obj.status = "rejected"
        obj.rejection_reason = reason
        obj.updated_by = request.user
        obj.save(update_fields=["status", "rejection_reason", "updated_by", "updated_at"])
        log_activity(request.user, "update", self.audit_model_label, str(obj), request=request, description=f"رد گزارش عملکرد: {reason}", factory=obj.tab.factory)
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"])
    def reopen(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        reason = str(request.data.get("reason") or "").strip()
        if not reason:
            raise ValidationError({"reason": "ذکر علت بازگشایی برای ممیزی الزامی است."})
        obj.status = "submitted"
        obj.approved_by = None
        obj.approved_at = None
        obj.rejection_reason = f"بازگشایی: {reason}"
        obj.updated_by = request.user
        obj.save(update_fields=["status", "approved_by", "approved_at", "rejection_reason", "updated_by", "updated_at"])
        log_activity(request.user, "update", self.audit_model_label, str(obj), request=request, description=f"بازگشایی گزارش تأییدشده: {reason}", factory=obj.tab.factory)
        return Response(self.get_serializer(obj).data)


class HaulageCycleRecordViewSet(_FleetScopedViewSet):
    queryset = HaulageCycleRecord.objects.select_related(
        "truck", "loader", "loading_location", "dumping_location", "material_category", "created_by"
    )
    serializer_class = HaulageCycleRecordSerializer
    audit_model_label = "رکورد چرخه حمل"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("equipment"):
            qs = qs.filter(Q(truck_id=qp["equipment"]) | Q(loader_id=qp["equipment"]))
        if qp.get("shift"):
            qs = qs.filter(shift_name__iexact=qp["shift"].strip())
        if qp.get("loading_location"):
            qs = qs.filter(loading_location_id=qp["loading_location"])
        if qp.get("dumping_location"):
            qs = qs.filter(dumping_location_id=qp["dumping_location"])
        if qp.get("material_category"):
            qs = qs.filter(material_category_id=qp["material_category"])
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        return qs


class MaterialMovementRecordViewSet(_FleetScopedViewSet):
    queryset = MaterialMovementRecord.objects.select_related(
        "equipment", "loader", "loading_location", "dumping_location", "material_category", "created_by"
    )
    serializer_class = MaterialMovementRecordSerializer
    audit_model_label = "رکورد جابه‌جایی ماده معدنی"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("material_category"):
            qs = qs.filter(material_category_id=qp["material_category"])
        if qp.get("shift"):
            qs = qs.filter(shift_name__iexact=qp["shift"].strip())
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        return qs


class MiningProductionTargetViewSet(_FleetScopedViewSet):
    queryset = MiningProductionTarget.objects.select_related("material_category", "operating_location")
    serializer_class = MiningProductionTargetSerializer
    audit_model_label = "هدف برنامه‌ای تولید"
    pagination_class = None


class FleetOperationalExpenseViewSet(_FleetScopedViewSet):
    queryset = FleetOperationalExpense.objects.select_related(
        "equipment", "operating_location", "material_category", "created_by"
    )
    serializer_class = FleetOperationalExpenseSerializer
    audit_model_label = "هزینه عملیاتی ناوگان"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("category"):
            qs = qs.filter(category=qp["category"])
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        return qs


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def bootstrap_view(request):
    tab = resolve_authorized_tab(request, action="view")
    ensure_default_fleet_downtime_categories(tab)
    ensure_default_material_categories(tab)

    locations = OperationalLocation.objects.filter(tab=tab).select_related("parent_area")
    materials = MaterialCategory.objects.filter(tab=tab)
    groups = FleetEquipmentGroup.objects.filter(tab=tab).select_related("operating_location").annotate(equipment_count=Count("equipments"))
    equipments = MiningEquipment.objects.filter(tab=tab).select_related(
        "operating_location", "equipment_group", "assigned_loader", "linked_device", "created_by"
    )
    dt_cats = FleetDowntimeCategory.objects.filter(tab=tab).annotate(records_count=Count("records"))
    factory_devices = list(
        Device.objects.filter(line__factory=tab.factory)
        .select_related("line")
        .order_by("line__name", "name")
        .values("id", "name", "code", "line__name")
    )
    factory_shifts = list(
        Shift.objects.filter(line__factory=tab.factory, is_active=True).values_list("name", flat=True).distinct()
    )
    rep_shifts = list(DailyEquipmentReport.objects.filter(tab=tab).values_list("shift_name", flat=True).distinct())
    shift_options = list(dict.fromkeys(["شیفت روز", "شیفت شب", *factory_shifts, *rep_shifts]))

    return Response(
        {
            "tab": {
                "id": tab.id,
                "key": tab.key,
                "name": tab.name,
                "factory_id": tab.factory_id,
                "factory_name": tab.factory.name,
                "type_config": tab.type_config or {},
            },
            "capabilities": get_fleet_capabilities_for_user(request.user, tab),
            "locations": OperationalLocationSerializer(locations, many=True).data,
            "material_categories": MaterialCategorySerializer(materials, many=True).data,
            "equipment_groups": FleetEquipmentGroupSerializer(groups, many=True).data,
            "equipments": MiningEquipmentSerializer(equipments, many=True).data,
            "downtime_categories": FleetDowntimeCategorySerializer(dt_cats, many=True).data,
            "factory_devices": factory_devices,
            "shift_options": shift_options,
            "choices": {
                "equipment_categories": [{"value": k, "label": v} for k, v in EQUIPMENT_CATEGORY_CHOICES],
                "equipment_statuses": [{"value": k, "label": v} for k, v in EQUIPMENT_STATUS_CHOICES],
                "location_types": [{"value": k, "label": v} for k, v in LOCATION_TYPE_CHOICES],
                "material_classes": [{"value": k, "label": v} for k, v in MATERIAL_CLASS_CHOICES],
                "expense_categories": [{"value": k, "label": v} for k, v in FLEET_EXPENSE_CATEGORIES],
                "allocation_rules": [{"value": k, "label": v} for k, v in COST_ALLOCATION_RULES],
                "data_sources": [{"value": k, "label": v} for k, v in DATA_SOURCE_CHOICES],
                "report_indicators": [{"key": k, "label": v} for k, v in FLEET_REPORT_INDICATORS],
            },
        }
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_dashboard_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def cycle_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_cycle_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def coordination_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_coordination_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def downtime_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_downtime_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def material_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_material_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def cost_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_cost_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def report_builder_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_flexible_report(tab, request.query_params))
