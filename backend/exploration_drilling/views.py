"""ویوست‌ها و اندپوینت‌های تحلیلی ماژول مدیریت حفاری اکتشافی (DRF)."""

from __future__ import annotations

from decimal import Decimal, InvalidOperation
from django.db.models import Count, Q
from django.utils import timezone
from rest_framework import parsers, status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.services import build_field_diff, log_activity
from machines.models import Contractor, Device, Shift
from .analytics import (
    REPORT_INDICATORS,
    build_core_rqd_analytics,
    build_cost_analytics,
    build_dashboard_analytics,
    build_downtime_analytics,
    build_flexible_report,
)
from .models import (
    CORE_ARRANGEMENT_CHOICES,
    CoreImage,
    CoreRecoveryRecord,
    DRILL_HOLE_STATUS_CHOICES,
    DRILLING_METHOD_CHOICES,
    DailyDrillingReport,
    DrillHole,
    DrillingDowntimeCategory,
    DrillingDowntimeRecord,
    DrillingEquipment,
    DrillingExpense,
    DrillingPlannedBudget,
    EQUIPMENT_STATUS_CHOICES,
    EXPENSE_CATEGORY_CHOICES,
    ExplorationProject,
    IMAGE_QUALITY_CHOICES,
    PROJECT_STATUS_CHOICES,
    RIG_TYPE_CHOICES,
    RQDMeasurement,
    RQD_METHOD_CHOICES,
    ensure_default_downtime_categories,
)
from .permissions import get_tab_capabilities_for_user, resolve_authorized_tab
from .serializers import (
    CoreImageSerializer,
    CoreRecoveryRecordSerializer,
    DailyDrillingReportSerializer,
    DrillHoleSerializer,
    DrillingDowntimeCategorySerializer,
    DrillingDowntimeRecordSerializer,
    DrillingEquipmentSerializer,
    DrillingExpenseSerializer,
    DrillingPlannedBudgetSerializer,
    ExplorationProjectSerializer,
    RQDMeasurementSerializer,
)


class _TabScopedModelViewSet(viewsets.ModelViewSet):
    """ویوست پایه با ایزولاسیون کامل به تب، کنترل RBAC و ثبت خودکار لاگ فعالیت (ActivityLog)."""

    permission_classes = [IsAuthenticated]
    audit_model_label = ""
    create_action_perm = "create"
    edit_action_perm = "edit"
    delete_action_perm = "delete"

    def _get_action_perm(self) -> str:
        if self.action in ("list", "retrieve"):
            return "view"
        if self.action == "create":
            return self.create_action_perm
        if self.action in ("update", "partial_update"):
            return self.edit_action_perm
        if self.action == "destroy":
            return self.delete_action_perm
        return "view"

    def _resolve_tab(self, action_perm: str | None = None):
        perm = action_perm or self._get_action_perm()
        tab_id = self.request.query_params.get("tab")
        if not tab_id and isinstance(self.request.data, dict):
            tab_id = self.request.data.get("tab")
        return resolve_authorized_tab(self.request, tab_id=tab_id, action=perm)

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            tab = self._resolve_tab("view")
            return qs.filter(tab=tab)
        return qs

    def get_object(self):
        obj = super().get_object()
        resolve_authorized_tab(self.request, tab_id=obj.tab_id, action=self._get_action_perm())
        return obj

    def _snapshot(self, obj) -> dict:
        data = {}
        for f in obj._meta.fields:
            if f.name in ("created_at", "updated_at", "created_by", "updated_by"):
                continue
            val = getattr(obj, f.name)
            data[f.name] = str(val) if val is not None else ""
        return data

    def perform_create(self, serializer):
        tab = self._resolve_tab(self.create_action_perm)
        obj = serializer.save(tab=tab, created_by=self.request.user, updated_by=self.request.user)
        log_activity(
            self.request.user,
            "create",
            self.audit_model_label or obj._meta.verbose_name,
            str(obj),
            request=self.request,
            description=f"ایجاد در ماژول حفاری اکتشافی ({tab.name})",
            factory=tab.factory,
            details={"tab_id": tab.id, "object_id": obj.id},
        )

    def perform_update(self, serializer):
        before = self._snapshot(serializer.instance)
        obj = serializer.save(updated_by=self.request.user)
        after = self._snapshot(obj)
        diff = build_field_diff(before, after)
        log_activity(
            self.request.user,
            "update",
            self.audit_model_label or obj._meta.verbose_name,
            str(obj),
            request=self.request,
            description=f"ویرایش در ماژول حفاری اکتشافی ({obj.tab.name})",
            factory=obj.tab.factory,
            details={"tab_id": obj.tab_id, "object_id": obj.id, "changes": diff},
        )

    def perform_destroy(self, instance):
        tab = instance.tab
        obj_repr = str(instance)
        obj_id = instance.id
        instance.delete()
        log_activity(
            self.request.user,
            "delete",
            self.audit_model_label or instance._meta.verbose_name,
            obj_repr,
            request=self.request,
            description=f"حذف در ماژول حفاری اکتشافی ({tab.name})",
            factory=tab.factory,
            details={"tab_id": tab.id, "object_id": obj_id},
        )


