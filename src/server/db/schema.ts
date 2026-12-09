/**
 * Eye EMR schema.
 *
 * Integrity rules live here as constraints wherever the database can express them:
 *  - one visit per patient per day                 -> visits_patient_date_uq
 *  - one confirmed booking per theatre/date/slot   -> surgery_bookings_slot_uq (partial)
 *  - an order can sit on at most one bill line     -> bill_lines_source_order_uq (partial)
 *  - gapless numbering                              -> series_counters row, locked by UPSERT
 *  - advance never below zero                       -> advance_receipts_available_ck
 *  - no duplicate item in a visit / bill            -> partial unique indexes on live rows
 * Money is integer paise everywhere. Percentages are integer basis points (1000 = 10%).
 */
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

const ts = (name: string) => timestamp(name, { withTimezone: true, mode: "date" });
const auditCols = {
  createdAt: ts("created_at").notNull().defaultNow(),
  createdBy: integer("created_by"),
  updatedAt: ts("updated_at").notNull().defaultNow(),
  updatedBy: integer("updated_by"),
};
const softDelete = { deletedAt: ts("deleted_at") };

// ---------------------------------------------------------------- users
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  role: text("role").notNull(), // FRONT_OFFICE | OPTOMETRIST | DOCTOR | COUNSELOR | BILLING | ADMIN
  passwordHash: text("password_hash").notNull(),
  active: boolean("active").notNull().default(true),
});

// ---------------------------------------------------------------- masters
export const complaintMaster = pgTable(
  "complaint_master",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    eyeRelated: boolean("eye_related").notNull().default(true),
    isDefault: boolean("is_default").notNull().default(false),
    active: boolean("active").notNull().default(true),
    ...auditCols,
  },
  (t) => [uniqueIndex("complaint_master_name_uq").on(t.nameNorm)],
);

export const medicineMaster = pgTable(
  "medicine_master",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    salt: text("salt").notNull(), // "Moxifloxacin" or "Tobramycin + Dexamethasone"
    form: text("form"),
    eyeRelated: boolean("eye_related").notNull().default(true),
    defaultDose: text("default_dose"),
    defaultFrequency: text("default_frequency"),
    defaultDuration: text("default_duration"),
    isDefault: boolean("is_default").notNull().default(false),
    active: boolean("active").notNull().default(true),
    ...auditCols,
  },
  (t) => [uniqueIndex("medicine_master_name_uq").on(t.nameNorm)],
);

export const diagnosisMaster = pgTable(
  "diagnosis_master",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    icd: text("icd"),
    eyeRelated: boolean("eye_related").notNull().default(true),
    isDefault: boolean("is_default").notNull().default(false),
    active: boolean("active").notNull().default(true),
    ...auditCols,
  },
  (t) => [uniqueIndex("diagnosis_master_name_uq").on(t.nameNorm)],
);

export const historyMaster = pgTable(
  "history_master",
  {
    id: serial("id").primaryKey(),
    type: text("type").notNull(), // OCULAR | SYSTEMIC | FAMILY
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    active: boolean("active").notNull().default(true),
  },
  (t) => [uniqueIndex("history_master_uq").on(t.type, t.nameNorm)],
);

export const services = pgTable(
  "services",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull(),
    codeNorm: text("code_norm").notNull(),
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    department: text("department").notNull(),
    category: text("category").notNull(),
    type: text("type").notNull().default("ALL"), // OPD | IPD | ALL
    eyeRelated: boolean("eye_related").notNull().default(false),
    rateEditable: boolean("rate_editable").notNull().default(false),
    maxDiscountPctBp: integer("max_discount_bp").notNull().default(0),
    active: boolean("active").notNull().default(true),
    ...auditCols,
  },
  (t) => [
    uniqueIndex("services_code_uq").on(t.codeNorm),
    uniqueIndex("services_name_uq").on(t.nameNorm),
    check("services_discount_ck", sql`${t.maxDiscountPctBp} between 0 and 10000`),
  ],
);

