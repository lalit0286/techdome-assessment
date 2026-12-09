# Techdome Eye EMR — outpatient day

Six role consoles (front office, optometrist, doctor, counselor, billing, admin) on one patient and visit record. Clinical and money rules are enforced on the server and in the database.

- **Live URL:** `https://<your-app>.vercel.app` (fill in after deploying, see [Deploy](#deploy-free-tier))
- **Evaluator script:** 30/30 pass on a fresh database. See [evaluator-results.md](evaluator-results.md) and [the table below](#evaluator-script-results).
- **Tests:** 42 passing (28 unit tests for every section-7 calculation, 14 integration tests for the section-8 integrity probes against real Postgres).

## Logins

All seven users share the password from `SEED_PASSWORD` (default in `.env.example`: `Techdome@2026`).

| Username | Role | Lands on |
|---|---|---|
| `frontoffice` | Front office (Priya Nair) | `/front-office` |
| `optom` | Optometrist (Kiran Reddy) | `/queue` |
| `arjun` | Doctor (Dr. Arjun Rao) | `/queue` |
| `meera` | Doctor (Dr. Meera Iyer) | `/queue` |
| `counselor` | Counselor (Sana Sheikh) | `/counselor` |
| `billing` | Billing (Ravi Teja) | `/billing` |
| `admin` | Admin | `/admin/services` |

## Architecture in 10 lines

1. **One Next.js 15 app** (App Router, TypeScript): the six consoles plus a JSON API under `/api`, deployed as one unit.
2. **Postgres** (Neon in production) via **Drizzle ORM** + `node-postgres`. Migrations live in `drizzle/`, seed data in `data/eye-emr-seed.json`.
3. **Domain layer** in `src/server/services/*` holds every rule. API routes are thin: validate with zod, call a service, return JSON.
4. **One policy layer**, `route()` in `src/server/lib/http.ts`, wraps every endpoint: session check, role check (403), body validation, error mapping, `Cache-Control: no-store`.
5. **Integrity lives in the database**: unique and partial-unique indexes, CHECK constraints, row locks and transactions. The UI only mirrors rules for speed.
6. **Pure calculations** in `src/lib/calc.ts` are shared by server (source of truth) and UI (instant feedback). Constants live in `src/lib/config.ts`.
7. **Money is integer paise** and percentages are integer basis points. No floats anywhere in money paths.
8. **Master-data cache** (`src/server/lib/cache.ts`) uses versioned keys in Redis (Upstash) or in-process memory. It sets `X-Cache: HIT|MISS`, and a master write bumps the version so every instance sees new data at once.
9. **Clinical screens auto-save** (debounced, ordered, retried with backoff when offline). **Money screens save explicitly.**
10. **Live queue** by polling every 3 s (one joined query, no N+1). The printable Rx is a server-rendered page.

```
src/
  app/            pages (consoles) + app/api/** route handlers
  components/     shared frame, type-ahead, save indicator, console components
  lib/            calc.ts (pure rules), config.ts (constants), session.ts (JWT)
  server/
    db/           schema.ts (tables + constraints), pool
    lib/          http.ts (policy layer), cache.ts, audit.ts, errors.ts, clock.ts
    services/     patients, visits, clinical, counselor, billing, masters
scripts/          migrate, seed, evaluator (30-step script over HTTP)
tests/            unit/ (calculations), integration/ (concurrency + integrity)
```

## ERD

```mermaid
erDiagram
  PATIENT ||--o{ PATIENT_HISTORY : has
  PATIENT ||--o{ PATIENT_ALLERGY : "has (by salt / NKDA)"
  PATIENT ||--o{ VISIT : "one per day"
  VISIT ||--o{ VISIT_STAGE_EVENT : journey
  VISIT ||--o{ COMPLAINT : ""
  VISIT ||--o{ VISION_READING : ""
  VISIT ||--o| GLASS_RX : "one per visit"
  VISIT ||--o{ IOP_READING : ""
  VISIT ||--o{ DIAGNOSIS : ""
  VISIT ||--o{ MEDICINE : "override reason"
  VISIT ||--o{ ORDER : "investigation, billed once"
  VISIT ||--o| SURGERY_ADVICE : ""
  SURGERY_ADVICE ||--o| SURGERY_BOOKING : ""
  PATIENT ||--o{ ADVANCE_RECEIPT : ""
  PATIENT ||--o{ BILL : ""
  BILL ||--o{ BILL_LINE : "price snapshot"
  BILL ||--o{ BILL_PAYMENT : ""
  ADVANCE_RECEIPT ||--o{ RECEIPT_ADJUSTMENT : ""
  BILL ||--o{ RECEIPT_ADJUSTMENT : ""
  ORDER ||--o| BILL_LINE : "source_order_id (unique)"
  SERVICE ||--o{ RATE_LIST_ITEM : "per bed category"
  PACKAGE ||--o{ PACKAGE_RATE : "per bed category"
  SERIES_COUNTER }o--|| BILL : "OP / AR / UHID numbering"
```

Patient-level data (demographics, history, allergies) is separate from visit-level data (everything clinical for one day), so history carries forward and a signed visit can be locked without locking the patient.

## How the rules are enforced

| Rule | Where | How |
|---|---|---|
| One visit per patient per day | DB | `unique (patient_id, visit_date)`; create is `INSERT … ON CONFLICT DO NOTHING` then select, so double clicks and concurrent requests get the same visit |
| Sign-lock | Service + DB lock | every clinical write runs `lockVisitForClinicalWrite()` (`SELECT … FOR UPDATE`, rejects if `SIGNED`); only the `DOCTOR` role can call `/sign` |
| Allergy check | Service | at sign time (inside the same transaction) the medicine salts are intersected with the patient's allergy salts; combination drugs are split on `+`. A clash without an override reason blocks signing. The override reason is stored and audited (`ALLERGY_OVERRIDE`) |
| Eye required / hidden | Service | `checkEye()` on complaint, diagnosis, medicine, order, advice and bill line: eye-related items need RE/LE/BE, other items never store one |
| No duplicates in a visit / bill | DB | partial unique indexes on live (not soft-deleted) rows; `bill_lines (bill_id, item_key)` |
| Master de-duplication | DB | unique index on a normalised key (lowercase, all whitespace removed), so `oct`, `OCT` and `o c t` collide |
| **Gapless bill numbers** | DB transaction | `series_counters (series, fy)` row, incremented by `INSERT … ON CONFLICT DO UPDATE … RETURNING` **inside the save transaction**. The row lock serialises concurrent saves, and a failed save rolls the counter back, so no gaps. No `SEQUENCE` (sequences skip on rollback) and no `max()+1`. The number is taken last to keep the lock short |
| Draft has no number | DB | `CHECK ((status='DRAFT' AND number IS NULL) OR (status<>'DRAFT' AND number IS NOT NULL))` |
| Saved bill immutable | Service | every draft mutation locks the bill and rejects non-`DRAFT` |
| **OT double-booking** | DB | partial unique index `(theatre, surgery_date, slot) WHERE status = 'CONFIRMED'`. Two simultaneous confirms: exactly one commits, the other gets `23505`, mapped to a 409 with a readable message. Postpone or cancel frees the slot automatically |
| Confirm completeness | Service + DB | missing-field list returned to the UI; a CHECK constraint backs it up |
| Investigation billed once | DB | partial unique index on `bill_lines.source_order_id`; `orders.billed_on_bill_line_id` set at save |
| Price snapshot | Schema | the bill line stores name, rate, max discount, discount and net. Saved bills are never recomputed from today's prices |
| Discount cap | Service | above `maxDiscountPct`: counselor can't confirm; the bill stays a draft "pending approval" (save rejected) |
| Advance adjustment | Service + DB | drafts show a preview `min(available, net)`. Save re-does it under `FOR UPDATE` on the receipts (FIFO), so two concurrent bills can't spend the same advance. `CHECK (available BETWEEN 0 AND amount)` backs it up |
| Pay modes | Service + DB | Σ rows = payable exactly (validated at save); one CARD/POS row enforced by a partial unique index too |
| RBAC | `route()` | every endpoint declares its roles. Counselor and billing can read clinical data but not write it. The page middleware only redirects; it is not the enforcement |
| Audit | Service | `audit_log` row per write with before/after for clinical and money records. Deletes are soft (`deleted_at`) for clinical rows |
| Optimistic locking | Service | `version` on Glass Rx, IOP rows, bookings and bill drafts → 409 on a stale write. Vision is last-write-wins **per cell**, which is safe because cells are independent |

## Caching design

- **What is cached:** only master data used by type-aheads and pricing (complaints, medicines, salts, diagnoses, history, services, rates, packages, holidays, doctors). Patient, visit and bill data is never cached and is sent with `Cache-Control: no-store`.
- **Keys:** `<namespace>:v<version>:<key>`, e.g. `complaints:v3:search::red`. Search results are cached per normalised query.
- **Invalidation:** a master write commits, then `invalidate(ns)` increments the namespace version, so all old keys become unreachable at once on every instance. Stale entries expire by TTL (10 min). No key scanning, no race between "delete" and "re-populate".
- **Backend:** `REDIS_URL` set → Redis (Upstash `rediss://…`), required on Vercel because serverless instances don't share memory. Unset → in-process map, correct only for a single long-running instance (Render). `/api/health` reports which one is active.
- **Header:** `X-Cache: HIT | MISS` on every master read.
- **Client:** type-ahead debounced at 250 ms; each keystroke aborts the previous request (`AbortController`), so stale results never land.
- **Failure:** if Redis is down, reads fall through to Postgres (logged), so a cache outage never breaks the app.

## Decisions on ambiguities in the brief

- **Bed categories** are General / Twin / Private / Deluxe, as in the primer. Screen 12 shows five, but the brief says written rules beat screens.
- **Advance on drafts:** a draft *previews* the adjustment (step 20 shows "advance left ₹7,000") but doesn't reserve it. Only Save consumes advance, under a row lock. Two open drafts can both preview the same advance; the second save then sees the real balance.
- **Counselor discount carries to the bill:** the Package line takes the booking's discount (step 22: "MICS Private 10%"). Billing can lower it, or raise it within the cap.
- **Bill bed category:** pulling the package switches the bill to the booking's bed category and re-prices the draft. A bill has one rate type.
- **"Final bill → DONE":** after a save, if the visit has no un-billed orders and the confirmed booking's package is billed, the visit moves to DONE (step 21 → still BILLING, step 23 → DONE).
- **Cancelling a booking** ends counselling and moves the patient on to BILLING, as confirm does. Pending and postponed keep them at COUNSELOR.
- **Signing** requires the patient to have been handed to the doctor (stage DOCTOR). Any doctor may sign; `signed_by` records who did.
- **Surgery date** must be a working day (Mon–Sat, not a seed holiday) and not in the past.
- **"Today"** is computed in `APP_TZ` (Asia/Kolkata), not server UTC, so visits created after 18:30 UTC still land on the right Indian date.

## What I cut, and why

| Cut | Why |
|---|---|
| Extra services inside the counselor's estimate (only the package is re-priced) | Package pricing and the discount cap are what step 14–15 test; services can be added on the bill |
| F21 "consultation bill creates the visit" | Marked nice-to-have; bills auto-link to today's visit if one exists |
| Real-time push (SSE) | Polling at 3 s meets "live refresh" and works on serverless; SSE is bonus B6 |
| Offline queue persisted to storage | Saves retry with backoff while the tab is open; closing the tab while offline loses those edits (B7) |
| Bill cancellation, approval slabs, package master, IPD, procedure console, CLI | Bonuses B1–B8 |
| Rate list validity dates, multi-branch | Out of scope / bonus |
| Docker | CI (GitHub Actions: typecheck, tests against Postgres, build) is included; Docker isn't needed for the free hosts |

## Known bugs and limitations

- Sessions are stateless JWTs (12 h). Logging out clears the cookie, but a stolen token stays valid until expiry.
- The page-level role redirect is convenience only; a user can open another role's page URL and see a read-only screen. Every write is still rejected by the API (403).
- Browser date inputs render in the browser's locale format (e.g. `mm/dd/yyyy` on a US machine).
- Vision cells are last-write-wins per cell (documented above). Complaints, diagnoses, medicines and orders are add/remove operations, so they can't lose updates.
- The evaluator script restores the OCT rate after step 25, but it deliberately leaves its patients, bills and bookings in the database.

## Evaluator script results

Run with `BASE_URL=<url> SEED_PASSWORD=<pw> npm run evaluate`. It runs all 30 steps over HTTP, prints pass/fail and writes `evaluator-results.md`. It can be re-run: it registers a fresh Ajay (confirming the duplicate warning), picks a free OT slot if 09:30 was taken by an earlier run, and asserts exact first numbers (`AR/…/0001`, `OP/…/0001`, `/0002`) only with `EXPECT_FRESH=1`.

Latest run on a fresh database (local production build), **30/30**:

| # | Step | Result |
|---|---|---|
| 1 | Register Ajay Kumar | ✅ TD000001, age 58 |
| 2 | Create visit twice | ✅ same visit, OPTOM on board |
| 3 | Type "vision" | ✅ Vision fluctuation · Blurry vision for distance · Blurry vision for near · Diminished vision |
| 4 | Blurry vision 6 M RE, twice | ✅ start = today − 6 M; duplicate → 409 |
| 5 | Headache 2 W; allergy Moxifloxacin | ✅ no site stored; allergy chip |
| 6 | Glass Rx | ✅ Near AUTO Plano / −0.50 × 180 · +3.50 / −0.75 × 90 |
| 7 | IOP + Sph +35 | ✅ 16.0 / 24.0; +35 saved and flagged |
| 8 | Refresh; send to doctor | ✅ nothing lost; DOCTOR |
| 9 | Myopia with no eye | ✅ 422 |
| 10 | Moxifloxacin 0.5% | ✅ clash, blocking, sign → 422 |
| 11 | Replace, order OCT BE, advise MICS LE, review 1 M, sign | ✅ SIGNED → COUNSELOR; Rx prints |
| 12 | API write to signed visit | ✅ 422 |
| 13 | Open booking | ✅ MICS · LE; next working day |
| 14 | General → Private | ✅ ₹35,000 → ₹48,000 |
| 15 | 15% then 10% | ✅ needs approval; ₹43,200 |
| 16 | Past date; no anaesthesia | ✅ 422; missing "Anaesthesia" |
| 17 | Confirm OT-1 09:30; second patient same slot | ✅ confirmed; second → 409 |
| 18 | Advance ₹10,000 | ✅ AR/26-27/0001 |
| 19 | Consultation + Get Investigations | ✅ OCT BE ₹2,500 pulled once; net ₹3,000 |
| 20 | Auto adjust, draft | ✅ adjusted ₹3,000, payable ₹0, left ₹7,000, no number |
| 21 | Save | ✅ OP/26-27/0001; edit → 422 |
| 22 | Package MICS Private 10%, adjust ₹7,000 | ✅ payable ₹36,200 |
| 23 | ₹20,000 + ₹16,000 → fix ₹16,200 | ✅ mismatch 422; OP/26-27/0002; DONE |
| 24 | Get Investigations again | ✅ nothing to pull |
| 25 | OCT → ₹2,700 | ✅ new bill ₹2,700; OP/26-27/0001 still ₹2,500 |
| 26 | Service code `oct` | ✅ 409 duplicate |
| 27 | "red" twice; add Photophobia; "photo" | ✅ MISS then HIT; Photophobia appears at once |
| 28 | Headers on patient/visit/bill | ✅ no-store |
| 29 | Billing endpoint as optometrist | ✅ 403 |
| 30 | 10 parallel saves | ✅ OP/26-27/0003 … 0012, unique and consecutive |

**Re-run this against your live URL before the demo** and paste the new table here.

## Run locally

```bash
cp .env.example .env            # set DATABASE_URL, AUTH_SECRET, SEED_PASSWORD
npm install
npm run db:setup                # migrate + seed (idempotent)
npm run dev                     # http://localhost:3000
npm test                        # unit + integration (uses TEST_DATABASE_URL or a local eyeemr_test DB)
BASE_URL=http://localhost:3000 npm run evaluate
```

For `next start` over plain http locally, set `INSECURE_COOKIES=1` (production cookies are `Secure`).

## Deploy (free tier)

**Path A: Vercel + Neon + Upstash** (recommended)

1. **Neon:** create a project and copy the **pooled** connection string (`…-pooler…/neondb?sslmode=require`).
2. **Upstash:** create a Redis database and copy the `rediss://…` URL.
3. **Push this repo to GitHub, then import it in Vercel.** Set these environment variables: `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET` (32+ random chars), `SEED_PASSWORD`, `APP_TZ=Asia/Kolkata`, `DB_POOL_MAX=5`.
4. **Run migrations and seed against production once,** from your laptop: `DATABASE_URL=<neon url> SEED_PASSWORD=<pw> npm run db:setup`. Or set Vercel's build command to `npm run db:migrate && next build` so migrations run on every deploy.
5. **Every push to `main` now deploys.** Check `/api/health`: it should report `"cache":"redis"`.

**Path B: Render (single instance)**. Web service: build `npm ci && npm run build`, start `npm run db:migrate && npm start`, same env vars without `REDIS_URL` (the in-process cache is correct for one instance). The free tier sleeps, so open the URL a minute before the demo.

Checklist: env vars set on the host, `.env.example` in the repo (not `.env`), migrations and seed run against prod, logins work in a private window, `curl -I <url>/api/visits/1` shows `cache-control: no-store`.
