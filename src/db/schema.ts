import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
  uniqueIndex,
  varchar,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const orgRoleEnum = pgEnum("org_role", ["ADMIN", "AGENCY", "PROVIDER"]);

export const inventoryTierEnum = pgEnum("inventory_tier", [
  "EMERGENCY_BED",
  "TEMP_UNIT",
  "PRIVATE_RENTAL",
]);

export const ratePeriodEnum = pgEnum("rate_period", ["NIGHTLY", "MONTHLY"]);

export const holdStatusEnum = pgEnum("hold_status", [
  "HELD",
  "CONFIRMED",
  "EXPIRED",
  "RELEASED",
]);

// ---------------------------------------------------------------------------
// Listing constraints
// ---------------------------------------------------------------------------

export type SingleSexPolicy = "NONE" | "FEMALE_ONLY" | "MALE_ONLY";

export interface InventoryConstraints {
  single_sex: SingleSexPolicy;
  wheelchair_accessible: boolean;
  pets_allowed: boolean;
  family_sized: boolean;
}

// ---------------------------------------------------------------------------
// Table 1: organizations
// ---------------------------------------------------------------------------
// Stores verified B2B entities only. One-time invite token hash lives here
// (nulled atomically on redemption) to prevent reuse.

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  role: orgRoleEnum("role").notNull(),
  contactEmail: text("contact_email").notNull(),
  contactPhone: text("contact_phone").notNull(),
  verified: boolean("verified").notNull().default(false),
  inviteTokenHash: text("invite_token_hash"),
  inviteExpiresAt: timestamp("invite_expires_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

// ---------------------------------------------------------------------------
// Table 2: users
// ---------------------------------------------------------------------------
// Invite-only operators scoped to a single organization.

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    orgId: uuid("org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    email: text("email").notNull().unique(),
    mfaSecret: text("mfa_secret"),
    mfaPending: text("mfa_pending"),
    challenge: text("challenge"),
    challengeUntil: timestamp("challenge_until", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    lastStep: integer("last_step").notNull().default(0),
    sessionId: uuid("session_id"),
    retryAfter: timestamp("retry_after", { withTimezone: true }),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [index("users_org_id_idx").on(table.orgId)],
);

// ---------------------------------------------------------------------------
// Table 3: inventory
// ---------------------------------------------------------------------------
// DISTRICT-ONLY INVENTORY: postcode_district is constrained at the DB level to
// UK outward district codes only (e.g., M1, LS1, SW1A).
// available_units is hard-floored at >= 0 and capped at <= total_units.

export const inventory = pgTable(
  "inventory",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    providerOrgId: uuid("provider_org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    tier: inventoryTierEnum("tier").notNull(),
    postcodeDistrict: varchar("postcode_district", { length: 4 }).notNull(),
    totalUnits: integer("total_units").notNull(),
    availableUnits: integer("available_units").notNull(),
    ratePence: integer("rate_pence").notNull(),
    ratePeriod: ratePeriodEnum("rate_period").notNull(),
    acceptsLha: boolean("accepts_lha").notNull().default(false),
    acceptsCouncilGuarantee: boolean("accepts_council_guarantee")
      .notNull()
      .default(false),
    requiresCouncilGuarantee: boolean("requires_council_guarantee")
      .notNull()
      .default(false),
    constraints: jsonb("constraints").$type<InventoryConstraints>().notNull(),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    importKey: text("import_key").unique(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "inventory_available_units_non_negative",
      sql`${table.availableUnits} >= 0`,
    ),
    check("inventory_total_units_non_negative", sql`${table.totalUnits} >= 0`),
    check(
      "inventory_available_lte_total",
      sql`${table.availableUnits} <= ${table.totalUnits}`,
    ),
    check("inventory_rate_pence_non_negative", sql`${table.ratePence} >= 0`),
    check(
      "inventory_postcode_district_format",
      sql`${table.postcodeDistrict} ~ '^[A-Z]{1,2}[0-9][0-9A-Z]?$'`,
    ),
    index("inventory_provider_org_idx").on(table.providerOrgId),
    index("inventory_match_idx").on(
      table.tier,
      table.postcodeDistrict,
      table.availableUnits,
    ),
    index("inventory_constraints_gin_idx").using("gin", table.constraints),
  ],
);

// ---------------------------------------------------------------------------
// Table 4: holds
// ---------------------------------------------------------------------------
// The legacy reference column stores server-generated placement tokens.
// Default 30-minute hold TTL enforced at the database level.

export const holds = pgTable(
  "holds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    inventoryId: uuid("inventory_id")
      .notNull()
      .references(() => inventory.id, { onDelete: "cascade" }),
    agencyOrgId: uuid("agency_org_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    requestId: uuid("request_id").unique(),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    externalCaseRef: varchar("external_case_ref", { length: 64 }).notNull(),
    status: holdStatusEnum("status").notNull().default("HELD"),
    expiresAt: timestamp("expires_at", { withTimezone: true })
      .notNull()
      .default(sql`NOW() + INTERVAL '30 minutes'`),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check(
      "holds_external_case_ref_non_empty",
      sql`length(trim(${table.externalCaseRef})) > 0`,
    ),
    index("holds_inventory_status_idx").on(table.inventoryId, table.status),
    index("holds_agency_created_idx").on(table.agencyOrgId, table.createdAt),
    index("holds_status_expires_idx").on(table.status, table.expiresAt),
  ],
);

// ---------------------------------------------------------------------------
// Inferred Types
// ---------------------------------------------------------------------------

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
export type User = typeof users.$inferSelect;
export type InventoryItem = typeof inventory.$inferSelect;
export type Hold = typeof holds.$inferSelect;

export const partners = pgTable(
  "partners",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    agencyId: uuid("agency_id")
      .notNull()
      .references(() => organizations.id),
    providerId: uuid("provider_id")
      .notNull()
      .references(() => organizations.id),
    status: text("status").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (t) => [
    uniqueIndex("partner_pair").on(t.agencyId, t.providerId),
    check("partner_status", sql`${t.status} in ('PENDING','ACTIVE','REVOKED')`),
  ],
);
export const events = pgTable(
  "events",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    kind: text("kind").notNull(),
    subject: uuid("subject"),
    actor: uuid("actor"),
  },
  (t) => [index("event_time").on(t.occurredAt)],
);
