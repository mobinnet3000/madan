from django.contrib import admin
from core.admin import madan_site
from .models import (
    DailyEquipmentReport,
    FleetDowntimeCategory,
    FleetDowntimeRecord,
    FleetEquipmentGroup,
    FleetOperationalExpense,
    HaulageCycleRecord,
    MaterialCategory,
    MaterialMovementRecord,
    MiningEquipment,
    MiningProductionTarget,
    OperationalLocation,
)


class _BaseMFAdmin(admin.ModelAdmin):
    readonly_fields = ("created_by", "created_at", "updated_by", "updated_at")


for _m in (
    OperationalLocation,
    MaterialCategory,
    FleetEquipmentGroup,
    MiningEquipment,
    FleetDowntimeCategory,
    DailyEquipmentReport,
    HaulageCycleRecord,
    FleetDowntimeRecord,
    MaterialMovementRecord,
    MiningProductionTarget,
    FleetOperationalExpense,
):
    madan_site.register(_m, _BaseMFAdmin)
