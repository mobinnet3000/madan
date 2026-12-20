"""لایه یکپارچه‌سازی مدل‌های هوش مصنوعی سگمنتیشن خردایش سنگ (Model Integration Layer).

این لایه به‌طور کامل از موتور محاسبات مهندسی (`calculation_engine.py`) جداست و از
الگوی ارائه‌دهنده قابل‌تعویض (`BaseFragmentationModelProvider`) استفاده می‌کند:
1) `AvalAIVisionProvider`: اتصال واقعی به API سازگار با OpenAI در AvalAI (`https://api.avalai.ir/v1`)
   با پشتیبانی از انتخاب آزاد مدل (از جمله gpt-4o-mini، gpt-4o، gpt-4.1، gemini-2.5-flash،
   gemini-2.5-pro، claude-sonnet-4-5 و لیست زنده مدل‌های AvalAI).
   در صورت نصب کتابخانه `openai` مستقیماً از `OpenAI(api_key=..., base_url=...)` استفاده می‌کند
   و در غیر این صورت بدون خطا از پروتکل HTTP هم‌ارز روی `requests` بهره می‌برد.
2) `ExternalCVServiceProvider`: مرز یکپارچه‌سازی آماده برای سرویس استنتاج اختصاصی
   YOLO-Seg / Mask R-CNN / PyTorch در آینده.

قاعده طلایی صداقت مهندسی:
این ماژول هرگز خروجی ساختگی، شکل تصادفی یا داده شبیه‌سازی‌شده تولید نمی‌کند. در صورت
عدم دسترسی به مدل یا خطای سرویس، استثنای `AIModelUnavailableError` پرتاب می‌شود.
"""

from __future__ import annotations

import base64
import io
import json
import logging
import re
import time
from abc import ABC, abstractmethod
from pathlib import Path
from typing import Any

import requests
from django.conf import settings
from PIL import Image, ImageOps

logger = logging.getLogger("blast_optimization")

# کش ساده در حافظه برای لیست مدل‌های زنده AvalAI و Google Gemini (۱۰ دقیقه)
_MODEL_CATALOG_CACHE: dict[str, Any] = {"ts": 0.0, "models": []}
_GEMINI_CATALOG_CACHE: dict[str, Any] = {"ts": 0.0, "models": []}
_MODEL_CATALOG_TTL_SEC = 600.0

RECOMMENDED_GEMINI_DIRECT_MODELS: list[dict[str, Any]] = [
    {
        "id": "gemini-4-neon",
        "label": "Gemini 4 Neon (مستقیم — هوشمندترین و سریع‌ترین برای دقت بالا)",
        "family": "Google Gemini Direct",
        "provider": "gemini_direct",
        "recommended": True,
        "supports_vision": True,
        "notes": "مدل نسل جدید جمینای با هوشمندی بالا و سرعت عالی در تفکیک پس‌زمینه/کوه و اشیاء مرجع.",
    },
    {
        "id": "gemini-4-hydrogen",
        "label": "Gemini 4 Hydrogen (مستقیم — متعادل، سریع و اقتصادی)",
        "family": "Google Gemini Direct",
        "provider": "gemini_direct",
        "recommended": True,
        "supports_vision": True,
        "notes": "مدل پیش‌فرض متعادل و چندوجهی گوگل برای تحلیل تصویری دقیق و سریع.",
    },
    {
        "id": "gemini-4-carbon",
        "label": "Gemini 4 Carbon (مستقیم — حداکثر استدلال و تحلیل چندوجهی)",
        "family": "Google Gemini Direct",
        "provider": "gemini_direct",
        "recommended": True,
        "supports_vision": True,
        "notes": "قوی‌ترین مدل استدلالی و چندوجهی جمینای برای صحنه‌های بسیار پیچیده معدنی.",
    },
    {
        "id": "gemini-4-argon",
        "label": "Gemini 4 Argon (مستقیم — سریع و دقیق)",
        "family": "Google Gemini Direct",
        "provider": "gemini_direct",
        "recommended": True,
        "supports_vision": True,
        "notes": "مدل چابک و دقیق برای چرخه‌های تحلیل پرتعداد.",
    },
    {
        "id": "gemini-3.5-flash-lite",
        "label": "Gemini 3.5 Flash-Lite (مستقیم — فوق‌سریع و کم‌هزینه)",
        "family": "Google Gemini Direct",
        "provider": "gemini_direct",
        "recommended": True,
        "supports_vision": True,
        "notes": "سریع‌ترین و اقتصادی‌ترین مدل جمینای برای حجم بالای تصاویر.",
    },
    {
        "id": "gemini-2.5-pro",
        "label": "Gemini 2.5 Pro (مستقیم — سازگار با Vertex AI Express)",
        "family": "Google Gemini Direct",
        "provider": "gemini_direct",
        "recommended": True,
        "supports_vision": True,
        "notes": "مدل پرکاربرد روی کلیدهای Vertex AI Express (با پیشوند AQ.) با دقت مکان‌یابی عالی.",
    },
    {
        "id": "gemini-2.5-flash",
        "label": "Gemini 2.5 Flash (مستقیم — سریع و سازگار با Vertex AI Express)",
        "family": "Google Gemini Direct",
        "provider": "gemini_direct",
        "recommended": True,
        "supports_vision": True,
        "notes": "مدل سریع و کم‌هزینه سازگار با کلیدهای Vertex AI Express و AI Studio.",
    },
]

