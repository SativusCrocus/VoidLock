ALTER TABLE "inventory" ADD COLUMN "accepts_council_guarantee" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
UPDATE "inventory" SET "accepts_council_guarantee" = true WHERE "requires_council_guarantee";
