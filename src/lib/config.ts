/** Product constants. Kept in one place (not in the UI) per the brief. */

export const ROLES = ["FRONT_OFFICE", "OPTOMETRIST", "DOCTOR", "COUNSELOR", "BILLING", "ADMIN"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_HOME: Record<Role, string> = {
  FRONT_OFFICE: "/front-office",
  OPTOMETRIST: "/queue",
  DOCTOR: "/queue",
  COUNSELOR: "/counselor",
  BILLING: "/billing",
  ADMIN: "/admin/services",
};

export const ROLE_LABEL: Record<Role, string> = {
  FRONT_OFFICE: "Front office",
  OPTOMETRIST: "Optometrist",
  DOCTOR: "Doctor",
  COUNSELOR: "Counselor",
  BILLING: "Billing",
  ADMIN: "Admin",
};

/** Who may add a new item to a master from an inline type-ahead ("+ Add 'xyz' as new"). */
export const MASTER_ADD: Record<string, Role[]> = {
  complaints: ["OPTOMETRIST", "DOCTOR", "ADMIN"],
  medicines: ["DOCTOR", "ADMIN"],
  diagnoses: ["DOCTOR", "ADMIN"],
  history: ["OPTOMETRIST", "DOCTOR", "ADMIN"],
};

export const STAGES = ["OPTOM", "DOCTOR", "COUNSELOR", "BILLING", "DONE"] as const;
export type Stage = (typeof STAGES)[number];
export const STAGE_LABEL: Record<string, string> = {
  REGISTRATION: "Registration",
  OPTOM: "Optometrist",
  DOCTOR: "Doctor",
  COUNSELOR: "Counselor",
  BILLING: "Billing",
  DONE: "Done",
};

export const EYES = ["RE", "LE", "BE"] as const;
export type Eye = (typeof EYES)[number];
export const COMPLAINT_SITES = ["RE", "LE", "BE", "RE>LE", "LE>RE", "NA"] as const;

export const DURATION_UNITS = ["D", "W", "M", "Y"] as const;
export type DurationUnit = (typeof DURATION_UNITS)[number];

export const VISION_KINDS = ["UNAIDED", "PINHOLE", "GLASSES", "BCVA"] as const;
export const VISION_KIND_LABEL: Record<string, string> = {
  UNAIDED: "Unaided",
  PINHOLE: "Pinhole",
  GLASSES: "With glasses",
  BCVA: "BCVA",
};
export const DISTANCE_VALUES = ["6/6", "6/9", "6/12", "6/18", "6/24", "6/36", "6/60", "CF", "HM", "PL", "NPL"];
export const NEAR_VALUES = ["N6", "N8", "N10", "N12", "N18", "N24", "N36"];
export const IOP_METHODS = ["NCT", "GAT", "iCare", "Tonopen"];

export const HISTORY_TYPES = ["OCULAR", "SYSTEMIC", "FAMILY"] as const;
export const FAMILY_RELATIONS = ["Father", "Mother", "Sibling", "Child", "Grandparent", "Other"];

/** Bed categories. The primer (written rule) lists these four; written rules beat screens. */
export const BED_CATEGORIES = ["GENERAL", "TWIN", "PRIVATE", "DELUXE"] as const;
export type BedCategory = (typeof BED_CATEGORIES)[number];
export const BED_LABEL: Record<string, string> = {
  GENERAL: "General",
  TWIN: "Twin",
  PRIVATE: "Private",
  DELUXE: "Deluxe",
};

export const THEATRES = ["OT-1", "OT-2"];
export const OT_SLOTS = ["08:00", "09:30", "11:00", "12:30", "14:00", "15:30"];
export const OPERATION_TYPES = ["Elective", "Emergency"];
export const ANAESTHESIA_TYPES = ["Topical", "Peribulbar", "Retrobulbar", "General"];
export const PAYORS = ["Self", "Corporate", "Insurance"];

export const PAY_MODES = ["CASH", "UPI", "CARD", "CHEQUE", "NEFT"] as const;
export type PayMode = (typeof PAY_MODES)[number];
/** Only one POS / card row per bill. */
export const SINGLE_ROW_PAY_MODES: PayMode[] = ["CARD"];

export const BILL_SERIES = "OP";
export const ADVANCE_SERIES = "AR";
export const UHID_SERIES = "UHID";

/** Corrected IOP constants. */
export const IOP_REFERENCE_CCT = 545;
export const IOP_CORRECTION_PER_UM = 0.05;

/** Flag-don't-block ranges. */
export const RANGES = {
  sph: [-30, 30],
  cyl: [-10, 10],
  axis: [0, 180],
  add: [0, 4],
  iop: [0, 80],
  cct: [300, 800],
} as const;

export const DEFAULT_REVIEW = { value: 1, unit: "W" as DurationUnit };

export const SAVE_DEBOUNCE_MS = 700;
export const TYPEAHEAD_DEBOUNCE_MS = 250;
export const QUEUE_POLL_MS = 3000;
export const CACHE_TTL_SECONDS = 600;