# ── ۱. پروژه‌های حفاری اکتشافی ──────────────────────────────────────────


class ExplorationProjectViewSet(_TabScopedModelViewSet):
    queryset = ExplorationProject.objects.prefetch_related("drill_holes").select_related("created_by", "updated_by")
    serializer_class = ExplorationProjectSerializer
    audit_model_label = "پروژه حفاری اکتشافی"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("include_archived") not in ("1", "true", "yes") and self.action == "list":
            if qp.get("archived_only") in ("1", "true", "yes"):
                qs = qs.filter(is_archived=True)
            else:
                qs = qs.filter(is_archived=False)
        if qp.get("status"):
            qs = qs.filter(status=qp["status"])
        if qp.get("search"):
            s = qp["search"].strip()
            qs = qs.filter(Q(code__icontains=s) | Q(name__icontains=s) | Q(location__icontains=s))
        return qs

    @action(detail=True, methods=["post"])
    def archive(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="edit")
        obj.is_archived = True
        obj.status = "archived"
        obj.updated_by = request.user
        obj.save(update_fields=["is_archived", "status", "updated_by", "updated_at"])
        log_activity(
            request.user, "update", self.audit_model_label, str(obj),
            request=request, description="بایگانی پروژه حفاری اکتشافی", factory=obj.tab.factory,
        )
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"])
    def unarchive(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="edit")
        obj.is_archived = False
        if obj.status == "archived":
            obj.status = "active"
        obj.updated_by = request.user
        obj.save(update_fields=["is_archived", "status", "updated_by", "updated_at"])
        log_activity(
            request.user, "update", self.audit_model_label, str(obj),
            request=request, description="خروج پروژه از بایگانی", factory=obj.tab.factory,
        )
        return Response(self.get_serializer(obj).data)


# ── ۲. دستگاه‌های حفاری ──────────────────────────────────────────────────


class DrillingEquipmentViewSet(_TabScopedModelViewSet):
    queryset = DrillingEquipment.objects.select_related("contractor", "linked_device", "created_by")
    serializer_class = DrillingEquipmentSerializer
    audit_model_label = "دستگاه حفاری اکتشافی"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("status"):
            qs = qs.filter(status=qp["status"])
        if qp.get("contractor"):
            qs = qs.filter(contractor_id=qp["contractor"])
        if qp.get("search"):
            s = qp["search"].strip()
            qs = qs.filter(Q(code__icontains=s) | Q(name__icontains=s) | Q(model_name__icontains=s))
        return qs


# ── ۳. گمانه‌های اکتشافی ─────────────────────────────────────────────────


class DrillHoleViewSet(_TabScopedModelViewSet):
    queryset = DrillHole.objects.select_related("project", "contractor", "equipment", "created_by")
    serializer_class = DrillHoleSerializer
    audit_model_label = "گمانه اکتشافی"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(project_id=qp["project"])
        if qp.get("status"):
            qs = qs.filter(status=qp["status"])
        if qp.get("contractor"):
            qs = qs.filter(contractor_id=qp["contractor"])
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("search"):
            s = qp["search"].strip()
            qs = qs.filter(Q(hole_code__icontains=s) | Q(project__name__icontains=s) | Q(project__code__icontains=s))
        return qs


