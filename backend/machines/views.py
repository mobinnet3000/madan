from django.db import transaction
from django.db.models import Count, Q
from django.http import FileResponse, Http404
from datetime import datetime
from rest_framework import viewsets, permissions, status
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from .models import (
    Contractor,
    Device,
    DeviceLog,
    Factory,
    FactoryDashboardItem,
    PdfReportTemplate,
    ParentTab,
    FactoryTab,
    FactoryTabBulkBatch,
    FactoryTabInput,
    FactoryTabOutput,
    FactoryTabRecord,
    FactoryTabReport,
    FactoryTabWidget,
    ProductionLine,
    ProductionLineAttribute,
    ProductionLineTemplate,
    Shift,
    Attribute,
    DeviceTemplate,
    FailureReason,
)
from .serializers import (
    ContractorSerializer,
    DeviceLogSerializer,
    DeviceLogWriteSerializer,
    DeviceSerializer,
    DeviceWriteSerializer,
    FactoryFullDetailSerializer,
    FactoryDashboardItemSerializer,
    PdfReportTemplateSerializer,
    FactorySerializer,
    FactoryTabInputSerializer,
    FactoryTabOutputSerializer,
    FactoryTabRecordSerializer,
    FactoryTabRecordWriteSerializer,
    FactoryTabReportSerializer,
    FactoryTabWidgetSerializer,
    ParentTabSerializer,
    FactoryTabSerializer,
    FailureReasonSerializer,
    ProductionLineWriteSerializer,
    ShiftSerializer,
    AttributeSerializer,
    DeviceTemplateSerializer,
    ProductionLineTemplateSerializer,
    ProductionLineAttributeSerializer,
)
from .filters import DeviceLogFilter, FactoryTabRecordFilter
from .reports import RANGE_LABELS
from .factory_tabs import (
    build_schema as build_tab_schema,
    formula_variables_for_tab,
    validate_and_compute as validate_and_compute_tab,
    validate_formula_for_tab,
)
from rest_framework.exceptions import PermissionDenied
from accounts.services import get_user_factory, log_activity
from accounts.permissions import (
    HasPermission,
    parse_tab_permission_code,
    require_permission,
    user_has_any_tab_permission,
    user_has_permission,
    user_has_tab_permission,
    user_permissions,
)
from core.pagination import StandardPagination


def _require_tab_perm(request, tab_id, *actions):
    if not user_has_any_tab_permission(request.user, tab_id, *actions):
        raise PermissionDenied("شما به این تب کارخانه دسترسی ندارید.")


def _allowed_tab_ids(user, *actions):
    if user.is_superuser:
        return None
    profile = getattr(user, "profile", None)
    if profile and profile.role == "admin":
        return None
    allowed = set()
    want = set(actions)
    for code in user_permissions(user):
        parsed = parse_tab_permission_code(code)
        if parsed and parsed[1] in want:
            allowed.add(parsed[0])
    return allowed

class FactoryViewSet(viewsets.ModelViewSet):
    serializer_class = FactorySerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    def get_queryset(self):
        factory = get_user_factory(self.request.user)
        qs = Factory.objects.all()
        if factory is not None:
            qs = qs.filter(id=factory.id)
        return qs
    def perform_create(self, serializer):
        obj = serializer.save()
        log_activity(self.request.user, "create", "کارخانه", obj.name, self.request, factory=obj)
    def perform_update(self, serializer):
        obj = serializer.save()
        log_activity(self.request.user, "update", "کارخانه", obj.name, self.request, factory=obj)
    def perform_destroy(self, instance):
        log_activity(self.request.user, "delete", "کارخانه", instance.name, self.request)