export const rateListItems = pgTable(
  "rate_list_items",
  {
    id: serial("id").primaryKey(),
    serviceId: integer("service_id").notNull().references(() => services.id),
    bedCategory: text("bed_category").notNull(),
    ratePaise: integer("rate_paise").notNull(),
    ...auditCols,
  },
  (t) => [
    uniqueIndex("rate_list_service_bed_uq").on(t.serviceId, t.bedCategory),
    check("rate_nonneg_ck", sql`${t.ratePaise} >= 0`),
  ],
);

export const packages = pgTable(
  "packages",
  {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    eyeRelated: boolean("eye_related").notNull().default(true),
    maxDiscountPctBp: integer("max_discount_bp").notNull().default(0),
    active: boolean("active").notNull().default(true),
  },
);

export const packageRates = pgTable(
  "package_rates",
  {
    packageId: integer("package_id").notNull().references(() => packages.id),
    bedCategory: text("bed_category").notNull(),
    ratePaise: integer("rate_paise").notNull(),
  },
  (t) => [primaryKey({ columns: [t.packageId, t.bedCategory] })],
);

export const holidays = pgTable("holidays", {
  date: date("date", { mode: "string" }).primaryKey(),
  name: text("name").notNull(),
});

/** Gapless counters: one row per (series, fy). Incremented by UPSERT ... RETURNING inside the
 *  same transaction as the document save, so the row lock serialises concurrent saves and a
 *  rollback also rolls back the increment (no gaps). */
export const seriesCounters = pgTable(
  "series_counters",
  {
    series: text("series").notNull(),
    fy: text("fy").notNull(),
    lastValue: integer("last_value").notNull(),
  },
  (t) => [primaryKey({ columns: [t.series, t.fy] })],
);

// ---------------------------------------------------------------- patients
export const patients = pgTable(
  "patients",
  {
    id: serial("id").primaryKey(),
    uhid: text("uhid").notNull().unique(),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    gender: text("gender").notNull(), // M | F | O
    dob: date("dob", { mode: "string" }).notNull(),
    dobApprox: boolean("dob_approx").notNull().default(false),
    mobile: text("mobile").notNull(),
    ...auditCols,
  },
  (t) => [
    index("patients_mobile_idx").on(t.mobile),
    check("patients_mobile_ck", sql`${t.mobile} ~ '^[0-9]{10}$'`),
  ],
);

export const patientHistory = pgTable(
  "patient_history",
  {
    id: serial("id").primaryKey(),
    patientId: integer("patient_id").notNull().references(() => patients.id),
    type: text("type").notNull(), // OCULAR | SYSTEMIC | FAMILY  (no eye, by rule)
    name: text("name").notNull(),
    nameNorm: text("name_norm").notNull(),
    relation: text("relation"), // FAMILY only
    ...auditCols,
    ...softDelete,
  },
  (t) => [
    uniqueIndex("patient_history_uq")
      .on(t.patientId, t.type, t.nameNorm)
      .where(sql`${t.deletedAt} is null`),
  ],
);

export const patientAllergies = pgTable(
  "patient_allergies",
  {
    id: serial("id").primaryKey(),
    patientId: integer("patient_id").notNull().references(() => patients.id),
    salt: text("salt"), // null when nkda
    saltNorm: text("salt_norm").notNull(), // 'nkda' for the explicit NKDA row
    nkda: boolean("nkda").notNull().default(false),
    ...auditCols,
    ...softDelete,
  },
  (t) => [
    uniqueIndex("patient_allergy_uq").on(t.patientId, t.saltNorm).where(sql`${t.deletedAt} is null`),
  ],
);

// ---------------------------------------------------------------- visits
export const visits = pgTable(
  "visits",
  {
    id: serial("id").primaryKey(),
    patientId: integer("patient_id").notNull().references(() => patients.id),
    doctorId: integer("doctor_id").notNull().references(() => users.id),
    visitDate: date("visit_date", { mode: "string" }).notNull(),
    stage: text("stage").notNull().default("OPTOM"), // OPTOM | DOCTOR | COUNSELOR | BILLING | DONE
    status: text("status").notNull().default("OPEN"), // OPEN | SIGNED
    stageEnteredAt: ts("stage_entered_at").notNull().defaultNow(),
    reviewValue: integer("review_value"),
    reviewUnit: text("review_unit"),
    reviewDate: date("review_date", { mode: "string" }),
    signedAt: ts("signed_at"),
    signedBy: integer("signed_by").references(() => users.id),
    version: integer("version").notNull().default(1),
    ...auditCols,
  },
  (t) => [
    uniqueIndex("visits_patient_date_uq").on(t.patientId, t.visitDate),
    index("visits_date_stage_idx").on(t.visitDate, t.stage),
  ],
);