# ── ۴. دسته‌های توقف و رکوردهای توقف ──────────────────────────────────────


class DrillingDowntimeCategoryViewSet(_TabScopedModelViewSet):
    queryset = DrillingDowntimeCategory.objects.annotate(records_count=Count("records"))
    serializer_class = DrillingDowntimeCategorySerializer
    audit_model_label = "دسته توقف حفاری"
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            tab = self._resolve_tab("view")
            ensure_default_downtime_categories(tab)
            qs = DrillingDowntimeCategory.objects.filter(tab=tab).annotate(records_count=Count("records"))
            if self.request.query_params.get("active_only") in ("1", "true"):
                qs = qs.filter(is_active=True)
        return qs

    def perform_destroy(self, instance):
        if instance.records.exists():
            raise ValidationError("این دسته دارای رکورد توقف ثبت‌شده است و قابل حذف نیست؛ می‌توانید آن را غیرفعال کنید.")
        super().perform_destroy(instance)


class DrillingDowntimeRecordViewSet(_TabScopedModelViewSet):
    queryset = DrillingDowntimeRecord.objects.select_related(
        "category", "equipment", "drill_hole", "drill_hole__project", "contractor", "created_by"
    )
    serializer_class = DrillingDowntimeRecordSerializer
    audit_model_label = "رکورد توقف حفاری"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(drill_hole__project_id=qp["project"])
        if qp.get("drill_hole"):
            qs = qs.filter(drill_hole_id=qp["drill_hole"])
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("contractor"):
            qs = qs.filter(contractor_id=qp["contractor"])
        if qp.get("category"):
            qs = qs.filter(category_id=qp["category"])
        if qp.get("shift"):
            qs = qs.filter(shift_name__iexact=qp["shift"].strip())
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        return qs


# ── ۵. گزارش روزانه عملیات حفاری ──────────────────────────────────────────


