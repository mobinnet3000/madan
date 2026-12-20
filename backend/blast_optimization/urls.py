from django.urls import include, path
from rest_framework.routers import DefaultRouter

from .views import (
    CrusherAcceptanceProfileViewSet,
    FragmentationAnalysisViewSet,
    FragmentationComparisonViewSet,
    FragmentationModelVersionViewSet,
    ReferenceObjectCatalogViewSet,
    TrainingDatasetVersionViewSet,
    TrainingSampleRecordViewSet,
    ai_settings_view,
    bootstrap_view,
    historical_trends_view,
    learning_policy_view,
    models_catalog_view,
)

router = DefaultRouter()
router.register(r"reference-objects", ReferenceObjectCatalogViewSet, basename="bo-reference-objects")
router.register(r"crusher-profiles", CrusherAcceptanceProfileViewSet, basename="bo-crusher-profiles")
router.register(r"analyses", FragmentationAnalysisViewSet, basename="bo-analyses")
router.register(r"comparisons", FragmentationComparisonViewSet, basename="bo-comparisons")
router.register(r"model-versions", FragmentationModelVersionViewSet, basename="bo-model-versions")
router.register(r"dataset-versions", TrainingDatasetVersionViewSet, basename="bo-dataset-versions")
router.register(r"training-samples", TrainingSampleRecordViewSet, basename="bo-training-samples")

urlpatterns = [
    path("api/blast-optimization/bootstrap/", bootstrap_view, name="bo-bootstrap"),
    path("api/blast-optimization/models-catalog/", models_catalog_view, name="bo-models-catalog"),
    path("api/blast-optimization/ai-settings/", ai_settings_view, name="bo-ai-settings"),
    path("api/blast-optimization/learning-policy/", learning_policy_view, name="bo-learning-policy"),
    path("api/blast-optimization/trends/", historical_trends_view, name="bo-trends"),
    path("api/blast-optimization/", include(router.urls)),
]
