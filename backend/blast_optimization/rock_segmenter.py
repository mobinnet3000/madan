"""موتور سگمنتیشن پیکسلی با دقت بالا به سبک WipFrag (Multi-Scale Black-Hat + Distance-Transform Watershed).

بهبودهای کلیدی برای رفع هم‌زمان دو خطای کلاسیک (دوتکه‌شدن یک سنگ بزرگ و یکی‌شدن دو سنگ مجاور):
1) فیلتر میانه‌ی حافظ لبه (Median 3x3) روی شبکه با وضوح بالا (تا 800px) تا درزهای باریک ۱ تا ۲ پیکسلی
   بین سنگ‌های مجاور حفظ شوند و هم‌زمان بافت ریز داخل سنگ صاف شود.
2) آشکارساز چندمقیاسی دره/درز تاریک (Morphological Black-Hat = Closing - Image در مقیاس ۵ و ۱۱ پیکسل)
   ترکیب‌شده با گرادیان لبه برای ساخت نقشه مانع واقعی بین قطعات (`barrier_map`).
3) تبدیل فاصله Chamfer 3-4 روی ماسک داخل سنگ‌ها برای یافتن مراکز واقعی هر سنگ (یک قله در مرکز هر
   تخته‌سنگ، دو قله مجزا برای دو سنگ چسبیده).
4) Watershed خطی O(N) روی نقشه مانع واقعی + ادغام مقاوم مبتنی بر «میانگین شدت درز در کل مرز مشترک
   + تشابه روشنایی + راهنمای تخته‌سنگ‌های AI» (هرگز از روی یک درز تاریک واقعی ادغام نمی‌کند).
5) حذف قاطع پس‌زمینه (آسمان، کوه‌های دوردست، دیواره معدن و ماشین‌آلات) بر اساس `muckpile_roi_norm`
   و `exclusion_polys_norm` دریافت‌شده از مدل بینایی AI.
"""

from __future__ import annotations

import math
import time
from collections import deque
from pathlib import Path
from typing import Any

from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageOps


def _point_line_dist_sq(px: float, py: float, ax: float, ay: float, bx: float, by: float) -> float:
    dx = bx - ax
    dy = by - ay
    denom = dx * dx + dy * dy
    if denom <= 1e-9:
        return (px - ax) ** 2 + (py - ay) ** 2
    t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / denom))
    proj_x = ax + t * dx
    proj_y = ay + t * dy
    return (px - proj_x) ** 2 + (py - proj_y) ** 2


def _rdp_simplify(pts: list[tuple[int, int]], eps: float) -> list[tuple[int, int]]:
    """ساده‌سازی برداری Ramer-Douglas-Peucker برای تولید پلیگون‌های SVG دقیق و سبک."""
    if len(pts) <= 4:
        return pts
    eps_sq = eps * eps
    keep = [False] * len(pts)
    keep[0] = True
    keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        s, e = stack.pop()
        if e - s <= 1:
            continue
        ax, ay = pts[s]
        bx, by = pts[e]
        max_d = -1.0
        max_idx = -1
        for i in range(s + 1, e):
            d = _point_line_dist_sq(pts[i][0], pts[i][1], ax, ay, bx, by)
            if d > max_d:
                max_d = d
                max_idx = i
        if max_d > eps_sq and max_idx != -1:
            keep[max_idx] = True
            stack.append((s, max_idx))
            stack.append((max_idx, e))
    return [pts[i] for i in range(len(pts)) if keep[i]]


_MOORE_DX = (1, 1, 0, -1, -1, -1, 0, 1)
_MOORE_DY = (0, 1, 1, 1, 0, -1, -1, -1)


