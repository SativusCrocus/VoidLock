import { z } from "zod";

// Strict UK outward postcode district only (e.g., M1, M14, LS1, SW1A)
// Structurally rejects full postcodes and street addresses.
export const UK_POSTCODE_DISTRICT_REGEX = /^[A-Z]{1,2}[0-9][0-9A-Z]?$/;

export const postcodeDistrictSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(
    UK_POSTCODE_DISTRICT_REGEX,
    "Must be a UK postcode district only (e.g., M1, LS1, SW1A) — never a full postcode or address",
  );

// Opaque case reference only — rejects spaces and @ to prevent accidental PII entry (names/emails).
export const externalCaseRefSchema = z
  .string()
  .trim()
  .min(6, "Use an opaque reference of 6 or more characters")
  .regex(/(?=.*[A-Za-z])(?=.*[0-9])/, "Include both letters and digits")
  .max(64, "Case reference must be 64 characters or fewer")
  .regex(
    /^[A-Za-z0-9._:/-]+$/,
    "Opaque case reference only (letters, numbers, and . _ : / -). Never enter tenant names or emails.",
  );

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(8).max(128),
});

export const redeemInviteSchema = z.object({
  token: z.string().trim().min(20).max(128),
  email: z.string().trim().toLowerCase().email(),
  password: z
    .string()
    .min(10, "Password must be at least 10 characters")
    .max(128),
});

export const createOrgSchema = z.object({
  name: z.string().trim().min(2).max(120),
  role: z.enum(["AGENCY", "PROVIDER"]),
  contactEmail: z.string().trim().toLowerCase().email(),
  contactPhone: z.string().trim().min(7).max(30),
  verified: z.boolean().default(true),
});

export const inventoryConstraintsSchema = z.object({
  single_sex: z.enum(["NONE", "FEMALE_ONLY", "MALE_ONLY"]).default("NONE"),
  wheelchair_accessible: z.boolean().default(false),
  pets_allowed: z.boolean().default(false),
  family_sized: z.boolean().default(false),
});

export const createInventorySchema = z
  .object({
    tier: z.enum(["EMERGENCY_BED", "TEMP_UNIT", "PRIVATE_RENTAL"]),
    postcodeDistrict: postcodeDistrictSchema,
    totalUnits: z.number().int().min(1).max(500),
    availableUnits: z.number().int().min(0).max(500),
    ratePence: z.number().int().min(0).max(10_000_000),
    ratePeriod: z.enum(["NIGHTLY", "MONTHLY"]),
    acceptsLha: z.boolean().default(true),
    acceptsCouncilGuarantee: z.boolean().default(false),
    requiresCouncilGuarantee: z.boolean().default(false),
    constraints: inventoryConstraintsSchema,
  })
  .refine((d) => d.availableUnits <= d.totalUnits, {
    message: "Available units cannot exceed total units",
    path: ["availableUnits"],
  });

export const adjustUnitsSchema = z.object({
  delta: z.union([z.literal(1), z.literal(-1)]),
});

const districts = z.array(postcodeDistrictSchema).max(50);
export const searchInventorySchema = z
  .strictObject({
    tier: z.enum(["EMERGENCY_BED", "TEMP_UNIT", "PRIVATE_RENTAL"]).optional(),
    ratePeriod: z.enum(["NIGHTLY", "MONTHLY"]).optional(),
    maxBudgetPence: z.number().int().min(0).optional(),
    exclusionDistricts: districts.optional(),
    exclusion_districts: districts.optional(),
    acceptsCouncilGuaranteeOnly: z.boolean().default(false),
    acceptsLhaOnly: z.boolean().default(false),
    noCouncilGuaranteeRequired: z.boolean().default(false),
    requiredConstraints: z
      .strictObject({
        single_sex: z.enum(["NONE", "FEMALE_ONLY", "MALE_ONLY"]).optional(),
        wheelchair_accessible: z.boolean().optional(),
        pets_allowed: z.boolean().optional(),
        family_sized: z.boolean().optional(),
      })
      .default({}),
  })
  .transform(({ exclusionDistricts, exclusion_districts, ...rest }) => ({
    ...rest,
    exclusionDistricts: [
      ...new Set([
        ...(exclusionDistricts ?? []),
        ...(exclusion_districts ?? []),
      ]),
    ],
  }))
  .refine((f) => f.exclusionDistricts.length <= 50, "Use at most 50 districts");

export const placeHoldSchema = z.strictObject({
  filters: searchInventorySchema,
  inventoryId: z.string().uuid(),
  externalCaseRef: externalCaseRefSchema,
});

export const providerHoldActionSchema = z.object({
  action: z.enum(["CONFIRM", "RELEASE"]),
});
