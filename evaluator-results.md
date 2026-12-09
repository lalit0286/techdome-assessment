# Evaluator results

Run against `http://localhost:3000` on 2026-12-09T10:47:37.183Z (clinic date 2026-12-09). **30/30 passed.**

| # | Step | Expected | Result | Observed |
|---|------|----------|--------|----------|
| 1 | Register Ajay Kumar, M, DOB 14-03-1968, mobile 9000000001 | UHID generated; age 58 | ✅ PASS | TD000001, age 58 |
| 2 | Create a visit with Dr. Arjun Rao, twice | Same visit returned; Ajay in OPTOM | ✅ PASS | visit #1, OPTOM on board |
| 3 | Type "vision" in complaints | "Vision fluctuation" first, then "Blurry vision…" ×2, "Diminished vision" | ✅ PASS | Vision fluctuation · Blurry vision for distance · Blurry vision for near · Diminished vision |
| 4 | Add Blurry vision for distance · 6 M · RE, then again | Start date = today − 6 months; duplicate blocked | ✅ PASS | start 2026-06-09; duplicate → 409 |
| 5 | Add Headache · 2 W; add allergy Moxifloxacin | No site field; red allergy chip in the banner | ✅ PASS | Headache site=null; allergy Moxifloxacin on patient (banner chip) |
| 6 | Glass Rx RE −2.00/−0.50×180 Add +2.00, LE +1.50/−0.75×90 Add +2.00 | Near AUTO Plano/−0.50×180, +3.50/−0.75×90 | ✅ PASS | RE Plano / −0.50 × 180 · LE +3.50 / −0.75 × 90 |
| 7 | IOP RE 18 CCT 585, LE 22 CCT 505; RE Sph +35 | Corrected 16.0 / 24.0; +35 flagged but saved | ✅ PASS | corrected 16.0 / 24.0; +35 saved with flag |
| 8 | Hard refresh; then Complete & send | Nothing lost; Ajay in DOCTOR | ✅ PASS | 2 complaints, Rx, IOP persisted; stage DOCTOR |
| 9 | Add Myopia with no eye | Blocked | ✅ PASS | 422: Myopia is eye-related: choose RE, LE or BE |
| 10 | Add Moxifloxacin 0.5% eye drops | Red row, blocking banner, Sign disabled | ✅ PASS | clash + blocking; sign → 422 |
| 11 | Replace with Ciprofloxacin; order OCT Retina · BE; advise MICS · LE · Routine; review 1 M; sign | Locked; Rx prints; Ajay in COUNSELOR | ✅ PASS | SIGNED → COUNSELOR; /print/rx renders |
| 12 | API write to the signed visit | Rejected | ✅ PASS | 422 "This visit is signed. Clinical data is read-only." |
| 13 | Open Ajay's booking | Advised MICS · LE shown; date defaults to next working day | ✅ PASS | MICS cataract with IOL · LE; default date 2026-12-10 |
| 14 | Bed General → Private | Estimate ₹35,000 → ₹48,000 | ✅ PASS | ₹35,000 → ₹48,000 |
| 15 | Discount 15%, then 10% | 15% → needs approval, can't confirm; 10% → ₹43,200 | ✅ PASS | 15% needs approval (confirm 422); 10% → ₹43,200 |
| 16 | Set a past date; then leave anaesthesia empty and press Confirm | Past date blocked; Confirm lists "Anaesthesia" as missing | ✅ PASS | past → 422; missing: Anaesthesia |
| 17 | Confirm OT-1, next working day, 09:30. Book a second patient into the same slot | First confirmed, on the OT list; second rejected | ✅ PASS | OT-1 2026-12-10 09:30 confirmed; second → 409 |
| 18 | Advance receipt ₹10,000 cash for Ajay | Number AR/26-27/0001 | ✅ PASS | AR/26-27/0001 |
| 19 | New bill: Consultation + Get Investigations | OCT Retina ₹2,500 (BE) pulled once; net ₹3,000 | ✅ PASS | OCT Retina BE ₹2,500; net ₹3,000 |
| 20 | Tick Auto adjust advance; save as draft | Adjusted ₹3,000, payable ₹0, advance left ₹7,000; draft has no number | ✅ PASS | adjusted ₹3,000, payable ₹0, left ₹7,000, number null |
| 21 | Save the bill | Number OP/26-27/0001; immutable | ✅ PASS | OP/26-27/0001; edit → 422 |
| 22 | New bill, Package: MICS Private 10% = ₹43,200; adjust the remaining ₹7,000 | Payable ₹36,200 | ✅ PASS | net ₹43,200, adjusted ₹7,000, payable ₹36,200 |
| 23 | Pay ₹20,000 cash + ₹16,000 UPI; then fix to ₹16,200 UPI and save | Mismatch blocked; then saved as OP/26-27/0002; Ajay DONE | ✅ PASS | mismatch → 422; saved OP/26-27/0002; DONE |
| 24 | Try Get Investigations again on a new bill for Ajay | Nothing to pull (already billed) | ✅ PASS | Nothing to pull: every investigation for this visit is already billed |
| 25 | Change OCT Retina rate to ₹2,700 | Next bill shows ₹2,700 at once; OP/26-27/0001 still shows ₹2,500 | ✅ PASS | new draft ₹2,700; OP/26-27/0001 still ₹2,500 |
| 26 | Add a service with code oct | Duplicate blocked (case-insensitive) | ✅ PASS | 409 "Service code "oct" already exists" |
| 27 | Search complaints "red" twice; add "Photophobia"; search "photo" | X-Cache: HIT on the 2nd; Photophobia appears at once | ✅ PASS | 1st MISS, 2nd HIT; Photophobia found; "photo" MISS |
| 28 | Headers on patient / visit / bill GETs | Cache-Control: no-store | ✅ PASS | no-store \| no-store \| no-store |
| 29 | Call a billing endpoint logged in as the optometrist | 403 | ✅ PASS | 403 / 403 |
| 30 | We fire 10 parallel saves on 10 drafts | 10 unique consecutive numbers, no gaps | ✅ PASS | OP/26-27/0003 … OP/26-27/0012 (10 unique, consecutive) |
