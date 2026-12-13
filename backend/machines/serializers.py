from rest_framework import serializers
from django.core.exceptions import ValidationError as DjangoValidationError
from .models import (
    Contractor,
    Factory,
    FactoryDashboardItem,
    PdfReportTemplate,
    ParentTab,
    FactoryTab,
    FactoryTabInput,
    FactoryTabOutput,
    FactoryTabRecord,
    FactoryTabReport,
    FactoryTabWidget,
    Device,
    DeviceLog,
    ProductionLine,
    ProductionLineAttribute,
    ProductionLineTemplate,
    Shift,
    Attribute,
    DeviceTemplate,
    FailureReason,
)
from .jalali import jalali_and_weekday


def _attr_defs(queryset):
    """تبدیل ویژگی‌های الگو (نام + واحد) به لیست سریالایزری."""
    return [{"name": a.name, "unit": a.unit or ""} for a in queryset]


# ── پیمانکار و تعریف‌های نوع آنالیز (قبل از سریالایزر خط تا ارجاع حل شود) ──
class ContractorSerializer(serializers.ModelSerializer):
    factory_name = serializers.CharField(source="factory.name", read_only=True)

    class Meta:
        model = Contractor
        fields = [
            "id",
            "factory",
            "factory_name",
            "name",
            "contact_name",
            "phone",
            "is_active",
            "created_at",
        ]
        read_only_fields = ["created_at"]










class FailureReasonSerializer(serializers.ModelSerializer):
    tab_name = serializers.CharField(source="tab.name", read_only=True, default=None)

    class Meta:
        model = FailureReason
        fields = ["id", "tab", "tab_name", "title"]

    def validate_tab(self, value):
        if value is not None and value.tab_type != "downtime":
            raise serializers.ValidationError("علت خرابی اختصاصی فقط می‌تواند به یک تب توقفاتی متصل شود.")
        return value


class FactorySerializer(serializers.ModelSerializer):
    class Meta:
        model = Factory
        fields = ["id", "name", "address"]


class ProductionLineAttributeSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductionLineAttribute
        fields = ["id", "name", "unit"]


class AttributeSerializer(serializers.ModelSerializer):
    class Meta:
        model = Attribute
        fields = ["id", "name", "unit"]


class DeviceTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = DeviceTemplate
        fields = ["id", "name", "description", "available_attributes"]
        read_only_fields = ["available_attributes"]


class ProductionLineTemplateSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductionLineTemplate
        fields = ["id", "name", "description", "available_attributes"]
        read_only_fields = ["available_attributes"]


class ProductionLineWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = ProductionLine
        fields = ["id", "factory", "name", "description", "line_type", "template", "attributes_values"]
        read_only_fields = ["id"]


class ShiftSerializer(serializers.ModelSerializer):
    class Meta:
        model = Shift
        fields = ["id", "line", "name", "start_time", "end_time", "is_active"]


class DeviceWriteSerializer(serializers.ModelSerializer):
    image = serializers.ImageField(required=False, allow_null=True, use_url=True)

    class Meta:
        model = Device
        fields = ["id", "line", "template", "name", "code", "order", "attributes_values", "image"]
        read_only_fields = ["id"]
        extra_kwargs = {"image": {"required": False, "allow_null": True}}

    def validate_image(self, value):
        if value is None or value == "":
            return value
        max_size = 5 * 1024 * 1024
        if value.size > max_size:
            raise serializers.ValidationError("حجم تصویر نباید بیش از ۵ مگابایت باشد.")
        ext = (value.name or "").lower().rsplit(".", 1)[-1] if "." in (value.name or "") else ""
        if ext not in ("jpg", "jpeg", "png", "webp"):
            raise serializers.ValidationError("فرمت مجاز: jpg, jpeg, png, webp")
        return value


class DeviceSerializer(serializers.ModelSerializer):
    template_name = serializers.ReadOnlyField(source="template.name")
    attribute_defs = serializers.SerializerMethodField()

    class Meta:
        model = Device
        fields = [
            "id",
            "name",
            "code",
            "order",
            "template_name",
            "attributes_values",
            "attribute_defs",
            "image",
        ]

    def get_attribute_defs(self, obj):
        return (
            _attr_defs(obj.template.available_attributes.all())
            if obj.template_id
            else []
        )
















