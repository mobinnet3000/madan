"""ویوست‌ها و اندپوینت‌های امن و ایزوله ماژول بهینه‌سازی انفجار و آنالیز هوشمند خردایش سنگ."""

from __future__ import annotations

import os
from pathlib import Path

from django.core.files.base import ContentFile
from django.db.models import Avg, Count, Q
from django.http import FileResponse, HttpResponse
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import PermissionDenied, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response

from accounts.services import log_activity
from machines.jalali import to_jalali
from .ai_engine import AvalAIVisionProvider, GeminiDirectProvider
from .exporters import build_engineering_excel_report, build_engineering_pdf_report
from .models import (
    CrusherAcceptanceProfile,
    FragmentationAnalysis,
    FragmentationComparison,
    FragmentationModelVersion,
    GeneratedReportFile,
    METHODOLOGY_CHOICES,
    MODEL_PROVIDER_CHOICES,
    QUALITY_STATUS_CHOICES,
    REFERENCE_SHAPE_CHOICES,
    ReferenceObjectCatalog,
    SharedLearningPolicy,
    TrainingDatasetVersion,
    TrainingSampleRecord,
    UNIT_CHOICES,
    ensure_default_crusher_profile,
    ensure_default_learning_policy,
    ensure_default_model_versions,
    ensure_default_reference_objects,
)
from .permissions import get_blast_capabilities_for_user, resolve_authorized_tab
from .serializers import (
    CrusherAcceptanceProfileSerializer,
    FragmentationAnalysisCreateSerializer,
    FragmentationAnalysisDetailSerializer,
    FragmentationAnalysisListSerializer,
    FragmentationComparisonSerializer,
    FragmentationModelVersionSerializer,
    ReferenceObjectCatalogSerializer,
    SharedLearningPolicySerializer,
    TrainingDatasetVersionSerializer,
    TrainingSampleRecordSerializer,
)
from .tasks import enqueue_fragmentation_analysis


class _BlastTabScopedViewSet(viewsets.ModelViewSet):
    permission_classes = [IsAuthenticated]
    audit_label = ""
    manage_action = False

    def _perm_for_action(self) -> str:
        if self.manage_action and self.action in ("create", "update", "partial_update", "destroy"):
            return "manage_settings"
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
        if not tid and hasattr(self.request, "data") and hasattr(self.request.data, "get"):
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


class ReferenceObjectCatalogViewSet(_BlastTabScopedViewSet):
    queryset = ReferenceObjectCatalog.objects.all()
    serializer_class = ReferenceObjectCatalogSerializer
    pagination_class = None
    audit_label = "شیء مرجع کالیبراسیون"
    manage_action = True

    def perform_create(self, serializer):
        tab = self._resolve_tab("manage_settings")
        obj = serializer.save(tab=tab, is_system=False)
        log_activity(
            self.request.user, "create", self.audit_label, str(obj),
            request=self.request, factory=tab.factory,
        )

    def perform_destroy(self, instance):
        tab = instance.tab
        label = str(instance)
        instance.delete()
        log_activity(
            self.request.user, "delete", self.audit_label, label,
            request=self.request, factory=tab.factory,
        )


class CrusherAcceptanceProfileViewSet(_BlastTabScopedViewSet):
    queryset = CrusherAcceptanceProfile.objects.all()
    serializer_class = CrusherAcceptanceProfileSerializer
    pagination_class = None
    audit_label = "پروفیل پذیرش سنگ‌شکن"
    manage_action = True

    def perform_create(self, serializer):
        tab = self._resolve_tab("manage_settings")
        is_def = bool(serializer.validated_data.get("is_default"))
        if is_def:
            CrusherAcceptanceProfile.objects.filter(tab=tab, is_default=True).update(is_default=False)
        obj = serializer.save(tab=tab, created_by=self.request.user, updated_by=self.request.user)
        log_activity(
            self.request.user, "create", self.audit_label, str(obj),
            request=self.request, factory=tab.factory,
        )

    def perform_update(self, serializer):
        tab = serializer.instance.tab
        if serializer.validated_data.get("is_default"):
            CrusherAcceptanceProfile.objects.filter(tab=tab, is_default=True).exclude(pk=serializer.instance.pk).update(is_default=False)
        obj = serializer.save(updated_by=self.request.user)
        log_activity(
            self.request.user, "update", self.audit_label, str(obj),
            request=self.request, factory=tab.factory,
        )


