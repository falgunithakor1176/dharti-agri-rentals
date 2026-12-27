# Manual Browser E2E Testing Checklist (`MANUAL_QA_PENDING`)

> **Status:** Automated backend tests and production build passed. Interactive Chrome browser QA could **not** be executed automatically in this environment and must be run manually against `http://localhost:5173`.

## 1. Authentication & Redirects
- [ ] Unauthenticated visit to `/workspace`, `/fuel`, `/maintenance`, `/reports` redirects to `/login`.
- [ ] Logging in as `OPERATOR` after `OWNER` logs out lands on `/workspace` (NOT Owner-only Access Denied).
- [ ] Password show/hide toggles work on `/login`, `/register`, and `/change-password`.
- [ ] Fresh Incognito session never auto-logs in.

## 2. Role-by-Role Flows (Test Desktop 1440px, Tablet 768px & Mobile 390px)
- [ ] **OWNER:** View `/workspace` live KPIs & coverage map; `/fuel` (add supplier, direct fill, optional depot tank, bulk `CREDIT`, mark paid, verify `PAID` shows `Paid (Locked)`); `/maintenance` (assign mechanic, verify/close ticket, spare parts restock); `/wages` (approve/adjust/pay); `/billing/adjustments` (approve/execute refund, view credit notes); `/subsidy`; `/reports` (date filter + `Invoices CSV` download).
- [ ] **MANAGER:** Verify `/bookings` scheduling, `/maintenance` assign/verify-close, `/fuel` bulk purchase & log reversal, and confirm Owner-only controls (tank CRUD, stock adjustments, wage approve/pay, refund approve) are hidden.
- [ ] **STAFF:** Verify `/farmers`, `/bookings` desk intake, `/tools` checkout/return, `/billing` Cash/UPI (`MANUAL_ENTRY`), `/subsidy` follow-ups; confirm `/wages` and financial P&L are hidden.
- [ ] **OPERATOR:** Verify `/bookings` & `/jobs` show **only assigned** work; click **Log Fuel** inside `/jobs`; verify `/fuel` shows no ₹ costs and requires receipt ref on direct fills; verify `/wages` shows only own entries; verify `/maintenance` allows breakdown reporting only.
- [ ] **MECHANIC:** Verify `/maintenance` shows only assigned tickets, allows spare part consumption and **Mark Ready**, and hides Verify & Close / ₹ totals.
- [ ] **FARMER:** Verify `/my-farm`, `/bookings`, `/jobs` Confirm Work & Raise Dispute, `/tools` request, `/billing` printable A4 invoice & receipt (including a **tool rental invoice**!), and `/billing/adjustments` own refund request.

## 3. Localization & UX Checks
- [ ] Switch **English / हिंदी** across `/fuel`, `/maintenance`, `/tools`, `/wages`, `/subsidy`, `/reports`, `/equipment`, and `/villages`.
- [ ] Verify loading states, empty states, inline validation errors, and confirmation dialogs prevent duplicate clicks.
- [ ] Verify browser Print → Save as PDF produces clean A4 invoices & receipts with honest `MANUAL_ENTRY` UPI label.
