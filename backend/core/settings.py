import os
from pathlib import Path
from decouple import Config, Csv, RepositoryEmpty, RepositoryEnv
from django.core.exceptions import ImproperlyConfigured

BASE_DIR = Path(__file__).resolve().parent.parent

# ── Environment loader (works reliably from any CWD, including cPanel Passenger) ──
_DJANGO_ENV = os.environ.get("DJANGO_ENV", "").strip().lower()
_env_candidates = (
    [BASE_DIR / ".env.production", BASE_DIR / ".env", BASE_DIR.parent / ".env"]
    if _DJANGO_ENV == "production"
    else [BASE_DIR / ".env", BASE_DIR.parent / ".env"]
)
_env_file = next((p for p in _env_candidates if p.is_file()), None)
config = Config(RepositoryEnv(str(_env_file)) if _env_file else RepositoryEmpty())

# ── Core ──
DEBUG = config('DJANGO_DEBUG', default=(_DJANGO_ENV != 'production'), cast=bool)
_SECRET = config('DJANGO_SECRET_KEY', default=None)
if not _SECRET:
    if DEBUG:
        _SECRET = 'django-insecure-change-me-in-production!!'
    else:
        raise ImproperlyConfigured('DJANGO_SECRET_KEY must be set when DEBUG=False')
if not DEBUG and _SECRET.startswith('django-insecure-'):
    raise ImproperlyConfigured('DJANGO_SECRET_KEY is insecure; set a strong value in backend/.env')
SECRET_KEY = _SECRET
ALLOWED_HOSTS = config('DJANGO_ALLOWED_HOSTS', default='127.0.0.1,localhost', cast=Csv())
DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'
if DEBUG:
    for _h in ('127.0.0.1', 'localhost', '[::1]', 'testserver'):
        if _h not in ALLOWED_HOSTS:
            ALLOWED_HOSTS.append(_h)

# ── CORS ──
CORS_ALLOW_ALL_ORIGINS = False
CORS_ALLOWED_ORIGINS = config('CORS_ALLOWED_ORIGINS', default='http://localhost:5173,http://127.0.0.1:5173', cast=Csv())
CORS_ALLOW_CREDENTIALS = True

# ── CSRF ──
CSRF_TRUSTED_ORIGINS = config('CSRF_TRUSTED_ORIGINS', default='http://localhost:5173,http://127.0.0.1:5173,http://localhost:8000', cast=Csv())

# ── Apps ──
INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    'corsheaders',
    'django_jsonform',
    'drf_spectacular',
    'rest_framework',
    'rest_framework.authtoken',
    'whitenoise',
    'accounts',
    'machines',
    'exploration_drilling',
    'mining_fleet',
    'blast_optimization',
]

# ── Middleware ──
MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.gzip.GZipMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "whitenoise.middleware.WhiteNoiseMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
]

ROOT_URLCONF = "core.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "core.wsgi.application"

# ── Database ──
DATABASE_URL = config('DATABASE_URL', default=None)
if DATABASE_URL:
    import dj_database_url
    DATABASES = {'default': dj_database_url.parse(DATABASE_URL, conn_max_age=600)}
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR / "db.sqlite3",
            "OPTIONS": {"timeout": 20},
        }
    }

# ── Auth ──
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# ── DRF ──
REST_FRAMEWORK = {
    'DEFAULT_SCHEMA_CLASS': 'drf_spectacular.openapi.AutoSchema',
    'DEFAULT_AUTHENTICATION_CLASSES': [
        # فقط Token؛ SessionAuthentication CSRF روی POST های API تحمیل می‌کند و
        # در تولید (CSRF_COOKIE_SECURE=True) ورود/ثبت را 403 می‌کرد.
        'rest_framework.authentication.TokenAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticated',
    ],
    'DEFAULT_PAGINATION_CLASS': 'rest_framework.pagination.PageNumberPagination',
    'PAGE_SIZE': 50,
    'DEFAULT_FILTER_BACKENDS': [
        'django_filters.rest_framework.DjangoFilterBackend',
    ],
    'DEFAULT_THROTTLE_CLASSES': [
        'rest_framework.throttling.AnonRateThrottle',
        'rest_framework.throttling.UserRateThrottle',
    ],
    'DEFAULT_THROTTLE_RATES': {
        'anon': '120/hour',
        'user': '5000/hour',
    },
    'EXCEPTION_HANDLER': 'core.exceptions.drf_exception_handler',
    'TEST_REQUEST_DEFAULT_FORMAT': 'json',
}