export const visitStageEvents = pgTable(
  "visit_stage_events",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull().references(() => visits.id),
    stage: text("stage").notNull(), // REGISTRATION | OPTOM | DOCTOR | COUNSELOR | BILLING | DONE
    at: ts("at").notNull().defaultNow(),
    userId: integer("user_id").references(() => users.id),
  },
  (t) => [index("visit_stage_events_visit_idx").on(t.visitId)],
);

export const complaints = pgTable(
  "complaints",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull().references(() => visits.id),
    complaintId: integer("complaint_id").notNull().references(() => complaintMaster.id),
    name: text("name").notNull(),
    durationValue: integer("duration_value").notNull(),
    durationUnit: text("duration_unit").notNull(), // D | W | M | Y
    startDate: date("start_date", { mode: "string" }).notNull(),
    site: text("site"), // RE | LE | BE | RE>LE | LE>RE | NA ; null when not eye-related
    ...auditCols,
    ...softDelete,
  },
  (t) => [
    uniqueIndex("complaints_visit_item_uq").on(t.visitId, t.complaintId).where(sql`${t.deletedAt} is null`),
  ],
);

export const visionReadings = pgTable(
  "vision_readings",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull().references(() => visits.id),
    kind: text("kind").notNull(), // UNAIDED | PINHOLE | GLASSES | BCVA
    eye: text("eye").notNull(), // RE | LE
    distance: text("distance"),
    near: text("near"),
    ...auditCols,
  },
  (t) => [uniqueIndex("vision_visit_kind_eye_uq").on(t.visitId, t.kind, t.eye)],
);

const diopter = (name: string) => numeric(name, { precision: 5, scale: 2 });
export const glassRx = pgTable("glass_rx", {
  id: serial("id").primaryKey(),
  visitId: integer("visit_id").notNull().unique().references(() => visits.id), // one per visit
  reSph: diopter("re_sph"),
  reCyl: diopter("re_cyl"),
  reAxis: integer("re_axis"),
  reAdd: diopter("re_add"),
  reNearSphOverride: diopter("re_near_sph_override"),
  leSph: diopter("le_sph"),
  leCyl: diopter("le_cyl"),
  leAxis: integer("le_axis"),
  leAdd: diopter("le_add"),
  leNearSphOverride: diopter("le_near_sph_override"),
  version: integer("version").notNull().default(1),
  ...auditCols,
});

export const iopReadings = pgTable("iop_readings", {
  id: serial("id").primaryKey(),
  visitId: integer("visit_id").notNull().references(() => visits.id),
  takenAt: text("taken_at").notNull(), // HH:mm
  method: text("method").notNull(), // NCT | GAT | ...
  reIop: numeric("re_iop", { precision: 4, scale: 1 }),
  leIop: numeric("le_iop", { precision: 4, scale: 1 }),
  reCct: integer("re_cct"),
  leCct: integer("le_cct"),
  version: integer("version").notNull().default(1),
  ...auditCols,
  ...softDelete,
});

export const diagnoses = pgTable(
  "diagnoses",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull().references(() => visits.id),
    diagnosisId: integer("diagnosis_id").notNull().references(() => diagnosisMaster.id),
    name: text("name").notNull(),
    icd: text("icd"),
    eye: text("eye"),
    seq: integer("seq").notNull(), // lowest live seq = primary
    ...auditCols,
    ...softDelete,
  },
  (t) => [
    uniqueIndex("diagnoses_visit_item_uq").on(t.visitId, t.diagnosisId).where(sql`${t.deletedAt} is null`),
  ],
);

