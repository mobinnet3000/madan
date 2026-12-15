#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

export DJANGO_ENV=production
export PYTHONIOENCODING=utf-8

# پیدا کردن خودکار محیط مجازی پایتون در سی‌پنل یا لینوکس
PYTHON_BIN=""
if [ -n "${VIRTUAL_ENV:-}" ] && [ -x "$VIRTUAL_ENV/bin/python" ]; then
  PYTHON_BIN="$VIRTUAL_ENV/bin/python"
else
  for candidate in \
    "$HOME/virtualenv/$(basename "$ROOT_DIR")/"*/bin/python \
    "$HOME/virtualenv/mback.ba3tani.ir/"*/bin/python \
    "$HOME/virtualenv/madan/"*/bin/python \
    "$HOME/virtualenv/"*/bin/python \
    "$ROOT_DIR/venv/bin/python" \
    "$ROOT_DIR/.venv/bin/python"; do
    if [ -x "$candidate" ]; then
      PYTHON_BIN="$candidate"
      break
    fi
  done
fi
if [ -z "$PYTHON_BIN" ]; then
  PYTHON_BIN="$(command -v python3 || command -v python)"
fi

echo "==> App root: $ROOT_DIR"
echo "==> Using Python: $PYTHON_BIN ($("$PYTHON_BIN" --version 2>&1 || true))"

# اطمینان از دسترسی نوشتن روی دیتابیس، لاگ و مدیا
mkdir -p "$ROOT_DIR/backend/logs" "$ROOT_DIR/backend/media" "$ROOT_DIR/tmp"
chmod 775 "$ROOT_DIR/backend" "$ROOT_DIR/backend/logs" "$ROOT_DIR/backend/media" 2>/dev/null || true
if [ -f "$ROOT_DIR/backend/db.sqlite3" ]; then
  chmod 664 "$ROOT_DIR/backend/db.sqlite3" 2>/dev/null || true
fi

echo "==> Installing Python packages..."
"$PYTHON_BIN" -m pip install --upgrade pip --quiet || true
"$PYTHON_BIN" -m pip install -r backend/requirements.txt --quiet

echo "==> Running Django migrations..."
"$PYTHON_BIN" backend/manage.py migrate --noinput

echo "==> Collecting static files..."
"$PYTHON_BIN" backend/manage.py collectstatic --noinput

if [ ! -f "$ROOT_DIR/frontend/dist/index.html" ] && command -v npm >/dev/null 2>&1; then
  echo "==> Building frontend..."
  (cd "$ROOT_DIR/frontend" && (npm ci --silent || npm install --silent) && npm run build)
fi

echo "==> Restarting Passenger..."
touch "$ROOT_DIR/tmp/restart.txt"

echo "==> Deployment finished successfully on mback.ba3tani.ir!"
