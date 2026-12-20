"""ارتقای ایمن تب موجود «بهینه سازی انفجار» (key=blastopt در زیرمنوی استخراج) به ماژول
`blast_optimization` به‌صورت Zero-Loss و ایجاد پیش‌فرض‌های کاتالوگ اشیاء مرجع،
پروفیل سنگ‌شکن فکی، سیاست یادگیری مشترک و رجیستری مدل‌های AvalAI.
"""

from django.db import migrations
from django.utils import timezone

from blast_optimization.models import DEFAULT_MODEL_VERSIONS, DEFAULT_REFERENCE_OBJECTS


def upgrade_existing_blast_optimization_tab(apps, schema_editor):
    FactoryTab = apps.get_model("machines", "FactoryTab")
    FactoryTabInput = apps.get_model("machines", "FactoryTabInput")
    FactoryTabRecord = apps.get_model("machines", "FactoryTabRecord")
    ReferenceObjectCatalog = apps.get_model("blast_optimization", "ReferenceObjectCatalog")
    CrusherAcceptanceProfile = apps.get_model("blast_optimization", "CrusherAcceptanceProfile")
    SharedLearningPolicy = apps.get_model("blast_optimization", "SharedLearningPolicy")
    FragmentationModelVersion = apps.get_model("blast_optimization", "FragmentationModelVersion")

    # ۱) ایجاد رجیستری پیش‌فرض مدل‌های هوش مصنوعی
    existing_models = set(FragmentationModelVersion.objects.values_list("version_code", flat=True))
    now = timezone.now()
    for item in DEFAULT_MODEL_VERSIONS:
        if item["version_code"] not in existing_models:
            FragmentationModelVersion.objects.create(
                deployed_at=now if item["status"] == "active" else None,
                **item,
            )

    # ۲) یافتن و ارتقای ایمن تب موجود «بهینه سازی انفجار» (بدون ایجاد تب تکراری یا منوی جدید)
    for tab in FactoryTab.objects.select_related("parent").all():
        nm = (tab.name or "").strip().replace("ي", "ی").replace("ك", "ک").replace("\u200c", " ")
        is_match = (
            tab.key in ("blastopt", "blast-optimization", "blast_optimization")
            or ("بهینه" in nm and "انفجار" in nm)
        )
        if not is_match:
            continue

        if tab.tab_type == "simple":
            # فقط تب خالی از ورودی/رکورد ساده ارتقا داده می‌شود (Zero-Loss)
            if (
                FactoryTabInput.objects.filter(tab_id=tab.id).exists()
                or FactoryTabRecord.objects.filter(tab_id=tab.id).exists()
            ):
                continue
            tab.tab_type = "blast_optimization"
            tab.icon = "target"
            tab.color = "amber"
            tab.type_config = {
                "ai_provider": "avalai_vision",
                "default_model_id": "gpt-4o-mini",
                "default_methodology": "area_weighted_2d",
                "external_cv_endpoint": "",
            }
            tab.save(update_fields=["tab_type", "icon", "color", "type_config"])

        if tab.tab_type == "blast_optimization":
            existing_codes = set(
                ReferenceObjectCatalog.objects.filter(tab_id=tab.id).values_list("code", flat=True)
            )
            for item in DEFAULT_REFERENCE_OBJECTS:
                if item["code"] not in existing_codes:
                    ReferenceObjectCatalog.objects.create(
                        tab_id=tab.id,
                        is_system=True,
                        is_active=True,
                        **item,
                    )

            if not CrusherAcceptanceProfile.objects.filter(tab_id=tab.id).exists():
                CrusherAcceptanceProfile.objects.create(
                    tab_id=tab.id,
                    name="سنگ‌شکن فکی اولیه (استاندارد)",
                    crusher_type="سنگ‌شکن فکی اولیه (Primary Jaw Crusher)",
                    max_acceptance_size_mm=500.0,
                    optimal_min_mm=100.0,
                    optimal_max_mm=350.0,
                    fine_threshold_mm=100.0,
                    coarse_threshold_mm=400.0,
                    max_oversize_pct=10.0,
                    is_default=True,
                    notes="پروفیل اولیه قابل‌تنظیم برای سنگ‌شکن فکی پایین‌دست.",
                )

            if not SharedLearningPolicy.objects.filter(tab_id=tab.id).exists():
                SharedLearningPolicy.objects.create(
                    tab_id=tab.id,
                    participate_in_shared_training=True,
                    auto_select_useful_samples=True,
                    require_expert_validation_before_training=True,
                )


def noop_reverse(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        ("blast_optimization", "0001_initial"),
        ("machines", "0027_modular_tab_types"),
    ]

    operations = [
        migrations.RunPython(upgrade_existing_blast_optimization_tab, noop_reverse),
    ]