export const medicines = pgTable(
  "medicines",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull().references(() => visits.id),
    medicineId: integer("medicine_id").notNull().references(() => medicineMaster.id),
    name: text("name").notNull(),
    salt: text("salt").notNull(),
    eye: text("eye"),
    dose: text("dose"),
    frequency: text("frequency"),
    duration: text("duration"),
    overrideReason: text("override_reason"),
    ...auditCols,
    ...softDelete,
  },
  (t) => [
    uniqueIndex("medicines_visit_item_uq").on(t.visitId, t.medicineId).where(sql`${t.deletedAt} is null`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull().references(() => visits.id),
    serviceId: integer("service_id").notNull().references(() => services.id),
    name: text("name").notNull(),
    eye: text("eye"),
    billedOnBillLineId: integer("billed_on_bill_line_id"),
    ...auditCols,
    ...softDelete,
  },
  (t) => [
    uniqueIndex("orders_visit_item_uq").on(t.visitId, t.serviceId).where(sql`${t.deletedAt} is null`),
  ],
);

export const surgeryAdvice = pgTable("surgery_advice", {
  id: serial("id").primaryKey(),
  visitId: integer("visit_id").notNull().unique().references(() => visits.id),
  packageId: integer("package_id").notNull().references(() => packages.id),
  eye: text("eye").notNull(),
  priority: text("priority").notNull(), // ROUTINE | URGENT
  note: text("note"),
  advisedBy: integer("advised_by").notNull().references(() => users.id),
  ...auditCols,
});

export const surgeryBookings = pgTable(
  "surgery_bookings",
  {
    id: serial("id").primaryKey(),
    visitId: integer("visit_id").notNull().unique().references(() => visits.id),
    patientId: integer("patient_id").notNull().references(() => patients.id),
    adviceId: integer("advice_id").notNull().references(() => surgeryAdvice.id),
    packageId: integer("package_id").notNull().references(() => packages.id),
    status: text("status").notNull(), // PENDING | CONFIRMED | POSTPONED | CANCELLED
    surgeonId: integer("surgeon_id").references(() => users.id),
    surgeryDate: date("surgery_date", { mode: "string" }),
    theatre: text("theatre"),
    slot: text("slot"),
    operationType: text("operation_type"),
    anaesthesia: text("anaesthesia"),
    eye: text("eye"),
    bedCategory: text("bed_category"),
    payor: text("payor"),
    discountBp: integer("discount_bp").notNull().default(0),
    followUpDate: date("follow_up_date", { mode: "string" }),
    reason: text("reason"),
    version: integer("version").notNull().default(1),
    ...auditCols,
  },
  (t) => [
    uniqueIndex("surgery_bookings_slot_uq")
      .on(t.theatre, t.surgeryDate, t.slot)
      .where(sql`${t.status} = 'CONFIRMED'`),
    check(
      "booking_confirmed_complete_ck",
      sql`${t.status} <> 'CONFIRMED' or (${t.surgeonId} is not null and ${t.surgeryDate} is not null and ${t.theatre} is not null and ${t.slot} is not null and ${t.anaesthesia} is not null and ${t.eye} is not null and ${t.bedCategory} is not null)`,
    ),
  ],
);

// ---------------------------------------------------------------- money
export const advanceReceipts = pgTable(
  "advance_receipts",
  {
    id: serial("id").primaryKey(),
    number: text("number").notNull().unique(),
    patientId: integer("patient_id").notNull().references(() => patients.id),
    amountPaise: integer("amount_paise").notNull(),
    availablePaise: integer("available_paise").notNull(),
    payType: text("pay_type").notNull(),
    ...auditCols,
  },
  (t) => [
    check("advance_amount_ck", sql`${t.amountPaise} > 0`),
    check("advance_available_ck", sql`${t.availablePaise} between 0 and ${t.amountPaise}`),
  ],
);

