import os
import sys
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent

os.environ.setdefault("DJANGO_ENV", "production")
os.environ.setdefault("PYTHONIOENCODING", "utf-8")

_extra = os.environ.get("MADAN_EXTRA_PATH", "")
candidates = [str(BASE_DIR), str(ROOT_DIR)]
if _extra:
    candidates.append(_extra)
_home = Path.home()
candidates += [str(_home / "app.madan.co.ir" / "backend"), str(_home / "app.madan.co.ir")]
for p in candidates:
    if p not in sys.path:
        sys.path.insert(0, p)

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "core.settings")

from django.core.wsgi import get_wsgi_application  # noqa: E402

application = get_wsgi_application()
