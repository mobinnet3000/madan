from django.urls import path, re_path, include
from drf_spectacular.views import SpectacularAPIView, SpectacularRedocView, SpectacularSwaggerView
from django.conf import settings
from django.conf.urls.static import static
from django.views.static import serve
from core.admin import madan_site
from core.views import spa_index_view

urlpatterns = [
    path("admin/", madan_site.urls),
    path('', include('accounts.urls')),
    path('', include('machines.urls')),
    path('', include('exploration_drilling.urls')),
    path('', include('mining_fleet.urls')),
    path('', include('blast_optimization.urls')),

    path('api/schema/', SpectacularAPIView.as_view(), name='schema'),
    path('api/schema/swagger-ui/', SpectacularSwaggerView.as_view(url_name='schema'), name='swagger-ui'),
    path('api/schema/redoc/', SpectacularRedocView.as_view(url_name='schema'), name='redoc'),
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)
else:
    urlpatterns += [
        re_path(r"^media/(?P<path>.*)$", serve, {"document_root": settings.MEDIA_ROOT}),
    ]

# SPA fallback: تمام مسیرهای غیر از API/Admin/Static/Media به index.html فرانت‌اند هدایت می‌شوند
urlpatterns += [
    re_path(r"^(?!api/|admin/|static/|media/).*$", spa_index_view, name="spa-index"),
]
