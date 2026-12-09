CREATE TABLE "advance_receipts" (
	"id" serial PRIMARY KEY NOT NULL,
	"number" text NOT NULL,
	"patient_id" integer NOT NULL,
	"amount_paise" integer NOT NULL,
	"available_paise" integer NOT NULL,
	"pay_type" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "advance_receipts_number_unique" UNIQUE("number"),
	CONSTRAINT "advance_amount_ck" CHECK ("advance_receipts"."amount_paise" > 0),
	CONSTRAINT "advance_available_ck" CHECK ("advance_receipts"."available_paise" between 0 and "advance_receipts"."amount_paise")
);
--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"entity" text NOT NULL,
	"entity_id" integer,
	"action" text NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"user_id" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bill_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"bill_id" integer NOT NULL,
	"kind" text NOT NULL,
	"item_key" text NOT NULL,
	"service_id" integer,
	"package_id" integer,
	"source_order_id" integer,
	"booking_id" integer,
	"name" text NOT NULL,
	"eye" text,
	"rate_paise" integer NOT NULL,
	"qty" integer DEFAULT 1 NOT NULL,
	"discount_bp" integer DEFAULT 0 NOT NULL,
	"max_discount_bp" integer DEFAULT 0 NOT NULL,
	"discount_paise" integer DEFAULT 0 NOT NULL,
	"net_paise" integer NOT NULL,
	CONSTRAINT "bill_lines_qty_ck" CHECK ("bill_lines"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "bill_payments" (
	"id" serial PRIMARY KEY NOT NULL,
	"bill_id" integer NOT NULL,
	"mode" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"reference" text,
	CONSTRAINT "bill_payments_amount_ck" CHECK ("bill_payments"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "bills" (
	"id" serial PRIMARY KEY NOT NULL,
	"number" text,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"patient_id" integer NOT NULL,
	"visit_id" integer,
	"doctor_id" integer,
	"bed_category" text DEFAULT 'GENERAL' NOT NULL,
	"auto_adjust" boolean DEFAULT false NOT NULL,
	"gross_paise" integer DEFAULT 0 NOT NULL,
	"discount_paise" integer DEFAULT 0 NOT NULL,
	"net_paise" integer DEFAULT 0 NOT NULL,
	"adjusted_paise" integer DEFAULT 0 NOT NULL,
	"payable_paise" integer DEFAULT 0 NOT NULL,
	"saved_at" timestamp with time zone,
	"saved_by" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "bills_number_status_ck" CHECK (("bills"."status" = 'DRAFT' and "bills"."number" is null) or ("bills"."status" <> 'DRAFT' and "bills"."number" is not null))
);
--> statement-breakpoint
CREATE TABLE "complaint_master" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"eye_related" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer
);
--> statement-breakpoint
CREATE TABLE "complaints" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"complaint_id" integer NOT NULL,
	"name" text NOT NULL,
	"duration_value" integer NOT NULL,
	"duration_unit" text NOT NULL,
	"start_date" date NOT NULL,
	"site" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "diagnoses" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"diagnosis_id" integer NOT NULL,
	"name" text NOT NULL,
	"icd" text,
	"eye" text,
	"seq" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "diagnosis_master" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"icd" text,
	"eye_related" boolean DEFAULT true NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer
);
--> statement-breakpoint
CREATE TABLE "glass_rx" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"re_sph" numeric(5, 2),
	"re_cyl" numeric(5, 2),
	"re_axis" integer,
	"re_add" numeric(5, 2),
	"re_near_sph_override" numeric(5, 2),
	"le_sph" numeric(5, 2),
	"le_cyl" numeric(5, 2),
	"le_axis" integer,
	"le_add" numeric(5, 2),
	"le_near_sph_override" numeric(5, 2),
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "glass_rx_visit_id_unique" UNIQUE("visit_id")
);
--> statement-breakpoint
CREATE TABLE "history_master" (
	"id" serial PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE "holidays" (
	"date" date PRIMARY KEY NOT NULL,
	"name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "iop_readings" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"taken_at" text NOT NULL,
	"method" text NOT NULL,
	"re_iop" numeric(4, 1),
	"le_iop" numeric(4, 1),
	"re_cct" integer,
	"le_cct" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "medicine_master" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"salt" text NOT NULL,
	"form" text,
	"eye_related" boolean DEFAULT true NOT NULL,
	"default_dose" text,
	"default_frequency" text,
	"default_duration" text,
	"is_default" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer
);
--> statement-breakpoint
CREATE TABLE "medicines" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"medicine_id" integer NOT NULL,
	"name" text NOT NULL,
	"salt" text NOT NULL,
	"eye" text,
	"dose" text,
	"frequency" text,
	"duration" text,
	"override_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"service_id" integer NOT NULL,
	"name" text NOT NULL,
	"eye" text,
	"billed_on_bill_line_id" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "package_rates" (
	"package_id" integer NOT NULL,
	"bed_category" text NOT NULL,
	"rate_paise" integer NOT NULL,
	CONSTRAINT "package_rates_package_id_bed_category_pk" PRIMARY KEY("package_id","bed_category")
);
--> statement-breakpoint
CREATE TABLE "packages" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"eye_related" boolean DEFAULT true NOT NULL,
	"max_discount_bp" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "packages_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "patient_allergies" (
	"id" serial PRIMARY KEY NOT NULL,
	"patient_id" integer NOT NULL,
	"salt" text,
	"salt_norm" text NOT NULL,
	"nkda" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "patient_history" (
	"id" serial PRIMARY KEY NOT NULL,
	"patient_id" integer NOT NULL,
	"type" text NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"relation" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "patients" (
	"id" serial PRIMARY KEY NOT NULL,
	"uhid" text NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"gender" text NOT NULL,
	"dob" date NOT NULL,
	"dob_approx" boolean DEFAULT false NOT NULL,
	"mobile" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "patients_uhid_unique" UNIQUE("uhid"),
	CONSTRAINT "patients_mobile_ck" CHECK ("patients"."mobile" ~ '^[0-9]{10}$')
);
--> statement-breakpoint
CREATE TABLE "rate_list_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"service_id" integer NOT NULL,
	"bed_category" text NOT NULL,
	"rate_paise" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "rate_nonneg_ck" CHECK ("rate_list_items"."rate_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "receipt_adjustments" (
	"id" serial PRIMARY KEY NOT NULL,
	"receipt_id" integer NOT NULL,
	"bill_id" integer NOT NULL,
	"amount_paise" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "receipt_adj_amount_ck" CHECK ("receipt_adjustments"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "series_counters" (
	"series" text NOT NULL,
	"fy" text NOT NULL,
	"last_value" integer NOT NULL,
	CONSTRAINT "series_counters_series_fy_pk" PRIMARY KEY("series","fy")
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"code_norm" text NOT NULL,
	"name" text NOT NULL,
	"name_norm" text NOT NULL,
	"department" text NOT NULL,
	"category" text NOT NULL,
	"type" text DEFAULT 'ALL' NOT NULL,
	"eye_related" boolean DEFAULT false NOT NULL,
	"rate_editable" boolean DEFAULT false NOT NULL,
	"max_discount_bp" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "services_discount_ck" CHECK ("services"."max_discount_bp" between 0 and 10000)
);
--> statement-breakpoint
CREATE TABLE "surgery_advice" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"package_id" integer NOT NULL,
	"eye" text NOT NULL,
	"priority" text NOT NULL,
	"note" text,
	"advised_by" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "surgery_advice_visit_id_unique" UNIQUE("visit_id")
);
--> statement-breakpoint
CREATE TABLE "surgery_bookings" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"patient_id" integer NOT NULL,
	"advice_id" integer NOT NULL,
	"package_id" integer NOT NULL,
	"status" text NOT NULL,
	"surgeon_id" integer,
	"surgery_date" date,
	"theatre" text,
	"slot" text,
	"operation_type" text,
	"anaesthesia" text,
	"eye" text,
	"bed_category" text,
	"payor" text,
	"discount_bp" integer DEFAULT 0 NOT NULL,
	"follow_up_date" date,
	"reason" text,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer,
	CONSTRAINT "surgery_bookings_visit_id_unique" UNIQUE("visit_id"),
	CONSTRAINT "booking_confirmed_complete_ck" CHECK ("surgery_bookings"."status" <> 'CONFIRMED' or ("surgery_bookings"."surgeon_id" is not null and "surgery_bookings"."surgery_date" is not null and "surgery_bookings"."theatre" is not null and "surgery_bookings"."slot" is not null and "surgery_bookings"."anaesthesia" is not null and "surgery_bookings"."eye" is not null and "surgery_bookings"."bed_category" is not null))
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"username" text NOT NULL,
	"name" text NOT NULL,
	"role" text NOT NULL,
	"password_hash" text NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "users_username_unique" UNIQUE("username")
);
--> statement-breakpoint
CREATE TABLE "vision_readings" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"kind" text NOT NULL,
	"eye" text NOT NULL,
	"distance" text,
	"near" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer
);
--> statement-breakpoint
CREATE TABLE "visit_stage_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"visit_id" integer NOT NULL,
	"stage" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"user_id" integer
);
--> statement-breakpoint
CREATE TABLE "visits" (
	"id" serial PRIMARY KEY NOT NULL,
	"patient_id" integer NOT NULL,
	"doctor_id" integer NOT NULL,
	"visit_date" date NOT NULL,
	"stage" text DEFAULT 'OPTOM' NOT NULL,
	"status" text DEFAULT 'OPEN' NOT NULL,
	"stage_entered_at" timestamp with time zone DEFAULT now() NOT NULL,
	"review_value" integer,
	"review_unit" text,
	"review_date" date,
	"signed_at" timestamp with time zone,
	"signed_by" integer,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" integer
);
--> statement-breakpoint
ALTER TABLE "advance_receipts" ADD CONSTRAINT "advance_receipts_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_source_order_id_orders_id_fk" FOREIGN KEY ("source_order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_lines" ADD CONSTRAINT "bill_lines_booking_id_surgery_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."surgery_bookings"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bill_payments" ADD CONSTRAINT "bill_payments_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_doctor_id_users_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_saved_by_users_id_fk" FOREIGN KEY ("saved_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "complaints" ADD CONSTRAINT "complaints_complaint_id_complaint_master_id_fk" FOREIGN KEY ("complaint_id") REFERENCES "public"."complaint_master"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagnoses" ADD CONSTRAINT "diagnoses_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "diagnoses" ADD CONSTRAINT "diagnoses_diagnosis_id_diagnosis_master_id_fk" FOREIGN KEY ("diagnosis_id") REFERENCES "public"."diagnosis_master"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "glass_rx" ADD CONSTRAINT "glass_rx_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "iop_readings" ADD CONSTRAINT "iop_readings_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_medicine_id_medicine_master_id_fk" FOREIGN KEY ("medicine_id") REFERENCES "public"."medicine_master"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "package_rates" ADD CONSTRAINT "package_rates_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_allergies" ADD CONSTRAINT "patient_allergies_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "patient_history" ADD CONSTRAINT "patient_history_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rate_list_items" ADD CONSTRAINT "rate_list_items_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_adjustments" ADD CONSTRAINT "receipt_adjustments_receipt_id_advance_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."advance_receipts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "receipt_adjustments" ADD CONSTRAINT "receipt_adjustments_bill_id_bills_id_fk" FOREIGN KEY ("bill_id") REFERENCES "public"."bills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_advice" ADD CONSTRAINT "surgery_advice_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_advice" ADD CONSTRAINT "surgery_advice_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_advice" ADD CONSTRAINT "surgery_advice_advised_by_users_id_fk" FOREIGN KEY ("advised_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_bookings" ADD CONSTRAINT "surgery_bookings_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_bookings" ADD CONSTRAINT "surgery_bookings_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_bookings" ADD CONSTRAINT "surgery_bookings_advice_id_surgery_advice_id_fk" FOREIGN KEY ("advice_id") REFERENCES "public"."surgery_advice"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_bookings" ADD CONSTRAINT "surgery_bookings_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "surgery_bookings" ADD CONSTRAINT "surgery_bookings_surgeon_id_users_id_fk" FOREIGN KEY ("surgeon_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vision_readings" ADD CONSTRAINT "vision_readings_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_stage_events" ADD CONSTRAINT "visit_stage_events_visit_id_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."visits"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visit_stage_events" ADD CONSTRAINT "visit_stage_events_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_patient_id_patients_id_fk" FOREIGN KEY ("patient_id") REFERENCES "public"."patients"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_doctor_id_users_id_fk" FOREIGN KEY ("doctor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "visits" ADD CONSTRAINT "visits_signed_by_users_id_fk" FOREIGN KEY ("signed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_log" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE UNIQUE INDEX "bill_lines_item_uq" ON "bill_lines" USING btree ("bill_id","item_key");--> statement-breakpoint
CREATE UNIQUE INDEX "bill_lines_source_order_uq" ON "bill_lines" USING btree ("source_order_id") WHERE "bill_lines"."source_order_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "bill_lines_booking_uq" ON "bill_lines" USING btree ("booking_id") WHERE "bill_lines"."booking_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "bill_payments_one_card_uq" ON "bill_payments" USING btree ("bill_id") WHERE "bill_payments"."mode" = 'CARD';--> statement-breakpoint
CREATE UNIQUE INDEX "bills_number_uq" ON "bills" USING btree ("number");--> statement-breakpoint
CREATE UNIQUE INDEX "complaint_master_name_uq" ON "complaint_master" USING btree ("name_norm");--> statement-breakpoint
CREATE UNIQUE INDEX "complaints_visit_item_uq" ON "complaints" USING btree ("visit_id","complaint_id") WHERE "complaints"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "diagnoses_visit_item_uq" ON "diagnoses" USING btree ("visit_id","diagnosis_id") WHERE "diagnoses"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "diagnosis_master_name_uq" ON "diagnosis_master" USING btree ("name_norm");--> statement-breakpoint
CREATE UNIQUE INDEX "history_master_uq" ON "history_master" USING btree ("type","name_norm");--> statement-breakpoint
CREATE UNIQUE INDEX "medicine_master_name_uq" ON "medicine_master" USING btree ("name_norm");--> statement-breakpoint
CREATE UNIQUE INDEX "medicines_visit_item_uq" ON "medicines" USING btree ("visit_id","medicine_id") WHERE "medicines"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_visit_item_uq" ON "orders" USING btree ("visit_id","service_id") WHERE "orders"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "patient_allergy_uq" ON "patient_allergies" USING btree ("patient_id","salt_norm") WHERE "patient_allergies"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "patient_history_uq" ON "patient_history" USING btree ("patient_id","type","name_norm") WHERE "patient_history"."deleted_at" is null;--> statement-breakpoint
CREATE INDEX "patients_mobile_idx" ON "patients" USING btree ("mobile");--> statement-breakpoint
CREATE UNIQUE INDEX "rate_list_service_bed_uq" ON "rate_list_items" USING btree ("service_id","bed_category");--> statement-breakpoint
CREATE UNIQUE INDEX "services_code_uq" ON "services" USING btree ("code_norm");--> statement-breakpoint
CREATE UNIQUE INDEX "services_name_uq" ON "services" USING btree ("name_norm");--> statement-breakpoint
CREATE UNIQUE INDEX "surgery_bookings_slot_uq" ON "surgery_bookings" USING btree ("theatre","surgery_date","slot") WHERE "surgery_bookings"."status" = 'CONFIRMED';--> statement-breakpoint
CREATE UNIQUE INDEX "vision_visit_kind_eye_uq" ON "vision_readings" USING btree ("visit_id","kind","eye");--> statement-breakpoint
CREATE INDEX "visit_stage_events_visit_idx" ON "visit_stage_events" USING btree ("visit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "visits_patient_date_uq" ON "visits" USING btree ("patient_id","visit_date");--> statement-breakpoint
CREATE INDEX "visits_date_stage_idx" ON "visits" USING btree ("visit_date","stage");