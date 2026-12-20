---
name: production-clean-ui
description: >-
  Enforces strictly production-ready, deploy-ready UI and pages with zero
  development hints, zero extra/filler data, zero tutorial or explanatory copy,
  and zero marketing/AI hype text. Use whenever designing, building, refactoring,
  or reviewing any page, component, form, modal, dashboard, or template in this
  repository.
---

# Production Clean UI

Every page and component produced in this repository must look and behave like a
final, deployed production product—never like a prototype, demo, tutorial, or
developer preview.

## Core Rules (Strictly Enforced)

### 1. Zero Extra or Filler Data
- Never hardcode mock, fake, sample, or demo records into production components.
- Never render `lorem ipsum`, dummy KPI numbers, or fake user/mine/plant names.
- Bind strictly to real API responses or props; when data is absent, render a concise, neutral empty state (e.g. `داده‌ای ثبت نشده است` / `No data available`).
- Do not add unrequested "example" cards, preview banners, or test/sandbox buttons.

### 2. Zero Development Hints or Internal Commentary in UI
- Never display technical, implementation, or dev-time text to end users:
  - No API endpoints, field names, JSON keys, model names, HTTP status dumps, or stack traces.
  - No notes like `این بخش به بک‌اند متصل است`, `برای تست کلیک کنید`, `در حال توسعه`, `TODO`, `FIXME`, `Coming soon` (unless explicitly requested), or `نمونه`.
  - No `console.log` / debug panels / temporary badges (`DEV`, `BETA`, `DEBUG`, `TEST`).

### 3. Zero Hype, Fluff, or AI Commentary Copy
- Never put promotional, self-congratulatory, or conversational filler inside the UI:
  - **Forbidden Persian tone/phrases:** `جادویی`, `خفن`, `فوق‌العاده`, `بی‌نظیر`, `شگفت‌انگیز`, `همان‌طور که خواستید`, `این همونیه که`, `کاملاً هوشمند`, `این صفحه این‌طور کار می‌کند`, `به سادگی`, `لذت ببرید`.
  - **Forbidden English tone/phrases:** `magical`, `awesome`, `amazing`, `supercharged`, `game-changing`, `revolutionary`, `as requested`, `what you asked for`, `here is your`, `effortless`, `next-level`.
- Do not narrate *what* the UI is or *how* impressive it is. The interface must speak through clear labels, hierarchy, and actions alone.

### 4. Zero Unrequested User Hints & Helper Clutter
- Do not add instructional banners, info alert boxes, "نکته:" / "راهنما:" / "Tip:" / "Note:" callouts, or verbose helper paragraphs under every card, section header, or input field.
- Keep microcopy strictly functional and minimal:
  - Clear, short page/section title (1–4 words).
  - Concise field label (1–3 words) and short placeholder only when format matters (e.g. `1403/01/15`).
  - Direct action buttons (e.g. `ذخیره`, `ثبت گزارش`, `حذف`, `خروجی Excel`).
  - Brief validation errors only when validation fails.
- Only include tooltips, help icons, or explanatory text when the user explicitly requests them or when an irreversible/critical action requires a short confirmation message.

### 5. Deploy-Ready, User-Friendly Quality Bar
- Handle all real states cleanly: loading indicator, empty state, error message (user-facing, not raw exception), and populated state.
- Maintain clean visual hierarchy, consistent spacing, responsive layout, and RTL correctness (`dir="rtl"`) for Persian interfaces.
- Keep forms, tables, and filters focused strictly on the requested task—no speculative widgets or extra chrome.

## Workflow for Building or Editing UI

1. **Scope strictly:** Identify only the data fields, actions, and states required by the task. Drop anything speculative.
2. **Write minimal copy:** Use short, neutral, domain-accurate labels (Persian or English matching the surrounding view). Cut every sentence that explains, praises, or instructs needlessly.
3. **Wire real states:** Connect to real types/APIs and provide clean loading, empty, and error states without fake fallback rows.
4. **Run the fluff audit script** on modified files (or `frontend/src`):
   ```powershell
   python .agents/skills/production-clean-ui/scripts/audit_ui_fluff.py frontend/src
   ```
5. **Fix every finding** flagged by the script before completing the task (ignore only verified false positives such as code comments or genuine domain strings, and note why if needed).
6. **Verify production build hygiene** when editing frontend code:
   ```powershell
   cd frontend && npm run typecheck
   ```
   (Run `npm run build` before finishing a full page or deploy-ready milestone.)

## Quick Before / After Reference

| Avoid (Dev/Fluff UI) | Use (Production UI) |
| :--- | :--- |
| `داشبورد جادویی و خفن گزارش‌گیری معدن` | `گزارش عملکرد` |
| `نکته: در این قسمت می‌توانید تاریخ را انتخاب کنید تا داده‌ها از سرور دریافت شوند` | Label: `بازه تاریخ` |
| `داده‌های نمونه برای نمایش اولیه` (with hardcoded rows) | Empty state: `داده‌ای برای این بازه ثبت نشده است` |
| `این دکمه برای ذخیره تغییرات شماست!` | Button: `ذخیره` |
| `TODO: اتصال به API واقعی` | Real API call + proper error/empty handling |