class FactoryFullDetailSerializer(serializers.ModelSerializer):
    shifts = serializers.SerializerMethodField()
    lines = serializers.SerializerMethodField()
    failure_reasons = serializers.SerializerMethodField()
    contractors = ContractorSerializer(many=True, read_only=True)
    parent_tabs = serializers.SerializerMethodField()
    report_tabs = serializers.SerializerMethodField()

    class Meta:
        model = Factory
        fields = ["id", "name", "address", "shifts", "lines", "failure_reasons", "contractors", "parent_tabs", "report_tabs"]

    def get_shifts(self, obj):
        cached = []
        for line in getattr(obj, "lines").all():
            cached.extend(list(getattr(line, "shifts").all()))
        if cached:
            return ShiftSerializer(cached, many=True).data
        from .models import Shift
        return ShiftSerializer(Shift.objects.filter(line__factory=obj), many=True).data

    def get_lines(self, obj):
        lines = getattr(obj, "lines").all()
        out = []
        for l in lines:
            tmpl_attrs = l.template.available_attributes.all() if l.template_id and hasattr(l.template, "available_attributes") else []
            out.append({"id": l.id, "name": l.name, "description": l.description, "line_type": l.line_type, "template_name": l.template.name if l.template_id else "", "attributes_values": l.attributes_values, "attribute_defs": _attr_defs(tmpl_attrs) if l.template_id else [], "devices": DeviceSerializer(l.devices.all(), many=True).data, "shifts": ShiftSerializer(l.shifts.all(), many=True).data})
        return out

    def get_failure_reasons(self, obj):
        from django.db.models import Q

        qs = FailureReason.objects.select_related("tab").filter(
            Q(tab__isnull=True) | Q(tab__factory_id=obj.id)
        ).order_by("id")
        return FailureReasonSerializer(qs, many=True).data

    def get_parent_tabs(self, obj):
        tabs = list(getattr(obj, "parent_tabs").all())
        return ParentTabBriefSerializer(tabs, many=True).data

    def get_report_tabs(self, obj):
        tabs = [t for t in getattr(obj, "report_tabs").all() if t.is_active]
        return FactoryTabBriefSerializer(tabs, many=True).data


class FactoryMinSerializer(serializers.ModelSerializer):
    class Meta:
        model = Factory
        fields = ["id", "name"]


class ProductionLineMinSerializer(serializers.ModelSerializer):
    factory = FactoryMinSerializer(read_only=True)

    class Meta:
        model = ProductionLine
        fields = ["id", "name", "factory"]


class DeviceLogSerializer(serializers.ModelSerializer):
    efficiency = serializers.ReadOnlyField()
    tab_name = serializers.CharField(source="tab.name", read_only=True, default=None)
    line = ProductionLineMinSerializer(read_only=True)
    shift = ShiftSerializer(read_only=True)
    device = DeviceSerializer(read_only=True)
    failure_cause = FailureReasonSerializer(read_only=True)
    date_jalali = serializers.SerializerMethodField()
    day_of_week = serializers.SerializerMethodField()

    class Meta:
        model = DeviceLog
        fields = [
            "id",
            "tab",
            "tab_name",
            "line",
            "shift",
            "date",
            "date_jalali",
            "day_of_week",
            "device",
            "failure_cause",
            "runtime_hours",
            "downtime_hours",
            "failure_description",
            "repair_description",
            "feed_tonnage",
            "product_tonnage",
            "tailing_tonnage",
            "efficiency",
            "created_at",
        ]
        read_only_fields = ["created_at"]

    def get_date_jalali(self, obj):
        return jalali_and_weekday(obj.date)["date_jalali"]

    def get_day_of_week(self, obj):
        return jalali_and_weekday(obj.date)["day_of_week"]


class DeviceLogWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = DeviceLog
        fields = [
            "tab",
            "line",
            "shift",
            "date",
            "device",
            "failure_cause",
            "runtime_hours",
            "downtime_hours",
            "failure_description",
            "repair_description",
            "feed_tonnage",
            "product_tonnage",
            "tailing_tonnage",
        ]

    def validate(self, attrs):
        tab = attrs.get("tab") if "tab" in attrs else getattr(self.instance, "tab", None)
        line = attrs.get("line") if "line" in attrs else getattr(self.instance, "line", None)
        cause = attrs.get("failure_cause") if "failure_cause" in attrs else getattr(self.instance, "failure_cause", None)
        if tab is not None:
            if tab.tab_type != "downtime":
                raise serializers.ValidationError({"tab": "رکورد توقف فقط می‌تواند به تب توقفاتی متصل شود."})
            if line is not None and line.factory_id != tab.factory_id:
                raise serializers.ValidationError({"line": "خط تولید انتخاب‌شده متعلق به کارخانه این تب نیست."})
            allowed_lines = (tab.type_config or {}).get("allowed_line_ids") or []
            if allowed_lines and line is not None and line.id not in allowed_lines:
                raise serializers.ValidationError(
                    {"line": f"خط تولید «{line.name}» در فهرست خطوط مجاز این تب توقفاتی نیست."}
                )
            if cause is not None and cause.tab_id and cause.tab_id != tab.id:
                raise serializers.ValidationError({"failure_cause": "علت خرابی انتخاب‌شده متعلق به این تب نیست."})
        return attrs






# ═══════════════════ سیستم آنالیز داینامیک (تعریف‌محور) ═══════════════════



























# ═══════════════════ تناژ تحویلی خطوط تولید (تعریف‌محور) ═══════════════════


















# ═══════════════════ تب‌های داینامیک کارخانه ═══════════════════


class FactoryTabInputSerializer(serializers.ModelSerializer):
    class Meta:
        model = FactoryTabInput
        fields = ["id", "key", "name", "input_type", "options", "unit", "required", "order", "conditions"]

    def validate(self, attrs):
        from .models import normalize_select_options

        itype = attrs.get("input_type")
        if itype is None and self.instance is not None:
            itype = self.instance.input_type
        if itype is None:
            itype = "number"
        if itype not in ("number", "text", "select"):
            raise serializers.ValidationError(
                {"input_type": "نوع ورودی باید یکی از number/text/select باشد."}
            )
        if itype == "select" or "options" in attrs:
            opts = attrs.get(
                "options",
                getattr(self.instance, "options", []) or [],
            )
            if itype == "select":
                label = attrs.get("name") or (
                    self.instance.name if self.instance else ""
                )
                try:
                    attrs["options"] = normalize_select_options(opts, label=label)
                except Exception as e:  # noqa: BLE001
                    from django.core.exceptions import ValidationError as _DVE

                    if isinstance(e, _DVE):
                        raise serializers.ValidationError({"options": e.messages})
                    raise
            else:
                attrs["options"] = []
        return attrs


def _normalize_output_conditions(raw_conds):
    if not isinstance(raw_conds, dict):
        return {}
    conds = dict(raw_conds)
    on_err = conds.get("on_error")
    allowed_modes = ("error", "store_error", "zero", "empty", "custom")
    if on_err is not None and on_err not in allowed_modes:
        raise serializers.ValidationError(
            {"conditions": f"مقدار on_error باید یکی از {' / '.join(allowed_modes)} باشد."}
        )
    if on_err in (None, "error"):
        conds.pop("on_error", None)

    err_msg = conds.get("error_message")
    if err_msg is not None:
        cleaned_msg = str(err_msg).strip()
        if cleaned_msg and (on_err in (None, "error", "store_error")):
            conds["error_message"] = cleaned_msg
        else:
            conds.pop("error_message", None)

    err_val = conds.get("error_value")
    if on_err == "custom":
        cleaned_val = "" if err_val is None else str(err_val).strip()
        if not cleaned_val:
            raise serializers.ValidationError(
                {"conditions": "در حالت «ثبت مقدار جایگزین»، وارد کردن مقدار دلخواه الزامی است."}
            )
        conds["error_value"] = cleaned_val
    else:
        conds.pop("error_value", None)

    return conds


class FactoryTabOutputSerializer(serializers.ModelSerializer):
    class Meta:
        model = FactoryTabOutput
        fields = ["id", "key", "name", "unit", "formula", "order", "conditions"]

    def validate_conditions(self, value):
        return _normalize_output_conditions(value)


class ParentTabBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = ParentTab
        fields = [
            "id", "key", "name", "description", "icon", "color", "order", "is_active", "disabled_message",
        ]


class ParentTabSerializer(serializers.ModelSerializer):
    class Meta:
        model = ParentTab
        fields = [
            "id", "factory", "key", "name", "description", "icon", "color",
            "order", "is_active", "disabled_message", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]