export const bills = pgTable(
  "bills",
  {
    id: serial("id").primaryKey(),
    number: text("number"), // null until SAVED
    status: text("status").notNull().default("DRAFT"), // DRAFT | SAVED
    patientId: integer("patient_id").notNull().references(() => patients.id),
    visitId: integer("visit_id").references(() => visits.id),
    doctorId: integer("doctor_id").references(() => users.id),
    bedCategory: text("bed_category").notNull().default("GENERAL"),
    autoAdjust: boolean("auto_adjust").notNull().default(false),
    grossPaise: integer("gross_paise").notNull().default(0),
    discountPaise: integer("discount_paise").notNull().default(0),
    netPaise: integer("net_paise").notNull().default(0),
    adjustedPaise: integer("adjusted_paise").notNull().default(0),
    payablePaise: integer("payable_paise").notNull().default(0),
    savedAt: ts("saved_at"),
    savedBy: integer("saved_by").references(() => users.id),
    version: integer("version").notNull().default(1),
    ...auditCols,
  },
  (t) => [
    uniqueIndex("bills_number_uq").on(t.number),
    check(
      "bills_number_status_ck",
      sql`(${t.status} = 'DRAFT' and ${t.number} is null) or (${t.status} <> 'DRAFT' and ${t.number} is not null)`,
    ),
  ],
);

export const billLines = pgTable(
  "bill_lines",
  {
    id: serial("id").primaryKey(),
    billId: integer("bill_id").notNull().references(() => bills.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(), // SERVICE | ORDER | PACKAGE
    itemKey: text("item_key").notNull(), // S:<serviceId> | P:<packageId>  (dedupe per bill)
    serviceId: integer("service_id").references(() => services.id),
    packageId: integer("package_id").references(() => packages.id),
    sourceOrderId: integer("source_order_id").references(() => orders.id),
    bookingId: integer("booking_id").references(() => surgeryBookings.id),
    // snapshot at billing time — never recomputed from today's prices
    name: text("name").notNull(),
    eye: text("eye"),
    ratePaise: integer("rate_paise").notNull(),
    qty: integer("qty").notNull().default(1),
    discountBp: integer("discount_bp").notNull().default(0),
    maxDiscountBp: integer("max_discount_bp").notNull().default(0),
    discountPaise: integer("discount_paise").notNull().default(0),
    netPaise: integer("net_paise").notNull(),
  },
  (t) => [
    uniqueIndex("bill_lines_item_uq").on(t.billId, t.itemKey),
    uniqueIndex("bill_lines_source_order_uq").on(t.sourceOrderId).where(sql`${t.sourceOrderId} is not null`),
    uniqueIndex("bill_lines_booking_uq").on(t.bookingId).where(sql`${t.bookingId} is not null`),
    check("bill_lines_qty_ck", sql`${t.qty} > 0`),
  ],
);

export const billPayments = pgTable(
  "bill_payments",
  {
    id: serial("id").primaryKey(),
    billId: integer("bill_id").notNull().references(() => bills.id, { onDelete: "cascade" }),
    mode: text("mode").notNull(), // CASH | UPI | CARD | CHEQUE | NEFT
    amountPaise: integer("amount_paise").notNull(),
    reference: text("reference"),
  },
  (t) => [
    check("bill_payments_amount_ck", sql`${t.amountPaise} > 0`),
    uniqueIndex("bill_payments_one_card_uq").on(t.billId).where(sql`${t.mode} = 'CARD'`),
  ],
);

export const receiptAdjustments = pgTable(
  "receipt_adjustments",
  {
    id: serial("id").primaryKey(),
    receiptId: integer("receipt_id").notNull().references(() => advanceReceipts.id),
    billId: integer("bill_id").notNull().references(() => bills.id),
    amountPaise: integer("amount_paise").notNull(),
    createdAt: ts("created_at").notNull().defaultNow(),
  },
  (t) => [check("receipt_adj_amount_ck", sql`${t.amountPaise} > 0`)],
);

// ---------------------------------------------------------------- audit
export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    entity: text("entity").notNull(),
    entityId: integer("entity_id"),
    action: text("action").notNull(),
    before: jsonb("before"),
    after: jsonb("after"),
    userId: integer("user_id"),
    at: ts("at").notNull().defaultNow(),
  },
  (t) => [index("audit_entity_idx").on(t.entity, t.entityId)],
);