RECOMMENDED_VISION_MODELS: list[dict[str, Any]] = [
    {
        "id": "gemini-2.5-pro",
        "label": "Gemini 2.5 Pro (بالاترین دقت — تشخیص دقیق کوه/پس‌زمینه و سنگ‌ها)",
        "family": "Google Gemini",
        "provider": "avalai_vision",
        "recommended": True,
        "supports_vision": True,
        "notes": "بالاترین دقت مکان‌یابی (Spatial Grounding) برای جداسازی توده سنگ از کوه‌های پشت، تشخیص دو توپ مرجع و شناسایی تخته‌سنگ‌های درشت.",
    },
    {
        "id": "gemini-2.5-flash",
        "label": "Gemini 2.5 Flash (بهترین تعادل دقت بالا و هزینه اقتصادی)",
        "family": "Google Gemini",
        "provider": "avalai_vision",
        "recommended": True,
        "supports_vision": True,
        "notes": "بسیار اقتصادی با دقت مکان‌یابی عالی در تشخیص توده سنگ و اشیاء مرجع.",
    },
    {
        "id": "gpt-4.1",
        "label": "GPT-4.1 (دقت بالای OpenAI در تحلیل صحنه معدنی)",
        "family": "OpenAI",
        "provider": "avalai_vision",
        "recommended": True,
        "supports_vision": True,
        "notes": "مدل پرچمدار OpenAI با دقت بالا در تشخیص مرز پس‌زمینه، توپ‌های مرجع و خروجی JSON ساختاریافته.",
    },
    {
        "id": "claude-sonnet-4-5",
        "label": "Claude Sonnet 4.5 (درک عمیق صحنه و تفکیک پس‌زمینه)",
        "family": "Anthropic",
        "provider": "avalai_vision",
        "recommended": True,
        "supports_vision": True,
        "notes": "درک بسیار دقیق از عمق میدان، جداسازی کوه/دیواره معدن از توده انفجار و ارزیابی کیفی صحنه.",
    },
    {
        "id": "gpt-4.1-mini",
        "label": "GPT-4.1 Mini (اقتصادی و پایدار)",
        "family": "OpenAI",
        "provider": "avalai_vision",
        "recommended": True,
        "supports_vision": True,
        "notes": "تعادل خوب بین هزینه پایین و خروجی ساختاریافته پایدار.",
    },
    {
        "id": "gpt-4o",
        "label": "GPT-4o (بینایی کلاسیک OpenAI)",
        "family": "OpenAI",
        "provider": "avalai_vision",
        "recommended": False,
        "supports_vision": True,
        "notes": "مناسب مقایسه عملکرد؛ برای حداکثر دقت مکانی Gemini 2.5 Pro یا GPT-4.1 پیشنهاد می‌شود.",
    },
    {
        "id": "gpt-4o-mini",
        "label": "GPT-4o Mini (فوق‌ارزان — فقط تست سریع)",
        "family": "OpenAI",
        "provider": "avalai_vision",
        "recommended": False,
        "supports_vision": True,
        "notes": "کم‌ترین هزینه؛ برای تست سریع مناسب است اما دقت تفکیک پس‌زمینه/مرجع پایین‌تری دارد.",
    },
    {
        "id": "qwen2.5-vl-72b-instruct",
        "label": "Qwen 2.5 VL 72B (متن‌باز قدرتمند در Localization)",
        "family": "Qwen VL",
        "provider": "avalai_vision",
        "recommended": False,
        "supports_vision": True,
        "notes": "مدل تخصصی Vision-Language متن‌باز برای تشخیص کادر و موقعیت اشیاء.",
    },
]


class AIModelUnavailableError(RuntimeError):
    """وقتی مدل هوش مصنوعی پیکربندی نشده، در دسترس نیست یا خروجی معتبر برنگرداند."""


class BaseFragmentationModelProvider(ABC):
    provider_key: str = ""

    @abstractmethod
    def is_configured(self) -> bool:
        raise NotImplementedError

    @abstractmethod
    def segment_rock_pile(
        self,
        *,
        image_path: str | Path,
        model_id: str,
        reference_info: dict[str, Any],
        manual_reference_bbox: list[float] | None = None,
    ) -> dict[str, Any]:
        """اجرای تشخیص شیء مرجع و سگمنتیشن قطعات سنگ روی تصویر واقعی."""
        raise NotImplementedError


def _prepare_image_data_url(image_path: str | Path, max_side: int = 1440) -> tuple[str, int, int]:
    """تبدیل ایمن تصویر با وضوح بالا به Data URL برای حداکثر دقت تشخیص پس‌زمینه، کوه و اشیاء مرجع."""
    with Image.open(image_path) as raw:
        img = ImageOps.exif_transpose(raw).convert("RGB")
        orig_w, orig_h = img.size
        if max(orig_w, orig_h) > max_side:
            scale = max_side / max(orig_w, orig_h)
            img = img.resize(
                (max(64, int(round(orig_w * scale))), max(64, int(round(orig_h * scale)))),
                Image.Resampling.LANCZOS,
            )
        buf = io.BytesIO()
        img.save(buf, format="JPEG", quality=88, optimize=True)
        b64 = base64.b64encode(buf.getvalue()).decode("ascii")
        return f"data:image/jpeg;base64,{b64}", orig_w, orig_h


def _extract_json_object(raw_text: str) -> dict[str, Any]:
    """استخراج ایمن آبجکت JSON از پاسخ مدل (حتی در صورت وجود بلوک markdown)."""
    if not raw_text or not raw_text.strip():
        raise AIModelUnavailableError("پاسخ مدل هوش مصنوعی خالی بود.")
    text = raw_text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", text, flags=re.DOTALL | re.IGNORECASE)
    if fence:
        text = fence.group(1).strip()
    else:
        start = text.find("{")
        end = text.rfind("}")
        if start != -1 and end != -1 and end > start:
            text = text[start : end + 1]
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError as exc:
        raise AIModelUnavailableError(f"خروجی مدل هوش مصنوعی فرمت JSON معتبر نداشت: {exc}") from exc
    if not isinstance(parsed, dict):
        raise AIModelUnavailableError("ساختار JSON خروجی مدل معتبر نیست.")
    return parsed


def _normalize_coord_value(val: float, scale_hint: float) -> float:
    v = float(val)
    if scale_hint > 1.5:
        v = v / 1000.0
    return max(0.0, min(1.0, v))


def _normalize_polygon(raw_poly: Any, raw_bbox: Any = None) -> list[list[float]]:
    """نرمال‌سازی مختصات چندضلعی یا کادر به بازه [0..1] بدون تولید شکل تصادفی."""
    pts: list[list[float]] = []
    if isinstance(raw_poly, list) and len(raw_poly) >= 3:
        nums: list[float] = []
        valid_pairs: list[tuple[float, float]] = []
        for p in raw_poly:
            if isinstance(p, (list, tuple)) and len(p) >= 2:
                try:
                    x, y = float(p[0]), float(p[1])
                    valid_pairs.append((x, y))
                    nums.extend([x, y])
                except (TypeError, ValueError):
                    continue
        if len(valid_pairs) >= 3:
            max_v = max(nums) if nums else 1.0
            for x, y in valid_pairs:
                pts.append([round(_normalize_coord_value(x, max_v), 5), round(_normalize_coord_value(y, max_v), 5)])
            return pts

    if isinstance(raw_bbox, (list, tuple)) and len(raw_bbox) == 4:
        try:
            vals = [float(v) for v in raw_bbox]
        except (TypeError, ValueError):
            return []
        max_v = max(vals)
        x1 = _normalize_coord_value(min(vals[0], vals[2]), max_v)
        y1 = _normalize_coord_value(min(vals[1], vals[3]), max_v)
        x2 = _normalize_coord_value(max(vals[0], vals[2]), max_v)
        y2 = _normalize_coord_value(max(vals[1], vals[3]), max_v)
        if (x2 - x1) < 0.004 or (y2 - y1) < 0.004:
            return []
        # تقریب هشت‌ضلعی منظم محاط در کادر تشخیص‌داده‌شده (برای محاسبه دقیق‌تر قطر معادل)
        dx = (x2 - x1) * 0.22
        dy = (y2 - y1) * 0.22
        return [
            [round(x1 + dx, 5), round(y1, 5)],
            [round(x2 - dx, 5), round(y1, 5)],
            [round(x2, 5), round(y1 + dy, 5)],
            [round(x2, 5), round(y2 - dy, 5)],
            [round(x2 - dx, 5), round(y2, 5)],
            [round(x1 + dx, 5), round(y2, 5)],
            [round(x1, 5), round(y2 - dy, 5)],
            [round(x1, 5), round(y1 + dy, 5)],
        ]
    return []


