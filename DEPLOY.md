# راهنمای کامل و مرحله‌به‌مرحله استقرار (Deploy) روی یک دامنه واحد

همه‌چیز از قبل در این پروژه ساخته و آماده شده است:
- **یک دامنه واحد (بدون ساب‌دامین جداگانه و بدون مشکل CORS در آیفون/Safari):**
  - مسیرهای `/api/...` و `/admin/` توسط **Django** پاسخ داده می‌شوند.
  - فرانت‌اند بیلدشده (`frontend/dist/`) توسط **WhiteNoise** و مسیر اصلی `/` توسط `spa_index_view` سرو می‌شود.
- **فایل‌های آماده تولید:**
  - `passenger_wsgi.py` ← نقطه ورود Passenger که خودکار `DJANGO_ENV=production` را فعال می‌کند.
  - `backend/.env.production` ← حاوی `DJANGO_SECRET_KEY` تصادفی امن، `DJANGO_DEBUG=False`، `ALLOWED_HOSTS`، `CORS`، `CSRF` و SSL.
  - `frontend/.env.production` ← تنظیم‌شده روی `VITE_API_BASE_URL=/api`.
  - `frontend/dist/` ← بیلد نهایی فرانت‌اند (آماده سرو بدون نیاز به Node.js روی سرور).
  - `backend/staticfiles/` ← فایل‌های استاتیک آماده.
  - `deploy.sh` و `.cpanel.yml` ← اسکریپت خودکار نصب، مایگریشن، استاتیک و ری‌استارت.

---

## قبل از آپلود (فقط اگر نام دامنه‌تان با `app.madan.co.ir` فرق دارد)
فایل `backend/.env.production` را باز کنید و فقط `app.madan.co.ir` را به دامنه واقعی خود تغییر دهید (در ۳ خط `DJANGO_ALLOWED_HOSTS`، `CORS_ALLOWED_ORIGINS` و `CSRF_TRUSTED_ORIGINS`). اگر دامنه همین است هیچ تغییری لازم نیست.

---

## مرحله ۱: ساخت فایل ZIP تمیز برای آپلود
فایل آماده `madan-deploy.zip` در ریشه پروژه ساخته شده است (یا هر وقت خواستید با دستور زیر دوباره بسازید):
- شامل: `backend/` (همراه با `db.sqlite3`، `.env.production`، `staticfiles/`، `requirements.txt`)، `frontend/dist/`، `passenger_wsgi.py`، `deploy.sh`، `.cpanel.yml`، `tmp/restart.txt`
- بدون فایل‌های سنگین اضافه (`venv/`، `node_modules/`، `.git/`، `dbb.sqlite3`).

---

## مرحله ۲: آپلود و استخراج در سی‌پنل (File Manager)
1. وارد **cPanel** شوید ← **File Manager**.
2. در مسیر خانگی (Home Directory مثل `/home/YOUR_USER/`) یک پوشه به نام `madan` بسازید (نه داخل `public_html`).
3. فایل `madan-deploy.zip` را داخل پوشه `madan` آپلود کنید و روی آن کلیک راست ← **Extract** بزنید.
4. مطمئن شوید فایل `passenger_wsgi.py` مستقیماً داخل `/home/YOUR_USER/madan/passenger_wsgi.py` قرار دارد.

---

## مرحله ۳: ساخت Python App در سی‌پنل (Setup Python App)
وارد **Setup Python App** شوید و روی **Create Application** کلیک کنید:

| فیلد | مقدار دقیق |
|---|---|
| **Python version** | `3.11` یا `3.12` (بالاترین نسخه موجود ≥ 3.11) |
| **Application root** | `madan` |
| **Application URL** | دامنه اصلی شما (مثلاً `app.madan.co.ir`) و مسیر خالی `/` |
| **Application startup file** | `passenger_wsgi.py` |
| **Application Entry point** | `application` |

سپس دکمه **Create** را بزنید.

> **نکته مهم:** اگر دامنه شما قبلاً به `public_html` متصل بوده و داخل `public_html` فایل‌های قدیمی فرانت‌اند (`index.html` یا `.htaccess` قدیمی) هست، آن‌ها را پاک یا به پوشه بکاپ منتقل کنید تا درخواست‌ها مستقیماً به Python App (Passenger) بروند.

---

## مرحله ۴: نصب پکیج‌ها و اجرای یک دستور نهایی
در بالای همان صفحه **Setup Python App**، خط دستور قرمز/خاکستری `Enter to the virtual environment` را کپی کنید، وارد **Terminal** در سی‌پنل شوید و این ۲ خط را اجرا کنید:

```bash
# خط ۱: دستور فعال‌سازی محیط مجازی که از Setup Python App کپی کردید (مثلاً):
source /home/YOUR_USER/virtualenv/madan/3.12/bin/activate && cd /home/YOUR_USER/madan

# خط ۲: اجرای اسکریپت خودکار دیپلوی
bash deploy.sh
```

این اسکریپت به صورت خودکار:
1. پکیج‌های `backend/requirements.txt` را نصب می‌کند.
2. `migrate --noinput` را روی دیتابیس اجرا می‌کند.
3. `collectstatic --noinput` را اجرا می‌کند.
4. با لمس `tmp/restart.txt` سرور Passenger را ری‌استارت می‌کند.

---

## مرحله ۵: ری‌استارت و باز کردن سایت
1. در **Setup Python App** یک بار دکمه **Restart** را بزنید.
2. در **SSL/TLS Status** مطمئن شوید گواهی HTTPS (AutoSSL) برای دامنه فعال است.
3. آدرس `https://app.madan.co.ir` را باز کنید (و اگر خواستید پنل ادمین را ببینید: `https://app.madan.co.ir/admin/`).

---

## عیب‌یابی سریع (در صورت نیاز)
- **خطای ۵۰۰ دیدید؟** در ترمینال لاگ را ببینید: `tail -n 60 ~/madan/backend/logs/madan.log`
- **خطای `DisallowedHost` دیدید؟** نام دامنه را در `backend/.env.production` خط `DJANGO_ALLOWED_HOSTS` اضافه کنید و **Restart** بزنید.
- **خطای `OperationalError: attempt to write a readonly database` دیدید؟** دسترسی نوشتن دیتابیس را در ترمینال بدهید:
  ```bash
  chmod 664 ~/madan/backend/db.sqlite3
  chmod 775 ~/madan/backend
  ```
- **آپدیت‌های بعدی پروژه:** هر زمان تغییری دادید، فقط فایل‌های جدید (و `frontend/dist/`) را جایگزین کنید، در ترمینال `bash deploy.sh` بزنید و **Restart** کنید.