class FactoryTabSerializer(serializers.ModelSerializer):
    inputs = FactoryTabInputSerializer(many=True, read_only=True)
    outputs = FactoryTabOutputSerializer(many=True, read_only=True)
    parent_name = serializers.CharField(source="parent.name", read_only=True, default=None)
    tab_type_label = serializers.SerializerMethodField()
    tab_type_badge = serializers.SerializerMethodField()

    class Meta:
        model = FactoryTab
        fields = [
            "id", "factory", "parent", "parent_name",
            "tab_type", "tab_type_label", "tab_type_badge", "type_config",
            "key", "name", "description", "record_type",
            "icon", "color", "line_mode", "contractor_mode", "hour_mode",
            "require_line", "contractor_required", "order", "is_active",
            "inputs", "outputs", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def get_tab_type_label(self, obj):
        from .tab_modules import get_tab_module

        return get_tab_module(obj.tab_type).label

    def get_tab_type_badge(self, obj):
        from .tab_modules import get_tab_module

        return get_tab_module(obj.tab_type).badge_label

    def validate(self, attrs):
        from .tab_modules import get_tab_module, is_valid_tab_type

        if self.instance is not None:
            new_type = attrs.get("tab_type")
            if new_type is not None and new_type != self.instance.tab_type:
                raise serializers.ValidationError(
                    {"tab_type": "تغییر نوع تب پس از ساخت امکان‌پذیر نیست."}
                )
            tab_type = self.instance.tab_type
        else:
            tab_type = attrs.get("tab_type") or "simple"
            if not is_valid_tab_type(tab_type):
                raise serializers.ValidationError(
                    {"tab_type": f"نوع تب «{tab_type}» در سیستم ثبت نشده است."}
                )
            attrs["tab_type"] = tab_type

        module = get_tab_module(tab_type)
        if self.instance is None:
            if not attrs.get("icon"):
                attrs["icon"] = module.default_icon
            if not attrs.get("color"):
                attrs["color"] = module.default_color

        if "type_config" in attrs or self.instance is None:
            raw_cfg = attrs.get("type_config")
            if raw_cfg is None:
                raw_cfg = module.default_type_config()
            factory = attrs.get("factory") or (self.instance.factory if self.instance else None)
            temp_tab = self.instance or FactoryTab(factory=factory, tab_type=tab_type)
            try:
                attrs["type_config"] = module.validate_type_config(temp_tab, raw_cfg)
            except ValueError as e:
                raise serializers.ValidationError({"type_config": str(e)})
        return attrs

    def create(self, validated_data):
        from .tab_modules import get_tab_module

        if "line_mode" in validated_data:
            validated_data["require_line"] = (validated_data["line_mode"] == "required")
        elif "require_line" in validated_data:
            validated_data["line_mode"] = "required" if validated_data["require_line"] else "optional"

        if "contractor_mode" in validated_data:
            validated_data["contractor_required"] = (validated_data["contractor_mode"] == "required")
        elif "contractor_required" in validated_data:
            validated_data["contractor_mode"] = "required" if validated_data["contractor_required"] else "optional"

        if "hour_mode" not in validated_data:
            validated_data["hour_mode"] = "required" if validated_data.get("record_type") == "daily" else "disabled"

        instance = FactoryTab.objects.create(**validated_data)
        module = get_tab_module(instance.tab_type)
        if module.capabilities.get("dynamic_inputs") or module.capabilities.get("dynamic_outputs"):
            _sync_tab_nested(instance, self.initial_data)
        else:
            instance.full_clean()
        module.on_tab_created(instance)
        return instance

    def update(self, instance, validated_data):
        from .tab_modules import get_tab_module

        for f in ("parent", "key", "name", "description", "record_type", "icon", "color",
                  "line_mode", "contractor_mode", "hour_mode",
                  "require_line", "contractor_required", "order", "is_active", "type_config"):
            if f in validated_data:
                setattr(instance, f, validated_data[f])
        if "line_mode" in validated_data:
            instance.require_line = (validated_data["line_mode"] == "required")
        elif "require_line" in validated_data:
            instance.line_mode = "required" if validated_data["require_line"] else "optional"

        if "contractor_mode" in validated_data:
            instance.contractor_required = (validated_data["contractor_mode"] == "required")
        elif "contractor_required" in validated_data:
            instance.contractor_mode = "required" if validated_data["contractor_required"] else "optional"

        instance.save()
        module = get_tab_module(instance.tab_type)
        if module.capabilities.get("dynamic_inputs") or module.capabilities.get("dynamic_outputs"):
            _sync_tab_nested(instance, self.initial_data)
        else:
            try:
                instance.full_clean()
            except DjangoValidationError as e:
                raise serializers.ValidationError(
                    {"detail": "; ".join(sum(([str(m) for m in v] for v in e.message_dict.values()), []))}
                )
        return instance


def _sync_tab_nested(instance, data):
    cache = getattr(instance, "_prefetched_objects_cache", None)
    if cache is not None:
        cache.pop("inputs", None)
        cache.pop("outputs", None)
    if data.get("inputs") is not None:
        _sync_tab_inputs(instance, data["inputs"])
    if data.get("outputs") is not None:
        _sync_tab_outputs(instance, data["outputs"])
    if cache is not None:
        cache.pop("inputs", None)
        cache.pop("outputs", None)
    try:
        instance.full_clean()
    except DjangoValidationError as e:
        raise serializers.ValidationError(
            {"detail": "; ".join(sum(([str(m) for m in v] for v in e.message_dict.values()), []))}
        )


def _sync_tab_inputs(instance, items):
    if not isinstance(items, list):
        raise serializers.ValidationError({"inputs": "باید یک لیست باشد."})
    existing = {i.key: i for i in instance.inputs.all()}
    seen = set()
    for idx, item in enumerate(items):
        key = item.get("key")
        if not key:
            raise serializers.ValidationError({"inputs": f"ردیف {idx + 1}: کلید (key) الزامی است."})
        if key in seen:
            raise serializers.ValidationError({"inputs": f"کلید تکراری «{key}»."})
        seen.add(key)
        itype = item.get("input_type", "number")
        if itype not in ("number", "text", "select"):
            raise serializers.ValidationError(
                {"inputs": f"ردیف {idx + 1}: نوع ورودی باید یکی از number/text/select باشد."}
            )
        defaults = {
            "name": item.get("name", key),
            "input_type": itype,
            "options": [],
            "unit": item.get("unit", ""),
            "required": item.get("required", True),
            "order": item.get("order", idx),
            "conditions": item.get("conditions") if isinstance(item.get("conditions"), dict) else {},
        }
        if itype == "select":
            from .models import normalize_select_options

            try:
                defaults["options"] = normalize_select_options(
                    item.get("options") or [], label=defaults["name"]
                )
            except Exception as e:  # noqa: BLE001
                from django.core.exceptions import ValidationError as _DVE

                if isinstance(e, _DVE):
                    raise serializers.ValidationError(
                        {"inputs": f"ردیف {idx + 1}: {'; '.join(e.messages)}"}
                    )
                raise
        if key in existing:
            for f, v in defaults.items():
                setattr(existing[key], f, v)
            existing[key].save()
        else:
            FactoryTabInput.objects.create(tab=instance, key=key, **defaults)
    for key in set(existing.keys()) - seen:
        existing[key].delete()


def _sync_tab_outputs(instance, items):
    if not isinstance(items, list):
        raise serializers.ValidationError({"outputs": "باید یک لیست باشد."})
    existing = {i.key: i for i in instance.outputs.all()}
    seen = set()
    for idx, item in enumerate(items):
        key = item.get("key")
        if not key:
            raise serializers.ValidationError({"outputs": f"ردیف {idx + 1}: کلید (key) الزامی است."})
        if key in seen:
            raise serializers.ValidationError({"outputs": f"کلید تکراری «{key}»."})
        seen.add(key)
        formula = item.get("formula")
        if not formula or not str(formula).strip():
            raise serializers.ValidationError({"outputs": f"فرمول خروجی «{key}» خالی است."})
        defaults = {
            "name": item.get("name", key),
            "unit": item.get("unit", ""),
            "formula": formula,
            "order": item.get("order", idx),
            "conditions": _normalize_output_conditions(item.get("conditions")),
        }
        if key in existing:
            for f, v in defaults.items():
                setattr(existing[key], f, v)
            existing[key].save()
        else:
            FactoryTabOutput.objects.create(tab=instance, key=key, **defaults)
    for key in set(existing.keys()) - seen:
        existing[key].delete()


class FactoryTabBriefSerializer(serializers.ModelSerializer):
    inputs = FactoryTabInputSerializer(many=True, read_only=True)
    outputs = FactoryTabOutputSerializer(many=True, read_only=True)
    parent_name = serializers.CharField(source="parent.name", read_only=True, default=None)
    tab_type_label = serializers.SerializerMethodField()
    tab_type_badge = serializers.SerializerMethodField()

    class Meta:
        model = FactoryTab
        fields = [
            "id", "parent", "parent_name",
            "tab_type", "tab_type_label", "tab_type_badge", "type_config",
            "key", "name", "description", "icon", "color",
            "record_type", "line_mode", "contractor_mode", "hour_mode",
            "require_line", "contractor_required", "order",
            "is_active", "inputs", "outputs",
        ]

    def get_tab_type_label(self, obj):
        from .tab_modules import get_tab_module

        return get_tab_module(obj.tab_type).label

    def get_tab_type_badge(self, obj):
        from .tab_modules import get_tab_module

        return get_tab_module(obj.tab_type).badge_label


class FactoryTabRecordSerializer(serializers.ModelSerializer):
    tab = FactoryTabBriefSerializer(read_only=True)
    line = ProductionLineMinSerializer(read_only=True)
    contractor = ContractorSerializer(read_only=True)
    date_from_jalali = serializers.SerializerMethodField()
    date_to_jalali = serializers.SerializerMethodField()
    linked_records_detail = serializers.SerializerMethodField()

    class Meta:
        model = FactoryTabRecord
        fields = [
            "id", "tab", "line", "contractor",
            "date_from", "date_to", "date_from_jalali", "date_to_jalali",
            "hour", "inputs", "outputs", "note", "linked_records",
            "linked_records_detail", "created_by", "created_at",
        ]
        read_only_fields = ["created_by", "created_at", "outputs"]

    def get_date_from_jalali(self, obj):
        return jalali_and_weekday(obj.date_from)["date_jalali"]

    def get_date_to_jalali(self, obj):
        return jalali_and_weekday(obj.date_to)["date_jalali"]

    def get_linked_records_detail(self, obj):
        from .models import FactoryTabRecord as _Record

        linked = obj.linked_records or {}
        if not linked:
            return []
        linked_map = self.context.get("linked_map")
        detail = []
        for key, rid in linked.items():
            if linked_map is not None:
                rec = linked_map.get(rid)
            else:
                rec = _Record.objects.filter(pk=rid).select_related("tab", "line", "contractor").first()
            if rec is None:
                continue
            detail.append({
                "tab_key": key,
                "record_id": rec.id,
                "tab_name": rec.tab.name if rec.tab_id else "",
                "line_name": rec.line.name if rec.line_id else None,
                "date_from": rec.date_from.isoformat() if rec.date_from else None,
                "date_to": rec.date_to.isoformat() if rec.date_to else None,
                "hour": rec.hour.strftime("%H:%M") if rec.hour else None,
                "inputs": rec.inputs or {},
                "outputs": rec.outputs or {},
            })
        return detail


class FactoryTabRecordListSerializer(serializers.ModelSerializer):
    """سریالایزر سبک برای لیست روزمحور رکوردهای تب (بدون تکرار اسکیمای ورودی/خروجی در هر ردیف)."""

    tab = serializers.SerializerMethodField()
    line = serializers.SerializerMethodField()
    contractor = serializers.SerializerMethodField()
    date_from_jalali = serializers.SerializerMethodField()
    date_to_jalali = serializers.SerializerMethodField()
    linked_records_detail = serializers.SerializerMethodField()

    class Meta:
        model = FactoryTabRecord
        fields = [
            "id", "tab", "line", "contractor",
            "date_from", "date_to", "date_from_jalali", "date_to_jalali",
            "hour", "inputs", "outputs", "note", "linked_records",
            "linked_records_detail", "created_by", "created_at",
        ]

    def get_tab(self, obj):
        return {"id": obj.tab_id, "key": obj.tab.key, "name": obj.tab.name} if obj.tab_id else None

    def get_line(self, obj):
        return {"id": obj.line_id, "name": obj.line.name} if obj.line_id else None

    def get_contractor(self, obj):
        return {"id": obj.contractor_id, "name": obj.contractor.name} if obj.contractor_id else None

    def _jalali_cached(self, d):
        if not d:
            return ""
        cache = self.context.setdefault("jalali_cache", {})
        res = cache.get(d)
        if res is None:
            res = jalali_and_weekday(d)["date_jalali"]
            cache[d] = res
        return res

    def get_date_from_jalali(self, obj):
        return self._jalali_cached(obj.date_from)

    def get_date_to_jalali(self, obj):
        return self._jalali_cached(obj.date_to)

    def get_linked_records_detail(self, obj):
        linked = obj.linked_records or {}
        if not linked:
            return []
        linked_map = self.context.get("linked_map") or {}
        detail = []
        for key, rid in linked.items():
            rec = linked_map.get(rid)
            if rec is None:
                continue
            detail.append({
                "tab_key": key,
                "record_id": rec.id,
                "tab_name": rec.tab.name if rec.tab_id else "",
                "line_name": rec.line.name if rec.line_id else None,
                "date_from": rec.date_from.isoformat() if rec.date_from else None,
                "date_to": rec.date_to.isoformat() if rec.date_to else None,
                "hour": rec.hour.strftime("%H:%M") if rec.hour else None,
                "inputs": rec.inputs or {},
                "outputs": rec.outputs or {},
            })
        return detail


class FactoryTabRecordWriteSerializer(serializers.ModelSerializer):
    class Meta:
        model = FactoryTabRecord
        fields = ["tab", "line", "contractor", "date_from", "date_to", "hour", "inputs", "note", "linked_records"]


class FactoryTabWidgetSerializer(serializers.ModelSerializer):
    class Meta:
        model = FactoryTabWidget
        fields = ["id", "widget_type", "title", "order", "is_active", "config"]

    def validate(self, attrs):
        from .tab_reports import WIDGET_TYPES, validate_widget_config

        wtype = attrs.get("widget_type") or (self.instance.widget_type if self.instance else None)
        if wtype not in WIDGET_TYPES:
            raise serializers.ValidationError(
                {"widget_type": f"نوع ویجت «{wtype}» ناشناخته است؛ انواع مجاز: {sorted(WIDGET_TYPES)}"}
            )
        config = attrs.get("config", getattr(self.instance, "config", {}) or {})
        if not isinstance(config, dict):
            raise serializers.ValidationError({"config": "تنظیمات ویجت باید یک شیء باشد."})
        report = self.context.get("report") or (self.instance.report if self.instance else None)
        if report is not None:
            try:
                metric_keys = [m.get("key") for m in (report.metrics or []) if isinstance(m, dict)]
                cleaned = validate_widget_config(report.effective_tab, wtype, config, metric_keys=metric_keys)
                pid = (cleaned.get("layout") or {}).get("parent_id") if isinstance(cleaned, dict) else None
                if pid is not None:
                    if self.instance is not None and pid == self.instance.id:
                        raise ValueError("یک ویجت نمی‌تواند زیرمجموعه خودش باشد.")
                    if not report.widgets.filter(pk=pid).exists():
                        raise ValueError("ویجت والد انتخاب‌شده در این گزارش وجود ندارد.")
                attrs["config"] = cleaned
            except ValueError as e:
                raise serializers.ValidationError({"config": str(e)})
        return attrs


class FactoryTabReportSerializer(serializers.ModelSerializer):
    widgets = FactoryTabWidgetSerializer(many=True, read_only=True)

    class Meta:
        model = FactoryTabReport
        fields = [
            "id", "scope", "factory", "tab", "name", "description", "is_default", "order", "is_active",
            "filters", "metrics", "widgets", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        from .tab_modules import get_tab_module
        from .tab_reports import (
            ALLOWED_DOWNTIME_FILTERS,
            build_downtime_tab_proxy,
            normalize_report_filters,
            validate_report_metrics,
        )

        scope = attrs.get("scope") or (self.instance.scope if self.instance else "tab")
        factory = attrs.get("factory") or (self.instance.factory if self.instance else None) or self.context.get("factory")
        tab = attrs.get("tab") or (self.instance.tab if self.instance else None)
        if tab is None and self.context.get("tab") is not None:
            tab = self.context["tab"]
            attrs["tab"] = tab

        if scope == "downtime" and tab is None:
            if factory is None:
                raise serializers.ValidationError({"factory": "برای گزارش توقفات، انتخاب کارخانه الزامی است."})
            attrs["factory"] = factory
            attrs["tab"] = None
            etab = build_downtime_tab_proxy(factory)
            allowed_filters = ALLOWED_DOWNTIME_FILTERS
        else:
            if tab is None:
                raise serializers.ValidationError({"tab": "انتخاب تب الزامی است."})
            attrs["scope"] = "tab"
            if factory is None:
                attrs["factory"] = tab.factory
            module = get_tab_module(tab.tab_type)
            etab = module.get_effective_tab(tab)
            allowed_filters = module.get_allowed_report_filters(tab)

        if "filters" in attrs:
            if not isinstance(attrs["filters"], list) or any(f not in allowed_filters for f in attrs["filters"]):
                raise serializers.ValidationError(
                    {"filters": f"فیلترها باید زیرمجموعه‌ای از {list(allowed_filters)} باشند."}
                )
            attrs["filters"] = normalize_report_filters(attrs["filters"], allowed=allowed_filters)
        if "metrics" in attrs and etab is not None:
            try:
                attrs["metrics"] = validate_report_metrics(etab, attrs["metrics"] or [])
            except ValueError as e:
                raise serializers.ValidationError({"metrics": str(e)})
        return attrs


class FactoryDashboardItemSerializer(serializers.ModelSerializer):
    report_name = serializers.CharField(source="report.name", read_only=True)
    report_scope = serializers.CharField(source="report.scope", read_only=True)
    tab_id = serializers.IntegerField(source="report.tab_id", read_only=True, default=None)
    tab_name = serializers.CharField(source="report.tab.name", read_only=True, default=None)
    tab_type = serializers.CharField(source="report.tab.tab_type", read_only=True, default=None)
    parent_tab_name = serializers.CharField(source="report.tab.parent.name", read_only=True, default=None)
    widget_title = serializers.CharField(source="widget.title", read_only=True, default=None)
    widget_type = serializers.CharField(source="widget.widget_type", read_only=True, default=None)

    class Meta:
        model = FactoryDashboardItem
        fields = [
            "id", "factory", "title", "report", "report_name", "report_scope",
            "tab_id", "tab_name", "tab_type", "parent_tab_name",
            "widget", "widget_title", "widget_type",
            "date_range_mode", "date_from", "date_to",
            "col_span", "target_roles", "target_users",
            "order", "is_active", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        factory = attrs.get("factory") or (self.instance.factory if self.instance else None)
        report = attrs.get("report") or (self.instance.report if self.instance else None)
        widget = attrs.get("widget") if "widget" in attrs else (self.instance.widget if self.instance else None)

        if report is not None:
            rep_fac_id = report.factory_id or (report.tab.factory_id if report.tab_id else None)
            if factory is not None and rep_fac_id and rep_fac_id != factory.id:
                raise serializers.ValidationError({"report": "گزارش انتخابی متعلق به این کارخانه نیست."})
            if widget is not None and widget.report_id != report.id:
                raise serializers.ValidationError({"widget": "ویجت انتخابی متعلق به این گزارش نیست."})
        return attrs


class PdfReportTemplateSerializer(serializers.ModelSerializer):
    tab_name = serializers.CharField(source="tab.name", read_only=True, default=None)

    class Meta:
        model = PdfReportTemplate
        fields = [
            "id", "factory", "scope", "tab", "tab_name",
            "title", "subtitle", "selected_widgets",
            "include_raw_table", "include_charts",
            "is_default", "is_active", "created_at", "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    def validate(self, attrs):
        factory = attrs.get("factory") or (self.instance.factory if self.instance else None)
        tab = attrs.get("tab") if "tab" in attrs else (self.instance.tab if self.instance else None)
        scope = attrs.get("scope") or (self.instance.scope if self.instance else "tab")
        if scope == "tab" and tab is not None and factory is not None and tab.factory_id != factory.id:
            raise serializers.ValidationError({"tab": "تب انتخابی متعلق به این کارخانه نیست."})
        if scope != "tab":
            attrs["tab"] = None
        return attrs

    def create(self, validated_data):
        instance = super().create(validated_data)
        if instance.is_default:
            PdfReportTemplate.objects.filter(
                factory=instance.factory, scope=instance.scope, tab=instance.tab
            ).exclude(pk=instance.pk).update(is_default=False)
        return instance

    def update(self, instance, validated_data):
        instance = super().update(instance, validated_data)
        if instance.is_default:
            PdfReportTemplate.objects.filter(
                factory=instance.factory, scope=instance.scope, tab=instance.tab
            ).exclude(pk=instance.pk).update(is_default=False)
        return instance