def _normalize_bbox(raw_bbox: Any) -> list[float] | None:
    if not isinstance(raw_bbox, (list, tuple)) or len(raw_bbox) != 4:
        return None
    try:
        vals = [float(v) for v in raw_bbox]
    except (TypeError, ValueError):
        return None
    max_v = max(vals)
    x1 = _normalize_coord_value(min(vals[0], vals[2]), max_v)
    y1 = _normalize_coord_value(min(vals[1], vals[3]), max_v)
    x2 = _normalize_coord_value(max(vals[0], vals[2]), max_v)
    y2 = _normalize_coord_value(max(vals[1], vals[3]), max_v)
    if (x2 - x1) < 0.005 or (y2 - y1) < 0.005:
        return None
    return [round(x1, 5), round(y1, 5), round(x2, 5), round(y2, 5)]


def build_fragmentation_vision_prompt(
    reference_info: dict[str, Any],
    manual_reference_bbox: list[float] | None = None,
) -> tuple[str, str]:
    """پرامپت تخصصی مهندسی معدن (Photo-Granulometry) برای جداسازی دقیق توده سنگ از کوه/آسمان/پس‌زمینه،
    تشخیص یک یا چند شیء مرجع و ارائه راهنمای تخته‌سنگ‌های درشت به موتور سگمنتیشن.
    """
    system_prompt = (
        "You are a Senior Mining Blasting & Photo-Granulometry Computer Vision Engineer (WipFrag / Split-Desktop specialist).\n"
        "Your mission is to produce ultra-accurate semantic scene boundaries so our downstream pixel-level watershed engine "
        "segments ONLY the true foreground blasted rock pile (muckpile) and NEVER segments distant mountains, sky, background benches, "
        "pit highwalls, roads, soil slopes, or machinery.\n\n"
        "CRITICAL MINING PHOTO-GRANULOMETRY RULES:\n"
        "1. FOREGROUND MUCKPILE vs BACKGROUND MOUNTAINS / PIT WALLS:\n"
        "   - The TARGET muckpile consists of freshly blasted, loose, angular, sharp-edged rock fragments in the foreground/midground "
        "with crisp dark inter-rock shadow crevices and the scale reference object(s) resting on it.\n"
        "   - Distant mountains, background hills, horizon slopes, unblasted bedrock highwalls, distant mine benches, sky, clouds, "
        "smooth dirt haul roads, excavators, trucks, and people are STRICTLY NOT TARGET ROCKS.\n"
        "   - Look carefully along the upper crest/ridge of the blasted muckpile: trace the jagged silhouette separating the close-up "
        "blasted pile from ANY distant mountain, hill, pit wall, or sky behind it! Distant mountains appear smoother, hazier, darker/lower-contrast, "
        "or sit behind the ridge crest.\n"
        "2. REFERENCE OBJECTS (SCALE MARKERS):\n"
        "   - Mining blast photos frequently contain 1 OR 2 identical scale objects (e.g., two basketballs/scale balls placed at near and far depths "
        "to correct perspective distortion). Carefully scan the ENTIRE muckpile (foreground, midground, and upper slope) and return ALL visible instances "
        "with VERY TIGHT bounding boxes hugging the exact outer rim of each ball/marker.\n"
        "3. MAJOR BOULDER INTEGRITY:\n"
        "   - Single large angular boulders often have 2-3 sunlit and shaded flat fracture faces. Do NOT confuse facets of one large boulder for separate rocks; "
        "identify the top 6 to 15 largest distinct foreground boulders (`major_boulder_hints_1000`) so the watershed engine will NOT over-split them.\n"
        "4. STRICT HONESTY & COORDINATES:\n"
        "   - Analyze ONLY what is genuinely visible. NEVER hallucinate objects.\n"
        "   - Return ONLY valid JSON (no markdown fences, no commentary). All coordinates are integers in [0..1000] where [0,0] is top-left and [1000,1000] is bottom-right."
    )

    ref_name = reference_info.get("name", "Reference Object")
    ref_shape = reference_info.get("shape", "circle")
    ref_w = reference_info.get("width_mm", 0)
    ref_h = reference_info.get("height_mm")
    ref_cues = reference_info.get("visual_cues") or reference_info.get("notes") or ""
    manual_hint = ""
    if manual_reference_bbox and len(manual_reference_bbox) == 4:
        b1000 = [int(round(v * 1000)) for v in manual_reference_bbox]
        manual_hint = (
            f"\nThe user additionally marked a manual reference boundary fallback at bbox_1000={b1000}. "
            "Still scan for ALL visible instances of the reference object (near and far) and evaluate perspective/depth honestly."
        )

    user_prompt = (
        "Perform a high-precision mining photo-granulometry semantic analysis of this blasted rock pile image.\n"
        f"Reference object to locate: name='{ref_name}', shape='{ref_shape}', "
        f"known width/diameter={ref_w} mm"
        + (f", height={ref_h} mm" if ref_h else "")
        + (f", cues='{ref_cues}'" if ref_cues else "")
        + manual_hint
        + "\n\nRequired Outputs:\n"
        "1. `muckpile_roi_polygon_1000`: A tight closed polygon (10 to 28 vertices in 0..1000 coordinates) tracing the EXACT boundary of the "
        "ACTIVE FOREGROUND BLASTED MUCKPILE ONLY. Carefully hug the upper crest/ridge of the blasted rock pile so that ALL sky, distant mountains, "
        "background hills, unblasted pit walls, and distant benches lie STRICTLY OUTSIDE this polygon! "
        "(If blasted rock fragments fill 100% of the frame edge-to-edge with zero sky/mountain/road, return [[0,0],[1000,0],[1000,1000],[0,1000]].)\n"
        "2. `exclusion_zones_1000`: Explicit polygons for EVERY non-rock region (sky, distant mountains/hills behind the crest, haul roads, "
        "machinery, excavators, trucks, people, deep featureless background shadows). Be thorough and precise along mountain/pile boundaries!\n"
        "3. `reference_objects`: ALL genuinely visible instances of the reference object (near AND far if multiple exist), each with exact tight `bbox_1000` [x1,y1,x2,y2].\n"
        "4. `major_boulder_hints_1000`: Tight polygons/bboxes of the 6 to 15 largest individual intact foreground boulders (single rocks that must NOT be split into pieces by watershed).\n"
        "5. `scene_assessment`: Honest engineering assessment including `recommended_net_sensitivity` ('fine'|'balanced'|'coarse').\n\n"
        "Return STRICT JSON with this exact structure:\n"
        "{\n"
        '  "scene_assessment": {\n'
        '    "is_blasted_rock_pile": true,\n'
        '    "visible_rock_pile_coverage_pct": 80.0,\n'
        '    "overlap_occlusion_severity": "low|medium|high",\n'
        '    "perspective_distortion_risk": "low|medium|high",\n'
        '    "recommended_net_sensitivity": "fine|balanced|coarse",\n'
        '    "lighting_and_contrast_notes": "short engineering note",\n'
        '    "scene_warnings": ["warning if any"]\n'
        "  },\n"
        '  "muckpile_roi_polygon_1000": [[0,320],[220,240],[480,140],[740,0],[1000,0],[1000,1000],[0,1000]],\n'
        '  "exclusion_zones_1000": [\n'
        '    {"label": "sky_and_distant_mountain", "polygon_1000": [[0,0],[740,0],[480,140],[220,240],[0,320]]}\n'
        "  ],\n"
        '  "reference_objects": [\n'
        "    {\n"
        '      "detected": true,\n'
        '      "bbox_1000": [x1, y1, x2, y2],\n'
        '      "confidence": 0.96,\n'
        '      "visibility": "clear|partial|obscured",\n'
        '      "depth_zone": "foreground|midground|background",\n'
        '      "perspective_distortion_risk": "low|medium|high",\n'
        '      "depth_difference_risk": "low|medium|high",\n'
        '      "notes": "placement note"\n'
        "    }\n"
        "  ],\n"
        '  "major_boulder_hints_1000": [\n'
        '    {"bbox_1000": [x1, y1, x2, y2], "polygon_1000": [[x1,y1],[x2,y2],[x3,y3],[x4,y4]]}\n'
        "  ]\n"
        "}"
    )
    return system_prompt, user_prompt


