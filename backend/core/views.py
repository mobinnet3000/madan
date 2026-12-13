from django.conf import settings
from django.http import HttpResponse
from django.views.decorators.cache import never_cache


@never_cache
def spa_index_view(request):
    """سرو فایل index.html فرانت‌اند برای یکپارچه‌سازی بک‌اند و فرانت‌اند روی یک دامنه."""
    index_path = settings.FRONTEND_DIST_DIR / "index.html"
    if not index_path.exists():
        return HttpResponse(
            "فرانت‌اند هنوز بیلد نشده است. دستور npm run build را در پوشه frontend اجرا کنید.",
            status=503,
            content_type="text/plain; charset=utf-8",
        )
    html = index_path.read_text(encoding="utf-8")
    resp = HttpResponse(html, content_type="text/html; charset=utf-8")
    resp["Cache-Control"] = "no-cache, no-store, must-revalidate"
    return resp
