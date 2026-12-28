import { randomBytes, scryptSync } from "node:crypto";
import { eq } from "drizzle-orm";
import { db, pool } from "./index";
import { inventory, organizations, users } from "./schema";

function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

async function seed() {
  const seedPassword = process.env.SEED_PASSWORD;
  if (
    process.env.NODE_ENV === "production" ||
    !seedPassword ||
    seedPassword.length < 16 ||
    !["localhost", "127.0.0.1"].includes(
      new URL(process.env.DATABASE_URL!).hostname,
    )
  )
    throw Error("Local development only. Set SEED_PASSWORD (16+ chars).");
  console.log("Seeding VoidLock database...");

  // 1. Seed Organizations (1 Admin, 2 Agencies, 2 Providers)
  const seedOrgs = [
    {
      id: "10000000-0000-4000-8000-000000000001",
      name: "VoidLock Operations",
      role: "ADMIN" as const,
      contactEmail: "admin@example.invalid",
      contactPhone: "020 7946 0001",
      verified: true,
    },
    {
      id: "20000000-0000-4000-8000-000000000001",
      name: "Manchester Housing Options",
      role: "AGENCY" as const,
      contactEmail: "duty@example.invalid",
      contactPhone: "0161 496 0100",
      verified: true,
    },
    {
      id: "20000000-0000-4000-8000-000000000002",
      name: "Leeds Homelessness Prevention",
      role: "AGENCY" as const,
      contactEmail: "placements@example.invalid",
      contactPhone: "0113 496 0200",
      verified: true,
    },
    {
      id: "30000000-0000-4000-8000-000000000001",
      name: "Northbank Lodgings",
      role: "PROVIDER" as const,
      contactEmail: "referrals@example.invalid",
      contactPhone: "0161 496 0301",
      verified: true,
    },
    {
      id: "30000000-0000-4000-8000-000000000002",
      name: "Pennine Supported Lettings",
      role: "PROVIDER" as const,
      contactEmail: "voids@example.invalid",
      contactPhone: "0113 496 0402",
      verified: true,
    },
  ];

  for (const org of seedOrgs) {
    await db
      .insert(organizations)
      .values(org)
      .onConflictDoNothing({ target: organizations.id });
  }

  // 2. Seed Users (1 per org — dev/staging credentials only)
  const seedUsers = [
    {
      orgId: "10000000-0000-4000-8000-000000000001",
      email: "admin@example.invalid",
      passwordHash: hashPassword(seedPassword),
    },
    {
      orgId: "20000000-0000-4000-8000-000000000001",
      email: "caseworker@example.invalid",
      passwordHash: hashPassword(seedPassword),
    },
    {
      orgId: "20000000-0000-4000-8000-000000000002",
      email: "placements@example.invalid",
      passwordHash: hashPassword(seedPassword),
    },
    {
      orgId: "30000000-0000-4000-8000-000000000001",
      email: "ops@example.invalid",
      passwordHash: hashPassword(seedPassword),
    },
    {
      orgId: "30000000-0000-4000-8000-000000000002",
      email: "manager@example.invalid",
      passwordHash: hashPassword(seedPassword),
    },
  ];

  for (const user of seedUsers) {
    await db
      .insert(users)
      .values(user)
      .onConflictDoNothing({ target: users.email });
  }

  // 3. Seed 6 Realistic UK Inventory Listings (only outward postcode districts)
  const existingListings = await db
    .select({ id: inventory.id })
    .from(inventory);
  if (existingListings.length === 0) {
    await db.insert(inventory).values([
      {
        providerOrgId: "30000000-0000-4000-8000-000000000001",
        tier: "EMERGENCY_BED",
        postcodeDistrict: "M1",
        acceptsCouncilGuarantee: true,
        totalUnits: 6,
        availableUnits: 3,
        ratePence: 4500, // £45.00 / night
        ratePeriod: "NIGHTLY",
        acceptsLha: true,
        requiresCouncilGuarantee: false,
        constraints: {
          single_sex: "FEMALE_ONLY",
          wheelchair_accessible: true,
          pets_allowed: false,
          family_sized: false,
        },
      },
      {
        providerOrgId: "30000000-0000-4000-8000-000000000001",
        tier: "EMERGENCY_BED",
        postcodeDistrict: "M14",
        totalUnits: 10,
        availableUnits: 4,
        ratePence: 3800, // £38.00 / night
        ratePeriod: "NIGHTLY",
        acceptsLha: false,
        requiresCouncilGuarantee: false,
        constraints: {
          single_sex: "MALE_ONLY",
          wheelchair_accessible: false,
          pets_allowed: true,
          family_sized: false,
        },
      },
      {
        providerOrgId: "30000000-0000-4000-8000-000000000001",
        tier: "TEMP_UNIT",
        postcodeDistrict: "M4",
        totalUnits: 4,
        availableUnits: 2,
        ratePence: 6500, // £65.00 / night
        ratePeriod: "NIGHTLY",
        acceptsLha: true,
        acceptsCouncilGuarantee: true,
        requiresCouncilGuarantee: true,
        constraints: {
          single_sex: "NONE",
          wheelchair_accessible: true,
          pets_allowed: false,
          family_sized: true,
        },
      },
      {
        providerOrgId: "30000000-0000-4000-8000-000000000002",
        tier: "TEMP_UNIT",
        postcodeDistrict: "LS1",
        totalUnits: 5,
        availableUnits: 2,
        ratePence: 5800, // £58.00 / night
        ratePeriod: "NIGHTLY",
        acceptsLha: true,
        acceptsCouncilGuarantee: true,
        requiresCouncilGuarantee: true,
        constraints: {
          single_sex: "NONE",
          wheelchair_accessible: false,
          pets_allowed: true,
          family_sized: true,
        },
      },
      {
        providerOrgId: "30000000-0000-4000-8000-000000000002",
        tier: "PRIVATE_RENTAL",
        postcodeDistrict: "LS11",
        totalUnits: 3,
        availableUnits: 2,
        ratePence: 79500, // £795.00 / month (LHA-aligned 2-bed)
        ratePeriod: "MONTHLY",
        acceptsLha: true,
        acceptsCouncilGuarantee: true,
        requiresCouncilGuarantee: true,
        constraints: {
          single_sex: "NONE",
          wheelchair_accessible: false,
          pets_allowed: false,
          family_sized: true,
        },
      },
      {
        providerOrgId: "30000000-0000-4000-8000-000000000002",
        tier: "PRIVATE_RENTAL",
        postcodeDistrict: "S1",
        totalUnits: 2,
        availableUnits: 1,
        ratePence: 67500, // £675.00 / month (LHA-aligned 1-bed)
        ratePeriod: "MONTHLY",
        acceptsLha: true,
        requiresCouncilGuarantee: false,
        constraints: {
          single_sex: "FEMALE_ONLY",
          wheelchair_accessible: true,
          pets_allowed: true,
          family_sized: false,
        },
      },
    ]);
  }

  await pool.query(
    "UPDATE inventory SET verified_at=now() WHERE provider_org_id IN ($1,$2)",
    [
      "30000000-0000-4000-8000-000000000001",
      "30000000-0000-4000-8000-000000000002",
    ],
  );
  await pool.query(
    "INSERT INTO partners(agency_id,provider_id,status) SELECT $1,id,'ACTIVE' FROM organizations WHERE id IN ($2,$3) ON CONFLICT DO NOTHING",
    [
      "20000000-0000-4000-8000-000000000001",
      "30000000-0000-4000-8000-000000000001",
      "30000000-0000-4000-8000-000000000002",
    ],
  );
  const orgCount = (await db.select().from(organizations)).length;
  const userCount = (await db.select().from(users)).length;
  const listingCount = (await db.select().from(inventory)).length;
  const adminCheck = await db
    .select({ email: users.email })
    .from(users)
    .where(eq(users.email, "admin@example.invalid"));

  console.log(
    `Seed complete: ${orgCount} orgs, ${userCount} users, ${listingCount} UK listings (admin=${adminCheck[0]?.email ?? "missing"}).`,
  );
}

seed()
  .catch((err) => {
    console.error("Seed failed:");
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
