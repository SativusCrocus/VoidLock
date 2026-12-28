CREATE TYPE "public"."hold_status" AS ENUM('HELD', 'CONFIRMED', 'EXPIRED', 'RELEASED');--> statement-breakpoint
CREATE TYPE "public"."inventory_tier" AS ENUM('EMERGENCY_BED', 'TEMP_UNIT', 'PRIVATE_RENTAL');--> statement-breakpoint
CREATE TYPE "public"."org_role" AS ENUM('ADMIN', 'AGENCY', 'PROVIDER');--> statement-breakpoint
CREATE TYPE "public"."rate_period" AS ENUM('NIGHTLY', 'MONTHLY');--> statement-breakpoint
CREATE TABLE "holds" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"inventory_id" uuid NOT NULL,
	"agency_org_id" uuid NOT NULL,
	"external_case_ref" varchar(64) NOT NULL,
	"status" "hold_status" DEFAULT 'HELD' NOT NULL,
	"expires_at" timestamp with time zone DEFAULT NOW() + INTERVAL '30 minutes' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "holds_external_case_ref_non_empty" CHECK (length(trim("holds"."external_case_ref")) > 0)
);
--> statement-breakpoint
CREATE TABLE "inventory" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider_org_id" uuid NOT NULL,
	"tier" "inventory_tier" NOT NULL,
	"postcode_district" varchar(4) NOT NULL,
	"total_units" integer NOT NULL,
	"available_units" integer NOT NULL,
	"rate_pence" integer NOT NULL,
	"rate_period" "rate_period" NOT NULL,
	"accepts_lha" boolean DEFAULT false NOT NULL,
	"requires_council_guarantee" boolean DEFAULT false NOT NULL,
	"constraints" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "inventory_available_units_non_negative" CHECK ("inventory"."available_units" >= 0),
	CONSTRAINT "inventory_total_units_non_negative" CHECK ("inventory"."total_units" >= 0),
	CONSTRAINT "inventory_available_lte_total" CHECK ("inventory"."available_units" <= "inventory"."total_units"),
	CONSTRAINT "inventory_rate_pence_non_negative" CHECK ("inventory"."rate_pence" >= 0),
	CONSTRAINT "inventory_postcode_district_format" CHECK ("inventory"."postcode_district" ~ '^[A-Z]{1,2}[0-9][0-9A-Z]?$')
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"role" "org_role" NOT NULL,
	"contact_email" text NOT NULL,
	"contact_phone" text NOT NULL,
	"verified" boolean DEFAULT false NOT NULL,
	"invite_token_hash" text,
	"invite_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"email" text NOT NULL,
	"retry_after" timestamp with time zone,
	"password_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "holds" ADD CONSTRAINT "holds_inventory_id_inventory_id_fk" FOREIGN KEY ("inventory_id") REFERENCES "public"."inventory"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "holds" ADD CONSTRAINT "holds_agency_org_id_organizations_id_fk" FOREIGN KEY ("agency_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_provider_org_id_organizations_id_fk" FOREIGN KEY ("provider_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "holds_inventory_status_idx" ON "holds" USING btree ("inventory_id","status");--> statement-breakpoint
CREATE INDEX "holds_agency_created_idx" ON "holds" USING btree ("agency_org_id","created_at");--> statement-breakpoint
CREATE INDEX "holds_status_expires_idx" ON "holds" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "inventory_provider_org_idx" ON "inventory" USING btree ("provider_org_id");--> statement-breakpoint
CREATE INDEX "inventory_match_idx" ON "inventory" USING btree ("tier","postcode_district","available_units");--> statement-breakpoint
CREATE INDEX "inventory_constraints_gin_idx" ON "inventory" USING gin ("constraints");--> statement-breakpoint
CREATE INDEX "users_org_id_idx" ON "users" USING btree ("org_id");