class DeviceViewSet(viewsets.ModelViewSet):
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    pagination_class = None
    required_permission = "devices.view"
    action_permissions = {"create": "devices.manage", "update": "devices.manage", "partial_update": "devices.manage", "destroy": "devices.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return DeviceWriteSerializer
        return DeviceSerializer

    def get_queryset(self):
        qs = Device.objects.select_related("line__factory", "template")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(line__factory=factory)
        line = self.request.query_params.get("line")
        if line:
            qs = qs.filter(line_id=line)
        return qs.order_by("line_id", "order", "id")

    def perform_create(self, serializer):
        obj = serializer.save()
        log_activity(self.request.user, "create", "دستگاه", obj.name, self.request, factory=obj.line.factory)

    def perform_update(self, serializer):
        obj = serializer.save()
        log_activity(self.request.user, "update", "دستگاه", obj.name, self.request, factory=obj.line.factory)

    def perform_destroy(self, instance):
        log_activity(self.request.user, "delete", "دستگاه", instance.name, self.request, factory=instance.line.factory)
        instance.delete()

class FailureReasonViewSet(viewsets.ModelViewSet):
    serializer_class = FailureReasonSerializer
    pagination_class = None
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = FailureReason.objects.select_related("tab").order_by("id")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(Q(tab__isnull=True) | Q(tab__factory=factory))
        tab_q = self.request.query_params.get("tab")
        scope_q = self.request.query_params.get("scope")
        if tab_q:
            try:
                tab_id = int(tab_q)
            except (TypeError, ValueError):
                return qs.none()
            if scope_q == "own":
                qs = qs.filter(tab_id=tab_id)
            else:
                tab_obj = FactoryTab.objects.filter(pk=tab_id).first()
                reason_scope = (tab_obj.type_config or {}).get("failure_reason_scope") if tab_obj else "shared_and_own"
                if reason_scope == "own_only":
                    qs = qs.filter(tab_id=tab_id)
                else:
                    qs = qs.filter(Q(tab__isnull=True) | Q(tab_id=tab_id))
        elif scope_q == "shared":
            qs = qs.filter(tab__isnull=True)
        return qs

    def _check_write_perm(self, request, tab_id=None):
        if tab_id is not None:
            try:
                _require_tab_perm(request, int(tab_id), "manage")
                return
            except PermissionDenied:
                if not user_has_permission(request.user, "settings.manage"):
                    raise
                return
        if not user_has_permission(request.user, "settings.manage"):
            raise PermissionDenied("شما مجاز به مدیریت علل خرابی عمومی نیستید.")

    def create(self, request, *args, **kwargs):
        tab_raw = (request.data or {}).get("tab")
        tab_id = tab_raw.get("id") if isinstance(tab_raw, dict) else tab_raw
        self._check_write_perm(request, tab_id if tab_id not in (None, "") else None)
        return super().create(request, *args, **kwargs)

    def update(self, request, *args, **kwargs):
        obj = self.get_object()
        self._check_write_perm(request, obj.tab_id)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        obj = self.get_object()
        self._check_write_perm(request, obj.tab_id)
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        obj = self.get_object()
        self._check_write_perm(request, obj.tab_id)
        return super().destroy(request, *args, **kwargs)

class AttributeViewSet(viewsets.ModelViewSet):
    serializer_class = AttributeSerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    queryset = Attribute.objects.all()

class ProductionLineAttributeViewSet(viewsets.ModelViewSet):
    serializer_class = ProductionLineAttributeSerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    queryset = ProductionLineAttribute.objects.all()

class DeviceTemplateViewSet(viewsets.ModelViewSet):
    serializer_class = DeviceTemplateSerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    queryset = DeviceTemplate.objects.all()

class ProductionLineTemplateViewSet(viewsets.ModelViewSet):
    serializer_class = ProductionLineTemplateSerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    queryset = ProductionLineTemplate.objects.all()

class ProductionLineViewSet(viewsets.ModelViewSet):
    serializer_class = ProductionLineWriteSerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    def get_queryset(self):
        qs = ProductionLine.objects.select_related("factory", "template")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(factory=factory)
        fac = self.request.query_params.get("factory")
        if fac:
            qs = qs.filter(factory_id=fac)
        return qs.order_by("factory_id", "name")

class FactoryDetailViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = FactoryFullDetailSerializer
    pagination_class = None
    required_permission = "factory.view"
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_queryset(self):
        qs = Factory.objects.all().prefetch_related(
            "lines__shifts",
            "contractors",
            "lines__template",
            "lines__devices__template",
            "lines__devices__template__available_attributes",
            "parent_tabs",
            "report_tabs__parent",
            "report_tabs__inputs",
            "report_tabs__outputs",
        )
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(id=factory.id)
        return qs

class ShiftViewSet(viewsets.ModelViewSet):
    serializer_class = ShiftSerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    def get_queryset(self):
        qs = Shift.objects.select_related("line__factory")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(line__factory=factory)
        line_id = self.request.query_params.get("line")
        if line_id:
            qs = qs.filter(line_id=line_id)
        return qs.order_by("line_id", "start_time")
    def perform_create(self, serializer):
        actual_line = serializer.validated_data["line"]
        factory = get_user_factory(self.request.user)
        if factory is not None and actual_line.factory_id != factory.id:
            from django.http import Http404
            raise Http404
        serializer.save()
        log_activity(self.request.user, "create", "شیفت", f"{actual_line.name} - {serializer.instance.name}", self.request, factory=actual_line.factory)
    def perform_update(self, serializer):
        serializer.save()
        log_activity(self.request.user, "update", "شیفت", serializer.instance.name, self.request, factory=serializer.instance.line.factory)
    def perform_destroy(self, instance):
        log_activity(self.request.user, "delete", "شیفت", instance.name, self.request, factory=instance.line.factory)
        instance.delete()

class DeviceLogViewSet(viewsets.ModelViewSet):
    serializer_class = DeviceLogSerializer
    filterset_class = DeviceLogFilter
    pagination_class = StandardPagination
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return DeviceLogWriteSerializer
        return DeviceLogSerializer

    def _check_log_perm(self, request, action_name, tab_id=None):
        legacy_map = {
            "view": ("logs.view", "logs.reports", "reports.view"),
            "create": ("logs.create",),
            "edit": ("logs.edit",),
            "delete": ("logs.delete",),
        }
        if tab_id is not None:
            try:
                _require_tab_perm(request, int(tab_id), action_name)
                return
            except PermissionDenied:
                if not user_has_permission(request.user, legacy_map.get(action_name, ("logs.view",))):
                    raise
                return
        if not user_has_permission(request.user, legacy_map.get(action_name, ("logs.view",))):
            # اگر کاربر به حداقل یک تب توقفاتی دسترسی view داشته باشد، در حالت لیست بدون tab اجازه بده (queryset فیلتر می‌شود)
            if action_name == "view":
                allowed = _allowed_tab_ids(request.user, "view", "reports", "manage", "widgets")
                if allowed is None or len(allowed) > 0:
                    return
            raise PermissionDenied("شما به این بخش دسترسی ندارید.")

    def get_queryset(self):
        qs = DeviceLog.objects.all().select_related(
            "tab", "line__factory", "shift", "device", "failure_cause"
        )
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(line__factory=factory)
        tab_q = self.request.query_params.get("tab")
        if tab_q:
            try:
                tid = int(tab_q)
            except (TypeError, ValueError):
                return qs.none()
            self._check_log_perm(self.request, "view", tab_id=tid)
            qs = qs.filter(tab_id=tid)
            tab_obj = FactoryTab.objects.filter(pk=tid).first()
            allowed_lines = (tab_obj.type_config or {}).get("allowed_line_ids") if tab_obj else None
            if allowed_lines:
                qs = qs.filter(line_id__in=allowed_lines)
        elif self.action == "list":
            self._check_log_perm(self.request, "view", tab_id=None)
            if not user_has_permission(self.request.user, ("logs.view", "logs.reports", "reports.view")):
                allowed = _allowed_tab_ids(self.request.user, "view", "reports", "manage", "widgets")
                if allowed is not None:
                    qs = qs.filter(tab_id__in=allowed)
        return qs

    def get_object(self):
        obj = super().get_object()
        act = "view"
        if self.action in ("update", "partial_update"):
            act = "edit"
        elif self.action == "destroy":
            act = "delete"
        self._check_log_perm(self.request, act, tab_id=obj.tab_id)
        return obj

    def create(self, request, *args, **kwargs):
        tab_raw = (request.data or {}).get("tab")
        tab_id = tab_raw.get("id") if isinstance(tab_raw, dict) else tab_raw
        self._check_log_perm(request, "create", tab_id=int(tab_id) if tab_id not in (None, "") else None)
        return super().create(request, *args, **kwargs)

    def list(self, request, *args, **kwargs):
        from .tab_search import apply_downtime_search

        queryset = self.filter_queryset(self.get_queryset())
        queryset = apply_downtime_search(
            queryset,
            request.query_params.get("search"),
            search_field=request.query_params.get("search_field"),
        )
        page = self.paginate_queryset(queryset)
        if page is not None:
            serializer = self.get_serializer(page, many=True)
            return self.get_paginated_response(serializer.data)
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    def perform_create(self, serializer):
        from .jalali import to_jalali
        extra = {}
        if not serializer.validated_data.get("tab"):
            line = serializer.validated_data.get("line")
            if line is not None:
                default_tab = (
                    FactoryTab.objects.filter(
                        factory_id=line.factory_id, tab_type="downtime", is_active=True
                    )
                    .order_by("order", "id")
                    .first()
                )
                if default_tab is not None:
                    allowed_lines = (default_tab.type_config or {}).get("allowed_line_ids") or []
                    if not allowed_lines or line.id in allowed_lines:
                        extra["tab"] = default_tab
        obj = serializer.save(**extra)
        d_fa = to_jalali(obj.date)
        dev_txt = obj.device.name if obj.device else "کل خط"
        desc = f"ثبت گزارش {obj.line.name} ({d_fa}) — دستگاه: {dev_txt} | کارکرد: {obj.runtime_hours}س | توقف: {obj.downtime_hours}س"
        log_activity(
            self.request.user,
            "create",
            "توقفات خط تولید",
            f"{obj.line.name} - {d_fa}",
            self.request,
            description=desc,
            factory=obj.line.factory,
            details={
                "record_id": obj.id,
                "date_jalali": d_fa,
                "line": obj.line.name,
                "shift": obj.shift.name if obj.shift else "—",
                "device": dev_txt,
                "runtime_hours": obj.runtime_hours,
                "downtime_hours": obj.downtime_hours,
            },
        )

    def perform_update(self, serializer):
        from accounts.services import build_field_diff
        from .jalali import to_jalali
        inst = serializer.instance
        before = {
            "date": to_jalali(inst.date),
            "line": inst.line.name if inst.line else "—",
            "shift": inst.shift.name if inst.shift else "—",
            "device": inst.device.name if inst.device else "کل خط",
            "runtime_hours": inst.runtime_hours,
            "downtime_hours": inst.downtime_hours,
            "failure_cause": inst.failure_cause.title if inst.failure_cause else "—",
            "feed_tonnage": inst.feed_tonnage,
            "product_tonnage": inst.product_tonnage,
        }
        obj = serializer.save()
        after = {
            "date": to_jalali(obj.date),
            "line": obj.line.name if obj.line else "—",
            "shift": obj.shift.name if obj.shift else "—",
            "device": obj.device.name if obj.device else "کل خط",
            "runtime_hours": obj.runtime_hours,
            "downtime_hours": obj.downtime_hours,
            "failure_cause": obj.failure_cause.title if obj.failure_cause else "—",
            "feed_tonnage": obj.feed_tonnage,
            "product_tonnage": obj.product_tonnage,
        }
        diff = build_field_diff(
            before,
            after,
            labels={
                "date": "تاریخ",
                "line": "خط",
                "shift": "شیفت",
                "device": "دستگاه",
                "runtime_hours": "ساعت کارکرد",
                "downtime_hours": "ساعت توقف",
                "failure_cause": "علت توقف",
                "feed_tonnage": "خوراک (تن)",
                "product_tonnage": "محصول (تن)",
            },
        )
        d_fa = to_jalali(obj.date)
        changed = "، ".join(c["field"] for c in diff[:5])
        desc = f"ویرایش توقف {obj.line.name} ({d_fa})" + (f" — تغییرات: {changed}" if changed else "")
        log_activity(
            self.request.user,
            "update",
            "توقفات خط تولید",
            f"{obj.line.name} - {d_fa}",
            self.request,
            description=desc,
            factory=obj.line.factory,
            details={"record_id": obj.id, "date_jalali": d_fa, "changes": diff},
        )

    def perform_destroy(self, instance):
        from .jalali import to_jalali
        d_fa = to_jalali(instance.date)
        dev_txt = instance.device.name if instance.device else "کل خط"
        desc = f"حذف رکورد توقف {instance.line.name} ({d_fa}) — دستگاه: {dev_txt} | توقف: {instance.downtime_hours}س"
        log_activity(
            self.request.user,
            "delete",
            "توقفات خط تولید",
            f"{instance.line.name} - {d_fa}",
            self.request,
            description=desc,
            factory=instance.line.factory,
            details={"record_id": instance.id, "date_jalali": d_fa, "device": dev_txt},
        )
        instance.delete()

@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
@require_permission("lines.view")
def line_attributes_view(request, uid):
    if request.method == "PATCH" and not user_has_permission(
        request.user, "lines.manage"
    ):
        return Response(
            {"detail": "شما اجازه‌ی ویرایش ویژگی‌ها را ندارید."}, status=403
        )
    try:
        line = ProductionLine.objects.select_related("template").get(pk=uid)
    except ProductionLine.DoesNotExist:
        raise Http404
    factory = get_user_factory(request.user)
    if factory is not None and line.factory_id != factory.id:
        raise Http404

    if request.method == "GET":
        defs = (
            [
                {"name": a.name, "unit": a.unit or ""}
                for a in line.template.available_attributes.all()
            ]
            if line.template_id
            else []
        )
        return Response(
            {
                "id": line.id,
                "attributes_values": line.attributes_values or {},
                "attribute_defs": defs,
            }
        )

    values = request.data.get("attributes_values")
    if not isinstance(values, dict):
        return Response(
            {"error": "attributes_values باید یک شیء باشد."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    line.attributes_values = values
    line.save()
    log_activity(
        request.user,
        "update",
        "خط تولید",
        line.name,
        request,
        "ویرایش مقادیر ویژگی‌های فنی",
        factory=line.factory,
    )
    return Response({"ok": True, "attributes_values": line.attributes_values})

@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
@require_permission("devices.view")
def device_attributes_view(request, uid):
    if request.method == "PATCH" and not user_has_permission(
        request.user, "devices.manage"
    ):
        return Response(
            {"detail": "شما اجازه‌ی ویرایش ویژگی‌ها را ندارید."}, status=403
        )
    try:
        device = Device.objects.select_related("template", "line").get(pk=uid)
    except Device.DoesNotExist:
        raise Http404
    factory = get_user_factory(request.user)
    if factory is not None and device.line.factory_id != factory.id:
        raise Http404

    if request.method == "GET":
        defs = (
            [
                {"name": a.name, "unit": a.unit or ""}
                for a in device.template.available_attributes.all()
            ]
            if device.template_id
            else []
        )
        return Response(
            {
                "id": device.id,
                "name": device.name,
                "code": device.code,
                "attributes_values": device.attributes_values or {},
                "attribute_defs": defs,
            }
        )

    values = request.data.get("attributes_values")
    if not isinstance(values, dict):
        return Response(
            {"error": "attributes_values باید یک شیء باشد."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    device.attributes_values = values
    device.save()
    log_activity(
        request.user,
        "update",
        "دستگاه",
        device.name,
        request,
        "ویرایش مقادیر ویژگی‌های فنی",
        factory=device.line.factory,
    )
    return Response({"ok": True, "attributes_values": device.attributes_values})

@api_view(["GET"])
@permission_classes([IsAuthenticated])
@require_permission("reports.view")
def report_ranges_view(request):
    ranges = {k: v for k, v in RANGE_LABELS.items()}
    return Response(ranges)

@api_view(["GET"])
@permission_classes([IsAuthenticated])
@require_permission("reports.view")
def performance_report_view(request):
    # Bypass everything - just generate and return
    from machines.reports import generate_performance_report as gen_report

    range_key = request.query_params.get("range", "30days")
    fmt = request.query_params.get("format", "pdf").lower()
    factory_id = request.query_params.get("factory_id")

    factory = get_user_factory(request.user)
    if factory and not factory_id:
        factory_id = factory.id
    if factory_id:
        if not Factory.objects.filter(id=factory_id).exists():
            raise Http404

    from datetime import datetime

    date_from_o = None
    date_to_o = None
    df = request.query_params.get("date_from")
    dt = request.query_params.get("date_to")
    if df:
        try:
            date_from_o = datetime.strptime(df, "%Y-%m-%d").date()
        except (ValueError, TypeError):
            return Response({"detail": "date_from باید YYYY-MM-DD باشد."}, status=status.HTTP_400_BAD_REQUEST)
    if dt:
        try:
            date_to_o = datetime.strptime(dt, "%Y-%m-%d").date()
        except (ValueError, TypeError):
            return Response({"detail": "date_to باید YYYY-MM-DD باشد."}, status=status.HTTP_400_BAD_REQUEST)
    if fmt not in ("pdf", "excel", "xlsx"):
        return Response({"detail": "format باید pdf یا excel باشد."}, status=status.HTTP_400_BAD_REQUEST)
    if fmt == "xlsx":
        fmt = "excel"

    try:
        buf, ext = gen_report(factory_id, range_key, date_from_o, date_to_o, fmt=fmt)
    except ValueError as e:
        return Response({"detail": str(e)}, status=status.HTTP_400_BAD_REQUEST)
    except Exception as e:  # noqa: BLE001
        import logging
        logging.getLogger("machines").exception("generate_performance_report failed")
        return Response({"detail": "خطا در تولید گزارش."}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    ctype = (
        "application/pdf"
        if fmt == "pdf"
        else "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    fname = f'report_{factory_id or "all"}_{range_key}.{fmt}'
    return FileResponse(buf, as_attachment=True, filename=fname, content_type=ctype)

# ═══════════════════ سیستم آنالیز داینامیک (تعریف‌محور) ═══════════════════

def _get_scoped_line(request, line_id):
    try:
        line = ProductionLine.objects.get(pk=line_id)
    except ProductionLine.DoesNotExist:
        raise Http404
    factory = get_user_factory(request.user)
    if factory is not None and line.factory_id != factory.id:
        raise Http404
    return line

def _error(msg, code=status.HTTP_400_BAD_REQUEST):
    return Response({"errors": {"detail": str(msg)}}, status=code)

class ContractorViewSet(viewsets.ModelViewSet):
    serializer_class = ContractorSerializer
    pagination_class = None
    required_permission = "settings.view"
    action_permissions = {
        "create": "contractor.manage",
        "update": "contractor.manage",
        "partial_update": "contractor.manage",
        "destroy": "contractor.manage",
    }
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_queryset(self):
        qs = Contractor.objects.select_related("factory")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(factory=factory)
        factory_q = self.request.query_params.get("factory")
        if factory_q:
            qs = qs.filter(factory_id=factory_q)
        return qs.order_by("name")

    def perform_create(self, serializer):
        factory = get_user_factory(self.request.user)
        if factory is not None:
            serializer.save(factory=factory)
        else:
            serializer.save()
        log_activity(
            self.request.user,
            "create",
            "پیمانکار",
            serializer.instance.name,
            self.request,
            factory=serializer.instance.factory,
        )

    def perform_update(self, serializer):
        factory = get_user_factory(self.request.user)
        if factory is not None:
            serializer.save(factory=factory)
        else:
            serializer.save()
        log_activity(
            self.request.user,
            "update",
            "پیمانکار",
            serializer.instance.name,
            self.request,
            factory=serializer.instance.factory,
        )

    def perform_destroy(self, instance):
        log_activity(
            self.request.user,
            "delete",
            "پیمانکار",
            instance.name,
            self.request,
            factory=instance.factory,
        )
        instance.delete()

# ── Schema داینامیک فرم Actual Analysis بر اساس Line ──

# ── جزئیات کامل خط تولید: تعریف/ورودی‌ها + دستگاه‌ها (ماشین‌ها) ──

# ── اعتبارسنجی آنی فرمول در ادمین/فرانت ──

# ── مدیریت موقعیت‌های آنالیز یک خط ──

# ── مدیریت تعریف آنالیز خط ──

# ── مدیریت ورودی‌های اضافه ──

# ── مدیریت خروجی‌ها و فرمول‌ها ──

# ═══════════════════ آنالیز داینامیک کارخانه (ورودی/خروجی/فرمول) ═══════════════════

def _get_scoped_factory(request, factory_id):
    try:
        factory = Factory.objects.get(pk=factory_id)
    except Factory.DoesNotExist:
        raise Http404
    scope = get_user_factory(request.user)
    if scope is not None and scope.id != factory.id:
        raise Http404
    return factory

# ═══════════════════ تناژ تحویلی خطوط تولید (تعریف‌محور) ═══════════════════

# ═══════════════════ تب‌های داینامیک کارخانه ═══════════════════

def _get_scoped_tab(request, tab_id):
    try:
        tab = FactoryTab.objects.select_related("factory").get(pk=tab_id)
    except FactoryTab.DoesNotExist:
        raise Http404
    scope = get_user_factory(request.user)
    if scope is not None and scope.id != tab.factory_id:
        raise Http404
    return tab

class ParentTabViewSet(viewsets.ModelViewSet):
    serializer_class = ParentTabSerializer
    pagination_class = None
    action_permissions = {
        "create": "factory-tabs.manage",
        "update": "factory-tabs.manage",
        "partial_update": "factory-tabs.manage",
        "destroy": "factory-tabs.manage",
    }
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_queryset(self):
        qs = ParentTab.objects.select_related("factory")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(factory=factory)
        factory_q = self.request.query_params.get("factory")
        if factory_q:
            qs = qs.filter(factory_id=factory_q)
        active = self.request.query_params.get("active")
        if active == "1":
            qs = qs.filter(is_active=True)
        elif active == "0":
            qs = qs.filter(is_active=False)
        return qs.order_by("factory_id", "order", "id")

    def perform_create(self, serializer):
        factory = get_user_factory(self.request.user)
        if factory is not None:
            serializer.save(factory=factory)
        else:
            serializer.save()
        log_activity(
            self.request.user, "create", "تب مادر",
            f"{serializer.instance.factory.name} - {serializer.instance.name}",
            self.request, factory=serializer.instance.factory,
        )

    def perform_update(self, serializer):
        factory = get_user_factory(self.request.user)
        if factory is not None:
            serializer.save(factory=factory)
        else:
            serializer.save()
        log_activity(
            self.request.user, "update", "تب مادر",
            f"{serializer.instance.factory.name} - {serializer.instance.name}",
            self.request, factory=serializer.instance.factory,
        )

    def perform_destroy(self, instance):
        log_activity(
            self.request.user, "delete", "تب مادر",
            f"{instance.factory.name} - {instance.name}",
            self.request, factory=instance.factory,
        )
        instance.delete()


class FactoryTabViewSet(viewsets.ModelViewSet):
    serializer_class = FactoryTabSerializer
    pagination_class = None
    action_permissions = {
        "create": "factory-tabs.manage",
        "import_json": "factory-tabs.manage",
    }
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_queryset(self):
        qs = FactoryTab.objects.select_related("factory", "parent").prefetch_related(
            "inputs", "outputs"
        )
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(factory=factory)
        factory_q = self.request.query_params.get("factory")
        if factory_q:
            qs = qs.filter(factory_id=factory_q)
        active = self.request.query_params.get("active")
        if active == "1":
            qs = qs.filter(is_active=True)
        elif active == "0":
            qs = qs.filter(is_active=False)
        for_lookup = self.request.query_params.get("for_lookup") in ("1", "true", "yes")
        if self.action == "list" and not for_lookup:
            allowed = _allowed_tab_ids(self.request.user, "view", "manage", "widgets", "reports")
            if allowed is not None:
                qs = qs.filter(id__in=allowed)
        return qs.order_by("factory_id", "order", "id")

    def get_object(self):
        obj = super().get_object()
        if self.action in ("update", "partial_update", "destroy"):
            _require_tab_perm(self.request, obj.id, "manage")
        else:
            _require_tab_perm(self.request, obj.id, "view", "manage", "widgets", "reports")
        return obj

    @action(detail=True, methods=["get"], url_path="formula-vars")
    def formula_vars(self, request, pk=None):
        """متغیرهای مجاز فرمول این تب (شامل ارجاع ورودی/خروجی تب‌های دیگر)."""
        tab = self.get_object()
        return Response(formula_variables_for_tab(tab))

    @action(detail=False, methods=["get"], url_path="card-stats")
    def card_stats(self, request):
        """آمار خلاصه کارت‌های تب بچه (تعداد رکورد و آخرین تاریخ) از طریق ماژول هر نوع تب."""
        from .tab_modules import get_tab_module

        qs = self.get_queryset().filter(is_active=True)
        parent_q = request.query_params.get("parent")
        if parent_q:
            qs = qs.filter(parent_id=parent_q)
        allowed = _allowed_tab_ids(request.user, "view", "manage", "widgets", "reports")
        if allowed is not None:
            qs = qs.filter(id__in=allowed)
        out = {}
        for tab in qs:
            try:
                out[str(tab.id)] = get_tab_module(tab.tab_type).get_card_stats(tab)
            except Exception:  # noqa: BLE001
                out[str(tab.id)] = {"count": 0, "last_date": None}
        return Response(out)

    @action(detail=True, methods=["get"], url_path="export-json")
    def export_json(self, request, pk=None):
        """خروجی ساختار کامل تب (ماژول، تنظیمات، گزارش‌ها، ویجت‌ها و قالب PDF) بدون رکوردها در قالب JSON."""
        from .tab_modules import get_tab_module

        tab = self.get_object()
        module = get_tab_module(tab.tab_type)
        reports = (
            FactoryTabReport.objects.filter(tab=tab)
            .prefetch_related("widgets")
            .order_by("order", "id")
        )
        pdf_tpls = PdfReportTemplate.objects.filter(tab=tab).order_by("-is_default", "id")
        module_data = module.export_module_data(tab)

        payload = {
            "schema": "madan.factory_tab.v2",
            "exported_at": datetime.now().isoformat(timespec="seconds"),
            "source_factory_id": tab.factory_id,
            "source_factory_name": tab.factory.name if tab.factory_id else "",
            "tab": {
                "tab_type": tab.tab_type or "simple",
                "type_config": tab.type_config or {},
                "key": tab.key,
                "name": tab.name,
                "description": tab.description,
                "icon": tab.icon,
                "color": tab.color,
                "record_type": tab.record_type,
                "line_mode": tab.line_mode,
                "contractor_mode": tab.contractor_mode,
                "hour_mode": tab.hour_mode,
                "require_line": tab.require_line,
                "contractor_required": tab.contractor_required,
                "order": tab.order,
                "is_active": tab.is_active,
                "parent_key": tab.parent.key if tab.parent_id else None,
                "parent_name": tab.parent.name if tab.parent_id else None,
            },
            **module_data,
            "reports": [
                {
                    "name": rep.name,
                    "description": rep.description,
                    "is_default": rep.is_default,
                    "order": rep.order,
                    "is_active": rep.is_active,
                    "filters": rep.filters or [],
                    "metrics": rep.metrics or [],
                    "widgets": [
                        {
                            "export_id": w.id,
                            "widget_type": w.widget_type,
                            "title": w.title,
                            "order": w.order,
                            "is_active": w.is_active,
                            "config": w.config or {},
                        }
                        for w in rep.widgets.all().order_by("order", "id")
                    ],
                }
                for rep in reports
            ],
            "pdf_templates": [
                {
                    "title": tpl.title,
                    "subtitle": tpl.subtitle,
                    "selected_widgets": tpl.selected_widgets or [],
                    "include_raw_table": tpl.include_raw_table,
                    "include_charts": tpl.include_charts,
                    "is_default": tpl.is_default,
                    "is_active": tpl.is_active,
                }
                for tpl in pdf_tpls
            ],
        }
        return Response(payload)

    @action(detail=False, methods=["post"], url_path="import-json")
    def import_json(self, request):
        """ایجاد یک تب جدید با تمام ورودی‌ها، خروجی‌ها، گزارش‌ها و ویجت‌ها از فایل JSON (بدون رکوردها)."""
        import copy

        body = request.data if isinstance(request.data, dict) else {}
        raw_payload = body.get("payload") if isinstance(body.get("payload"), dict) else body
        if not isinstance(raw_payload, dict) or not isinstance(raw_payload.get("tab"), dict):
            return _error("ساختار فایل JSON معتبر نیست؛ بخش tab یافت نشد.")

        user_fac = get_user_factory(request.user)
        if user_fac is not None:
            target_factory = user_fac
        else:
            fac_id = body.get("factory")
            if not fac_id:
                return _error("انتخاب کارخانه مقصد الزامی است.")
            try:
                target_factory = Factory.objects.get(pk=int(fac_id))
            except (Factory.DoesNotExist, ValueError, TypeError):
                return _error("کارخانه مقصد یافت نشد.", status.HTTP_404_NOT_FOUND)

        tab_meta = raw_payload["tab"]
        target_key = str(body.get("key") or tab_meta.get("key") or "").strip().replace(" ", "-")
        target_name = str(body.get("name") or tab_meta.get("name") or "").strip()
        if not target_key or not target_name:
            return _error("نام و کلید (key) تب الزامی است.")

        if FactoryTab.objects.filter(factory=target_factory, key=target_key).exists():
            if body.get("auto_rename"):
                base = target_key[:50]
                idx = 2
                while FactoryTab.objects.filter(factory=target_factory, key=f"{base}-{idx}").exists():
                    idx += 1
                target_key = f"{base}-{idx}"
                target_name = f"{target_name} ({idx})"
            else:
                return _error(f"کلید «{target_key}» در کارخانه «{target_factory.name}» قبلاً وجود دارد. کلید دیگری وارد کنید.")

        # Resolve target ParentTab
        target_parent = None
        parent_arg = body.get("parent")
        if parent_arg not in (None, "", "auto"):
            try:
                target_parent = ParentTab.objects.get(pk=int(parent_arg), factory=target_factory)
            except (ParentTab.DoesNotExist, ValueError, TypeError):
                return _error("تب مادر انتخابی متعلق به این کارخانه نیست.")
        elif parent_arg in (None, "auto"):
            if tab_meta.get("parent_key"):
                target_parent = ParentTab.objects.filter(factory=target_factory, key=tab_meta["parent_key"]).first()
            if target_parent is None and tab_meta.get("parent_name"):
                target_parent = ParentTab.objects.filter(factory=target_factory, name=tab_meta["parent_name"]).first()

        valid_line_ids = set(ProductionLine.objects.filter(factory=target_factory).values_list("id", flat=True))
        valid_device_ids = set(Device.objects.filter(line__factory=target_factory).values_list("id", flat=True))

        def _sanitize_conditions(cond):
            c = copy.deepcopy(cond) if isinstance(cond, dict) else {}
            if "line_ids" in c and isinstance(c["line_ids"], list):
                c["line_ids"] = [lid for lid in c["line_ids"] if lid in valid_line_ids]
                if not c["line_ids"]:
                    c.pop("line_ids", None)
            return c

        def _sanitize_widget_config(cfg):
            c = copy.deepcopy(cfg) if isinstance(cfg, dict) else {}
            canvas = c.get("canvas")
            if isinstance(canvas, dict) and canvas.get("line_id") not in valid_line_ids:
                canvas["line_id"] = None
            nodes = c.get("nodes")
            if isinstance(nodes, list):
                for n in nodes:
                    if isinstance(n, dict) and n.get("device_id") not in valid_device_ids:
                        n["device_id"] = None
            return c

        from .tab_modules import get_tab_module, is_valid_tab_type

        target_tab_type = str(tab_meta.get("tab_type") or "simple")
        if not is_valid_tab_type(target_tab_type):
            return _error(f"نوع تب «{target_tab_type}» در این نسخه از سیستم پشتیبانی نمی‌شود.")
        tab_module = get_tab_module(target_tab_type)
        sanitized_type_config = tab_module.sanitize_type_config_for_import(
            tab_meta.get("type_config"), valid_line_ids=valid_line_ids
        )

        with transaction.atomic():
            new_tab = FactoryTab.objects.create(
                factory=target_factory,
                parent=target_parent,
                tab_type=target_tab_type,
                type_config=sanitized_type_config,
                key=target_key,
                name=target_name,
                description=str(tab_meta.get("description") or ""),
                icon=tab_meta.get("icon") or tab_module.default_icon,
                color=tab_meta.get("color") or tab_module.default_color,
                record_type=tab_meta.get("record_type") or "range",
                line_mode=tab_meta.get("line_mode") or "required",
                contractor_mode=tab_meta.get("contractor_mode") or "optional",
                hour_mode=tab_meta.get("hour_mode") or "disabled",
                require_line=bool(tab_meta.get("require_line", True)),
                contractor_required=bool(tab_meta.get("contractor_required", False)),
                order=int(tab_meta.get("order") or 0),
                is_active=bool(tab_meta.get("is_active", True)),
            )

            tab_module.import_module_data(new_tab, raw_payload, valid_line_ids=valid_line_ids)

            widget_id_map = {}
            for r_idx, rep in enumerate(raw_payload.get("reports") or []):
                if not isinstance(rep, dict) or not rep.get("name"):
                    continue
                new_rep = FactoryTabReport.objects.create(
                    factory=target_factory,
                    scope="tab",
                    tab=new_tab,
                    name=str(rep["name"]),
                    description=str(rep.get("description") or ""),
                    is_default=bool(rep.get("is_default", False)),
                    order=int(rep.get("order") if rep.get("order") is not None else r_idx),
                    is_active=bool(rep.get("is_active", True)),
                    filters=rep.get("filters") if isinstance(rep.get("filters"), list) else [],
                    metrics=rep.get("metrics") if isinstance(rep.get("metrics"), list) else [],
                )
                created_widgets = []
                for w_idx, w in enumerate(rep.get("widgets") or []):
                    if not isinstance(w, dict) or not w.get("title") or not w.get("widget_type"):
                        continue
                    cfg = _sanitize_widget_config(w.get("config"))
                    new_w = FactoryTabWidget.objects.create(
                        report=new_rep,
                        widget_type=str(w["widget_type"]),
                        title=str(w["title"]),
                        order=int(w.get("order") if w.get("order") is not None else w_idx),
                        is_active=bool(w.get("is_active", True)),
                        config=cfg,
                    )
                    old_id = w.get("export_id")
                    if old_id is not None:
                        widget_id_map[old_id] = new_w.id
                    created_widgets.append(new_w)

                # Remap layout.parent_id across widgets in this report
                for nw in created_widgets:
                    cfg = nw.config if isinstance(nw.config, dict) else {}
                    layout = cfg.get("layout")
                    if isinstance(layout, dict) and layout.get("parent_id") is not None:
                        old_pid = layout.get("parent_id")
                        if old_pid in widget_id_map:
                            layout["parent_id"] = widget_id_map[old_pid]
                            nw.config = cfg
                            nw.save(update_fields=["config"])
                        else:
                            layout.pop("parent_id", None)
                            nw.config = cfg
                            nw.save(update_fields=["config"])

            for tpl in raw_payload.get("pdf_templates") or []:
                if not isinstance(tpl, dict) or not tpl.get("title"):
                    continue
                sel_ids = [
                    widget_id_map[wid]
                    for wid in (tpl.get("selected_widgets") or [])
                    if wid in widget_id_map
                ]
                PdfReportTemplate.objects.create(
                    factory=target_factory,
                    scope="tab",
                    tab=new_tab,
                    title=str(tpl["title"]),
                    subtitle=str(tpl.get("subtitle") or ""),
                    selected_widgets=sel_ids,
                    include_raw_table=bool(tpl.get("include_raw_table", True)),
                    include_charts=bool(tpl.get("include_charts", True)),
                    is_default=bool(tpl.get("is_default", False)),
                    is_active=bool(tpl.get("is_active", True)),
                )

        log_activity(
            request.user, "create", "تب کارخانه (ایمپورت JSON)",
            f"{target_factory.name} - {new_tab.name}",
            request, factory=target_factory,
        )
        return Response(FactoryTabSerializer(new_tab).data, status=status.HTTP_201_CREATED)

    def perform_create(self, serializer):
        factory = get_user_factory(self.request.user)
        if factory is not None:
            serializer.save(factory=factory)
        else:
            serializer.save()
        log_activity(
            self.request.user, "create", "تب کارخانه",
            f"{serializer.instance.factory.name} - {serializer.instance.name}",
            self.request, factory=serializer.instance.factory,
        )

    def perform_update(self, serializer):
        factory = get_user_factory(self.request.user)
        if factory is not None:
            serializer.save(factory=factory)
        else:
            serializer.save()
        log_activity(
            self.request.user, "update", "تب کارخانه",
            f"{serializer.instance.factory.name} - {serializer.instance.name}",
            self.request, factory=serializer.instance.factory,
        )

    def perform_destroy(self, instance):
        log_activity(
            self.request.user, "delete", "تب کارخانه",
            f"{instance.factory.name} - {instance.name}",
            self.request, factory=instance.factory,
        )
        instance.delete()

class FactoryTabRecordViewSet(viewsets.ModelViewSet):
    serializer_class = FactoryTabRecordSerializer
    filterset_class = FactoryTabRecordFilter
    pagination_class = StandardPagination
    permission_classes = [permissions.IsAuthenticated]

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return FactoryTabRecordWriteSerializer
        return FactoryTabRecordSerializer

    def get_queryset(self):
        qs = FactoryTabRecord.objects.select_related(
            "tab__factory", "line__factory", "contractor"
        ).prefetch_related("tab__inputs", "tab__outputs")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(tab__factory=factory)
        allowed = _allowed_tab_ids(self.request.user, "view")
        if allowed is not None:
            qs = qs.filter(tab_id__in=allowed)
        return qs

    def get_object(self):
        obj = super().get_object()
        if self.action in ("update", "partial_update"):
            _require_tab_perm(self.request, obj.tab_id, "edit")
        elif self.action == "destroy":
            _require_tab_perm(self.request, obj.tab_id, "delete")
        else:
            _require_tab_perm(self.request, obj.tab_id, "view")
        return obj

    @staticmethod
    def _apply_search_from_request(qs, request):
        from .tab_search import apply_tab_search

        return apply_tab_search(
            qs,
            request.query_params.get("search"),
            search_field=request.query_params.get("search_field"),
            tab_id=request.query_params.get("tab"),
        )

    @staticmethod
    def _build_linked_map(records):
        linked_ids = {
            rid
            for rec in records
            for rid in (rec.linked_records or {}).values()
            if isinstance(rid, int)
        }
        if not linked_ids:
            return {}
        return {
            r.id: r
            for r in FactoryTabRecord.objects.filter(id__in=linked_ids).select_related(
                "tab", "line", "contractor"
            )
        }

    @staticmethod
    def _order_for_param(ordering):
        if ordering == "date_asc":
            return ["date_from", "hour", "id"]
        if ordering == "created_desc":
            return ["-created_at", "-id"]
        return ["-date_from", "-hour", "-id"]

    def list(self, request, *args, **kwargs):
        from .serializers import FactoryTabRecordListSerializer

        tab_q = request.query_params.get("tab")
        if tab_q:
            try:
                _require_tab_perm(request, int(tab_q), "view")
            except (TypeError, ValueError):
                pass

        paginate_by = request.query_params.get("paginate_by")
        compact = request.query_params.get("compact") in ("1", "true", "yes")

        if paginate_by != "day" and not compact:
            queryset = self._apply_search_from_request(self.filter_queryset(self.get_queryset()), request)
            page = self.paginate_queryset(queryset)
            if page is not None:
                serializer = self.get_serializer(page, many=True)
                return self.get_paginated_response(serializer.data)
            serializer = self.get_serializer(queryset, many=True)
            return Response(serializer.data)

        base_qs = FactoryTabRecord.objects.select_related("tab", "line", "contractor")
        factory = get_user_factory(request.user)
        if factory is not None:
            base_qs = base_qs.filter(tab__factory=factory)
        allowed = _allowed_tab_ids(request.user, "view")
        if allowed is not None:
            base_qs = base_qs.filter(tab_id__in=allowed)
        qs = self._apply_search_from_request(self.filter_queryset(base_qs), request)
        ordering = request.query_params.get("ordering") or "date_desc"

        if paginate_by != "day":
            # حالت استاندارد سبک (صفحه‌بندی رکوردها برای جدول کامل یا رکوردهای یک روز)
            qs = qs.order_by(*self._order_for_param(ordering))
            page = self.paginate_queryset(qs)
            records = list(page) if page is not None else list(qs)
            serializer = FactoryTabRecordListSerializer(
                records,
                many=True,
                context={
                    "request": request,
                    "linked_map": self._build_linked_map(records),
                    "jalali_cache": {},
                },
            )
            if page is not None:
                return self.get_paginated_response(serializer.data)
            return Response(serializer.data)

        date_asc = ordering == "date_asc"
        distinct_dates = list(
            qs.order_by("date_from" if date_asc else "-date_from")
            .values_list("date_from", flat=True)
            .distinct()
        )

        try:
            page_num = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            page_num = 1
        try:
            days_per_page = int(request.query_params.get("page_size", 100))
        except (TypeError, ValueError):
            days_per_page = 100
        days_per_page = max(1, min(days_per_page, 366))

        total_days = len(distinct_dates)
        start = (page_num - 1) * days_per_page
        end = start + days_per_page
        page_dates = distinct_dates[start:end]

        if page_dates:
            records = list(qs.filter(date_from__in=page_dates).order_by(*self._order_for_param(ordering)))
        else:
            records = []

        serializer = FactoryTabRecordListSerializer(
            records,
            many=True,
            context={
                "request": request,
                "linked_map": self._build_linked_map(records),
                "jalali_cache": {},
            },
        )
        total_records = qs.count()
        return Response({
            "count": total_days,
            "total_records": total_records,
            "next": "next" if end < total_days else None,
            "previous": "prev" if page_num > 1 else None,
            "results": serializer.data,
        })

    @action(detail=False, methods=["get"], url_path="daily-summary")
    def daily_summary(self, request):
        """خلاصه آماری روزانه فوق‌سریع برای صفحه‌بندی بر اساس روز (بدون انتقال کل ردیف‌های فرزند)."""
        base_qs = FactoryTabRecord.objects.all()
        factory = get_user_factory(request.user)
        if factory is not None:
            base_qs = base_qs.filter(tab__factory=factory)
        qs = self._apply_search_from_request(self.filter_queryset(base_qs), request)

        tab_param = request.query_params.get("tab")
        numeric_input_keys = None
        if tab_param:
            try:
                numeric_input_keys = set(
                    FactoryTabInput.objects.filter(
                        tab_id=int(tab_param), input_type="number"
                    ).values_list("key", flat=True)
                )
            except (TypeError, ValueError):
                numeric_input_keys = None

        def _acc(bucket, key, val):
            st = bucket.get(key)
            if st is None:
                bucket[key] = {"sum": val, "count": 1, "min": val, "max": val, "last": val}
            else:
                st["sum"] += val
                st["count"] += 1
                if val < st["min"]:
                    st["min"] = val
                if val > st["max"]:
                    st["max"] = val
                st["last"] = val

        def _finalize(bucket):
            return {
                k: {
                    "sum": round(st["sum"], 4),
                    "avg": round(st["sum"] / st["count"], 4) if st["count"] else 0,
                    "min": round(st["min"], 4),
                    "max": round(st["max"], 4),
                    "last": round(st["last"], 4),
                    "count": st["count"],
                }
                for k, st in bucket.items()
            }

        days_map = {}
        overall_out = {}
        overall_in = {}
        total_records = 0

        rows_iter = (
            qs.order_by("date_from", "hour", "id")
            .values_list("date_from", "inputs", "outputs", "hour", "line__name", "contractor__name")
            .iterator(chunk_size=2000)
        )

        for d_from, inputs, outputs, hour, line_name, contractor_name in rows_iter:
            total_records += 1
            d_key = d_from.isoformat() if d_from else "unknown"
            g = days_map.get(d_key)
            if g is None:
                g = {
                    "date": d_key,
                    "record_count": 0,
                    "error_count": 0,
                    "single_hour": hour.strftime("%H:%M") if hour else "",
                    "line_names": [],
                    "_lines": set(),
                    "contractor_names": [],
                    "_contractors": set(),
                    "_out": {},
                    "_in": {},
                }
                days_map[d_key] = g

            g["record_count"] += 1
            if g["record_count"] > 1:
                g["single_hour"] = ""
            if line_name and line_name not in g["_lines"]:
                g["_lines"].add(line_name)
                g["line_names"].append(line_name)
            if contractor_name and contractor_name not in g["_contractors"]:
                g["_contractors"].add(contractor_name)
                g["contractor_names"].append(contractor_name)

            if isinstance(outputs, dict):
                has_err = False
                for ok, ov in outputs.items():
                    if isinstance(ov, str):
                        has_err = True
                    elif isinstance(ov, (int, float)) and not isinstance(ov, bool):
                        fv = float(ov)
                        _acc(g["_out"], ok, fv)
                        _acc(overall_out, ok, fv)
                if has_err:
                    g["error_count"] += 1

            if isinstance(inputs, dict):
                keys_to_scan = numeric_input_keys if numeric_input_keys is not None else inputs.keys()
                for ik in keys_to_scan:
                    iv = inputs.get(ik)
                    if isinstance(iv, bool) or iv is None or iv == "":
                        continue
                    try:
                        fv = float(iv)
                    except (TypeError, ValueError):
                        continue
                    _acc(g["_in"], ik, fv)
                    _acc(overall_in, ik, fv)

        ordering = request.query_params.get("ordering") or "date_desc"
        date_asc = ordering == "date_asc"
        sorted_keys = sorted(days_map.keys(), reverse=not date_asc)

        try:
            page_num = max(1, int(request.query_params.get("page", 1)))
        except (TypeError, ValueError):
            page_num = 1
        try:
            days_per_page = int(request.query_params.get("page_size", 100))
        except (TypeError, ValueError):
            days_per_page = 100
        days_per_page = max(1, min(days_per_page, 366))

        total_days = len(sorted_keys)
        start = (page_num - 1) * days_per_page
        end = start + days_per_page
        page_keys = sorted_keys[start:end]

        results = []
        for dk in page_keys:
            g = days_map[dk]
            results.append({
                "date": g["date"],
                "record_count": g["record_count"],
                "error_count": g["error_count"],
                "single_hour": g["single_hour"],
                "line_names": g["line_names"],
                "contractor_names": g["contractor_names"],
                "outputs": _finalize(g["_out"]),
                "inputs": _finalize(g["_in"]),
            })

        return Response({
            "count": total_days,
            "total_records": total_records,
            "overall": {
                "outputs": _finalize(overall_out),
                "inputs": _finalize(overall_in),
            },
            "results": results,
        })

    def _prepare_record_fields(
        self,
        tab,
        data,
        request=None,
        lines_by_id=None,
        contractors_by_id=None,
        batch_cache=None,
    ):
        from .factory_tabs import (
            build_cross_context,
            validate_and_compute as _vtc,
            validate_linked_records as _validate_linked,
        )

        if not isinstance(data, dict):
            raise ValueError("ساختار ردیف باید یک شیء باشد.")

        line = None
        line_mode = getattr(
            tab,
            "line_mode",
            "required" if getattr(tab, "require_line", True) else "optional",
        )
        line_id = data.get("line_id") or data.get("line")
        if isinstance(line_id, dict):
            line_id = line_id.get("id")
        if line_mode == "disabled":
            line = None
        elif line_id:
            if lines_by_id is not None:
                try:
                    lid = int(line_id)
                except (TypeError, ValueError):
                    raise ValueError("شناسه خط تولید نامعتبر است.")
                line = lines_by_id.get(lid)
                if line is None:
                    raise ValueError("خط تولید باید متعلق به کارخانه‌ی همین تب باشد.")
            else:
                line = _get_scoped_line(request, line_id)
                if line.factory_id != tab.factory_id:
                    raise ValueError("خط تولید باید متعلق به کارخانه‌ی همین تب باشد.")
        elif line_mode == "required":
            raise ValueError("انتخاب خط تولید برای این تب الزامی است.")

        raw_from = data.get("date_from") or data.get("date")
        raw_to = data.get("date_to") or data.get("date")
        if not raw_from or not raw_to:
            raise ValueError("تاریخ شروع و پایان (بازه) الزامی است.")
        try:
            date_from = datetime.strptime(str(raw_from), "%Y-%m-%d").date()
            date_to = datetime.strptime(str(raw_to), "%Y-%m-%d").date()
        except ValueError:
            raise ValueError("فرمت تاریخ باید YYYY-MM-DD باشد.")
        if date_to < date_from:
            raise ValueError("تاریخ پایان بازه نمی‌تواند قبل از شروع باشد.")

        hour = None
        hour_mode = getattr(
            tab,
            "hour_mode",
            "required" if getattr(tab, "record_type", "range") == "daily" else "disabled",
        )
        if hour_mode != "disabled":
            raw_hour = data.get("hour")
            if not raw_hour and hour_mode == "required":
                raise ValueError("ساعت ثبت برای این تب الزامی است.")
            if raw_hour:
                try:
                    hour = datetime.strptime(str(raw_hour)[:5], "%H:%M").time()
                except ValueError:
                    raise ValueError("فرمت ساعت باید HH:MM باشد.")

        if tab.record_type == "daily":
            date_from = date_to = date_from

        contractor = None
        contractor_mode = getattr(
            tab,
            "contractor_mode",
            "required" if getattr(tab, "contractor_required", False) else "optional",
        )
        contractor_id = data.get("contractor_id") or data.get("contractor")
        if isinstance(contractor_id, dict):
            contractor_id = contractor_id.get("id")
        if contractor_mode == "disabled":
            contractor = None
        elif contractor_id:
            if contractors_by_id is not None:
                try:
                    cid = int(contractor_id)
                except (TypeError, ValueError):
                    raise ValueError("شناسه پیمانکار نامعتبر است.")
                contractor = contractors_by_id.get(cid)
            else:
                contractor = Contractor.objects.filter(
                    pk=contractor_id, factory=tab.factory_id
                ).first()
            if contractor is None:
                raise ValueError("پیمانکار انتخاب‌شده متعلق به کارخانه‌ی همین تب نیست.")
        elif contractor_mode == "required":
            raise ValueError("انتخاب پیمانکار برای این تب الزامی است.")

        raw_linked = data.get("linked_records")
        if raw_linked is None:
            raw_linked = data.get("linked")
        norm_map = batch_cache["other_tab_map"] if batch_cache is not None else None
        linked_records = _validate_linked(tab, raw_linked, norm_map=norm_map)

        if batch_cache is not None and not batch_cache["uses_direct_cross"]:
            cross_ctx = {}
        elif batch_cache is not None:
            cache_key = (
                date_from,
                date_to,
                getattr(line, "id", None),
                tuple(sorted(linked_records.items())),
            )
            cross_ctx_cache = batch_cache["cross_ctx_cache"]
            if cache_key not in cross_ctx_cache:
                cross_ctx_cache[cache_key] = build_cross_context(
                    tab, date_from, date_to, line, linked_records=linked_records
                )
            cross_ctx = cross_ctx_cache[cache_key]
        else:
            cross_ctx = build_cross_context(
                tab, date_from, date_to, line, linked_records=linked_records
            )

        inputs, outputs = _vtc(
            tab,
            data,
            line=line,
            cross_ctx=cross_ctx,
            contractor=contractor,
            date_from=date_from,
            date_to=date_to,
            hour=hour,
            batch_cache=batch_cache,
        )
        return line, contractor, date_from, date_to, hour, inputs, outputs, linked_records

    def _make_record(self, request, action="create"):
        data = request.data
        tab_id = data.get("tab") or data.get("tab_id")
        if isinstance(tab_id, dict):
            tab_id = tab_id.get("id")
        if not tab_id:
            raise ValueError("تب (tab) الزامی است.")
        tab = _get_scoped_tab(request, tab_id)
        _require_tab_perm(request, tab.id, action)
        (
            line,
            contractor,
            date_from,
            date_to,
            hour,
            inputs,
            outputs,
            linked_records,
        ) = self._prepare_record_fields(tab, data, request=request)
        return tab, line, contractor, date_from, date_to, hour, inputs, outputs, linked_records

    @action(detail=False, methods=["post"], url_path="bulk")
    def bulk_create(self, request):
        """ثبت دسته‌ای سریع رکوردهای یک تب در یک درخواست و یک تراکنش دیتابیس."""
        from .factory_tabs import prepare_tab_compute_cache

        data = request.data or {}
        tab_id = data.get("tab") or data.get("tab_id")
        if isinstance(tab_id, dict):
            tab_id = tab_id.get("id")
        if not tab_id:
            return _error("تب (tab) الزامی است.")
        tab = _get_scoped_tab(request, tab_id)
        _require_tab_perm(request, tab.id, "bulk")

        rows = data.get("rows")
        if not isinstance(rows, list) or not rows:
            return _error("لیست rows باید غیرخالی باشد.")
        if len(rows) > 2000:
            return _error("در هر درخواست حداکثر ۲۰۰۰ رکورد قابل ثبت است.")

        lines_by_id = {
            l.id: l for l in ProductionLine.objects.filter(factory_id=tab.factory_id)
        }
        contractors_by_id = {
            c.id: c for c in Contractor.objects.filter(factory_id=tab.factory_id)
        }
        batch_cache = prepare_tab_compute_cache(tab)
        user = request.user if hasattr(request, "user") else None

        to_create = []
        create_indices = []
        results = [None] * len(rows)

        for idx, row_data in enumerate(rows):
            try:
                (
                    line,
                    contractor,
                    date_from,
                    date_to,
                    hour,
                    inputs,
                    outputs,
                    linked_records,
                ) = self._prepare_record_fields(
                    tab,
                    row_data,
                    lines_by_id=lines_by_id,
                    contractors_by_id=contractors_by_id,
                    batch_cache=batch_cache,
                )
            except ValueError as e:
                results[idx] = {"index": idx, "ok": False, "error": str(e)}
                continue

            to_create.append(
                FactoryTabRecord(
                    tab=tab,
                    line=line,
                    contractor=contractor,
                    date_from=date_from,
                    date_to=date_to,
                    hour=hour,
                    inputs=inputs,
                    outputs=outputs,
                    linked_records=linked_records,
                    note=(row_data.get("note") or "") if isinstance(row_data, dict) else "",
                    created_by=user,
                )
            )
            create_indices.append(idx)

        batch_id_out = None
        if to_create:
            raw_source = str(data.get("source") or "manual").strip().lower()
            source = "excel" if raw_source == "excel" else "manual"
            batch_label = str(data.get("batch_label") or "").strip()[:200]
            raw_batch_id = data.get("batch_id")
            dates_from = [r.date_from for r in to_create if r.date_from]
            dates_to = [r.date_to for r in to_create if r.date_to]
            min_date = min(dates_from) if dates_from else None
            max_date = max(dates_to) if dates_to else None

            with transaction.atomic():
                batch = None
                if raw_batch_id:
                    try:
                        batch = FactoryTabBulkBatch.objects.select_for_update().get(
                            pk=int(raw_batch_id), tab=tab
                        )
                    except (FactoryTabBulkBatch.DoesNotExist, TypeError, ValueError):
                        batch = None
                if batch is None:
                    batch = FactoryTabBulkBatch.objects.create(
                        tab=tab,
                        created_by=user if getattr(user, "is_authenticated", False) else None,
                        source=source,
                        label=batch_label,
                        initial_count=len(to_create),
                        date_from=min_date,
                        date_to=max_date,
                    )
                else:
                    batch.initial_count = (batch.initial_count or 0) + len(to_create)
                    if min_date and (batch.date_from is None or min_date < batch.date_from):
                        batch.date_from = min_date
                    if max_date and (batch.date_to is None or max_date > batch.date_to):
                        batch.date_to = max_date
                    if batch_label and not batch.label:
                        batch.label = batch_label
                    batch.save(update_fields=["initial_count", "date_from", "date_to", "label"])

                for obj in to_create:
                    obj.bulk_batch = batch
                created = FactoryTabRecord.objects.bulk_create(to_create, batch_size=500)
                batch_id_out = batch.id
                for idx, obj in zip(create_indices, created):
                    results[idx] = {"index": idx, "ok": True, "id": obj.id}
                log_activity(
                    request.user,
                    "create",
                    "رکورد تب (گروهی)",
                    f"{tab.name} — {len(created)} رکورد",
                    request,
                    description=f"ثبت گروهی {len(created)} رکورد در تب «{tab.name}» (ناموفق: {len(rows) - len(created)})",
                    factory=tab.factory,
                    details={
                        "tab": tab.name,
                        "batch_id": batch.id,
                        "created_count": len(created),
                        "failed_count": len(rows) - len(created),
                    },
                )

        created_count = len(to_create)
        failed_count = len(rows) - created_count
        http_status = status.HTTP_201_CREATED if created_count > 0 else status.HTTP_200_OK
        return Response(
            {
                "batch_id": batch_id_out,
                "created_count": created_count,
                "failed_count": failed_count,
                "results": results,
            },
            status=http_status,
        )

    @action(detail=False, methods=["get"], url_path="bulk-batches")
    def bulk_batches(self, request):
        """فهرست دسته‌های ثبت گروهی فعال برای یک تب."""
        from django.utils import timezone as dj_tz
        from .jalali import to_jalali

        tab_id = request.query_params.get("tab") or request.query_params.get("tab_id")
        if not tab_id:
            return _error("تب (tab) الزامی است.")
        tab = _get_scoped_tab(request, tab_id)
        _require_tab_perm(request, tab.id, "view")

        qs = (
            FactoryTabBulkBatch.objects.filter(tab=tab)
            .select_related("created_by")
            .annotate(remaining_count=Count("records"))
            .filter(remaining_count__gt=0)
            .order_by("-created_at", "-id")[:100]
        )

        items = []
        for b in qs:
            local_dt = dj_tz.localtime(b.created_at) if b.created_at else None
            u = b.created_by
            user_name = ""
            if u:
                full = f"{u.first_name or ''} {u.last_name or ''}".strip()
                user_name = full or u.username
            items.append(
                {
                    "id": b.id,
                    "source": b.source,
                    "label": b.label or "",
                    "initial_count": b.initial_count,
                    "remaining_count": b.remaining_count,
                    "date_from": b.date_from.isoformat() if b.date_from else None,
                    "date_to": b.date_to.isoformat() if b.date_to else None,
                    "date_from_jalali": to_jalali(b.date_from) if b.date_from else "",
                    "date_to_jalali": to_jalali(b.date_to) if b.date_to else "",
                    "created_at": b.created_at.isoformat() if b.created_at else None,
                    "created_at_jalali": to_jalali(local_dt) if local_dt else "",
                    "created_time": local_dt.strftime("%H:%M") if local_dt else "",
                    "created_by_name": user_name,
                }
            )
        return Response({"results": items, "count": len(items)})

    @action(detail=False, methods=["post"], url_path="delete-bulk-batch")
    def delete_bulk_batch(self, request):
        """حذف کامل رکوردهای یک دسته ثبت گروهی (یا آخرین دسته ثبت گروهی)."""
        data = request.data or {}
        tab_id = data.get("tab") or data.get("tab_id")
        if isinstance(tab_id, dict):
            tab_id = tab_id.get("id")
        if not tab_id:
            return _error("تب (tab) الزامی است.")
        tab = _get_scoped_tab(request, tab_id)
        _require_tab_perm(request, tab.id, "delete")

        raw_batch_id = data.get("batch_id")
        with transaction.atomic():
            if not raw_batch_id or str(raw_batch_id) == "latest":
                batch = (
                    FactoryTabBulkBatch.objects.filter(tab=tab)
                    .annotate(remaining_count=Count("records"))
                    .filter(remaining_count__gt=0)
                    .order_by("-created_at", "-id")
                    .first()
                )
            else:
                try:
                    batch = FactoryTabBulkBatch.objects.filter(
                        tab=tab, pk=int(raw_batch_id)
                    ).first()
                except (TypeError, ValueError):
                    return _error("شناسه دسته نامعتبر است.")

            if batch is None:
                return _error("دسته ثبت گروهی یافت نشد.", code=status.HTTP_404_NOT_FOUND)

            bid = batch.id
            rec_qs = FactoryTabRecord.objects.filter(tab=tab, bulk_batch=batch)
            deleted_count = rec_qs.count()
            rec_qs.delete()
            batch.delete()

            log_activity(
                request.user,
                "delete",
                "حذف ثبت گروهی رکوردها",
                f"{tab.name} — {deleted_count} رکورد",
                request,
                description=f"حذف دسته ثبت گروهی #{bid} شامل {deleted_count} رکورد در تب «{tab.name}»",
                factory=tab.factory,
                details={
                    "tab": tab.name,
                    "batch_id": bid,
                    "deleted_count": deleted_count,
                },
            )

        return Response({"batch_id": bid, "deleted_count": deleted_count})

    @action(detail=False, methods=["get"], url_path="matching-ids")
    def matching_ids(self, request):
        """بازگرداندن شناسه تمام رکوردهای منطبق با فیلترها و جستجوی فعلی در تمام صفحات."""
        tab_id = request.query_params.get("tab") or request.query_params.get("tab_id")
        if not tab_id:
            return _error("تب (tab) الزامی است.")
        tab = _get_scoped_tab(request, tab_id)
        _require_tab_perm(request, tab.id, "view")

        base_qs = FactoryTabRecord.objects.filter(tab=tab)
        qs = self._apply_search_from_request(self.filter_queryset(base_qs), request)
        ordering = request.query_params.get("ordering") or "date_desc"
        ids = list(qs.order_by(*self._order_for_param(ordering)).values_list("id", flat=True))
        return Response({"count": len(ids), "ids": ids})

    @action(detail=False, methods=["post"], url_path="bulk-delete")
    def bulk_delete(self, request):
        """حذف گروهی رکوردهای انتخاب‌شده یک تب در یک تراکنش."""
        data = request.data or {}
        tab_id = data.get("tab") or data.get("tab_id")
        if isinstance(tab_id, dict):
            tab_id = tab_id.get("id")
        if not tab_id:
            return _error("تب (tab) الزامی است.")
        tab = _get_scoped_tab(request, tab_id)
        _require_tab_perm(request, tab.id, "delete")

        raw_ids = data.get("ids")
        if not isinstance(raw_ids, list) or not raw_ids:
            return _error("حداقل یک رکورد برای حذف انتخاب کنید.")
        clean_ids = []
        seen = set()
        for x in raw_ids:
            try:
                ix = int(x)
            except (TypeError, ValueError):
                continue
            if ix not in seen:
                seen.add(ix)
                clean_ids.append(ix)
        if not clean_ids:
            return _error("شناسه معتبری برای حذف ارسال نشده است.")

        deleted_count = 0
        with transaction.atomic():
            for start in range(0, len(clean_ids), 500):
                chunk = clean_ids[start : start + 500]
                qs = FactoryTabRecord.objects.filter(tab=tab, id__in=chunk)
                cnt = qs.count()
                if cnt:
                    qs.delete()
                    deleted_count += cnt

            FactoryTabBulkBatch.objects.filter(tab=tab).annotate(
                rem=Count("records")
            ).filter(rem=0).delete()

            if deleted_count > 0:
                log_activity(
                    request.user,
                    "delete",
                    "حذف گروهی رکوردها",
                    f"{tab.name} — {deleted_count} رکورد",
                    request,
                    description=f"حذف گروهی {deleted_count} رکورد انتخاب‌شده در تب «{tab.name}»",
                    factory=tab.factory,
                    details={
                        "tab": tab.name,
                        "deleted_count": deleted_count,
                    },
                )

        return Response({"deleted_count": deleted_count})

    @action(detail=False, methods=["post"], url_path="bulk-recompute")
    def bulk_recompute(self, request):
        """بازخوانی و بروزرسانی خروجی‌های رکوردهای انتخاب‌شده یا یک بازه زمانی."""
        from datetime import date as _dt_date
        from .factory_tabs import build_cross_context, prepare_tab_compute_cache, validate_and_compute

        data = request.data or {}
        tab_id = data.get("tab") or data.get("tab_id")
        if isinstance(tab_id, dict):
            tab_id = tab_id.get("id")
        if not tab_id:
            return _error("تب (tab) الزامی است.")
        tab = _get_scoped_tab(request, tab_id)
        _require_tab_perm(request, tab.id, "edit")

        ids = data.get("ids")
        date_from_raw = data.get("date_from")
        date_to_raw = data.get("date_to")
        line_id = data.get("line")
        contractor_id = data.get("contractor")

        has_ids = isinstance(ids, list) and len(ids) > 0
        has_dates = bool(date_from_raw or date_to_raw)
        if not has_ids and not has_dates:
            return _error("لطفاً حداقل یک رکورد انتخاب کنید یا بازه تاریخ مشخص نمایید.")

        qs = (
            FactoryTabRecord.objects.filter(tab=tab)
            .select_related("line", "contractor")
            .order_by("date_from", "hour", "id")
        )
        if has_ids:
            try:
                clean_ids = [int(x) for x in ids]
            except (TypeError, ValueError):
                return _error("شناسه رکوردها نامعتبر است.")
            qs = qs.filter(id__in=clean_ids)
        if date_from_raw:
            try:
                df = _dt_date.fromisoformat(str(date_from_raw).strip()[:10])
            except ValueError:
                return _error("فرمت date_from نامعتبر است.")
            qs = qs.filter(date_from__gte=df)
        if date_to_raw:
            try:
                dt = _dt_date.fromisoformat(str(date_to_raw).strip()[:10])
            except ValueError:
                return _error("فرمت date_to نامعتبر است.")
            qs = qs.filter(date_from__lte=dt)
        if line_id:
            qs = qs.filter(line_id=line_id)
        if contractor_id:
            qs = qs.filter(contractor_id=contractor_id)

        records = list(qs[:5000])
        if not records:
            return Response(
                {"updated_count": 0, "failed_count": 0, "total_matched": 0, "errors": []},
                status=status.HTTP_200_OK,
            )

        batch_cache = prepare_tab_compute_cache(tab)
        uses_direct_cross = batch_cache["uses_direct_cross"]
        cross_ctx_cache = batch_cache["cross_ctx_cache"]

        to_update = []
        errors = []
        for rec in records:
            if uses_direct_cross:
                cache_key = (
                    rec.date_from,
                    rec.date_to,
                    rec.line_id,
                    tuple(sorted((rec.linked_records or {}).items())),
                )
                if cache_key not in cross_ctx_cache:
                    cross_ctx_cache[cache_key] = build_cross_context(
                        tab, rec.date_from, rec.date_to, rec.line, linked_records=rec.linked_records
                    )
                cross_ctx = cross_ctx_cache[cache_key]
            else:
                cross_ctx = {}

            try:
                _, new_outputs = validate_and_compute(
                    tab,
                    {"inputs": rec.inputs or {}},
                    line=rec.line,
                    cross_ctx=cross_ctx,
                    contractor=rec.contractor,
                    date_from=rec.date_from,
                    date_to=rec.date_to,
                    hour=rec.hour,
                    batch_cache=batch_cache,
                )
            except ValueError as e:
                errors.append(
                    {
                        "id": rec.id,
                        "date_from": rec.date_from.isoformat() if rec.date_from else "",
                        "error": str(e),
                    }
                )
                continue

            rec.outputs = new_outputs
            to_update.append(rec)

        if to_update:
            with transaction.atomic():
                FactoryTabRecord.objects.bulk_update(to_update, ["outputs"], batch_size=500)
                log_activity(
                    request.user,
                    "update",
                    "بروزرسانی خروجی رکوردها",
                    f"{tab.name} — {len(to_update)} رکورد",
                    request,
                    description=f"محاسبه و بروزرسانی مجدد خروجی {len(to_update)} رکورد در تب «{tab.name}»",
                    factory=tab.factory,
                    details={
                        "tab": tab.name,
                        "updated_count": len(to_update),
                        "failed_count": len(errors),
                    },
                )

        return Response(
            {
                "updated_count": len(to_update),
                "failed_count": len(errors),
                "total_matched": len(records),
                "errors": errors[:50],
            },
            status=status.HTTP_200_OK,
        )

    def create(self, request, *args, **kwargs):
        try:
            (tab, line, contractor, date_from, date_to, hour, inputs, outputs,
             linked_records) = self._make_record(request)
        except ValueError as e:
            return _error(e)
        obj = FactoryTabRecord.objects.create(
            tab=tab,
            line=line,
            contractor=contractor,
            date_from=date_from,
            date_to=date_to,
            hour=hour,
            inputs=inputs,
            outputs=outputs,
            linked_records=linked_records,
            note=request.data.get("note", ""),
            created_by=request.user if hasattr(request, "user") else None,
        )
        from .jalali import to_jalali
        d1_fa = to_jalali(date_from)
        d2_fa = to_jalali(date_to)
        date_txt = d1_fa if d1_fa == d2_fa else f"{d1_fa} تا {d2_fa}"
        in_labels = {inp.key: inp.name for inp in tab.inputs.all()}
        preview_pairs = [
            f"{in_labels.get(k, k)}: {v}"
            for k, v in list((inputs or {}).items())[:4]
            if v not in (None, "")
        ]
        meta_parts = [p for p in [line.name if line else "", contractor.name if contractor else "", f"ساعت {hour.strftime('%H:%M')}" if hour else ""] if p]
        desc = f"ثبت رکورد #{obj.id} در «{tab.name}» ({date_txt})"
        if meta_parts:
            desc += " · " + " / ".join(meta_parts)
        if preview_pairs:
            desc += " — " + "، ".join(preview_pairs)
        log_activity(
            request.user, "create", "رکورد تب",
            f"{tab.name} — {date_txt}",
            request,
            description=desc,
            factory=tab.factory,
            details={
                "record_id": obj.id,
                "tab": tab.name,
                "date_jalali": date_txt,
                "line": line.name if line else None,
                "contractor": contractor.name if contractor else None,
                "inputs": {in_labels.get(k, k): v for k, v in (inputs or {}).items() if v not in (None, "")},
            },
        )
        return Response(FactoryTabRecordSerializer(obj).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        from accounts.services import build_field_diff
        from .jalali import to_jalali
        instance = self.get_object()
        old_inputs = dict(instance.inputs or {})
        old_meta = {
            "__date_from": to_jalali(instance.date_from),
            "__date_to": to_jalali(instance.date_to),
            "__line": instance.line.name if instance.line else "—",
            "__contractor": instance.contractor.name if instance.contractor else "—",
            "__hour": instance.hour.strftime("%H:%M") if instance.hour else "—",
            "__note": instance.note or "",
        }
        try:
            (tab, line, contractor, date_from, date_to, hour, inputs, outputs,
             linked_records) = self._make_record(request, action="edit")
        except ValueError as e:
            return _error(e)
        instance.tab = tab
        instance.line = line
        instance.contractor = contractor
        instance.date_from = date_from
        instance.date_to = date_to
        instance.hour = hour
        instance.inputs = inputs
        instance.outputs = outputs
        instance.linked_records = linked_records
        if request.data.get("note") is not None:
            instance.note = request.data.get("note", "")
        instance.save()

        in_labels = {inp.key: inp.name for inp in tab.inputs.all()}
        labels = {
            "__date_from": "از تاریخ",
            "__date_to": "تا تاریخ",
            "__line": "خط",
            "__contractor": "پیمانکار",
            "__hour": "ساعت",
            "__note": "یادداشت",
            **in_labels,
        }
        new_meta = {
            "__date_from": to_jalali(date_from),
            "__date_to": to_jalali(date_to),
            "__line": line.name if line else "—",
            "__contractor": contractor.name if contractor else "—",
            "__hour": hour.strftime("%H:%M") if hour else "—",
            "__note": instance.note or "",
        }
        diff = build_field_diff({**old_meta, **old_inputs}, {**new_meta, **(inputs or {})}, labels=labels)
        d1_fa = to_jalali(date_from)
        d2_fa = to_jalali(date_to)
        date_txt = d1_fa if d1_fa == d2_fa else f"{d1_fa} تا {d2_fa}"
        changed_summary = "، ".join(f"{c['field']}: {c['old']} ← {c['new']}" for c in diff[:3])
        desc = f"ویرایش رکورد #{instance.id} در «{tab.name}» ({date_txt})"
        if changed_summary:
            desc += f" — {changed_summary}"
            if len(diff) > 3:
                desc += f" و {len(diff) - 3} مورد دیگر"
        log_activity(
            request.user, "update", "رکورد تب",
            f"{tab.name} — {date_txt}",
            request,
            description=desc,
            factory=tab.factory,
            details={
                "record_id": instance.id,
                "tab": tab.name,
                "date_jalali": date_txt,
                "changes": diff,
            },
        )
        return Response(FactoryTabRecordSerializer(instance).data)

    def partial_update(self, request, *args, **kwargs):
        return self.update(request, *args, **kwargs)

    def perform_destroy(self, instance):
        from .jalali import to_jalali
        d_fa = to_jalali(instance.date_from)
        in_labels = {inp.key: inp.name for inp in instance.tab.inputs.all()}
        desc = f"حذف رکورد #{instance.id} از تب «{instance.tab.name}» ({d_fa})"
        if instance.line:
            desc += f" · خط: {instance.line.name}"
        log_activity(
            self.request.user, "delete", "رکورد تب",
            f"{instance.tab.name} — {d_fa}",
            self.request,
            description=desc,
            factory=instance.tab.factory,
            details={
                "record_id": instance.id,
                "tab": instance.tab.name,
                "date_jalali": d_fa,
                "inputs": {in_labels.get(k, k): v for k, v in (instance.inputs or {}).items() if v not in (None, "")},
            },
        )
        instance.delete()

@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def factory_tab_inputs_view(request, tab_id):
    tab = _get_scoped_tab(request, tab_id)
    if request.method == "POST":
        _require_tab_perm(request, tab.id, "manage")
        serializer = FactoryTabInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        serializer.save(tab=tab)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    _require_tab_perm(request, tab.id, "view", "manage", "widgets", "reports")
    return Response(FactoryTabInputSerializer(tab.inputs.all(), many=True).data)

@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def factory_tab_input_detail_view(request, tab_id, pk):
    tab = _get_scoped_tab(request, tab_id)
    _require_tab_perm(request, tab.id, "manage")
    item = FactoryTabInput.objects.filter(tab=tab, pk=pk).first()
    if item is None:
        raise Http404
    if request.method == "DELETE":
        item.delete()
        return Response({"detail": "حذف شد."})
    serializer = FactoryTabInputSerializer(item, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    serializer.save()
    return Response(serializer.data)

@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def factory_tab_outputs_view(request, tab_id):
    tab = _get_scoped_tab(request, tab_id)
    if request.method == "POST":
        _require_tab_perm(request, tab.id, "manage")
        serializer = FactoryTabOutputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            serializer.save(tab=tab)
            tab.full_clean()
        except Exception as e:  # noqa: BLE001
            from django.core.exceptions import ValidationError
            if isinstance(e, ValidationError):
                return _error(e)
            raise
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    _require_tab_perm(request, tab.id, "view", "manage", "widgets", "reports")
    return Response(FactoryTabOutputSerializer(tab.outputs.all(), many=True).data)

@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def factory_tab_output_detail_view(request, tab_id, pk):
    tab = _get_scoped_tab(request, tab_id)
    _require_tab_perm(request, tab.id, "manage")
    item = FactoryTabOutput.objects.filter(tab=tab, pk=pk).first()
    if item is None:
        raise Http404
    if request.method == "DELETE":
        item.delete()
        return Response({"detail": "حذف شد."})
    serializer = FactoryTabOutputSerializer(item, data=request.data, partial=True)
    serializer.is_valid(raise_exception=True)
    try:
        serializer.save()
        tab.full_clean()
    except Exception as e:  # noqa: BLE001
        from django.core.exceptions import ValidationError
        if isinstance(e, ValidationError):
            return _error(e)
        raise
    return Response(serializer.data)

@api_view(["GET"])
@permission_classes([IsAuthenticated])
def factory_tab_types_view(request):
    """فهرست ماژول‌های ثبت‌شده برای انواع تب بچه (رجیستری ماژول‌محور)."""
    from .tab_modules import serialize_tab_modules

    return Response(serialize_tab_modules())


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def factory_tab_schema_view(request, tab_id):
    from .tab_modules import get_tab_module

    tab = _get_scoped_tab(request, tab_id)
    _require_tab_perm(request, tab.id, "view", "manage", "widgets", "reports")
    return Response(get_tab_module(tab.tab_type).get_report_schema(tab))

@api_view(["POST"])
@permission_classes([IsAuthenticated])
def formula_validate_tab_view(request):
    tab_id = request.data.get("tab_id")
    expression = request.data.get("expression") or ""
    if not tab_id:
        return _error("tab_id الزامی است.")
    tab = _get_scoped_tab(request, tab_id)
    _require_tab_perm(request, tab.id, "view", "manage", "widgets")
    errors = validate_formula_for_tab(tab, expression)
    return Response({"ok": not errors, "errors": errors})

# ═══════════════════ گزارش‌های تب کارخانه ═══════════════════

def _get_scoped_report(request, report_id):
    try:
        report = FactoryTabReport.objects.select_related("tab__factory", "factory").get(pk=report_id)
    except FactoryTabReport.DoesNotExist:
        raise Http404
    scope = get_user_factory(request.user)
    rep_factory_id = report.factory_id or (report.tab.factory_id if report.tab_id else None)
    if scope is not None and scope.id != rep_factory_id:
        raise Http404
    return report


def _get_scoped_factory(request, factory_id=None):
    scope = get_user_factory(request.user)
    if scope is not None:
        if factory_id and str(scope.id) != str(factory_id):
            raise Http404
        return scope
    if not factory_id:
        return Factory.objects.order_by("id").first()
    try:
        return Factory.objects.get(pk=int(factory_id))
    except (Factory.DoesNotExist, TypeError, ValueError):
        raise Http404


def _check_report_perm(request, report, write=False):
    if report.scope == "downtime":
        needed = (
            ("factory-tabs.widgets", "factory-tabs.manage")
            if write
            else ("logs.reports", "logs.view", "factory-tabs.reports", "factory-tabs.view", "factory-tabs.widgets", "factory-tabs.manage")
        )
        if not user_has_permission(request.user, needed):
            raise PermissionDenied("شما به گزارش‌های توقفات دسترسی ندارید.")
        return
    if report.tab_id:
        if write:
            _require_tab_perm(request, report.tab_id, "widgets", "manage")
        else:
            _require_tab_perm(request, report.tab_id, "reports", "view", "widgets", "manage")


class FactoryTabReportViewSet(viewsets.ModelViewSet):
    serializer_class = FactoryTabReportSerializer
    pagination_class = None
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = FactoryTabReport.objects.select_related("tab__factory", "factory").prefetch_related("widgets")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(Q(tab__factory=factory) | Q(scope="downtime", factory=factory))
        scope_q = self.request.query_params.get("scope")
        if scope_q:
            qs = qs.filter(scope=scope_q)
        fac_q = self.request.query_params.get("factory")
        if fac_q:
            qs = qs.filter(Q(factory_id=fac_q) | Q(tab__factory_id=fac_q))
        tab_q = self.request.query_params.get("tab")
        if tab_q:
            try:
                _require_tab_perm(self.request, int(tab_q), "reports", "view", "widgets", "manage")
            except (TypeError, ValueError):
                pass
            qs = qs.filter(tab_id=tab_q)
        elif self.action == "list":
            allowed_tabs = _allowed_tab_ids(self.request.user, "reports", "view", "widgets", "manage")
            if allowed_tabs is not None:
                can_downtime = user_has_permission(
                    self.request.user,
                    ("logs.reports", "logs.view", "factory-tabs.reports", "factory-tabs.view", "factory-tabs.widgets", "factory-tabs.manage"),
                )
                if can_downtime:
                    qs = qs.filter(Q(scope="downtime") | Q(tab_id__in=allowed_tabs))
                else:
                    qs = qs.filter(scope="tab", tab_id__in=allowed_tabs)
        active = self.request.query_params.get("active")
        if active == "1":
            qs = qs.filter(is_active=True)
        elif active == "0":
            qs = qs.filter(is_active=False)
        return qs.order_by("tab_id", "order", "id")

    def get_object(self):
        obj = super().get_object()
        _check_report_perm(self.request, obj, write=(self.action in ("update", "partial_update", "destroy")))
        return obj

    def create(self, request, *args, **kwargs):
        scope_val = (request.data or {}).get("scope") or "tab"
        if scope_val == "downtime":
            if not user_has_permission(request.user, ("factory-tabs.widgets", "factory-tabs.manage")):
                raise PermissionDenied("شما اجازه‌ی ساخت گزارش توقفات را ندارید.")
        else:
            tab_raw = (request.data or {}).get("tab")
            if isinstance(tab_raw, dict):
                tab_raw = tab_raw.get("id")
            if tab_raw:
                try:
                    _require_tab_perm(request, int(tab_raw), "widgets", "manage")
                except (TypeError, ValueError):
                    pass
            elif not user_has_permission(request.user, ("factory-tabs.widgets", "factory-tabs.manage")):
                raise PermissionDenied("شما اجازه‌ی طراحی ویجت و گزارش را ندارید.")
        return super().create(request, *args, **kwargs)

    def get_serializer_context(self):
        ctx = super().get_serializer_context()
        if self.action in ("create", "update", "partial_update") and self.request.data:
            scope_val = self.request.data.get("scope") or "tab"
            if scope_val == "downtime":
                fac_id = self.request.data.get("factory")
                if isinstance(fac_id, dict):
                    fac_id = fac_id.get("id")
                ctx["factory"] = _get_scoped_factory(self.request, fac_id)
            else:
                tab_id = self.request.data.get("tab")
                if isinstance(tab_id, dict):
                    tab_id = tab_id.get("id")
                if tab_id:
                    ctx["tab"] = _get_scoped_tab(self.request, tab_id)
        return ctx

    def perform_create(self, serializer):
        scope_val = serializer.validated_data.get("scope", "tab")
        factory = get_user_factory(self.request.user)
        if scope_val == "downtime":
            if not user_has_permission(self.request.user, ("factory-tabs.widgets", "factory-tabs.manage")):
                raise PermissionDenied("شما اجازه‌ی ساخت گزارش توقفات را ندارید.")
            fac = _get_scoped_factory(self.request, serializer.validated_data.get("factory").id if serializer.validated_data.get("factory") else None)
            serializer.save(scope="downtime", factory=fac, tab=None)
            rep_label = f"توقفات {fac.name} - {serializer.instance.name}"
        else:
            target_tab = serializer.validated_data["tab"]
            _require_tab_perm(self.request, target_tab.id, "widgets", "manage")
            if factory is not None:
                tab = _get_scoped_tab(self.request, target_tab.id)
                serializer.save(tab=tab, factory=tab.factory)
            else:
                tab = target_tab
                serializer.save(factory=tab.factory)
            fac = serializer.instance.tab.factory
            rep_label = f"{serializer.instance.tab.name} - {serializer.instance.name}"
        log_activity(
            self.request.user, "create", "گزارش تحلیلی",
            rep_label, self.request, factory=fac,
        )

    def perform_update(self, serializer):
        serializer.save()
        inst = serializer.instance
        fac = inst.factory or (inst.tab.factory if inst.tab_id else None)
        rep_label = str(inst)
        log_activity(
            self.request.user, "update", "گزارش تحلیلی",
            rep_label, self.request, factory=fac,
        )

    def perform_destroy(self, instance):
        fac = instance.factory or (instance.tab.factory if instance.tab_id else None)
        log_activity(
            self.request.user, "delete", "گزارش تحلیلی",
            str(instance), self.request, factory=fac,
        )
        instance.delete()

@api_view(["GET", "POST"])
@permission_classes([IsAuthenticated])
def factory_tab_report_widgets_view(request, report_id):
    report = _get_scoped_report(request, report_id)
    _check_report_perm(request, report, write=(request.method == "POST"))
    if request.method == "POST":
        serializer = FactoryTabWidgetSerializer(
            data=request.data, context={"report": report}
        )
        serializer.is_valid(raise_exception=True)
        try:
            obj = serializer.save(report=report)
        except Exception as e:  # noqa: BLE001
            from django.core.exceptions import ValidationError as _DVE
            from rest_framework.exceptions import ValidationError as _RVE

            if isinstance(e, (_DVE, _RVE)):
                return _error(e)
            raise
        fac = report.factory or (report.tab.factory if report.tab_id else None)
        log_activity(
            request.user,
            "create",
            "ویجت گزارش",
            f"{report.name} › {obj.title}",
            request,
            description=f"ساخت ویجت «{obj.title}» (نوع: {obj.widget_type}) در گزارش «{report.name}»",
            factory=fac,
            details={"widget_id": obj.id, "widget_type": obj.widget_type, "report": report.name},
        )
        return Response(serializer.data, status=status.HTTP_201_CREATED)
    return Response(
        FactoryTabWidgetSerializer(
            report.widgets.order_by("order", "id"), many=True
        ).data
    )

@api_view(["PATCH", "DELETE"])
@permission_classes([IsAuthenticated])
def factory_tab_report_widget_detail_view(request, report_id, pk):
    report = _get_scoped_report(request, report_id)
    _check_report_perm(request, report, write=True)
    item = FactoryTabWidget.objects.filter(report=report, pk=pk).first()
    if item is None:
        raise Http404
    fac = report.factory or (report.tab.factory if report.tab_id else None)
    if request.method == "DELETE":
        title = item.title
        wtype = item.widget_type
        wid = item.id
        item.delete()
        log_activity(
            request.user,
            "delete",
            "ویجت گزارش",
            f"{report.name} › {title}",
            request,
            description=f"حذف ویجت «{title}» ({wtype}) از گزارش «{report.name}»",
            factory=fac,
            details={"widget_id": wid, "widget_type": wtype, "report": report.name},
        )
        return Response({"detail": "حذف شد."})
    old_title = item.title
    old_order = item.order
    serializer = FactoryTabWidgetSerializer(
        item, data=request.data, partial=True, context={"report": report}
    )
    serializer.is_valid(raise_exception=True)
    try:
        obj = serializer.save()
    except Exception as e:  # noqa: BLE001
        from django.core.exceptions import ValidationError as _DVE
        from rest_framework.exceptions import ValidationError as _RVE

        if isinstance(e, (_DVE, _RVE)):
            return _error(e)
        raise
    changes = []
    if old_title != obj.title:
        changes.append({"field": "عنوان ویجت", "old": old_title, "new": obj.title})
    if old_order != obj.order:
        changes.append({"field": "ترتیب نمایش", "old": old_order, "new": obj.order})
    if "config" in (request.data or {}):
        changes.append({"field": "تنظیمات ویجت", "old": "قبلی", "new": "به‌روزرسانی شد"})
    log_activity(
        request.user,
        "update",
        "ویجت گزارش",
        f"{report.name} › {obj.title}",
        request,
        description=f"ویرایش ویجت «{obj.title}» در گزارش «{report.name}»",
        factory=fac,
        details={"widget_id": obj.id, "widget_type": obj.widget_type, "report": report.name, "changes": changes},
    )
    return Response(serializer.data)

@api_view(["GET"])
@permission_classes([IsAuthenticated])
def factory_tab_report_run_view(request, report_id):
    from .tab_modules import get_tab_module
    from .tab_reports import REPORT_MAX_RECORDS, WIDGET_TYPES, run_downtime_report

    report = _get_scoped_report(request, report_id)
    _check_report_perm(request, report, write=False)
    try:
        if report.tab_id:
            tab = report.tab
            payload = get_tab_module(tab.tab_type).run_report(
                tab, report, request.query_params
            )
        else:
            payload = run_downtime_report(
                report.factory, report, DeviceLog.objects.all(), request.query_params
            )
    except ValueError as e:
        return _error(e)
    payload["meta"] = {
        "engine": "tab_reports/1",
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "max_records": REPORT_MAX_RECORDS,
        "widget_types": sorted(WIDGET_TYPES),
    }
    return Response(payload)


@api_view(["POST"])
@permission_classes([IsAuthenticated])
def factory_tab_report_preview_widget_view(request, report_id):
    """اعتبارسنجی و محاسبه زنده یک ویجت روی داده‌های واقعی گزارش بدون نیاز به ذخیره."""
    from .formula import FormulaError
    from .tab_modules import get_tab_module
    from .tab_reports import (
        ALLOWED_DOWNTIME_FILTERS,
        REPORT_MAX_RECORDS,
        _apply_downtime_params,
        _downtime_rows,
        build_downtime_tab_proxy,
        preview_widget,
    )

    report = _get_scoped_report(request, report_id)
    _check_report_perm(request, report, write=True)
    body = request.data if isinstance(request.data, dict) else {}
    wtype = body.get("widget_type")
    config = body.get("config") or {}
    params = body.get("params") or {}
    if not isinstance(params, dict):
        params = {}
    try:
        if report.tab_id:
            tab_obj, rows = get_tab_module(report.tab.tab_type).get_preview_rows(
                report.tab, report, params
            )
        else:
            allowed = set(report.filters) if report.filters else set(ALLOWED_DOWNTIME_FILTERS)
            qs = _apply_downtime_params(DeviceLog.objects.filter(line__factory_id=report.factory_id), params, allowed)
            logs = list(qs.select_related("line", "shift", "device", "failure_cause").order_by("-date", "-id")[:REPORT_MAX_RECORDS])
            rows = _downtime_rows(logs)
            tab_obj = build_downtime_tab_proxy(report.factory)
        res = preview_widget(tab_obj, report, rows, wtype, config)
    except (ValueError, FormulaError) as e:
        return _error(e)
    return Response(res)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def downtime_report_schema_view(request):
    from .tab_modules import get_tab_module
    from .tab_reports import ALLOWED_DOWNTIME_FILTERS, build_downtime_tab_proxy

    tab_q = request.query_params.get("tab")
    if tab_q:
        tab = _get_scoped_tab(request, tab_q)
        _require_tab_perm(request, tab.id, "view", "reports", "widgets", "manage")
        return Response(get_tab_module(tab.tab_type).get_report_schema(tab))

    if not user_has_permission(request.user, ("logs.reports", "logs.view", "factory-tabs.reports", "factory-tabs.view")):
        return _error("شما به این بخش دسترسی ندارید.", status.HTTP_403_FORBIDDEN)
    factory = _get_scoped_factory(request, request.query_params.get("factory"))
    if factory is None:
        return _error("کارخانه‌ای یافت نشد.", status.HTTP_404_NOT_FOUND)
    proxy = build_downtime_tab_proxy(factory)
    return Response(
        {
            "id": 0,
            "key": proxy.key,
            "name": proxy.name,
            "tab_type": "downtime",
            "description": "گزارش‌ساز و ویجت‌های بخش توقفات خط تولید",
            "icon": "clock",
            "color": "rose",
            "record_type": proxy.record_type,
            "line_mode": proxy.line_mode,
            "contractor_mode": proxy.contractor_mode,
            "hour_mode": proxy.hour_mode,
            "require_line": proxy.require_line,
            "contractor_required": proxy.contractor_required,
            "order": 0,
            "is_active": True,
            "allowed_filters": list(ALLOWED_DOWNTIME_FILTERS),
            "inputs": [
                {
                    "id": idx + 1,
                    "key": inp.key,
                    "name": inp.name,
                    "input_type": inp.input_type,
                    "options": inp.options,
                    "unit": inp.unit,
                    "required": False,
                    "order": idx,
                }
                for idx, inp in enumerate(proxy.inputs.all())
            ],
            "outputs": [
                {
                    "id": idx + 1,
                    "key": out.key,
                    "name": out.name,
                    "unit": out.unit,
                    "formula": out.formula,
                    "order": idx,
                }
                for idx, out in enumerate(proxy.outputs.all())
            ],
        }
    )

@api_view(["GET"])
@permission_classes([IsAuthenticated])
@require_permission("factory-tabs.view")
def factory_tab_report_types_view(request):
    from .tab_reports import AGG_STATS, ALLOWED_REPORT_FILTERS, GROUP_BYS, WIDGET_TYPES

    return Response(
        {
            "widget_types": sorted(WIDGET_TYPES),
            "widget_labels": {k: v["label"] for k, v in WIDGET_TYPES.items()},
            "aggregations": list(AGG_STATS),
            "group_bys": list(GROUP_BYS),
            "filters": list(ALLOWED_REPORT_FILTERS),
        }
    )


def _resolve_dashboard_dates(item):
    from datetime import date, timedelta
    from .jalali import _g2j

    today = date.today()
    mode = item.date_range_mode
    if mode == "today":
        return today.isoformat(), today.isoformat()
    if mode == "7d":
        return (today - timedelta(days=6)).isoformat(), today.isoformat()
    if mode == "30d":
        return (today - timedelta(days=29)).isoformat(), today.isoformat()
    if mode == "jalali_month":
        _, _, jd = _g2j(today.year, today.month, today.day)
        return (today - timedelta(days=max(0, jd - 1))).isoformat(), today.isoformat()
    if mode == "custom":
        return (
            item.date_from.isoformat() if item.date_from else None,
            item.date_to.isoformat() if item.date_to else None,
        )
    return None, None


class FactoryDashboardItemViewSet(viewsets.ModelViewSet):
    serializer_class = FactoryDashboardItemSerializer
    pagination_class = None
    action_permissions = {
        "create": "settings.manage",
        "update": "settings.manage",
        "partial_update": "settings.manage",
        "destroy": "settings.manage",
    }
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_queryset(self):
        qs = FactoryDashboardItem.objects.select_related(
            "factory", "report", "report__factory", "report__tab", "report__tab__parent", "widget"
        ).prefetch_related(
            "target_users",
            "report__widgets",
            "report__tab__inputs",
            "report__tab__outputs",
        )

        user = self.request.user
        factory = get_user_factory(user)
        if factory is not None:
            qs = qs.filter(factory=factory)
        factory_q = self.request.query_params.get("factory")
        if factory_q:
            qs = qs.filter(factory_id=factory_q)

        manage_mode = self.request.query_params.get("manage") in ("1", "true", "yes")
        is_admin = bool(user.is_superuser or (hasattr(user, "profile") and user.profile.role == "admin"))
        if not (manage_mode and is_admin):
            qs = qs.filter(is_active=True)

        return qs.order_by("factory_id", "order", "id")

    def _visible_items_for_user(self, qs):
        user = self.request.user
        manage_mode = self.request.query_params.get("manage") in ("1", "true", "yes")
        is_admin = bool(user.is_superuser or (hasattr(user, "profile") and user.profile.role == "admin"))
        items = list(qs)
        if manage_mode and is_admin:
            return items
        role = user.profile.role if hasattr(user, "profile") else "viewer"
        visible = []
        for item in items:
            roles = item.target_roles or []
            if roles and role not in roles:
                continue
            uids = [u.id for u in item.target_users.all()]
            if uids and user.id not in uids:
                continue
            visible.append(item)
        return visible

    def list(self, request, *args, **kwargs):
        items = self._visible_items_for_user(self.filter_queryset(self.get_queryset()))
        serializer = self.get_serializer(items, many=True)
        return Response(serializer.data)

    @staticmethod
    def _build_item_run_payload(item, item_data=None, report_cache=None, tab_cache=None, needed_widgets_by_key=None):
        from .serializers import FactoryTabBriefSerializer
        from .tab_modules import get_tab_module
        from .tab_reports import REPORT_MAX_RECORDS, WIDGET_TYPES, run_downtime_report

        report = item.report
        date_from, date_to = _resolve_dashboard_dates(item)
        params = {}
        if date_from:
            params["date_from"] = date_from
        if date_to:
            params["date_to"] = date_to

        cache_key = (report.id, date_from or "", date_to or "")
        if report_cache is not None and cache_key in report_cache:
            base_payload, tab_data = report_cache[cache_key]
        else:
            only_wids = None
            if needed_widgets_by_key is not None and cache_key in needed_widgets_by_key:
                only_wids = needed_widgets_by_key[cache_key]
            elif item.widget_id:
                only_wids = {item.widget_id}
            if report.tab_id:
                tab = report.tab
                base_payload = get_tab_module(tab.tab_type).run_report(
                    tab, report, params, only_widget_ids=only_wids
                )
                if tab_cache is not None and tab.id in tab_cache:
                    tab_data = tab_cache[tab.id]
                else:
                    tab_data = FactoryTabBriefSerializer(tab).data
                    if tab_cache is not None:
                        tab_cache[tab.id] = tab_data
            else:
                base_payload = run_downtime_report(
                    report.factory, report, DeviceLog.objects.all(), params, only_widget_ids=only_wids
                )
                tab_data = None
            if report_cache is not None:
                report_cache[cache_key] = (base_payload, tab_data)

        src_widgets = base_payload.get("widgets") or []
        if item.widget_id:
            src_widgets = [w for w in src_widgets if w.get("id") == item.widget_id]
        widgets = []
        for w in src_widgets:
            w_copy = dict(w)
            if item.title:
                w_copy["title"] = item.title
            layout = dict(w.get("layout") or {})
            layout["col_span"] = item.col_span or "full"
            w_copy["layout"] = layout
            widgets.append(w_copy)

        payload = {
            **base_payload,
            "widgets": widgets,
            "meta": {
                "engine": "tab_reports/1",
                "date_from": date_from,
                "date_to": date_to,
                "max_records": REPORT_MAX_RECORDS,
                "widget_types": sorted(WIDGET_TYPES),
            },
        }
        return {
            "item": item_data if item_data is not None else FactoryDashboardItemSerializer(item).data,
            "tab": tab_data,
            "run": payload,
        }

    @action(detail=True, methods=["get"])
    def run(self, request, pk=None):
        item = self.get_object()
        return Response(self._build_item_run_payload(item))

    @action(detail=False, methods=["get"], url_path="run-all")
    def run_all(self, request):
        """اجرای دسته‌ای همه کارت‌های داشبورد در یک درخواست با اشتراک‌گذاری نتیجه گزارش‌های هم‌منبع."""
        items = self._visible_items_for_user(self.filter_queryset(self.get_queryset()))
        serialized_items = FactoryDashboardItemSerializer(items, many=True).data
        # جمع‌آوری دقیق ویجت‌های موردنیاز هر کلید کش برای جلوگیری از اجرای ویجت‌های استفاده نشده
        needed_widgets_by_key = {}
        for item in items:
            date_from, date_to = _resolve_dashboard_dates(item)
            ck = (item.report_id, date_from or "", date_to or "")
            if item.widget_id is None:
                needed_widgets_by_key[ck] = None  # کل گزارش لازم است
            elif ck not in needed_widgets_by_key:
                needed_widgets_by_key[ck] = {item.widget_id}
            elif needed_widgets_by_key[ck] is not None:
                needed_widgets_by_key[ck].add(item.widget_id)

        report_cache = {}
        tab_cache = {}
        runs = {}
        for item, item_data in zip(items, serialized_items):
            try:
                runs[str(item.id)] = self._build_item_run_payload(
                    item,
                    item_data=item_data,
                    report_cache=report_cache,
                    tab_cache=tab_cache,
                    needed_widgets_by_key=needed_widgets_by_key,
                )
            except Exception:  # noqa: BLE001
                continue
        return Response({"items": serialized_items, "runs": runs})


class PdfReportTemplateViewSet(viewsets.ModelViewSet):
    serializer_class = PdfReportTemplateSerializer
    pagination_class = None
    action_permissions = {
        "create": "settings.manage",
        "update": "settings.manage",
        "partial_update": "settings.manage",
        "destroy": "settings.manage",
    }
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_queryset(self):
        qs = PdfReportTemplate.objects.select_related("factory", "tab")
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(factory=factory)
        factory_q = self.request.query_params.get("factory")
        if factory_q:
            qs = qs.filter(factory_id=factory_q)
        tab_q = self.request.query_params.get("tab")
        if tab_q:
            qs = qs.filter(Q(tab_id=tab_q) | Q(scope="all"))
        active = self.request.query_params.get("active")
        if active == "1":
            qs = qs.filter(is_active=True)
        return qs.order_by("factory_id", "-is_default", "id")