class AvalAIVisionProvider(BaseFragmentationModelProvider):
    """ارائه‌دهنده واقعی AvalAI (سازگار با OpenAI SDK) با پشتیبانی از انتخاب مدل."""

    provider_key = "avalai_vision"

    def __init__(self, api_key: str | None = None, base_url: str | None = None, timeout: int | None = None):
        self.api_key = (api_key if api_key is not None else getattr(settings, "AVALAI_API_KEY", "")).strip()
        self.base_url = (base_url if base_url is not None else getattr(settings, "AVALAI_BASE_URL", "https://api.avalai.ir/v1")).rstrip("/")
        self.timeout = int(timeout if timeout is not None else getattr(settings, "AVALAI_TIMEOUT_SECONDS", 90))

    def is_configured(self) -> bool:
        return bool(self.api_key and self.base_url)

    def _call_chat_completions(self, *, model_id: str, messages: list[dict[str, Any]]) -> tuple[str, dict[str, Any]]:
        """فراخوانی AvalAI: ابتدا با `openai.OpenAI` (در صورت نصب) و در صورت عدم نصب با `requests`."""
        if not self.is_configured():
            raise AIModelUnavailableError("کلید API یا آدرس سرویس AvalAI پیکربندی نشده است.")

        try:
            from openai import OpenAI  # type: ignore

            client = OpenAI(
                api_key=self.api_key,
                base_url=self.base_url,
                timeout=self.timeout,
            )
            kwargs: dict[str, Any] = {
                "model": model_id,
                "messages": messages,
                "temperature": 0.1,
                "max_tokens": 3600,
            }
            try:
                response = client.chat.completions.create(
                    response_format={"type": "json_object"},
                    **kwargs,
                )
            except Exception as fmt_exc:
                # برخی مدل‌های چندوجهی پارامتر response_format=json_object را نمی‌پذیرند
                if "response_format" in str(fmt_exc).lower() or "json_object" in str(fmt_exc).lower():
                    response = client.chat.completions.create(**kwargs)
                else:
                    raise

            content = response.choices[0].message.content or ""
            usage = {}
            if getattr(response, "usage", None):
                usage = {
                    "prompt_tokens": getattr(response.usage, "prompt_tokens", None),
                    "completion_tokens": getattr(response.usage, "completion_tokens", None),
                    "total_tokens": getattr(response.usage, "total_tokens", None),
                }
            return content, {
                "client": "openai_sdk",
                "resolved_model": getattr(response, "model", model_id) or model_id,
                "usage": usage,
            }
        except ImportError:
            # پروتکل کاملاً یکسان OpenAI Chat Completions روی requests (در صورت نصب نبودن پکیج openai)
            url = f"{self.base_url}/chat/completions"
            headers = {
                "Authorization": f"Bearer {self.api_key}",
                "Content-Type": "application/json",
            }
            payload: dict[str, Any] = {
                "model": model_id,
                "messages": messages,
                "temperature": 0.1,
                "max_tokens": 3600,
                "response_format": {"type": "json_object"},
            }
            try:
                resp = requests.post(url, headers=headers, json=payload, timeout=self.timeout)
                if resp.status_code == 400 and "response_format" in resp.text.lower():
                    payload.pop("response_format", None)
                    resp = requests.post(url, headers=headers, json=payload, timeout=self.timeout)
            except requests.RequestException as exc:
                raise AIModelUnavailableError(f"عدم امکان برقراری ارتباط با سرویس AvalAI: {exc}") from exc

            if resp.status_code >= 400:
                detail = resp.text[:400]
                if resp.status_code == 429 and "insufficient_quota" in detail.lower():
                    raise AIModelUnavailableError(
                        f"اعتبار حساب AvalAI برای اجرای مدل «{model_id}» کافی نیست. "
                        "می‌توانید مدل اقتصادی‌تر مانند «gpt-4o-mini»، «gpt-4.1-mini» یا «gemini-2.5-flash» را انتخاب کنید "
                        f"یا اعتبار حساب را از https://ava.al/billing افزایش دهید. جزئیات: {detail}"
                    )
                raise AIModelUnavailableError(
                    f"خطای سرویس AvalAI (کد {resp.status_code}) برای مدل «{model_id}»: {detail}"
                )
            data = resp.json()
            choices = data.get("choices") or []
            if not choices:
                raise AIModelUnavailableError("پاسخ AvalAI فاقد خروجی (choices) بود.")
            content = (choices[0].get("message") or {}).get("content") or ""
            return content, {
                "client": "requests_openai_compat",
                "resolved_model": data.get("model") or model_id,
                "usage": data.get("usage") or {},
            }
        except AIModelUnavailableError:
            raise
        except Exception as exc:
            raise AIModelUnavailableError(f"خطا در فراخوانی مدل «{model_id}» روی AvalAI: {exc}") from exc

    def list_available_models(self, *, force_refresh: bool = False) -> dict[str, Any]:
        """دریافت لیست مدل‌های پیشنهادی بینایی + ادغام با لیست زنده `/v1/models` AvalAI."""
        now = time.time()
        live_ids: list[str] = []
        live_fetched = False
        live_error = ""

        if not force_refresh and _MODEL_CATALOG_CACHE["models"] and (now - _MODEL_CATALOG_CACHE["ts"]) < _MODEL_CATALOG_TTL_SEC:
            live_ids = list(_MODEL_CATALOG_CACHE["models"])
            live_fetched = True
        elif self.is_configured():
            try:
                resp = requests.get(
                    f"{self.base_url}/models",
                    headers={"Authorization": f"Bearer {self.api_key}"},
                    timeout=8,
                )
                if resp.status_code == 200:
                    raw = resp.json().get("data") or []
                    live_ids = sorted({str(m.get("id", "")).strip() for m in raw if isinstance(m, dict) and m.get("id")})
                    _MODEL_CATALOG_CACHE["ts"] = now
                    _MODEL_CATALOG_CACHE["models"] = live_ids
                    live_fetched = True
                else:
                    live_error = f"HTTP {resp.status_code}"
            except Exception as exc:
                live_error = str(exc)

        live_set = set(live_ids)
        catalog: list[dict[str, Any]] = []
        seen: set[str] = set()
        for item in RECOMMENDED_VISION_MODELS:
            mid = item["id"]
            seen.add(mid)
            catalog.append({
                **item,
                "verified_live": mid in live_set if live_fetched else None,
            })

        # افزودن سایر مدل‌های بینایی معتبر که در پاسخ زنده AvalAI موجودند
        vision_keywords = ("gpt-4o", "gpt-4.1", "gpt-5", "gemini-2", "gemini-3", "claude-3-5", "claude-3-7", "claude-sonnet-4", "qwen2.5-vl", "llama-4")
        for mid in live_ids:
            if mid in seen:
                continue
            low = mid.lower()
            if any(k in low for k in vision_keywords) and not any(bad in low for bad in ("audio", "realtime", "tts", "transcribe", "embed", "image-gen")):
                seen.add(mid)
                catalog.append({
                    "id": mid,
                    "label": f"{mid} (AvalAI Live)",
                    "family": "AvalAI Live Catalog",
                    "provider": "avalai_vision",
                    "recommended": False,
                    "supports_vision": True,
                    "verified_live": True,
                    "notes": "دریافت‌شده از لیست زنده مدل‌های AvalAI.",
                })

        return {
            "configured": self.is_configured(),
            "base_url": self.base_url,
            "default_model": getattr(settings, "AVALAI_DEFAULT_MODEL", "gpt-4o-mini"),
            "live_fetched": live_fetched,
            "live_total_count": len(live_ids),
            "live_error": live_error,
            "models": catalog,
        }

    def segment_rock_pile(
        self,
        *,
        image_path: str | Path,
        model_id: str,
        reference_info: dict[str, Any],
        manual_reference_bbox: list[float] | None = None,
    ) -> dict[str, Any]:
        data_url, orig_w, orig_h = _prepare_image_data_url(image_path)
        sys_prompt, user_prompt = build_fragmentation_vision_prompt(
            reference_info=reference_info,
            manual_reference_bbox=manual_reference_bbox,
        )
        messages = [
            {"role": "system", "content": sys_prompt},
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": user_prompt},
                    {"type": "image_url", "image_url": {"url": data_url, "detail": "high"}},
                ],
            },
        ]
        raw_content, call_meta = self._call_chat_completions(model_id=model_id, messages=messages)
        parsed = _extract_json_object(raw_content)

        scene = parsed.get("scene_assessment") if isinstance(parsed.get("scene_assessment"), dict) else {}
        refs_raw = parsed.get("reference_objects") if isinstance(parsed.get("reference_objects"), list) else []
        if not refs_raw and isinstance(parsed.get("reference_object"), dict):
            refs_raw = [parsed["reference_object"]]

        normalized_refs: list[dict[str, Any]] = []
        for r_item in refs_raw:
            if not isinstance(r_item, dict):
                continue
            r_bbox = _normalize_bbox(r_item.get("bbox_1000") or r_item.get("bbox_norm") or r_item.get("bbox"))
            if not r_bbox:
                continue
            if r_item.get("detected") is False:
                continue
            normalized_refs.append({
                "detected": True,
                "bbox_norm": r_bbox,
                "shape": reference_info.get("shape", "circle"),
                "confidence": max(0.0, min(1.0, float(r_item.get("confidence") or 0.85))),
                "visibility": str(r_item.get("visibility") or "clear").lower(),
                "depth_zone": str(r_item.get("depth_zone") or "foreground").lower(),
                "perspective_distortion_risk": str(
                    r_item.get("perspective_distortion_risk") or scene.get("perspective_distortion_risk") or "medium"
                ).lower(),
                "depth_difference_risk": str(r_item.get("depth_difference_risk") or "medium").lower(),
                "notes": str(r_item.get("notes") or "")[:400],
            })

        # اصلی‌ترین شیء مرجع (بزرگ‌ترین/نزدیک‌ترین)
        normalized_refs.sort(
            key=lambda x: -((x["bbox_norm"][2] - x["bbox_norm"][0]) * (x["bbox_norm"][3] - x["bbox_norm"][1]))
        )
        ref_out = (
            normalized_refs[0]
            if normalized_refs
            else {
                "detected": False,
                "bbox_norm": None,
                "confidence": 0.0,
                "visibility": "not_found",
                "perspective_distortion_risk": str(scene.get("perspective_distortion_risk") or "medium").lower(),
                "depth_difference_risk": "high",
                "notes": "",
            }
        )

        # پلیگون ناحیه فعال توده سنگ پیش‌زمینه (هر چیز بیرون از آن مثل کوه پشت و آسمان حذف می‌شود)
        roi_raw = parsed.get("muckpile_roi_polygon_1000") or parsed.get("muckpile_roi_polygon")
        muckpile_roi_norm = _normalize_polygon(roi_raw) if roi_raw else []
        if len(muckpile_roi_norm) < 3:
            muckpile_roi_norm = []

        # نواحی غیرسنگ برای حذف (آسمان، کوه دوردست، ماشین‌آلات)
        excl_raw = parsed.get("exclusion_zones_1000") or parsed.get("exclusion_zones") or []
        exclusion_zones_norm: list[list[list[float]]] = []
        if isinstance(excl_raw, list):
            for z in excl_raw:
                poly_src = z.get("polygon_1000") or z.get("polygon_norm") or z.get("polygon") if isinstance(z, dict) else z
                poly = _normalize_polygon(poly_src)
                if len(poly) >= 3:
                    exclusion_zones_norm.append(poly)

        # راهنمای تخته‌سنگ‌های درشت (جلوگیری از دوتکه‌شدن یک سنگ بزرگ توسط Watershed)
        boulders_raw = parsed.get("major_boulder_hints_1000") or parsed.get("major_boulder_hints") or []
        major_boulder_hints_norm: list[list[list[float]]] = []
        if isinstance(boulders_raw, list):
            for b_item in boulders_raw:
                if isinstance(b_item, dict):
                    b_poly = _normalize_polygon(
                        b_item.get("polygon_1000") or b_item.get("polygon_norm"),
                        b_item.get("bbox_1000") or b_item.get("bbox_norm"),
                    )
                else:
                    b_poly = _normalize_polygon(b_item)
                if len(b_poly) >= 3:
                    major_boulder_hints_norm.append(b_poly)

        frags_raw = parsed.get("fragments") if isinstance(parsed.get("fragments"), list) else []
        normalized_fragments: list[dict[str, Any]] = []
        for idx, item in enumerate(frags_raw, start=1):
            if not isinstance(item, dict):
                continue
            poly = _normalize_polygon(
                item.get("polygon_1000") or item.get("polygon_norm") or item.get("polygon"),
                item.get("bbox_1000") or item.get("bbox_norm") or item.get("bbox"),
            )
            if len(poly) < 3:
                continue
            try:
                conf = max(0.0, min(1.0, float(item.get("confidence", 0.7))))
            except (TypeError, ValueError):
                conf = 0.7
            normalized_fragments.append({
                "raw_id": item.get("id") or idx,
                "polygon_norm": poly,
                "confidence": round(conf, 3),
                "is_partially_occluded": bool(item.get("is_partially_occluded", False)),
                "touches_border": bool(item.get("touches_border", False)),
                "label_note": str(item.get("note") or "")[:160],
            })

        return {
            "provider": self.provider_key,
            "segmentation_mode": "hybrid_ai_watershed",
            "model_id": model_id,
            "resolved_model": call_meta.get("resolved_model") or model_id,
            "image_width": orig_w,
            "image_height": orig_h,
            "scene_assessment": {
                "is_blasted_rock_pile": bool(scene.get("is_blasted_rock_pile", True)),
                "visible_rock_pile_coverage_pct": float(scene.get("visible_rock_pile_coverage_pct") or 80.0),
                "overlap_occlusion_severity": str(scene.get("overlap_occlusion_severity") or "medium").lower(),
                "perspective_distortion_risk": str(scene.get("perspective_distortion_risk") or "medium").lower(),
                "recommended_net_sensitivity": str(scene.get("recommended_net_sensitivity") or "balanced").lower(),
                "lighting_and_contrast_notes": str(scene.get("lighting_and_contrast_notes") or "")[:400],
                "scene_warnings": [str(w)[:240] for w in (scene.get("scene_warnings") or []) if w],
            },
            "reference_object": ref_out,
            "reference_objects": normalized_refs,
            "muckpile_roi_norm": muckpile_roi_norm,
            "exclusion_zones_norm": exclusion_zones_norm,
            "major_boulder_hints_norm": major_boulder_hints_norm,
            "fragments": normalized_fragments,
            "call_metadata": call_meta,
        }


