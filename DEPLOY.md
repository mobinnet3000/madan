# استقرار یکپارچه روی `mback.ba3tani.ir` (cPanel + Python App)

تمام بخش‌های پروژه (فرانت‌اند React، بک‌اند Django، پنل ادمین، API، استاتیک و مدیا) از برنچ **`main`** روی یک دامنه واحد (**`https://mback.ba3tani.ir`**) آماده شده است.

## چیزهایی که از قبل آماده شده (نیازی به انجامش نیست)
- `backend/.env.production` روی `mback.ba3tani.ir` تنظیم شده است (`ALLOWED_HOSTS`, `CORS`, `CSRF`, `DEBUG=False`, `SECRET_KEY` امن).
- `frontend/dist/` از آخرین کد برنچ `main` با `VITE_API_BASE_URL=/api` بیلد شده (نیازی به Node.js روی سرور نیست).
- `backend/staticfiles/` با WhiteNoise جمع‌آوری و فشرده‌سازی شده است.
- `backend/db.sqlite3` نسخه به‌روزشده دیتابیس پروداکشن با تمام مایگریشن‌های ماژول‌های جدید (تب‌های ماژولار، حفاری اکتشافی، ناوگان باربری، بهینه‌سازی انفجار و حذف/سوابق گروهی تب ساده) است.
- `backend/requirements.txt` تمیز و سازگار با سی‌پنل شده (بدون پکیج‌های سنگین/اضافه).
- هر دو فایل `passenger_wsgi.py` و `backend/passenger_wsgi.py` به‌صورت خودکار `DJANGO_ENV=production` را فعال می‌کنند.
- فایل آماده آپلود: **`madan-deploy.zip`** در ریشه پروژه ساخته شده است.

---

## فقط ۳ کار کوتاه در cPanel (حدود ۲ دقیقه)

### ۱) آپلود و Extract فایل `madan-deploy.zip`
1. وارد **cPanel → File Manager** شوید.
2. وارد پوشه اپلیکیشن `mback.ba3tani.ir` شوید (مثلاً `/home/bataniir/mback.ba3tani.ir`).
   - *نکته:* فایل `.htaccess` موجود در این پوشه را پاک نکنید (متعلق به Python App است).
3. فایل **`madan-deploy.zip`** را آپلود کنید و روی آن کلیک راست ← **Extract** بزنید (تیک Overwrite را بگذارید).

### ۲) بررسی تنظیمات Setup Python App
در **cPanel → Setup Python App** روی اپلیکیشن مربوط به `mback.ba3tani.ir` کلیک کنید (یا اگر ندارید، Create Application بزنید) و این ۴ مقدار را چک کنید:

| فیلد | مقدار دقیق |
|---|---|
| **Python version** | `3.11` یا `3.12` (ترجیحاً بالاترین نسخه موجود ≥ 3.11) |
| **Application root** | `mback.ba3tani.ir` (یا نام پوشه‌ای که ZIP را در آن Extract کردید) |
| **Application URL** | `mback.ba3tani.ir` (مسیر خالی `/`) |
| **Application startup file** | `passenger_wsgi.py` |
| **Application Entry point** | `application` |

سپس **Save** را بزنید.

### ۳) اجرای یک دستور در Terminal سی‌پنل و Restart
در بالای صفحه **Setup Python App** خط `Enter to the virtual environment` را کپی کنید، وارد **cPanel → Terminal** شوید و اجرا کنید:

```bash
# خط اول: همان دستوری که از بالای Setup Python App کپی کردید
source ~/virtualenv/mback.ba3tani.ir/3.12/bin/activate && cd ~/mback.ba3tani.ir

# خط دوم: نصب پکیج‌ها، تنظیم دسترسی دیتابیس، مایگریشن، استاتیک و ری‌استارت
bash deploy.sh
```

سپس در **Setup Python App** یک‌بار دکمه **Restart** را بزنید و سایت را باز کنید:
- سایت اصلی (فرانت‌اند + API یکپارچه): **`https://mback.ba3tani.ir`**
- پنل ادمین جنگو: **`https://mback.ba3tani.ir/admin/`**

---

## عیب‌یابی سریع (در صورت نیاز)
- مشاهده خطای احتمالی: `tail -n 60 ~/mback.ba3tani.ir/backend/logs/madan.log`
- فعال‌سازی HTTPS خودکار: در **cPanel → SSL/TLS Status** گواهی AutoSSL برای `mback.ba3tani.ir` و در **Domains** گزینه **Force HTTPS Redirect** را فعال کنید.