class DailyDrillingReportViewSet(_TabScopedModelViewSet):
    queryset = (
        DailyDrillingReport.objects.select_related(
            "drill_hole",
            "drill_hole__project",
            "equipment",
            "contractor",
            "submitted_by",
            "approved_by",
            "created_by",
            "updated_by",
        )
        .prefetch_related("downtime_items", "downtime_items__category")
    )
    serializer_class = DailyDrillingReportSerializer
    audit_model_label = "گزارش روزانه حفاری"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(drill_hole__project_id=qp["project"])
        if qp.get("drill_hole"):
            qs = qs.filter(drill_hole_id=qp["drill_hole"])
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("contractor"):
            qs = qs.filter(contractor_id=qp["contractor"])
        if qp.get("shift"):
            qs = qs.filter(shift_name__iexact=qp["shift"].strip())
        if qp.get("status"):
            qs = qs.filter(status=qp["status"])
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        if qp.get("search"):
            s = qp["search"].strip()
            qs = qs.filter(
                Q(operator_name__icontains=s)
                | Q(drill_hole__hole_code__icontains=s)
                | Q(equipment__code__icontains=s)
                | Q(operational_notes__icontains=s)
            )
        return qs

    def perform_create(self, serializer):
        tab = self._resolve_tab("create")
        obj = serializer.save(tab=tab)
        log_activity(
            self.request.user,
            "create",
            self.audit_model_label,
            str(obj),
            request=self.request,
            description=f"ثبت گزارش روزانه حفاری ({obj.drilled_meters} متر)",
            factory=tab.factory,
            details={"tab_id": tab.id, "report_id": obj.id, "drill_hole": obj.drill_hole.hole_code},
        )

    def perform_destroy(self, instance):
        if instance.status == "approved":
            raise PermissionDenied(
                "گزارش تأییدشده قابل حذف نیست. برای اصلاح، ابتدا باید توسط سرپرست/مدیر بازگشایی شود."
            )
        hole = instance.drill_hole
        super().perform_destroy(instance)
        hole.sync_actual_depth_from_reports()

    @action(detail=True, methods=["post"])
    def approve(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        if obj.status == "approved":
            return Response(self.get_serializer(obj).data)
        obj.status = "approved"
        obj.approved_by = request.user
        obj.approved_at = timezone.now()
        obj.rejection_reason = ""
        obj.updated_by = request.user
        obj.save(update_fields=["status", "approved_by", "approved_at", "rejection_reason", "updated_by", "updated_at"])
        obj.drill_hole.sync_actual_depth_from_reports()
        log_activity(
            request.user,
            "update",
            self.audit_model_label,
            str(obj),
            request=request,
            description="تأیید گزارش روزانه حفاری",
            factory=obj.tab.factory,
            details={"report_id": obj.id, "status": "approved"},
        )
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"])
    def reject(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        if obj.status == "approved":
            raise ValidationError("گزارش تأییدشده را ابتدا بازگشایی (Reopen) کنید.")
        reason = str(request.data.get("reason") or "").strip()
        if not reason:
            raise ValidationError({"reason": "ذکر علت رد گزارش الزامی است."})
        obj.status = "rejected"
        obj.rejection_reason = reason
        obj.updated_by = request.user
        obj.save(update_fields=["status", "rejection_reason", "updated_by", "updated_at"])
        obj.drill_hole.sync_actual_depth_from_reports()
        log_activity(
            request.user,
            "update",
            self.audit_model_label,
            str(obj),
            request=request,
            description=f"رد گزارش روزانه حفاری: {reason}",
            factory=obj.tab.factory,
            details={"report_id": obj.id, "status": "rejected", "reason": reason},
        )
        return Response(self.get_serializer(obj).data)

    @action(detail=True, methods=["post"])
    def reopen(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        reason = str(request.data.get("reason") or "").strip()
        if not reason:
            raise ValidationError({"reason": "ثبت علت بازگشایی گزارش تأییدشده برای ممیزی الزامی است."})
        obj.status = "submitted"
        obj.approved_by = None
        obj.approved_at = None
        obj.rejection_reason = f"بازگشایی: {reason}"
        obj.updated_by = request.user
        obj.save(update_fields=["status", "approved_by", "approved_at", "rejection_reason", "updated_by", "updated_at"])
        log_activity(
            request.user,
            "update",
            self.audit_model_label,
            str(obj),
            request=request,
            description=f"بازگشایی گزارش تأییدشده: {reason}",
            factory=obj.tab.factory,
            details={"report_id": obj.id, "action": "reopen", "reason": reason},
        )
        return Response(self.get_serializer(obj).data)


# ── ۶. مغزه‌گیری، تصاویر مغزه و RQD ───────────────────────────────────────


class CoreRecoveryRecordViewSet(_TabScopedModelViewSet):
    queryset = CoreRecoveryRecord.objects.select_related(
        "drill_hole", "drill_hole__project", "reviewed_by", "created_by"
    ).prefetch_related("images")
    serializer_class = CoreRecoveryRecordSerializer
    audit_model_label = "رکورد مغزه‌گیری (CR)"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(drill_hole__project_id=qp["project"])
        if qp.get("drill_hole"):
            qs = qs.filter(drill_hole_id=qp["drill_hole"])
        if qp.get("review_status"):
            qs = qs.filter(review_status=qp["review_status"])
        return qs

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        raw_override = request.data.get("override_cr_pct")
        notes = str(request.data.get("review_notes") or "").strip()
        if raw_override not in (None, ""):
            try:
                val = Decimal(str(raw_override))
            except InvalidOperation:
                raise ValidationError({"override_cr_pct": "مقدار عددی نامعتبر است."})
            if val < 0 or val > 120:
                raise ValidationError({"override_cr_pct": "درصد مغزه‌گیری باید بین ۰ تا ۱۲۰ باشد."})
            obj.override_cr_pct = val
            obj.review_status = "corrected"
        else:
            obj.override_cr_pct = None
            obj.review_status = "reviewed"
        obj.review_notes = notes
        obj.reviewed_by = request.user
        obj.reviewed_at = timezone.now()
        obj.updated_by = request.user
        obj.save()
        log_activity(
            request.user, "update", self.audit_model_label, str(obj),
            request=request, description=f"بازبینی مغزه‌گیری ({obj.get_review_status_display()})", factory=obj.tab.factory,
        )
        return Response(self.get_serializer(obj).data)


class CoreImageViewSet(_TabScopedModelViewSet):
    queryset = CoreImage.objects.select_related("drill_hole", "drill_hole__project", "core_record", "created_by")
    serializer_class = CoreImageSerializer
    parser_classes = [parsers.MultiPartParser, parsers.FormParser, parsers.JSONParser]
    audit_model_label = "تصویر مغزه حفاری"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(drill_hole__project_id=qp["project"])
        if qp.get("drill_hole"):
            qs = qs.filter(drill_hole_id=qp["drill_hole"])
        if qp.get("core_record"):
            qs = qs.filter(core_record_id=qp["core_record"])
        return qs

    def perform_create(self, serializer):
        tab = self._resolve_tab("create")
        obj = serializer.save(tab=tab)
        log_activity(
            self.request.user, "create", self.audit_model_label, str(obj),
            request=self.request, description="بارگذاری تصویر مغزه", factory=tab.factory,
        )


class RQDMeasurementViewSet(_TabScopedModelViewSet):
    queryset = RQDMeasurement.objects.select_related(
        "drill_hole", "drill_hole__project", "core_record", "reviewed_by", "created_by"
    )
    serializer_class = RQDMeasurementSerializer
    audit_model_label = "اندازه‌گیری RQD"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(drill_hole__project_id=qp["project"])
        if qp.get("drill_hole"):
            qs = qs.filter(drill_hole_id=qp["drill_hole"])
        if qp.get("review_status"):
            qs = qs.filter(review_status=qp["review_status"])
        return qs

    @action(detail=True, methods=["post"])
    def review(self, request, pk=None):
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="approve")
        raw_override = request.data.get("override_rqd_pct")
        notes = str(request.data.get("review_notes") or "").strip()
        if raw_override not in (None, ""):
            try:
                val = Decimal(str(raw_override))
            except InvalidOperation:
                raise ValidationError({"override_rqd_pct": "مقدار عددی نامعتبر است."})
            if val < 0 or val > 100:
                raise ValidationError({"override_rqd_pct": "درصد RQD باید بین ۰ تا ۱۰۰ باشد."})
            obj.override_rqd_pct = val
            obj.review_status = "corrected"
            obj.measurement_method = "reviewed_override"
        else:
            obj.override_rqd_pct = None
            obj.review_status = "reviewed"
        obj.review_notes = notes
        obj.reviewed_by = request.user
        obj.reviewed_at = timezone.now()
        obj.updated_by = request.user
        obj.save()
        log_activity(
            request.user, "update", self.audit_model_label, str(obj),
            request=request, description=f"بازبینی RQD ({obj.get_review_status_display()})", factory=obj.tab.factory,
        )
        return Response(self.get_serializer(obj).data)


# ── ۷. هزینه‌ها و بودجه ───────────────────────────────────────────────────


class DrillingPlannedBudgetViewSet(_TabScopedModelViewSet):
    queryset = DrillingPlannedBudget.objects.select_related("project", "drill_hole", "equipment", "contractor", "created_by")
    serializer_class = DrillingPlannedBudgetSerializer
    audit_model_label = "بودجه برنامه‌ای حفاری"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(project_id=qp["project"])
        if qp.get("drill_hole"):
            qs = qs.filter(drill_hole_id=qp["drill_hole"])
        if qp.get("category"):
            qs = qs.filter(category=qp["category"])
        return qs


class DrillingExpenseViewSet(_TabScopedModelViewSet):
    queryset = DrillingExpense.objects.select_related("project", "drill_hole", "equipment", "contractor", "created_by")
    serializer_class = DrillingExpenseSerializer
    audit_model_label = "هزینه حفاری اکتشافی"

    def get_queryset(self):
        qs = super().get_queryset()
        qp = self.request.query_params
        if qp.get("project"):
            qs = qs.filter(project_id=qp["project"])
        if qp.get("drill_hole"):
            qs = qs.filter(drill_hole_id=qp["drill_hole"])
        if qp.get("equipment"):
            qs = qs.filter(equipment_id=qp["equipment"])
        if qp.get("contractor"):
            qs = qs.filter(contractor_id=qp["contractor"])
        if qp.get("category"):
            qs = qs.filter(category=qp["category"])
        if qp.get("date_from"):
            qs = qs.filter(date__gte=qp["date_from"])
        if qp.get("date_to"):
            qs = qs.filter(date__lte=qp["date_to"])
        return qs


# ── ۸. اندپوینت‌های Bootstrap، داشبورد، تحلیل و گزارش‌ساز ─────────────────


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def bootstrap_view(request):
    """بارگذاری یک‌جای داده‌های مرجع، پرمیشن‌های مؤثر و گزینه‌های فیلتر برای تب حفاری اکتشافی."""
    tab = resolve_authorized_tab(request, action="view")
    ensure_default_downtime_categories(tab)

    projects = ExplorationProject.objects.filter(tab=tab).prefetch_related("drill_holes")
    holes = DrillHole.objects.filter(tab=tab).select_related("project", "contractor", "equipment")
    equipments = DrillingEquipment.objects.filter(tab=tab).select_related("contractor", "linked_device")
    categories = DrillingDowntimeCategory.objects.filter(tab=tab).annotate(records_count=Count("records"))
    contractors = list(
        Contractor.objects.filter(factory=tab.factory, is_active=True)
        .order_by("name")
        .values("id", "name", "contact_name", "phone")
    )
    factory_devices = list(
        Device.objects.filter(line__factory=tab.factory)
        .select_related("line")
        .order_by("line__name", "name")
        .values("id", "name", "code", "line__name")
    )
    factory_shifts = list(
        Shift.objects.filter(line__factory=tab.factory, is_active=True)
        .values_list("name", flat=True)
        .distinct()
    )
    report_shifts = list(
        DailyDrillingReport.objects.filter(tab=tab)
        .values_list("shift_name", flat=True)
        .distinct()
    )
    shift_options = list(dict.fromkeys(["شیفت روز", "شیفت شب", *factory_shifts, *report_shifts]))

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
            "capabilities": get_tab_capabilities_for_user(request.user, tab),
            "projects": ExplorationProjectSerializer(projects, many=True).data,
            "drill_holes": DrillHoleSerializer(holes, many=True).data,
            "equipments": DrillingEquipmentSerializer(equipments, many=True).data,
            "downtime_categories": DrillingDowntimeCategorySerializer(categories, many=True).data,
            "contractors": contractors,
            "factory_devices": factory_devices,
            "shift_options": shift_options,
            "choices": {
                "project_statuses": [{"value": k, "label": v} for k, v in PROJECT_STATUS_CHOICES],
                "hole_statuses": [{"value": k, "label": v} for k, v in DRILL_HOLE_STATUS_CHOICES],
                "drilling_methods": [{"value": k, "label": v} for k, v in DRILLING_METHOD_CHOICES],
                "rig_types": [{"value": k, "label": v} for k, v in RIG_TYPE_CHOICES],
                "equipment_statuses": [{"value": k, "label": v} for k, v in EQUIPMENT_STATUS_CHOICES],
                "expense_categories": [{"value": k, "label": v} for k, v in EXPENSE_CATEGORY_CHOICES],
                "core_arrangements": [{"value": k, "label": v} for k, v in CORE_ARRANGEMENT_CHOICES],
                "image_qualities": [{"value": k, "label": v} for k, v in IMAGE_QUALITY_CHOICES],
                "rqd_methods": [{"value": k, "label": v} for k, v in RQD_METHOD_CHOICES],
                "report_indicators": [{"key": k, "label": v} for k, v in REPORT_INDICATORS],
            },
        }
    )


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def dashboard_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_dashboard_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def downtime_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_downtime_analytics(tab, request.query_params))


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def core_analytics_view(request):
    tab = resolve_authorized_tab(request, action="reports")
    return Response(build_core_rqd_analytics(tab, request.query_params))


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
