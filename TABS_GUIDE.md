# راهنمای کامل تب‌ها و گزارش‌های کارخانه

سیستم تب‌های داینامیک: هر کارخانه N تب مستقل دارد؛ هر تب = فرم ورودی + خروجی‌های
فرمولی + گزارش‌های قابل‌تنظیم (KPI، جدول، نمودار). هر تب یک آیتم جدا در **سایدبار** کنار
تب‌های ریز عملکرد / تناژ / عملکرد تولید دارد.

---

## ۱. راه‌اندازی

```powershell
venv\Scripts\activate
python manage.py migrate              # جدید: 0018 (icon/color)
python manage.py collectstatic --noinput
python seed_demo.py                  # کارخانه/خط/دستگاه/کاربر
python seed_tabs_demo.py --reset     # تب + گزارش + ۹۰ روز رکورد
cd frontend; npm run dev
```

`seed_tabs_demo.py` چهار تب می‌سازد (روی اولین کارخانه):
| تب | کلید | نوع | آیکون/رنگ | گزارش |
|---|---|---|---|---|
| تناژ تحویلی روزانه | `tonnage-delivery` | daily | truck/emerald | ۶ ویجت |
| ریز عملکرد خط تولید | `line-performance` | range | flask/violet | ۸ ویجت |
| گزارش شیفت‌ها | `shift-report` | range | clock/amber | ۵ ویجت |
| تب خالی (غیرفعال) | `empty-scratch` | range | layers/slate | — |

انتهای سید، هر گزارش اجرا و خطاهای ویجت‌ها چاپ می‌شود (`errors=0` یعنی سالم).

---

## ۲. ساخت تب جدید (تنظیمات کارخانه)

**تنظیمات ← تب «تب‌ها و گزارش‌ها»** فقط کار **افزودن تب** را انجام می‌دهد:
نام + کلید انگلیسی یکتا (مثال `tonnage-delivery`) + توضیحات. بعد از ساخت، از همان صفحه
روی هر تب کلیک کنید تا وارد **صفحه خودِ تب** شوید.

> هیچ ورودی/خروجی/گزارشی در تنظیمات نیست — همه داخل صفحه تب تنظیم می‌شوند.

---

## ۳. صفحه تب (سه زبانه)

مسیر: `/factory-tabs/<id>` — چیدمان کاملاً مثل سه تب موجود.

### زبانه ۱ — ثبت / مدیریت رکوردها
جدول رکوردها + فیلتر خط/پیمانکار/بازه تاریخ + خروجی (PDF/XLSX/CSV/DOCX/HTML/JSON).

### زبانه ۲ — گزارش و نمودار
گزارش فعال تب را اجرا و ویجت‌ها را رندر می‌کند (KPI، جدول آماری، جدول تفکیکی، نمودار).
اگر چند گزارش باشد، تب انتخاب گزارش بالای صفحه می‌آید.

### زبانه ۳ — تنظیمات تب  (نیازمند `factory-tabs.manage`)
سه مرحله‌ای، هر کدام با «ذخیره» می‌ماند:

**۱. مشخصات و آیکون**
- نام، کلید (انگلیسی؛ در فرمول با **زیرخط** صدا زده می‌شود: `tonnage_delivery.tonnage`)
- نوع ثبت: `range` (بازه تاریخی) یا `daily` (روزانه + ساعت، چند رکورد در روز)
- خط تولید الزامی / پیمانکار الزامی / تب فعال
- توضیحات
- **آیکون**: ۲۷ گزینه (gauge، truck، flask، bar-chart، pie-chart، thermometer، …)
- **رنگ**: ۱۲ گزینه — در سایدبار، هدر صفحه و رنگ آیکون اعمال می‌شود

**۲. ورودی‌ها** — فیلدهای فرم ثبت:
| نوع | رفتار |
|---|---|
| عدد | در فرمول و همه تجمیع‌ها قابل استفاده |
| متن | فقط ذخیره و گروه‌بندی (`group_by: field_value`) |
| انتخابی (کشویی) | گزینه‌ها با کاما: `کفی، بونوس، تریلی` — در فرم رکورد کشویی، در فرمول عددی **ممنوع** |

**۳. خروجی‌ها و فرمول‌ها**
کنار هر فرمول چیپ‌های قابل کلیک همه متغیرها هست (گروه‌بندی‌شده) و دکمه
«اعتبارسنجی فرمول» نتیجه را نشان می‌دهد.

سپس **سازنده گزارش** (پایین همان زبانه):
1. نام گزارش، توضیحات، «پیش‌فرض تب»
2. **فیلترهای مجاز** (خط/پیمانکار/بازه) — تعیین می‌کند چه فیلترهایی در UI گزارش بیاید
3. **متریک‌ها** — اعداد سطح گزارش با فرمول؛ چیپ‌ها همه ترکیب‌های
   `<field>__sum/avg/min/max/count` و `record_count` و تب‌های دیگر را نشان می‌دهند
4. **ویجت‌ها** — افزودن/ویرایش/حذف/جابه‌جایی/فعال‌خاموش:
   - `kpi` — کارت‌های شاخص (تعداد رکورد / آمار فیلد / متریک)
   - `stat_table` — آمار کلی هر فیلد (جمع/میانگین/کمینه/بیشینه/تعداد)
   - `group_table` — تفکیک `line|contractor|date|week|month|hour|field_value`
   - `chart` — `bar|line|pie` با محور مقدار = تعداد رکورد یا آمار یک فیلد

---

## ۴. ارجاع به تب‌های دیگر (بین‌تبی)