# ── Spectacular ──
SPECTACULAR_SETTINGS = {
    'TITLE': 'API مستندات سیستم کارخانه',
    'DESCRIPTION': 'تمام اندپوینت‌های مربوط به کارخانه، خطوط تولید، دستگاه‌ها و گزارشات روزانه',
    'VERSION': '1.0.0',
    'SERVE_INCLUDE_SCHEMA': False,
}

# ── i18n ──
LANGUAGE_CODE = "fa"
TIME_ZONE = "Asia/Tehran"
USE_I18N = True
USE_TZ = True

# ── Static files (WhiteNoise) ──
STATIC_URL = config('DJANGO_STATIC_URL', default='/static/')
STATIC_ROOT = config('DJANGO_STATIC_ROOT', default=str(BASE_DIR / 'staticfiles'))
STORAGES = {
    "default": {
        "BACKEND": "django.core.files.storage.FileSystemStorage",
    },
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage",
    },
}
WHITENOISE_MANIFEST_STRICT = False
FRONTEND_DIST_DIR = Path(config('FRONTEND_DIST_DIR', default=str(BASE_DIR.parent / 'frontend' / 'dist')))
if FRONTEND_DIST_DIR.exists():
    WHITENOISE_ROOT = FRONTEND_DIST_DIR

# ── Media ──
MEDIA_URL = config('DJANGO_MEDIA_URL', default='/media/')
MEDIA_ROOT = config('DJANGO_MEDIA_ROOT', default=str(BASE_DIR / 'media'))
DATA_UPLOAD_MAX_MEMORY_SIZE = 15 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 15 * 1024 * 1024

# ── Blast Optimization AI (AvalAI / Direct Google Gemini / External CV) ──
AVALAI_BASE_URL = config('AVALAI_BASE_URL', default='https://api.avalai.ir/v1')
AVALAI_API_KEY = config('AVALAI_API_KEY', default='')
AVALAI_DEFAULT_MODEL = config('AVALAI_DEFAULT_MODEL', default='gemini-2.5-pro')
AVALAI_TIMEOUT_SECONDS = config('AVALAI_TIMEOUT_SECONDS', default=120, cast=int)
GEMINI_API_KEY = config('GEMINI_API_KEY', default='')
GEMINI_DEFAULT_MODEL = config('GEMINI_DEFAULT_MODEL', default='gemini-4-hydrogen')
GEMINI_TIMEOUT_SECONDS = config('GEMINI_TIMEOUT_SECONDS', default=120, cast=int)
BLAST_EXTERNAL_CV_URL = config('BLAST_EXTERNAL_CV_URL', default='')
BLAST_MAX_IMAGE_BYTES = 12 * 1024 * 1024

# ── Security (auto-enabled when DEBUG=False) ──
if not DEBUG:
    SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')
    SECURE_SSL_REDIRECT = config('DJANGO_SECURE_SSL_REDIRECT', default=True, cast=bool)
    SESSION_COOKIE_SECURE = True
    CSRF_COOKIE_SECURE = True
    SECURE_BROWSER_XSS_FILTER = True
    SECURE_CONTENT_TYPE_NOSNIFF = True
    X_FRAME_OPTIONS = 'DENY'

# ── Logging ──
LOGS_DIR = BASE_DIR / "logs"
try:
    LOGS_DIR.mkdir(exist_ok=True)
except PermissionError:
    pass

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {message}',
            'style': '{',
        },
        'simple': {
            'format': '{levelname} {message}',
            'style': '{',
        },
    },
    'filters': {
        'require_debug_false': {
            '()': 'django.utils.log.RequireDebugFalse',
        },
    },
    'handlers': {
        'console': {
            'class': 'logging.StreamHandler',
            'formatter': 'verbose',
        },
        'file': {
            'class': 'logging.handlers.RotatingFileHandler',
            'filename': LOGS_DIR / 'madan.log',
            'maxBytes': 10485760,
            'backupCount': 5,
            'formatter': 'verbose',
        },
        'mail_admins': {
            'level': 'ERROR',
            'filters': ['require_debug_false'],
            'class': 'django.utils.log.AdminEmailHandler',
        },
    },
    'loggers': {
        'django': {'handlers': ['console', 'file'], 'level': 'INFO'},
        'django.request': {
            'handlers': ['mail_admins', 'file'],
            'level': 'ERROR',
            'propagate': False,
        },
        'machines': {'handlers': ['console', 'file'], 'level': 'INFO', 'propagate': False},
        'accounts': {'handlers': ['console', 'file'], 'level': 'INFO', 'propagate': False},
    },
}
