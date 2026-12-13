from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    DailyEquipmentReportViewSet,
    FleetDowntimeCategoryViewSet,
    FleetDowntimeRecordViewSet,
    FleetEquipmentGroupViewSet,
    FleetOperationalExpenseViewSet,
    HaulageCycleRecordViewSet,
    MaterialCategoryViewSet,
    MaterialMovementRecordViewSet,
    MiningEquipmentViewSet,
    MiningProductionTargetViewSet,
    OperationalLocationViewSet,
    bootstrap_view,
    coordination_analytics_view,
    cost_analytics_view,
    cycle_analytics_view,
    dashboard_view,
    downtime_analytics_view,
    material_analytics_view,
    report_builder_view,
)

router = DefaultRouter()
router.register(r"locations", OperationalLocationViewSet, basename="mf-locations")
router.register(r"material-categories", MaterialCategoryViewSet, basename="mf-material-categories")
router.register(r"equipment-groups", FleetEquipmentGroupViewSet, basename="mf-equipment-groups")
router.register(r"equipments", MiningEquipmentViewSet, basename="mf-equipments")
router.register(r"downtime-categories", FleetDowntimeCategoryViewSet, basename="mf-downtime-categories")
router.register(r"downtime-records", FleetDowntimeRecordViewSet, basename="mf-downtime-records")
router.register(r"daily-reports", DailyEquipmentReportViewSet, basename="mf-daily-reports")
router.register(r"haulage-cycles", HaulageCycleRecordViewSet, basename="mf-haulage-cycles")
router.register(r"material-movements", MaterialMovementRecordViewSet, basename="mf-material-movements")
router.register(r"production-targets", MiningProductionTargetViewSet, basename="mf-production-targets")
router.register(r"expenses", FleetOperationalExpenseViewSet, basename="mf-expenses")

urlpatterns = [
    path("api/mining-fleet/bootstrap/", bootstrap_view, name="mf-bootstrap"),
    path("api/mining-fleet/dashboard/", dashboard_view, name="mf-dashboard"),
    path("api/mining-fleet/cycle-analytics/", cycle_analytics_view, name="mf-cycle-analytics"),
    path("api/mining-fleet/coordination-analytics/", coordination_analytics_view, name="mf-coordination-analytics"),
    path("api/mining-fleet/downtime-analytics/", downtime_analytics_view, name="mf-downtime-analytics"),
    path("api/mining-fleet/material-analytics/", material_analytics_view, name="mf-material-analytics"),
    path("api/mining-fleet/cost-analytics/", cost_analytics_view, name="mf-cost-analytics"),
    path("api/mining-fleet/report-builder/", report_builder_view, name="mf-report-builder"),
    path("api/mining-fleet/", include(router.urls)),
]