هر تب می‌تواند از ورودی/خروجی **تب‌های دیگر همان کارخانه** استفاده کند.

**۱) در فرمول خروجی** (زیرخط، چون `-` عملگر تفریق است):
```
tonnage_delivery.tonnage      ← ورودی عددی تب «تناژ تحویلی»
tonnage_delivery.avg_per_car  ← خروجی تب دیگر
```
مقدار = **میانگین** آن فیلد در رکوردهای هم‌بازه/هم‌خط هنگام ثبت رکورد.

**۲) در گزارش** (سه‌بخشی با `in`/`out`):
```
tonnage_delivery.in.tonnage__sum   ← جمع ورودی «تناژ» در تب دیگر
shift_report.out.ratio__avg       ← میانگین خروجی تب دیگر
```

مرجع: `GET /api/factory-tabs/<id>/formula-vars/` — همه متغیرهای مجاز همان تب
(گروه‌بندی‌شده). فرمول نامعتبر → ۴۰۰ با پیام دقیق فارسی.

---

## ۵. API

| کار | مسیر |
|---|---|
| لیست/ساخت/ویرایش/حذف تب | `GET/POST/PATCH/DELETE /api/factory-tabs/` |
| متغیرهای فرمول | `GET /api/factory-tabs/<id>/formula-vars/` |
| اسکیمای فرم ثبت | `GET /api/factory-tabs/<id>/schema/` |
| اعتبارسنجی فرمول | `POST /api/formula/validate-tab/ {tab_id, expression}` |
| رکوردها | `GET/POST/PATCH/DELETE /api/factory-tab-records/?tab=<id>&line=&contractor=&date_from=&date_to=` |
| گزارش‌ها | `GET/POST/PATCH/DELETE /api/factory-tab-reports/?tab=<id>` |
| ویجت‌ها | `GET/POST /api/factory-tab-reports/<id>/widgets/` + `PATCH/DELETE .../<pk>/` |
| **اجرای گزارش** | `GET /api/factory-tab-reports/<id>/run/?line=&contractor=&date_from=&date_to=` |
| انواع/تجمیع/گروه‌بندی | `GET /api/factory-tab-reports/types/` |

پرمیشن‌ها: `factory-tabs.view/create/edit/delete/manage`
(manager: همه · operator: view+create · viewer: view)

---

## ۶. PDF

از هر تب: خروجی ← **PDF صنعتی**. ترتیب سند:
**۱)** شاخص‌ها (KPI) + متریک‌ها **۲)** نمودارها **۳)** جدول آمار فیلدها و جدول‌های تفکیکی
**۴)** جدول جزئیات رکوردها. سایر فرمت‌ها فقط جدول رکوردها را دارند.

---

## ۷. تست

```powershell
python manage.py test machines.test_cross_tab       # ارجاع بین‌تبی
python manage.py test machines.test_tab_reports    # موتور گزارش
python manage.py test machines.test_factory_tabs   # تب و رکورد
python manage.py test machines                     # کل
```

`test_line_detail_includes_devices_and_inputs` خطای از پیش‌موجود (قبل از این کار هم
fail بود) و مربوط به این تغییرات نیست.

---

## ۸. معماری ماژول‌محور انواع تب بچه (افزودن نوع تب جدید)

سیستم تب‌های بچه (`FactoryTab`) اکنون **چندنوع و ماژول‌محور** است (بدون تغییر در ساختار تب مادر `ParentTab`):
- **`simple` (تب ساده):** تب داینامیک فعلی با ورودی‌ها، خروجی‌های فرمولی و رکوردها.
- **`downtime` (تب توقفاتی):** ثبت و پایش توقفات خطوط تولید با امکان ساخت چند تب مستقل در هر کارخانه، محدودسازی خطوط (`type_config.allowed_line_ids`)، علل خرابی اختصاصی/عمومی (`type_config.failure_reason_scope`)، گزارش‌ساز و ویجت فلوشیت.

### چطور در آینده یک نوع تب جدید (ماژول سوم/چهارم) اضافه کنیم؟
بدون تغییر در هسته‌ی `FactoryTab` و بدون سنگین کردن سایر تب‌ها، تنها ۳ کار کافی است:
1. **بک‌اند (`backend/machines/tab_modules/<new_type>/` یا یک Django App مستقل):**
   - یک کلاس از `BaseTabModule` (در `backend/machines/tab_modules/base.py`) بسازید و متادیتا + متدهای `validate_type_config`، `get_card_stats`، `get_report_schema` و `run_report` را پیاده‌سازی کنید.
   - آن را با `register_tab_module(MyNewTabModule())` در رجیستری ثبت کنید (در `tab_modules/__init__.py` یا `AppConfig.ready()`).
   - نیاز به مایگریشن روی مدل `FactoryTab` نیست چون `tab_type` و `type_config` به‌صورت منعطف در هسته ذخیره می‌شوند.
2. **فرانت‌اند (`frontend/src/tabModules/<new_type>/`):**
   - کامپوننت صفحه‌ی ماژول را بسازید (با پراپ `{ tab }: TabModuleProps`).
   - آن را با `React.lazy` و `registerTabModule(...)` در `frontend/src/tabModules/registry.ts` ثبت کنید.
3. **اتصال خودکار:** نوع تب جدید خودکار در مودال ساخت تب بچه در «تنظیمات کارخانه»، منوی بالای سایت، کارت‌های `ParentTabHub`، سیستم پرمیشن تفکیکی `tab.<id>.*`، گزارش‌ساز و داشبورد فعال می‌شود.

