from django.db import transaction
from django.db.models import Q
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
    FactoryTab,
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
    FactorySerializer,
    FactoryTabInputSerializer,
    FactoryTabOutputSerializer,
    FactoryTabRecordSerializer,
    FactoryTabRecordWriteSerializer,
    FactoryTabReportSerializer,
    FactoryTabWidgetSerializer,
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
    required_permission = "settings.view"
    action_permissions = {"create": "settings.manage", "update": "settings.manage", "partial_update": "settings.manage", "destroy": "settings.manage"}
    permission_classes = [permissions.IsAuthenticated, HasPermission]
    queryset = FailureReason.objects.all()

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
    required_permission = "logs.view"
    action_permissions = {
        "create": "logs.create",
        "update": "logs.edit",
        "partial_update": "logs.edit",
        "destroy": "logs.delete",
    }
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_serializer_class(self):
        if self.action in ("create", "update", "partial_update"):
            return DeviceLogWriteSerializer
        return DeviceLogSerializer

    def get_queryset(self):
        qs = DeviceLog.objects.all().select_related(
            "line__factory", "shift", "device", "failure_cause"
        )
        factory = get_user_factory(self.request.user)
        if factory is not None:
            qs = qs.filter(line__factory=factory)
        return qs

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
        obj = serializer.save()
        log_activity(
            self.request.user,
            "create",
            "توقفات خط تولید",
            f"{obj.line.name} - {obj.date}",
            self.request,
            factory=obj.line.factory,
        )

    def perform_update(self, serializer):
        obj = serializer.save()
        log_activity(
            self.request.user,
            "update",
            "توقفات خط تولید",
            f"{obj.line.name} - {obj.date}",
            self.request,
            factory=obj.line.factory,
        )

    def perform_destroy(self, instance):
        log_activity(
            self.request.user,
            "delete",
            "توقفات خط تولید",
            f"{instance.line.name} - {instance.date}",
            self.request,
            factory=instance.line.factory,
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

class FactoryTabViewSet(viewsets.ModelViewSet):
    serializer_class = FactoryTabSerializer
    pagination_class = None
    action_permissions = {
        "create": "factory-tabs.manage",
    }
    permission_classes = [permissions.IsAuthenticated, HasPermission]

    def get_queryset(self):
        qs = FactoryTab.objects.select_related("factory").prefetch_related(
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

        if to_create:
            with transaction.atomic():
                created = FactoryTabRecord.objects.bulk_create(to_create, batch_size=500)
                for idx, obj in zip(create_indices, created):
                    results[idx] = {"index": idx, "ok": True, "id": obj.id}
                log_activity(
                    request.user,
                    "create",
                    "رکورد تب (گروهی)",
                    f"{tab.name} — {len(created)} رکورد",
                    request,
                    factory=tab.factory,
                )

        created_count = len(to_create)
        failed_count = len(rows) - created_count
        http_status = status.HTTP_201_CREATED if created_count > 0 else status.HTTP_200_OK
        return Response(
            {
                "created_count": created_count,
                "failed_count": failed_count,
                "results": results,
            },
            status=http_status,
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
        log_activity(
            request.user, "create", "رکورد تب",
            f"{tab.name} - {date_from} تا {date_to}",
            request, factory=tab.factory,
        )
        return Response(FactoryTabRecordSerializer(obj).data, status=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        instance = self.get_object()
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
        log_activity(
            request.user, "update", "رکورد تب",
            f"{tab.name} - {date_from} تا {date_to}",
            request, factory=tab.factory,
        )
        return Response(FactoryTabRecordSerializer(instance).data)

    def partial_update(self, request, *args, **kwargs):
        return self.update(request, *args, **kwargs)

    def perform_destroy(self, instance):
        log_activity(
            self.request.user, "delete", "رکورد تب",
            f"{instance.tab.name} - {instance.date_from}",
            self.request, factory=instance.tab.factory,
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
def factory_tab_schema_view(request, tab_id):
    tab = _get_scoped_tab(request, tab_id)
    _require_tab_perm(request, tab.id, "view", "manage", "widgets", "reports")
    return Response(build_tab_schema(tab))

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
            serializer.save(report=report)
        except Exception as e:  # noqa: BLE001
            from django.core.exceptions import ValidationError as _DVE
            from rest_framework.exceptions import ValidationError as _RVE

            if isinstance(e, (_DVE, _RVE)):
                return _error(e)
            raise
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
    if request.method == "DELETE":
        item.delete()
        return Response({"detail": "حذف شد."})
    serializer = FactoryTabWidgetSerializer(
        item, data=request.data, partial=True, context={"report": report}
    )
    serializer.is_valid(raise_exception=True)
    try:
        serializer.save()
    except Exception as e:  # noqa: BLE001
        from django.core.exceptions import ValidationError as _DVE
        from rest_framework.exceptions import ValidationError as _RVE

        if isinstance(e, (_DVE, _RVE)):
            return _error(e)
        raise
    return Response(serializer.data)

@api_view(["GET"])
@permission_classes([IsAuthenticated])
def factory_tab_report_run_view(request, report_id):
    from .tab_reports import REPORT_MAX_RECORDS, WIDGET_TYPES, run_downtime_report, run_report

    report = _get_scoped_report(request, report_id)
    _check_report_perm(request, report, write=False)
    try:
        if report.scope == "downtime":
            payload = run_downtime_report(
                report.factory, report, DeviceLog.objects.all(), request.query_params
            )
        else:
            tab = report.tab
            base_qs = FactoryTabRecord.objects.filter(tab=tab)
            payload = run_report(tab, report, base_qs, request.query_params)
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
    from .tab_reports import (
        ALLOWED_DOWNTIME_FILTERS,
        ALLOWED_REPORT_FILTERS,
        REPORT_MAX_RECORDS,
        _apply_downtime_params,
        _apply_params,
        _downtime_rows,
        _record_rows,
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
        if report.scope == "downtime":
            allowed = set(report.filters) if report.filters else set(ALLOWED_DOWNTIME_FILTERS)
            qs = _apply_downtime_params(DeviceLog.objects.filter(line__factory_id=report.factory_id), params, allowed)
            logs = list(qs.select_related("line", "shift", "device", "failure_cause").order_by("-date", "-id")[:REPORT_MAX_RECORDS])
            rows = _downtime_rows(logs)
            tab_obj = build_downtime_tab_proxy(report.factory)
        else:
            allowed = set(report.filters) if report.filters else set(ALLOWED_REPORT_FILTERS)
            qs = _apply_params(FactoryTabRecord.objects.filter(tab=report.tab), params, allowed)
            records = list(qs.select_related("line", "contractor").order_by("-date_from", "-created_at")[:REPORT_MAX_RECORDS])
            tab_obj = report.tab
            rows = _record_rows(tab_obj, records)
        res = preview_widget(tab_obj, report, rows, wtype, config)
    except (ValueError, FormulaError) as e:
        return _error(e)
    return Response(res)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def downtime_report_schema_view(request):
    from .tab_reports import ALLOWED_DOWNTIME_FILTERS, build_downtime_tab_proxy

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