def _trace_region_contour(
    labels: list[int],
    w: int,
    h: int,
    target_lbl: int,
    start_x: int,
    start_y: int,
    max_steps: int = 2400,
) -> list[tuple[int, int]]:
    """ردیابی پیوسته کانتور بیرونی ناحیه با الگوریتم Moore-Neighbor."""
    contour: list[tuple[int, int]] = [(start_x, start_y)]
    cx, cy = start_x, start_y
    backtrack_dir = 4
    for _ in range(max_steps):
        found = False
        for step in range(8):
            d = (backtrack_dir + 1 + step) & 7
            nx = cx + _MOORE_DX[d]
            ny = cy + _MOORE_DY[d]
            if 0 <= nx < w and 0 <= ny < h and labels[ny * w + nx] == target_lbl:
                cx, cy = nx, ny
                backtrack_dir = (d + 4) & 7
                if cx == start_x and cy == start_y and len(contour) > 2:
                    return contour
                contour.append((cx, cy))
                found = True
                break
        if not found:
            break
    return contour


def _build_exclusion_mask(
    w: int,
    h: int,
    muckpile_roi_norm: list[list[float]] | None,
    exclusion_polys_norm: list[list[list[float]]],
    reference_bboxes_norm: list[dict[str, Any]],
) -> bytearray:
    """ساخت ماسک باینری پیکسل‌های خارج از توده سنگ:
    - هر پیکسل بیرون از `muckpile_roi_norm` (آسمان، کوه‌های پشت، دیواره معدن) -> حذف!
    - هر پیکسل داخل `exclusion_polys_norm` (ماشین‌آلات، جاده، پس‌زمینه) -> حذف!
    - هر پیکسل داخل اشیاء مرجع کالیبراسیون (توپ‌ها / تابلو) -> حذف!
    """
    if muckpile_roi_norm and len(muckpile_roi_norm) >= 3:
        # ابتدا کل تصویر حذف‌شده (255) و فقط داخل ROI توده سنگ مجاز (0) می‌شود
        mask_img = Image.new("L", (w, h), 255)
        draw = ImageDraw.Draw(mask_img)
        roi_pts = [(int(round(p[0] * w)), int(round(p[1] * h))) for p in muckpile_roi_norm]
        draw.polygon(roi_pts, fill=0)
    else:
        mask_img = Image.new("L", (w, h), 0)
        draw = ImageDraw.Draw(mask_img)

    for poly in exclusion_polys_norm or []:
        if isinstance(poly, list) and len(poly) >= 3:
            pts = [(int(round(p[0] * w)), int(round(p[1] * h))) for p in poly]
            draw.polygon(pts, fill=255)

    for ref in reference_bboxes_norm or []:
        bbox = ref.get("bbox_norm")
        if not isinstance(bbox, list) or len(bbox) != 4:
            continue
        x1 = int(round(bbox[0] * w))
        y1 = int(round(bbox[1] * h))
        x2 = int(round(bbox[2] * w))
        y2 = int(round(bbox[3] * h))
        shape = ref.get("shape", "circle")
        if shape == "circle":
            draw.ellipse([x1, y1, x2, y2], fill=255)
        else:
            draw.rectangle([x1, y1, x2, y2], fill=255)

    pix = mask_img.get_flattened_data() if hasattr(mask_img, "get_flattened_data") else mask_img.getdata()
    return bytearray(1 if p > 0 else 0 for p in pix)


def _build_boulder_hint_map(
    w: int,
    h: int,
    boulder_hints_norm: list[list[list[float]]] | None,
) -> list[int]:
    """نقشه شناسه تخته‌سنگ‌های درشت شناسایی‌شده توسط AI (برای جلوگیری از دوتکه‌شدن آن‌ها)."""
    if not boulder_hints_norm:
        return []
    hint_img = Image.new("L", (w, h), 0)
    draw = ImageDraw.Draw(hint_img)
    for idx, poly in enumerate(boulder_hints_norm[:250], start=1):
        if isinstance(poly, list) and len(poly) >= 3:
            pts = [(int(round(p[0] * w)), int(round(p[1] * h))) for p in poly]
            draw.polygon(pts, fill=idx)
    return list(hint_img.get_flattened_data() if hasattr(hint_img, "get_flattened_data") else hint_img.getdata())