class FragmentationAnalysisViewSet(_BlastTabScopedViewSet):
    queryset = (
        FragmentationAnalysis.objects.select_related(
            "tab", "tab__factory", "reference_catalog", "crusher_profile", "model_version", "created_by"
        )
        .prefetch_related("fragments", "report_files")
    )
    parser_classes = [MultiPartParser, FormParser, JSONParser]
    audit_label = "تحلیل خردایش انفجار"

    def get_serializer_class(self):
        if self.action == "create":
            return FragmentationAnalysisCreateSerializer
        if self.action == "retrieve":
            return FragmentationAnalysisDetailSerializer
        return FragmentationAnalysisListSerializer

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action != "list":
            return qs
        p = self.request.query_params
        if q := (p.get("search") or "").strip():
            qs = qs.filter(
                Q(title__icontains=q)
                | Q(mine_project__icontains=q)
                | Q(mining_area_bench__icontains=q)
                | Q(blast_code__icontains=q)
                | Q(reference_name__icontains=q)
                | Q(selected_model_id__icontains=q)
            )
        if status_val := p.get("processing_status"):
            qs = qs.filter(processing_status=status_val)
        if q_status := p.get("quality_status"):
            qs = qs.filter(quality_status=q_status)
        if bench := (p.get("bench") or "").strip():
            qs = qs.filter(mining_area_bench__icontains=bench)
        if model_id := (p.get("model") or "").strip():
            qs = qs.filter(selected_model_id=model_id)
        if d_from := p.get("date_from"):
            qs = qs.filter(analysis_date__gte=d_from)
        if d_to := p.get("date_to"):
            qs = qs.filter(analysis_date__lte=d_to)

        sort = p.get("sort") or "-analysis_date"
        allowed_sorts = {
            "analysis_date", "-analysis_date",
            "d80_mm", "-d80_mm",
            "d50_mm", "-d50_mm",
            "quality_score", "-quality_score",
            "fragment_count", "-fragment_count",
            "created_at", "-created_at",
        }
        if sort in allowed_sorts:
            qs = qs.order_by(sort, "-id")
        return qs

    def create(self, request, *args, **kwargs):
        tab = self._resolve_tab("create")
        ensure_default_reference_objects(tab)
        ensure_default_crusher_profile(tab)
        ensure_default_learning_policy(tab)
        ensure_default_model_versions()

        serializer = FragmentationAnalysisCreateSerializer(data=request.data, context={"request": request, "tab": tab})
        serializer.is_valid(raise_exception=True)
        run_sync = bool(serializer.validated_data.pop("run_sync", False))
        img_meta = getattr(serializer, "_validated_image_meta", {})

        analysis = serializer.save(
            tab=tab,
            image_width=img_meta.get("width", 0),
            image_height=img_meta.get("height", 0),
            image_size_bytes=img_meta.get("size_bytes", 0),
            image_sha256=img_meta.get("sha256", ""),
            processing_status="queued",
            status_message="در صف پردازش هوشمند...",
            created_by=request.user,
            updated_by=request.user,
        )

        log_activity(
            request.user, "create", self.audit_label, str(analysis),
            request=request, description=f"ثبت تحلیل خردایش با مدل {analysis.selected_model_id}", factory=tab.factory,
        )

        enqueue_fragmentation_analysis(analysis.id, run_sync=run_sync)
        analysis.refresh_from_db()
        out = FragmentationAnalysisDetailSerializer(analysis, context={"request": request})
        return Response(out.data, status=status.HTTP_201_CREATED)

    def perform_destroy(self, instance):
        tab = instance.tab
        title = str(instance)
        # پاک‌سازی ایمن فایل‌های ذخیره‌شده
        for field in (instance.original_image, instance.processed_image):
            if field:
                try:
                    field.delete(save=False)
                except Exception:
                    pass
        instance.delete()
        log_activity(
            self.request.user, "delete", self.audit_label, title,
            request=self.request, factory=tab.factory,
        )

    @action(detail=True, methods=["post"], url_path="reanalyze")
    def reanalyze(self, request, pk=None):
        """اجرای مجدد تحلیل با تغییر مدل، پروفیل سنگ‌شکن، روش محاسبه یا کادر مرجع کنترلی Fallback."""
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="create")

        update_fields = ["updated_by", "updated_at"]
        obj.updated_by = request.user

        if new_provider := (request.data.get("selected_provider") or "").strip():
            if new_provider in ("avalai_vision", "gemini_direct", "external_cv_service"):
                obj.selected_provider = new_provider
                update_fields.append("selected_provider")

        if new_model := (request.data.get("selected_model_id") or "").strip():
            obj.selected_model_id = new_model[:160]
            obj.model_version = FragmentationModelVersion.objects.filter(
                model_identifier=new_model,
                provider=obj.selected_provider,
            ).first() or FragmentationModelVersion.objects.filter(model_identifier=new_model).first()
            update_fields.extend(["selected_model_id", "model_version"])

        if new_meth := request.data.get("methodology"):
            if new_meth in ("area_weighted_2d", "count_weighted_2d"):
                obj.methodology = new_meth
                update_fields.append("methodology")

        if "crusher_profile" in request.data and request.data.get("crusher_profile"):
            cp = CrusherAcceptanceProfile.objects.filter(
                pk=request.data["crusher_profile"], tab=obj.tab
            ).first()
            if not cp:
                raise ValidationError({"crusher_profile": "پروفیل سنگ‌شکن معتبر نیست."})
            obj.crusher_profile = cp
            update_fields.append("crusher_profile")

        if "manual_reference_bbox" in request.data:
            raw_bbox = request.data.get("manual_reference_bbox")
            if raw_bbox in (None, "", "null"):
                obj.manual_reference_bbox = None
            else:
                ser = FragmentationAnalysisCreateSerializer()
                obj.manual_reference_bbox = ser.validate_manual_reference_bbox(raw_bbox)
            update_fields.append("manual_reference_bbox")

        if "reference_real_width_mm" in request.data and request.data.get("reference_real_width_mm"):
            val = float(request.data["reference_real_width_mm"])
            if val < 5.0:
                raise ValidationError({"reference_real_width_mm": "ابعاد واقعی شیء مرجع باید حداقل ۵ میلی‌متر باشد."})
            obj.reference_real_width_mm = val
            update_fields.append("reference_real_width_mm")

        obj.save(update_fields=list(set(update_fields)))
        run_sync = bool(request.data.get("run_sync", False))
        enqueue_fragmentation_analysis(obj.id, run_sync=run_sync)
        obj.refresh_from_db()
        return Response(FragmentationAnalysisDetailSerializer(obj, context={"request": request}).data)

    @action(detail=True, methods=["get"], url_path="original-image")
    def original_image_file(self, request, pk=None):
        """سرویس امن تصویر اصلی با بررسی دسترسی معدن/تب."""
        obj = self.get_object()
        if not obj.original_image or not os.path.isfile(obj.original_image.path):
            return Response({"detail": "تصویر اصلی یافت نشد."}, status=status.HTTP_404_NOT_FOUND)
        resp = FileResponse(open(obj.original_image.path, "rb"))
        resp["Cache-Control"] = "private, max-age=300"
        if request.query_params.get("download") == "1":
            ext = Path(obj.original_image.name).suffix or ".jpg"
            resp["Content-Disposition"] = f'attachment; filename="blast-original-{obj.id}{ext}"'
        return resp

    @action(detail=True, methods=["get"], url_path="processed-image")
    def processed_image_file(self, request, pk=None):
        """سرویس امن و فقط‌خواندنی تصویر پردازش‌شده (با مرزها و شناسه‌های قطعات)."""
        obj = self.get_object()
        if not obj.processed_image or not os.path.isfile(obj.processed_image.path):
            return Response({"detail": "تصویر پردازش‌شده هنوز تولید نشده است."}, status=status.HTTP_404_NOT_FOUND)
        resp = FileResponse(open(obj.processed_image.path, "rb"), content_type="image/png")
        resp["Cache-Control"] = "private, max-age=300"
        if request.query_params.get("download") == "1":
            resp["Content-Disposition"] = f'attachment; filename="blast-segmented-{obj.id}.png"'
        return resp

    @action(detail=True, methods=["get"], url_path="overlay-svg")
    def overlay_svg_file(self, request, pk=None):
        """سرویس امن و فقط‌خواندنی فایل برداری SVG قطعات و شیء مرجع."""
        obj = self.get_object()
        svg_text = (obj.statistics_detail or {}).get("overlay_svg")
        if not svg_text:
            return Response({"detail": "لایه برداری SVG برای این تحلیل موجود نیست."}, status=status.HTTP_404_NOT_FOUND)
        resp = HttpResponse(svg_text.encode("utf-8"), content_type="image/svg+xml; charset=utf-8")
        resp["Cache-Control"] = "private, max-age=300"
        if request.query_params.get("download") == "1":
            resp["Content-Disposition"] = f'attachment; filename="blast-vector-overlay-{obj.id}.svg"'
        return resp

    @action(detail=True, methods=["get"], url_path="export-pdf")
    def export_pdf(self, request, pk=None):
        """تولید، بایگانی و دانلود گزارش مهندسی PDF."""
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="reports")
        pdf_bytes = build_engineering_pdf_report(obj)
        fname = f"blast-fragmentation-report-{obj.id}.pdf"
        rec = GeneratedReportFile(
            analysis=obj,
            report_type="pdf",
            file_name=fname,
            file_size_bytes=len(pdf_bytes),
            generated_by=request.user,
        )
        rec.file.save(fname, ContentFile(pdf_bytes), save=True)
        resp = HttpResponse(pdf_bytes, content_type="application/pdf")
        resp["Content-Disposition"] = f'attachment; filename="{fname}"'
        resp["Cache-Control"] = "private, no-store"
        return resp

    @action(detail=True, methods=["get"], url_path="export-excel")
    def export_excel(self, request, pk=None):
        """تولید، بایگانی و دانلود گزارش اکسل ساختاریافته (.xlsx با ۶ شیت مهندسی)."""
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="reports")
        xlsx_bytes = build_engineering_excel_report(obj)
        fname = f"blast-fragmentation-data-{obj.id}.xlsx"
        rec = GeneratedReportFile(
            analysis=obj,
            report_type="excel",
            file_name=fname,
            file_size_bytes=len(xlsx_bytes),
            generated_by=request.user,
        )
        rec.file.save(fname, ContentFile(xlsx_bytes), save=True)
        resp = HttpResponse(
            xlsx_bytes,
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        resp["Content-Disposition"] = f'attachment; filename="{fname}"'
        resp["Cache-Control"] = "private, no-store"
        return resp


class FragmentationComparisonViewSet(_BlastTabScopedViewSet):
    queryset = FragmentationComparison.objects.prefetch_related("analyses").select_related("tab", "created_by")
    serializer_class = FragmentationComparisonSerializer
    pagination_class = None
    audit_label = "مقایسه تاریخی خردایش"

    def perform_create(self, serializer):
        tab = self._resolve_tab("view")
        analyses = serializer.validated_data.get("analyses") or []
        if len(analyses) < 2:
            raise ValidationError({"analyses": "برای مقایسه حداقل ۲ تحلیل انتخاب کنید."})
        for a in analyses:
            if a.tab_id != tab.id:
                raise PermissionDenied("همه تحلیل‌های انتخابی باید متعلق به همین تب و معدن باشند.")
        serializer.save(tab=tab, created_by=self.request.user)


class FragmentationModelVersionViewSet(viewsets.ModelViewSet):
    """رجیستری مدل‌ها، ارزیابی، تایید استقرار و Rollback."""

    queryset = FragmentationModelVersion.objects.select_related("dataset_version", "approved_by").all()
    serializer_class = FragmentationModelVersionSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def _require_model_admin(self, request):
        tab_id = request.query_params.get("tab") or (request.data.get("tab") if hasattr(request.data, "get") else None)
        if tab_id:
            return resolve_authorized_tab(request, tab_id=tab_id, action="approve_models")
        if not request.user.is_superuser:
            raise PermissionDenied("شناسه تب برای احراز مجوز مدیریت مدل الزامی است.")
        return None

    def list(self, request, *args, **kwargs):
        ensure_default_model_versions()
        return super().list(request, *args, **kwargs)

    def perform_create(self, serializer):
        self._require_model_admin(self.request)
        serializer.save()

    def perform_update(self, serializer):
        self._require_model_admin(self.request)
        serializer.save()

    def perform_destroy(self, instance):
        self._require_model_admin(self.request)
        if instance.status == "active":
            raise ValidationError("مدل فعال قابل حذف نیست؛ ابتدا نسخه دیگری را فعال یا Rollback کنید.")
        instance.delete()

    @action(detail=True, methods=["post"], url_path="deploy")
    def deploy_version(self, request, pk=None):
        tab = self._require_model_admin(request)
        obj = self.get_object()
        FragmentationModelVersion.objects.filter(status="active").exclude(pk=obj.pk).update(status="approved")
        obj.status = "active"
        obj.deployed_at = timezone.now()
        obj.approved_by = request.user
        obj.save(update_fields=["status", "deployed_at", "approved_by", "updated_at"])
        if tab:
            cfg = dict(tab.type_config or {})
            cfg["ai_provider"] = obj.provider
            cfg["default_model_id"] = obj.model_identifier
            if obj.endpoint_url:
                cfg["external_cv_endpoint"] = obj.endpoint_url
            tab.type_config = cfg
            tab.save(update_fields=["type_config"])
        return Response(FragmentationModelVersionSerializer(obj).data)

    @action(detail=True, methods=["post"], url_path="rollback")
    def rollback_to_version(self, request, pk=None):
        tab = self._require_model_admin(request)
        obj = self.get_object()
        FragmentationModelVersion.objects.filter(status="active").exclude(pk=obj.pk).update(status="rolled_back")
        obj.status = "active"
        obj.deployed_at = timezone.now()
        obj.approved_by = request.user
        obj.save(update_fields=["status", "deployed_at", "approved_by", "updated_at"])
        if tab:
            cfg = dict(tab.type_config or {})
            cfg["ai_provider"] = obj.provider
            cfg["default_model_id"] = obj.model_identifier
            tab.type_config = cfg
            tab.save(update_fields=["type_config"])
        return Response(FragmentationModelVersionSerializer(obj).data)


class TrainingDatasetVersionViewSet(viewsets.ModelViewSet):
    queryset = TrainingDatasetVersion.objects.all()
    serializer_class = TrainingDatasetVersionSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def perform_create(self, serializer):
        tab_id = self.request.query_params.get("tab") or self.request.data.get("tab")
        resolve_authorized_tab(self.request, tab_id=tab_id, action="manage_settings")
        serializer.save(created_by=self.request.user)


class TrainingSampleRecordViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = TrainingSampleRecord.objects.select_related("analysis", "dataset_version", "reviewed_by", "tab")
    serializer_class = TrainingSampleRecordSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None

    def get_queryset(self):
        qs = super().get_queryset()
        if self.action == "list":
            tab = resolve_authorized_tab(self.request, action="view")
            return qs.filter(tab=tab)
        return qs

    def get_object(self):
        obj = super().get_object()
        resolve_authorized_tab(self.request, tab_id=obj.tab_id, action="view")
        return obj

    @action(detail=True, methods=["post"], url_path="review")
    def review_sample(self, request, pk=None):
        """تایید یا رد دستی نمونه توسط متخصص (تنها مسیر مجاز برای Ground Truth معتبر)."""
        obj = self.get_object()
        resolve_authorized_tab(request, tab_id=obj.tab_id, action="manage_settings")
        decision = request.data.get("decision")
        notes = str(request.data.get("review_notes") or "")
        dataset_id = request.data.get("dataset_version")

        if decision == "validate":
            obj.eligibility_status = "expert_validated"
            obj.ground_truth_status = "verified_ground_truth"
        elif decision == "pending_label":
            obj.eligibility_status = "selected_for_review"
            obj.ground_truth_status = "pending_expert_label"
        elif decision == "reject":
            obj.eligibility_status = "rejected"
            obj.ground_truth_status = "rejected_noisy"
        else:
            raise ValidationError({"decision": "مقدار decision باید یکی از validate، pending_label یا reject باشد."})

        if dataset_id:
            ds = TrainingDatasetVersion.objects.filter(pk=dataset_id).first()
            if not ds:
                raise ValidationError({"dataset_version": "نسخه دیتاست یافت نشد."})
            obj.dataset_version = ds
            if decision == "validate":
                obj.eligibility_status = "included_in_dataset"

        obj.reviewed_by = request.user
        obj.reviewed_at = timezone.now()
        obj.review_notes = notes
        obj.save()

        if obj.dataset_version:
            ds = obj.dataset_version
            ds.sample_count = ds.samples.count()
            ds.validated_sample_count = ds.samples.filter(ground_truth_status="verified_ground_truth").count()
            ds.save(update_fields=["sample_count", "validated_sample_count"])

        return Response(TrainingSampleRecordSerializer(obj).data)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def bootstrap_view(request):
    """بارگذاری اولیه جامع ماژول بهینه‌سازی انفجار برای تب انتخاب‌شده."""
    tab = resolve_authorized_tab(request, action="view")
    ensure_default_reference_objects(tab)
    ensure_default_crusher_profile(tab)
    policy = ensure_default_learning_policy(tab)
    ensure_default_model_versions()

    ref_objects = ReferenceObjectCatalog.objects.filter(tab=tab, is_active=True).order_by("order", "id")
    crushers = CrusherAcceptanceProfile.objects.filter(tab=tab).order_by("-is_default", "id")
    model_versions = FragmentationModelVersion.objects.select_related("dataset_version", "approved_by").all()
    datasets = TrainingDatasetVersion.objects.all()
    caps = get_blast_capabilities_for_user(request.user, tab)

    avalai_provider = AvalAIVisionProvider()
    models_catalog = avalai_provider.list_available_models(force_refresh=False)
    gemini_provider = GeminiDirectProvider()
    gemini_catalog = gemini_provider.list_available_models(force_refresh=False)

    tab_cfg = tab.type_config or {}
    active_provider = tab_cfg.get("ai_provider", "avalai_vision")
    active_model_id = tab_cfg.get("default_model_id") or (
        gemini_catalog.get("default_model") if active_provider == "gemini_direct" else models_catalog.get("default_model")
    ) or "gemini-2.5-pro"

    stats_agg = FragmentationAnalysis.objects.filter(tab=tab).aggregate(
        total=Count("id"),
        completed=Count("id", filter=Q(processing_status="completed")),
        avg_d80=Avg("d80_mm", filter=Q(processing_status="completed")),
        avg_d50=Avg("d50_mm", filter=Q(processing_status="completed")),
        avg_quality=Avg("quality_score", filter=Q(processing_status="completed")),
    )

    return Response({
        "tab": {
            "id": tab.id,
            "name": tab.name,
            "key": tab.key,
            "description": tab.description,
            "factory_id": tab.factory_id,
            "factory_name": tab.factory.name if tab.factory else "",
            "type_config": tab_cfg,
        },
        "capabilities": caps,
        "summary": {
            "total_analyses": stats_agg["total"] or 0,
            "completed_analyses": stats_agg["completed"] or 0,
            "avg_d80_mm": round(stats_agg["avg_d80"], 1) if stats_agg["avg_d80"] is not None else None,
            "avg_d50_mm": round(stats_agg["avg_d50"], 1) if stats_agg["avg_d50"] is not None else None,
            "avg_quality_score": round(stats_agg["avg_quality"], 1) if stats_agg["avg_quality"] is not None else None,
        },
        "ai_config": {
            "provider": active_provider,
            "default_model_id": active_model_id,
            "default_methodology": tab_cfg.get("default_methodology", "area_weighted_2d"),
            "external_cv_endpoint": tab_cfg.get("external_cv_endpoint", ""),
            "avalai_configured": models_catalog["configured"],
            "avalai_base_url": models_catalog["base_url"],
            "live_models_fetched": models_catalog["live_fetched"],
            "models_catalog": models_catalog["models"],
            "gemini_direct_configured": gemini_catalog["configured"],
            "gemini_direct_key_type": gemini_catalog["key_type"],
            "gemini_direct_default_model": gemini_catalog["default_model"],
            "gemini_live_models_fetched": gemini_catalog["live_fetched"],
            "gemini_models_catalog": gemini_catalog["models"],
        },
        "reference_objects": ReferenceObjectCatalogSerializer(ref_objects, many=True).data,
        "crusher_profiles": CrusherAcceptanceProfileSerializer(crushers, many=True).data,
        "model_versions": FragmentationModelVersionSerializer(model_versions, many=True).data,
        "dataset_versions": TrainingDatasetVersionSerializer(datasets, many=True).data,
        "learning_policy": SharedLearningPolicySerializer(policy).data,
        "choices": {
            "reference_shapes": [{"value": v, "label": l} for v, l in REFERENCE_SHAPE_CHOICES],
            "units": [{"value": v, "label": l} for v, l in UNIT_CHOICES],
            "methodologies": [{"value": v, "label": l} for v, l in METHODOLOGY_CHOICES],
            "quality_statuses": [{"value": v, "label": l} for v, l in QUALITY_STATUS_CHOICES],
            "model_providers": [{"value": v, "label": l} for v, l in MODEL_PROVIDER_CHOICES],
        },
        "pipeline_status": {
            "operational": [
                "اتصال مستقیم به AvalAI Vision API با قابلیت انتخاب آزاد مدل (gpt-4o-mini / gpt-4o / gpt-4.1 / gemini-2.5 و ...)",
                "ارزیابی واقعی کیفیت پیکسلی تصویر، کالیبراسیون با شیء مرجع و Fallback دستی کنترلی",
                "موتور مستقل محاسبات خردایش (D20/D50/D80/D90/Dmax) و ارزیابی خوراک سنگ‌شکن",
                "رندر تصویر پردازش‌شده فقط‌خواندنی (Read-Only)، گزارش مهندسی PDF و اکسل ۶ شیتی",
                "رجیستری نسخه‌های مدل، سیاست مشارکت داده (Opt-Out) و صف انتخاب خودکار نمونه‌ها برای بازبینی متخصص",
            ],
            "future_integration": [
                "زیرساخت آموزش دوره‌ای GPU برای Fine-Tuning مدل اختصاصی YOLO-Seg / Mask R-CNN روی دیتاست تاییدشده معادن",
                "سرویس استنتاج محلی CV (External CV Service Endpoint) در صورت استقرار سرور GPU اختصاصی",
            ],
        },
    })


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def models_catalog_view(request):
    """بروزرسانی و دریافت کاتالوگ مدل‌های قابل انتخاب از AvalAI یا Google Gemini مستقیم."""
    resolve_authorized_tab(request, action="view")
    force = request.query_params.get("refresh") == "1"
    provider_key = request.query_params.get("provider") or "avalai_vision"
    if provider_key == "gemini_direct":
        return Response(GeminiDirectProvider().list_available_models(force_refresh=force))
    return Response(AvalAIVisionProvider().list_available_models(force_refresh=force))


@api_view(["PATCH"])
@permission_classes([IsAuthenticated])
def ai_settings_view(request):
    """ذخیره تنظیمات مدل پیش‌فرض و ارائه‌دهنده AI در سطح تب."""
    tab = resolve_authorized_tab(request, action="manage_settings")
    cfg = dict(tab.type_config or {})
    if "default_model_id" in request.data and str(request.data["default_model_id"]).strip():
        cfg["default_model_id"] = str(request.data["default_model_id"]).strip()[:160]
    if "ai_provider" in request.data and request.data["ai_provider"] in ("avalai_vision", "gemini_direct", "external_cv_service"):
        cfg["ai_provider"] = request.data["ai_provider"]
    if "default_methodology" in request.data and request.data["default_methodology"] in ("area_weighted_2d", "count_weighted_2d"):
        cfg["default_methodology"] = request.data["default_methodology"]
    if "external_cv_endpoint" in request.data:
        cfg["external_cv_endpoint"] = str(request.data["external_cv_endpoint"] or "").strip()[:300]
    tab.type_config = cfg
    tab.save(update_fields=["type_config"])
    log_activity(
        request.user, "update", "تنظیمات هوش مصنوعی انفجار", f"مدل پیش‌فرض: {cfg.get('default_model_id')}",
        request=request, factory=tab.factory,
    )
    return Response({"type_config": tab.type_config})


@api_view(["GET", "PATCH"])
@permission_classes([IsAuthenticated])
def learning_policy_view(request):
    """مشاهده و ویرایش سیاست مشارکت داده در چرخه یادگیری مشترک (شامل Opt-Out قراردادی)."""
    action_perm = "manage_settings" if request.method == "PATCH" else "view"
    tab = resolve_authorized_tab(request, action=action_perm)
    policy = ensure_default_learning_policy(tab)
    if request.method == "GET":
        return Response(SharedLearningPolicySerializer(policy).data)
    ser = SharedLearningPolicySerializer(policy, data=request.data, partial=True)
    ser.is_valid(raise_exception=True)
    ser.save(updated_by=request.user)
    if not policy.participate_in_shared_training:
        # نمونه‌های تاییدنشده در صورت Opt-Out از صف انتخاب خارج می‌شوند
        TrainingSampleRecord.objects.filter(
            tab=tab,
            eligibility_status__in=("eligible_unlabeled", "selected_for_review"),
        ).update(eligibility_status="opted_out")
    return Response(ser.data)


@api_view(["GET"])
@permission_classes([IsAuthenticated])
def historical_trends_view(request):
    """روند تاریخی شاخص‌های D80، D50، D90، درصد درشت‌دانه و کیفیت تحلیل در طول زمان."""
    tab = resolve_authorized_tab(request, action="view")
    qs = FragmentationAnalysis.objects.filter(tab=tab, processing_status="completed").order_by("analysis_date", "id")
    p = request.query_params
    if d_from := p.get("date_from"):
        qs = qs.filter(analysis_date__gte=d_from)
    if d_to := p.get("date_to"):
        qs = qs.filter(analysis_date__lte=d_to)
    if bench := (p.get("bench") or "").strip():
        qs = qs.filter(mining_area_bench__icontains=bench)

    points = []
    for a in qs[:120]:
        points.append({
            "id": a.id,
            "title": a.title,
            "date": a.analysis_date.isoformat(),
            "date_jalali": to_jalali(a.analysis_date),
            "bench": a.mining_area_bench or "—",
            "model_id": a.selected_model_id,
            "d20_mm": a.d20_mm,
            "d50_mm": a.d50_mm,
            "d80_mm": a.d80_mm,
            "d90_mm": a.d90_mm,
            "dmax_mm": a.dmax_mm,
            "coarse_pct": a.coarse_pct,
            "fine_pct": a.fine_pct,
            "oversize_pct": (a.crusher_assessment or {}).get("estimated_exceeding_pct"),
            "quality_score": a.quality_score,
            "quality_status": a.quality_status,
            "fragment_count": a.fragment_count,
        })

    benches = sorted({p_item["bench"] for p_item in points if p_item["bench"] != "—"})
    return Response({
        "count": len(points),
        "benches": benches,
        "points": points,
    })
