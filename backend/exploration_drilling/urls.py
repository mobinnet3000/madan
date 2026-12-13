from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CoreImageViewSet,
    CoreRecoveryRecordViewSet,
    DailyDrillingReportViewSet,
    DrillHoleViewSet,
    DrillingDowntimeCategoryViewSet,
    DrillingDowntimeRecordViewSet,
    DrillingEquipmentViewSet,
    DrillingExpenseViewSet,
    DrillingPlannedBudgetViewSet,
    ExplorationProjectViewSet,
    RQDMeasurementViewSet,
    bootstrap_view,
    core_analytics_view,
    cost_analytics_view,
    dashboard_analytics_view,
    downtime_analytics_view,
    report_builder_view,
)

router = DefaultRouter()
router.register(r"projects", ExplorationProjectViewSet, basename="ed-projects")
router.register(r"equipments", DrillingEquipmentViewSet, basename="ed-equipments")
router.register(r"drill-holes", DrillHoleViewSet, basename="ed-drill-holes")
router.register(r"downtime-categories", DrillingDowntimeCategoryViewSet, basename="ed-downtime-categories")
router.register(r"downtime-records", DrillingDowntimeRecordViewSet, basename="ed-downtime-records")
router.register(r"daily-reports", DailyDrillingReportViewSet, basename="ed-daily-reports")
router.register(r"core-records", CoreRecoveryRecordViewSet, basename="ed-core-records")
router.register(r"core-images", CoreImageViewSet, basename="ed-core-images")
router.register(r"rqd-measurements", RQDMeasurementViewSet, basename="ed-rqd-measurements")
router.register(r"budgets", DrillingPlannedBudgetViewSet, basename="ed-budgets")
router.register(r"expenses", DrillingExpenseViewSet, basename="ed-expenses")

urlpatterns = [
    path("api/exploration-drilling/bootstrap/", bootstrap_view, name="ed-bootstrap"),
    path("api/exploration-drilling/dashboard/", dashboard_analytics_view, name="ed-dashboard"),
    path("api/exploration-drilling/downtime-analytics/", downtime_analytics_view, name="ed-downtime-analytics"),
    path("api/exploration-drilling/core-analytics/", core_analytics_view, name="ed-core-analytics"),
    path("api/exploration-drilling/cost-analytics/", cost_analytics_view, name="ed-cost-analytics"),
    path("api/exploration-drilling/report-builder/", report_builder_view, name="ed-report-builder"),
    path("api/exploration-drilling/", include(router.urls)),
]
