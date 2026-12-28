CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"kind" text NOT NULL,
	"subject" uuid,
	"actor" uuid
);
--> statement-breakpoint
CREATE TABLE "partners" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agency_id" uuid NOT NULL,
	"provider_id" uuid NOT NULL,
	"status" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "partner_status" CHECK ("partners"."status" in ('PENDING','ACTIVE','REVOKED'))
);
--> statement-breakpoint
ALTER TABLE "holds" ADD COLUMN "request_id" uuid;--> statement-breakpoint
ALTER TABLE "holds" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN "verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "inventory" ADD COLUMN "import_key" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "mfa_secret" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "mfa_pending" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "challenge" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "challenge_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_step" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "session_id" uuid;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_agency_id_organizations_id_fk" FOREIGN KEY ("agency_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_provider_id_organizations_id_fk" FOREIGN KEY ("provider_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "event_time" ON "events" USING btree ("occurred_at");--> statement-breakpoint
CREATE UNIQUE INDEX "partner_pair" ON "partners" USING btree ("agency_id","provider_id");--> statement-breakpoint
ALTER TABLE "holds" ADD CONSTRAINT "holds_request_id_unique" UNIQUE("request_id");--> statement-breakpoint
ALTER TABLE "inventory" ADD CONSTRAINT "inventory_import_key_unique" UNIQUE("import_key");
--> statement-breakpoint
UPDATE holds SET closed_at=now() WHERE status <> 'HELD';
--> statement-breakpoint
CREATE FUNCTION vl_closed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status='HELD' AND NEW.status<>'HELD' THEN NEW.closed_at=clock_timestamp(); END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER vl_closed BEFORE UPDATE OF status ON holds FOR EACH ROW EXECUTE FUNCTION vl_closed();
--> statement-breakpoint
CREATE FUNCTION vl_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_name text;
BEGIN
 event_name := TG_TABLE_NAME || '.' || lower(TG_OP);
 IF TG_TABLE_NAME='holds' OR TG_TABLE_NAME='partners' THEN
   event_name := TG_TABLE_NAME || '.' || lower(NEW.status::text);
 ELSIF TG_TABLE_NAME='inventory' AND TG_OP='UPDATE' THEN
   IF OLD.verified_at IS DISTINCT FROM NEW.verified_at THEN event_name:='inventory.verified'; END IF;
 END IF;
 INSERT INTO events(kind,subject,actor) VALUES(event_name,NEW.id,nullif(current_setting('voidlock.actor',true),'')::uuid);
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER vl_hold AFTER INSERT OR UPDATE OF status ON holds FOR EACH ROW EXECUTE FUNCTION vl_event();
--> statement-breakpoint
CREATE TRIGGER vl_inventory AFTER INSERT OR UPDATE ON inventory FOR EACH ROW EXECUTE FUNCTION vl_event();
--> statement-breakpoint
CREATE TRIGGER vl_partner AFTER INSERT OR UPDATE ON partners FOR EACH ROW EXECUTE FUNCTION vl_event();
--> statement-breakpoint
CREATE TRIGGER vl_org AFTER INSERT OR UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION vl_event();
--> statement-breakpoint
UPDATE organizations SET invite_token_hash=NULL, invite_expires_at=NULL WHERE invite_token_hash IS NOT NULL;