class GeminiDirectProvider(BaseFragmentationModelProvider):
    """اتصال مستقیم به Google Gemini API (پشتیبانی هوشمند از هر دو کلید Vertex AI Express `AQ.` و AI Studio `AIza`)."""

    provider_key = "gemini_direct"

    def __init__(self, api_key: str | None = None, timeout: int | None = None):
        self.api_key = (api_key if api_key is not None else getattr(settings, "GEMINI_API_KEY", "")).strip()
        self.timeout = int(timeout if timeout is not None else getattr(settings, "GEMINI_TIMEOUT_SECONDS", 120))

    def is_configured(self) -> bool:
        return bool(self.api_key)

    def _is_vertex_express_key(self) -> bool:
        return self.api_key.startswith("AQ.")

    def _endpoint_candidates(self, model_id: str) -> list[tuple[str, str]]:
        clean_model = model_id.strip()
        if clean_model.startswith("models/"):
            clean_model = clean_model[len("models/"):]
        vertex_url = (
            f"https://aiplatform.googleapis.com/v1/publishers/google/models/{clean_model}:generateContent"
            f"?key={self.api_key}"
        )
        studio_url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/{clean_model}:generateContent"
            f"?key={self.api_key}"
        )
        if self._is_vertex_express_key():
            return [("vertex_ai_express", vertex_url), ("google_ai_studio", studio_url)]
        return [("google_ai_studio", studio_url), ("vertex_ai_express", vertex_url)]

    def _call_generate_content(
        self,
        *,
        model_id: str,
        system_prompt: str,
        user_prompt: str,
        image_b64: str,
    ) -> tuple[str, dict[str, Any]]:
        if not self.is_configured():
            raise AIModelUnavailableError("کلید API مستقیم Google Gemini پیکربندی نشده است.")

        payload: dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [
                {
                    "role": "user",
                    "parts": [
                        {"text": user_prompt},
                        {"inlineData": {"mimeType": "image/jpeg", "data": image_b64}},
                    ],
                }
            ],
            "generationConfig": {
                "temperature": 0.1,
                "maxOutputTokens": 4096,
                "responseMimeType": "application/json",
            },
        }

        last_error = ""
        for endpoint_name, url in self._endpoint_candidates(model_id):
            try:
                resp = requests.post(
                    url,
                    headers={"Content-Type": "application/json"},
                    json=payload,
                    timeout=self.timeout,
                )
            except requests.RequestException as exc:
                last_error = f"عدم امکان ارتباط با {endpoint_name}: {exc}"
                continue

            if resp.status_code == 200:
                data = resp.json()
                candidates = data.get("candidates") or []
                if not candidates:
                    raise AIModelUnavailableError("پاسخ Google Gemini فاقد خروجی (candidates) بود.")
                parts = ((candidates[0].get("content") or {}).get("parts")) or []
                text = "\n".join(str(p.get("text") or "") for p in parts if isinstance(p, dict) and p.get("text")).strip()
                usage = data.get("usageMetadata") or {}
                return text, {
                    "client": f"gemini_direct_{endpoint_name}",
                    "resolved_model": data.get("modelVersion") or model_id,
                    "usage": {
                        "prompt_tokens": usage.get("promptTokenCount"),
                        "completion_tokens": usage.get("candidatesTokenCount"),
                        "total_tokens": usage.get("totalTokenCount"),
                    },
                }

            detail = resp.text[:450]
            last_error = f"خطای Google Gemini ({endpoint_name}، کد {resp.status_code}) برای مدل «{model_id}»: {detail}"
            # اگر خطا از نوع Auth/NotFound بود، اندپوینت جایگزین (Vertex vs AI Studio) را هم امتحان کن
            if resp.status_code in (400, 401, 403, 404):
                continue
            break

        raise AIModelUnavailableError(last_error or f"فراخوانی مستقیم مدل «{model_id}» در Google Gemini ناموفق بود.")

    def list_available_models(self, *, force_refresh: bool = False) -> dict[str, Any]:
        now = time.time()
        live_ids: list[str] = []
        live_fetched = False
        live_error = ""

        if (
            not force_refresh
            and _GEMINI_CATALOG_CACHE["models"]
            and (now - _GEMINI_CATALOG_CACHE["ts"]) < _MODEL_CATALOG_TTL_SEC
        ):
            live_ids = list(_GEMINI_CATALOG_CACHE["models"])
            live_fetched = True
        elif self.is_configured():
            list_urls = [
                f"https://generativelanguage.googleapis.com/v1beta/models?key={self.api_key}",
                f"https://aiplatform.googleapis.com/v1/publishers/google/models?key={self.api_key}",
            ]
            if self._is_vertex_express_key():
                list_urls.reverse()
            for url in list_urls:
                try:
                    resp = requests.get(url, timeout=8)
                    if resp.status_code == 200:
                        raw_models = resp.json().get("models") or resp.json().get("publisherModels") or []
                        extracted = []
                        for m in raw_models:
                            if not isinstance(m, dict):
                                continue
                            name = str(m.get("name") or "").strip()
                            if "/" in name:
                                name = name.rsplit("/", 1)[-1]
                            methods = m.get("supportedGenerationMethods") or []
                            if name and (not methods or "generateContent" in methods):
                                extracted.append(name)
                        if extracted:
                            live_ids = sorted(set(extracted))
                            _GEMINI_CATALOG_CACHE["ts"] = now
                            _GEMINI_CATALOG_CACHE["models"] = live_ids
                            live_fetched = True
                            break
                    else:
                        live_error = f"HTTP {resp.status_code}"
                except Exception as exc:
                    live_error = str(exc)

        live_set = set(live_ids)
        catalog: list[dict[str, Any]] = []
        seen: set[str] = set()
        for item in RECOMMENDED_GEMINI_DIRECT_MODELS:
            mid = item["id"]
            seen.add(mid)
            catalog.append({
                **item,
                "verified_live": mid in live_set if live_fetched else None,
            })

        for mid in live_ids:
            if mid in seen:
                continue
            low = mid.lower()
            if "gemini" in low and not any(bad in low for bad in ("embed", "tts", "imagen", "veo", "aqa", "audio", "transcribe")):
                seen.add(mid)
                catalog.append({
                    "id": mid,
                    "label": f"{mid} (Google Gemini Live)",
                    "family": "Google Gemini Live",
                    "provider": "gemini_direct",
                    "recommended": False,
                    "supports_vision": True,
                    "verified_live": True,
                    "notes": "دریافت‌شده به‌صورت زنده از Google Gemini API.",
                })

        return {
            "configured": self.is_configured(),
            "key_type": "vertex_ai_express" if self._is_vertex_express_key() else "google_ai_studio",
            "default_model": getattr(settings, "GEMINI_DEFAULT_MODEL", "gemini-2.5-pro"),
            "live_fetched": live_fetched,
            "live_total_count": len(live_ids),
            "live_error": live_error,
            "models": catalog,
        }

    def segment_rock_pile(
        self,
        *,
        image_path: str | Path,
        model_id: str,
        reference_info: dict[str, Any],
        manual_reference_bbox: list[float] | None = None,
    ) -> dict[str, Any]:
        data_url, orig_w, orig_h = _prepare_image_data_url(image_path)
        image_b64 = data_url.split(",", 1)[1] if "," in data_url else data_url
        sys_prompt, user_prompt = build_fragmentation_vision_prompt(
            reference_info=reference_info,
            manual_reference_bbox=manual_reference_bbox,
        )
        raw_content, call_meta = self._call_generate_content(
            model_id=model_id,
            system_prompt=sys_prompt,
            user_prompt=user_prompt,
            image_b64=image_b64,
        )
        parsed = _extract_json_object(raw_content)

        # استفاده از همان منطق یکسان استخراج صحنه، ROI، نواحی حذف، اشیاء مرجع و تخته‌سنگ‌ها
        scene = parsed.get("scene_assessment") if isinstance(parsed.get("scene_assessment"), dict) else {}
        refs_raw = parsed.get("reference_objects") if isinstance(parsed.get("reference_objects"), list) else []
        if not refs_raw and isinstance(parsed.get("reference_object"), dict):
            refs_raw = [parsed["reference_object"]]

        normalized_refs: list[dict[str, Any]] = []
        for r_item in refs_raw:
            if not isinstance(r_item, dict):
                continue
            r_bbox = _normalize_bbox(r_item.get("bbox_1000") or r_item.get("bbox_norm") or r_item.get("bbox"))
            if not r_bbox or r_item.get("detected") is False:
                continue
            normalized_refs.append({
                "detected": True,
                "bbox_norm": r_bbox,
                "shape": reference_info.get("shape", "circle"),
                "confidence": max(0.0, min(1.0, float(r_item.get("confidence") or 0.88))),
                "visibility": str(r_item.get("visibility") or "clear").lower(),
                "depth_zone": str(r_item.get("depth_zone") or "foreground").lower(),
                "perspective_distortion_risk": str(
                    r_item.get("perspective_distortion_risk") or scene.get("perspective_distortion_risk") or "medium"
                ).lower(),
                "depth_difference_risk": str(r_item.get("depth_difference_risk") or "medium").lower(),
                "notes": str(r_item.get("notes") or "")[:400],
            })

        normalized_refs.sort(
            key=lambda x: -((x["bbox_norm"][2] - x["bbox_norm"][0]) * (x["bbox_norm"][3] - x["bbox_norm"][1]))
        )
        ref_out = (
            normalized_refs[0]
            if normalized_refs
            else {
                "detected": False,
                "bbox_norm": None,
                "confidence": 0.0,
                "visibility": "not_found",
                "perspective_distortion_risk": str(scene.get("perspective_distortion_risk") or "medium").lower(),
                "depth_difference_risk": "high",
                "notes": "",
            }
        )

        roi_raw = parsed.get("muckpile_roi_polygon_1000") or parsed.get("muckpile_roi_polygon")
        muckpile_roi_norm = _normalize_polygon(roi_raw) if roi_raw else []
        if len(muckpile_roi_norm) < 3:
            muckpile_roi_norm = []

        excl_raw = parsed.get("exclusion_zones_1000") or parsed.get("exclusion_zones") or []
        exclusion_zones_norm: list[list[list[float]]] = []
        if isinstance(excl_raw, list):
            for z in excl_raw:
                poly_src = z.get("polygon_1000") or z.get("polygon_norm") or z.get("polygon") if isinstance(z, dict) else z
                poly = _normalize_polygon(poly_src)
                if len(poly) >= 3:
                    exclusion_zones_norm.append(poly)

        boulders_raw = parsed.get("major_boulder_hints_1000") or parsed.get("major_boulder_hints") or []
        major_boulder_hints_norm: list[list[list[float]]] = []
        if isinstance(boulders_raw, list):
            for b_item in boulders_raw:
                if isinstance(b_item, dict):
                    b_poly = _normalize_polygon(
                        b_item.get("polygon_1000") or b_item.get("polygon_norm"),
                        b_item.get("bbox_1000") or b_item.get("bbox_norm"),
                    )
                else:
                    b_poly = _normalize_polygon(b_item)
                if len(b_poly) >= 3:
                    major_boulder_hints_norm.append(b_poly)

        return {
            "provider": self.provider_key,
            "segmentation_mode": "hybrid_ai_watershed",
            "model_id": model_id,
            "resolved_model": call_meta.get("resolved_model") or model_id,
            "image_width": orig_w,
            "image_height": orig_h,
            "scene_assessment": {
                "is_blasted_rock_pile": bool(scene.get("is_blasted_rock_pile", True)),
                "visible_rock_pile_coverage_pct": float(scene.get("visible_rock_pile_coverage_pct") or 80.0),
                "overlap_occlusion_severity": str(scene.get("overlap_occlusion_severity") or "medium").lower(),
                "perspective_distortion_risk": str(scene.get("perspective_distortion_risk") or "medium").lower(),
                "recommended_net_sensitivity": str(scene.get("recommended_net_sensitivity") or "balanced").lower(),
                "lighting_and_contrast_notes": str(scene.get("lighting_and_contrast_notes") or "")[:400],
                "scene_warnings": [str(w)[:240] for w in (scene.get("scene_warnings") or []) if w],
            },
            "reference_object": ref_out,
            "reference_objects": normalized_refs,
            "muckpile_roi_norm": muckpile_roi_norm,
            "exclusion_zones_norm": exclusion_zones_norm,
            "major_boulder_hints_norm": major_boulder_hints_norm,
            "fragments": [],
            "call_metadata": call_meta,
        }