def segment_rock_pile_wipfrag(
    *,
    image_path: str | Path,
    muckpile_roi_norm: list[list[float]] | None = None,
    exclusion_polys_norm: list[list[list[float]]] | None = None,
    reference_objects: list[dict[str, Any]] | None = None,
    major_boulder_hints_norm: list[list[list[float]]] | None = None,
    sensitivity: str = "balanced",
    max_fragments: int = 550,
) -> dict[str, Any]:
    """سگمنتیشن با دقت بالای توده سنگ به سبک WipFrag روی پیکسل‌های واقعی عکس."""
    t0 = time.monotonic()
    with Image.open(image_path) as raw:
        orig = ImageOps.exif_transpose(raw).convert("RGB")
    ow, oh = orig.size

    # شبکه کاری با وضوح بالا (800px) برای حفظ درزهای باریک بین قطعات
    max_w = 800
    scale = min(1.0, max_w / max(ow, oh))
    w = max(96, int(round(ow * scale)))
    h = max(96, int(round(oh * scale)))
    gray = orig.resize((w, h), Image.Resampling.LANCZOS).convert("L")

    # ۱) فیلتر میانه حافظ لبه (Median 3x3)
    denoised = gray.filter(ImageFilter.MedianFilter(size=3))

    # ۲) آشکارساز چندمقیاسی دره/درز تاریک (Morphological Black-Hat = Closing - I) + لبه
    close_small = denoised.filter(ImageFilter.MaxFilter(size=5)).filter(ImageFilter.MinFilter(size=5))
    bhat_small = ImageChops.subtract(close_small, denoised)

    close_med = denoised.filter(ImageFilter.MaxFilter(size=11)).filter(ImageFilter.MinFilter(size=11))
    bhat_med = ImageChops.subtract(close_med, denoised)

    edges_img = denoised.filter(ImageFilter.FIND_EDGES)

    _get = lambda im: list(im.get_flattened_data()) if hasattr(im, "get_flattened_data") else list(im.getdata())
    g_pix = _get(denoised)
    bs_pix = _get(bhat_small)
    bm_pix = _get(bhat_med)
    e_pix = _get(edges_img)

    n = w * h
    excluded = _build_exclusion_mask(
        w,
        h,
        muckpile_roi_norm,
        exclusion_polys_norm or [],
        reference_objects or [],
    )
    boulder_map = _build_boulder_hint_map(w, h, major_boulder_hints_norm)

    # ساخت نقشه مانع یکپارچه (0 = سطح صاف سنگ، 255 = درز تاریک / لبه قوی بین دو سنگ)
    barrier = [0] * n
    hist = [0] * 256
    active_count = 0
    for i in range(n):
        v = int(bs_pix[i] * 1.9 + bm_pix[i] * 0.95 + e_pix[i] * 0.42)
        if v > 255:
            v = 255
        barrier[i] = v
        if not excluded[i]:
            hist[v] += 1
            active_count += 1

    if active_count < 64:
        return {
            "fragments": [],
            "net_stats": {
                "grid": [w, h],
                "initial_seeds": 0,
                "merged_regions": 0,
                "final_fragments": 0,
                "sensitivity": sensitivity,
                "duration_ms": int((time.monotonic() - t0) * 1000),
            },
        }

    # نرمال‌سازی صدک ۹۶ صرفاً روی پیکسل‌های فعال توده سنگ (تا آسمان/کوه روی آستانه اثر نگذارد)
    cum = 0
    p96 = 120
    target_96 = int(active_count * 0.96)
    for val in range(256):
        cum += hist[val]
        if cum >= target_96:
            p96 = max(45, val)
            break
    scale_b = 255.0 / p96
    for i in range(n):
        nv = int(barrier[i] * scale_b)
        barrier[i] = 255 if nv > 255 else nv

    sens = (sensitivity or "balanced").lower()
    if sens == "fine":
        crevice_thr, peak_k, min_dt_seed, merge_bar_thr, min_area_px = 58, 7, 10, 48, 18
    elif sens == "coarse":
        crevice_thr, peak_k, min_dt_seed, merge_bar_thr, min_area_px = 74, 11, 15, 66, 32
    else:
        crevice_thr, peak_k, min_dt_seed, merge_bar_thr, min_area_px = 66, 9, 12, 56, 24

    # ۳) تبدیل فاصله Chamfer 3-4 روی ماسک داخل قطعات سنگ (جدا از درزها و پس‌زمینه)
    inf_val = 9999
    dist = [0] * n
    for i in range(n):
        dist[i] = 0 if (excluded[i] or barrier[i] >= crevice_thr) else inf_val

    for y in range(1, h - 1):
        row = y * w
        prev_row = row - w
        for x in range(1, w - 1):
            i = row + x
            d = dist[i]
            if d > 0:
                d1 = dist[i - 1] + 3
                d2 = dist[prev_row + x] + 3
                d3 = dist[prev_row + x - 1] + 4
                d4 = dist[prev_row + x + 1] + 4
                m = d1 if d1 < d2 else d2
                if d3 < m:
                    m = d3
                if d4 < m:
                    m = d4
                if m < d:
                    dist[i] = m

    for y in range(h - 2, 0, -1):
        row = y * w
        next_row = row + w
        for x in range(w - 2, 0, -1):
            i = row + x
            d = dist[i]
            if d > 0:
                d1 = dist[i + 1] + 3
                d2 = dist[next_row + x] + 3
                d3 = dist[next_row + x - 1] + 4
                d4 = dist[next_row + x + 1] + 4
                m = d1 if d1 < d2 else d2
                if d3 < m:
                    m = d3
                if d4 < m:
                    m = d4
                if m < d:
                    dist[i] = m

    max_d = max(dist) or 1
    norm_div = max(36, min(max_d, 160))
    d_scaled = [min(255, int((d * 255) / norm_div)) for d in dist]
    d_img = Image.new("L", (w, h))
    d_img.putdata(d_scaled)
    d_smooth = d_img.filter(ImageFilter.GaussianBlur(radius=1.4))
    d_max = d_smooth.filter(ImageFilter.MaxFilter(size=peak_k))
    ds_pix = _get(d_smooth)
    dm_pix = _get(d_max)

    # ۴) بذرگذاری در قله‌های تبدیل فاصله (مراکز هندسی قطعات سنگ)
    labels = [0] * n
    buckets: list[list[int]] = [[] for _ in range(256)]
    visited_seed = bytearray(n)
    label_id = 0

    for y in range(2, h - 2):
        row = y * w
        for x in range(2, w - 2):
            idx = row + x
            if excluded[idx] or visited_seed[idx]:
                continue
            v = ds_pix[idx]
            if v >= min_dt_seed and v == dm_pix[idx] and barrier[idx] < crevice_thr:
                label_id += 1
                q = deque([idx])
                visited_seed[idx] = 1
                while q:
                    cur = q.popleft()
                    labels[cur] = label_id
                    buckets[barrier[cur]].append(cur)
                    cy_c, cx_c = divmod(cur, w)
                    for ny in range(max(1, cy_c - 1), min(h - 1, cy_c + 2)):
                        nrow = ny * w
                        for nx in range(max(1, cx_c - 1), min(w - 1, cx_c + 2)):
                            ni = nrow + nx
                            if (
                                not visited_seed[ni]
                                and not excluded[ni]
                                and ds_pix[ni] == dm_pix[ni]
                                and ds_pix[ni] >= min_dt_seed
                            ):
                                visited_seed[ni] = 1
                                q.append(ni)

    if label_id == 0:
        return {
            "fragments": [],
            "net_stats": {
                "grid": [w, h],
                "initial_seeds": 0,
                "merged_regions": 0,
                "final_fragments": 0,
                "sensitivity": sens,
                "duration_ms": int((time.monotonic() - t0) * 1000),
            },
        }

    # ۵) Watershed خطی O(N) روی نقشه مانع درزها (0 -> 255)
    w_m1, h_m1 = w - 1, h - 1
    for b in range(256):
        stack = buckets[b]
        while stack:
            cur = stack.pop()
            lbl = labels[cur]
            x = cur % w
            y = cur // w
            if x > 0:
                ni = cur - 1
                if labels[ni] == 0 and not excluded[ni]:
                    labels[ni] = lbl
                    nb = barrier[ni]
                    buckets[nb if nb > b else b].append(ni)
            if x < w_m1:
                ni = cur + 1
                if labels[ni] == 0 and not excluded[ni]:
                    labels[ni] = lbl
                    nb = barrier[ni]
                    buckets[nb if nb > b else b].append(ni)
            if y > 0:
                ni = cur - w
                if labels[ni] == 0 and not excluded[ni]:
                    labels[ni] = lbl
                    nb = barrier[ni]
                    buckets[nb if nb > b else b].append(ni)
            if y < h_m1:
                ni = cur + w
                if labels[ni] == 0 and not excluded[ni]:
                    labels[ni] = lbl
                    nb = barrier[ni]
                    buckets[nb if nb > b else b].append(ni)

    # ۶) ادغام مقاوم مبتنی بر میانگین شدت درز در کل مرز مشترک + تشابه روشنایی + راهنمای تخته‌سنگ‌های AI
    reg_area = [0] * (label_id + 1)
    reg_luma_sum = [0] * (label_id + 1)
    reg_cx_sum = [0] * (label_id + 1)
    reg_cy_sum = [0] * (label_id + 1)
    for y in range(h):
        row = y * w
        for x in range(w):
            i = row + x
            l = labels[i]
            if l > 0:
                reg_area[l] += 1
                reg_luma_sum[l] += g_pix[i]
                reg_cx_sum[l] += x
                reg_cy_sum[l] += y

    reg_boulder = [0] * (label_id + 1)
    if boulder_map:
        for l in range(1, label_id + 1):
            if reg_area[l] > 0:
                cx = min(w_m1, reg_cx_sum[l] // reg_area[l])
                cy = min(h_m1, reg_cy_sum[l] // reg_area[l])
                reg_boulder[l] = boulder_map[cy * w + cx]

    edge_bar_sum: dict[tuple[int, int], int] = {}
    edge_bar_cnt: dict[tuple[int, int], int] = {}
    for y in range(h_m1):
        row = y * w
        for x in range(w_m1):
            i = row + x
            l1 = labels[i]
            if l1 == 0:
                continue
            for ni in (i + 1, i + w):
                l2 = labels[ni]
                if l2 > 0 and l2 != l1:
                    pair = (l1, l2) if l1 < l2 else (l2, l1)
                    bv = barrier[i] if barrier[i] > barrier[ni] else barrier[ni]
                    edge_bar_sum[pair] = edge_bar_sum.get(pair, 0) + bv
                    edge_bar_cnt[pair] = edge_bar_cnt.get(pair, 0) + 1

    parent = list(range(label_id + 1))

    def _find(u: int) -> int:
        while parent[u] != u:
            parent[u] = parent[parent[u]]
            u = parent[u]
        return u

    pairs = sorted(
        ((edge_bar_sum[k] / edge_bar_cnt[k], edge_bar_cnt[k], k[0], k[1]) for k in edge_bar_sum),
        key=lambda t: t[0],
    )
    for mean_bar, _shared_len, a, b_l in pairs:
        ra, rb = _find(a), _find(b_l)
        if ra == rb:
            continue
        min_a = reg_area[ra] if reg_area[ra] < reg_area[rb] else reg_area[rb]
        luma_a = reg_luma_sum[ra] / max(1, reg_area[ra])
        luma_b = reg_luma_sum[rb] / max(1, reg_area[rb])
        luma_diff = abs(luma_a - luma_b)
        same_ai_boulder = reg_boulder[ra] > 0 and reg_boulder[ra] == reg_boulder[rb]

        should_merge = (
            (min_a < min_area_px and mean_bar < 125)
            or (mean_bar < merge_bar_thr and luma_diff <= 34)
            or (same_ai_boulder and mean_bar < 110)
        )
        if should_merge:
            if reg_area[ra] < reg_area[rb]:
                ra, rb = rb, ra
            parent[rb] = ra
            reg_area[ra] += reg_area[rb]
            reg_luma_sum[ra] += reg_luma_sum[rb]

    # نگاشت نهایی برچسب‌ها و یافتن نقطه شروع کانتور هر قطعه
    final_map: dict[int, int] = {}
    first_pt: dict[int, tuple[int, int]] = {}
    final_area: dict[int, int] = {}
    final_edge_strength: dict[int, list[float]] = {}
    next_id = 0

    for y in range(h):
        row = y * w
        for x in range(w):
            i = row + x
            l = labels[i]
            if l == 0:
                continue
            r = _find(l)
            nid = final_map.get(r)
            if nid is None:
                next_id += 1
                final_map[r] = next_id
                nid = next_id
                first_pt[nid] = (x, y)
                final_area[nid] = 0
                final_edge_strength[nid] = [0.0, 0.0]
            labels[i] = nid
            final_area[nid] += 1

    for y in range(h_m1):
        row = y * w
        for x in range(w_m1):
            i = row + x
            l = labels[i]
            if l > 0 and (l != labels[i + 1] or l != labels[i + w]):
                acc = final_edge_strength[l]
                acc[0] += barrier[i]
                acc[1] += 1.0

    # ۷) استخراج کانتورهای برداری تیز (Moore-Neighbor + RDP)
    sorted_regions = sorted(
        (rid for rid, area in final_area.items() if area >= min_area_px),
        key=lambda rid: -final_area[rid],
    )[:max_fragments]

    fragments: list[dict[str, Any]] = []
    inv_w = 1.0 / w
    inv_h = 1.0 / h

    for idx, rid in enumerate(sorted_regions, start=1):
        sx, sy = first_pt[rid]
        raw_contour = _trace_region_contour(labels, w, h, rid, sx, sy)
        if len(raw_contour) < 4:
            continue
        simplified = _rdp_simplify(raw_contour, eps=1.35)
        if len(simplified) < 3:
            continue
        poly_norm = [[round(px * inv_w, 5), round(py * inv_h, 5)] for px, py in simplified]

        es_sum, es_cnt = final_edge_strength[rid]
        mean_bar_edge = (es_sum / es_cnt) if es_cnt > 0 else 50.0
        size_factor = min(1.0, final_area[rid] / 180.0)
        conf = max(0.55, min(0.97, 0.58 + (mean_bar_edge / 170.0) * 0.30 + size_factor * 0.09))
        touches_border = any(px <= 1 or py <= 1 or px >= w - 2 or py >= h - 2 for px, py in simplified)
        fragments.append({
            "raw_id": idx,
            "polygon_norm": poly_norm,
            "confidence": round(conf, 3),
            "is_partially_occluded": bool(touches_border),
            "touches_border": bool(touches_border),
            "label_note": "High-accuracy Black-Hat + DT Watershed contour",
        })

    return {
        "fragments": fragments,
        "net_stats": {
            "grid": [w, h],
            "initial_seeds": label_id,
            "merged_regions": next_id,
            "final_fragments": len(fragments),
            "sensitivity": sens,
            "algorithm": "multiscale_blackhat_chamfer_dt_watershed",
            "duration_ms": int((time.monotonic() - t0) * 1000),
        },
    }
