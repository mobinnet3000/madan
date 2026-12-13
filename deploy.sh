#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

export DJANGO_ENV=production
export PYTHONIOENCODING=utf-8

# پیدا کردن خودکار محیط مجازی پایتون در سی‌پنل یا لینوکس
PYTHON_BIN=""
for candidate in \
  "$HOME/virtualenv/$(basename "$ROOT_DIR")/"*/bin/python \
  "$HOME/virtualenv/"*/bin/python \
  "$ROOT_DIR/venv/bin/python" \
  "$ROOT_DIR/.venv/bin/python"; do
  if [ -x "$candidate" ]; then
    PYTHON_BIN="$candidate"
    break
  fi
done
if [ -z "$PYTHON_BIN" ]; then
  PYTHON_BIN="$(command -v python3 || command -v python)"
fi

echo "==> Using Python: $PYTHON_BIN"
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
mkdir -p "$ROOT_DIR/tmp"
touch "$ROOT_DIR/tmp/restart.txt"

echo "==> Deployment finished successfully!"
