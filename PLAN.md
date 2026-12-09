# PLAN

## Stack (and why)

- **Next.js 15 + TypeScript.** UI and API in one repo, one deploy, push-to-live on Vercel in minutes.
- **Postgres (Neon) + Drizzle + node-postgres.** Real transactions, row locks, partial unique indexes and CHECK constraints: everything the integrity probes need. Drizzle stays close to SQL, so the locking code is easy to read. node-postgres supports interactive transactions on Neon's pooled endpoint (Neon's HTTP driver does not).
- **Upstash Redis** for the master cache on Vercel (serverless instances don't share memory); in-process fallback for a single instance.
- **zod** for request validation, **jose** for the session JWT, **Tailwind** for the UI, **Vitest** for tests.

## ERD sketch

See README → ERD. Split: `patients` (+ history, allergies) vs `visits` (+ everything clinical for the day) vs money (`advance_receipts`, `bills`, `bill_lines`, `bill_payments`, `receipt_adjustments`, `series_counters`) vs masters (`services`, `rate_list_items`, `packages`, `package_rates`, complaint/medicine/diagnosis/history masters, `holidays`).

## Endpoints

| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/me`, `GET /api/health` |
| Front office | `GET/POST /api/patients`, `GET /api/patients/:id`, `POST /api/visits` (idempotent), `GET /api/queue`, `GET /api/lookups` |
| Optometrist | `POST/PATCH/DELETE /api/visits/:id/complaints[/:cid]`, `POST/DELETE /api/patients/:id/history[/:hid]`, `POST/DELETE /api/patients/:id/allergies[/:aid]`, `PUT /api/visits/:id/vision`, `PUT /api/visits/:id/glass-rx`, `POST/PUT/DELETE /api/visits/:id/iop[/:iid]`, `POST /api/visits/:id/send-to-doctor` |
| Doctor | `POST/DELETE /api/visits/:id/diagnoses[/:did]`, `POST/PATCH/DELETE /api/visits/:id/medicines[/:mid]`, `POST/DELETE /api/visits/:id/orders[/:oid]`, `PUT/DELETE /api/visits/:id/surgery-advice`, `PUT /api/visits/:id/review`, `POST /api/visits/:id/sign`, page `/print/rx/:id` |
| Counselor | `GET /api/counselor/dashboard`, `GET/POST /api/visits/:id/booking`, `POST /api/estimate`, `GET /api/ot?date=` |
| Billing | `POST /api/advance-receipts`, `GET /api/patients/:id/account`, `GET /api/billing/worklist`, `POST /api/bills`, `GET/PUT/DELETE /api/bills/:id`, `POST /api/bills/:id/get-investigations`, `POST /api/bills/:id/package`, `POST /api/bills/:id/save` |
| Masters | `GET/POST /api/masters/:kind` (type-ahead with X-Cache; "+ Add as new" with permission) |
| Admin | `GET/POST /api/admin/services`, `PUT /api/admin/services/:id`, `GET/PUT /api/admin/rates`, `GET/POST /api/admin/masters/:kind`, `PUT /api/admin/masters/:kind/:id` |

## Steps and gates

| Step | Gate | Status |
|---|---|---|
| 0 Plan | this file | ✅ |
| 1 Platform | 7 logins land on their console; migrate + seed; RBAC in `route()` | ✅ |
| 2 Front office | register (DOB ↔ age, duplicate warning), idempotent visit, live queue, overview journey | ✅ |
| 3 Optometrist | complaints (duration ↔ date, site), history, allergy banner, vision, Glass Rx with AUTO Near, IOP with AUTO corrected, auto-save, send | ✅ |
| 4 Doctor | diagnosis (eye rule), medicines with server allergy check + Replace/Override, investigations, surgery advised, review, sign & lock, print | ✅ |
| 5 Counselor | dashboard, booking, live estimate by bed, discount cap, OT slot uniqueness | ✅ |
| 6 Billing | advance receipt, Get Investigations, Package, auto-adjust, split pay, draft vs saved numbering | ✅ |
| 7 Admin | service master, rate grid, complaint & medicine masters, versioned cache + X-Cache | ✅ |
| 8 Harden | 42 tests green, evaluator 30/30, README | ✅ |

## Expected cuts (and what was actually cut)

See README → "What I cut, and why". In short: extra services inside the counselor estimate, F21 visit auto-creation, SSE, persistent offline queue, and all bonuses except a CI workflow.
