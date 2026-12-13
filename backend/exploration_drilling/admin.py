from django.contrib import admin
from core.admin import madan_site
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
)


class _BaseEDAdmin(admin.ModelAdmin):
    readonly_fields = ("created_by", "created_at", "updated_by", "updated_at")


for _model in (
    ExplorationProject,
    DrillingEquipment,
    DrillHole,
    DrillingDowntimeCategory,
    DailyDrillingReport,
    DrillingDowntimeRecord,
    CoreRecoveryRecord,
    CoreImage,
    RQDMeasurement,
    DrillingPlannedBudget,
    DrillingExpense,
):
    madan_site.register(_model, _BaseEDAdmin)