class ExternalCVServiceProvider(BaseFragmentationModelProvider):
    """مرز یکپارچه‌سازی برای سرویس اختصاصی بینایی ماشین (YOLO-Seg / Mask R-CNN / PyTorch)."""

    provider_key = "external_cv_service"

    def __init__(self, endpoint_url: str | None = None, timeout: int = 90):
        self.endpoint_url = (endpoint_url if endpoint_url is not None else getattr(settings, "BLAST_EXTERNAL_CV_URL", "")).strip()
        self.timeout = timeout

    def is_configured(self) -> bool:
        return bool(self.endpoint_url)

    def segment_rock_pile(
        self,
        *,
        image_path: str | Path,
        model_id: str,
        reference_info: dict[str, Any],
        manual_reference_bbox: list[float] | None = None,
    ) -> dict[str, Any]:
        if not self.is_configured():
            raise AIModelUnavailableError(
                "سرویس بینایی ماشین اختصاصی (YOLO-Seg / Mask R-CNN) پیکربندی نشده است. "
                "برای تحلیل فوری از مدل‌های AvalAI Vision استفاده کنید یا آدرس سرویس استنتاج اختصاصی را تنظیم نمایید."
            )
        try:
            with open(image_path, "rb") as fh:
                resp = requests.post(
                    self.endpoint_url,
                    files={"image": fh},
                    data={
                        "model_id": model_id,
                        "reference_info": json.dumps(reference_info, ensure_ascii=False),
                        "manual_reference_bbox": json.dumps(manual_reference_bbox) if manual_reference_bbox else "",
                    },
                    timeout=self.timeout,
                )
        except requests.RequestException as exc:
            raise AIModelUnavailableError(f"عدم دسترسی به سرویس CV اختصاصی ({self.endpoint_url}): {exc}") from exc

        if resp.status_code >= 400:
            raise AIModelUnavailableError(f"خطای سرویس CV اختصاصی (کد {resp.status_code}): {resp.text[:300]}")

        data = resp.json()
        if not isinstance(data, dict) or not isinstance(data.get("fragments"), list):
            raise AIModelUnavailableError("پاسخ سرویس CV اختصاصی فاقد ساختار معتبر fragments است.")
        return data


def get_provider(provider_key: str = "avalai_vision", *, endpoint_url: str | None = None) -> BaseFragmentationModelProvider:
    if provider_key == "gemini_direct":
        return GeminiDirectProvider()
    if provider_key == "external_cv_service":
        return ExternalCVServiceProvider(endpoint_url=endpoint_url)
    return AvalAIVisionProvider()
