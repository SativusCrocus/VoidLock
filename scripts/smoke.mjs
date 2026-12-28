import assert from "node:assert/strict";
const base = "http://localhost:3000";
async function call(
  path,
  cookie = "",
  body,
  status = 200,
  method = body ? "POST" : "GET",
  origin = base,
) {
  const r = await fetch(base + "/api/" + path, {
    method,
    headers: { cookie, origin, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  assert.equal(r.status, status, path);
  return [
    await r.json().catch(() => null),
    r.headers
      .getSetCookie()
      .find((c) =>
        c.startsWith(
          path === "auth/mfa" ? "voidlock_session=" : "vl_challenge=",
        ),
      )
      ?.split(";")[0],
  ];
}
import { TOTP } from "otpauth";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
assert.match(
  new URL(process.env.DATABASE_URL).hostname,
  /^(127\.0\.0\.1|localhost)$/,
);
const db = new Pool({ connectionString: process.env.DATABASE_URL });
const requestId = crypto.randomUUID();
const login = async (name) => {
  const [enrol, challenge] = await call("auth/login", "", {
    email: name + "@example.invalid",
    password: process.env.SEED_PASSWORD,
  });
  assert(enrol.mfa && enrol.qr && enrol.manual);
  await call("desk", challenge, null, 401);
  const code = new TOTP({ secret: enrol.manual }).generate();
  const invalid = code === "000000" ? "000001" : "000000";
  await call("auth/mfa", challenge, { code: invalid }, 401);
  const [, session] = await call("auth/mfa", challenge, { code });
  await call("auth/mfa", challenge, { code }, 401);
  return session;
};
await call("agency/holds", "", null, 401);
const a = await login("caseworker"),
  p = await login("ops"),
  other = await login("placements"),
  admin = await login("admin");
await call("agency/holds", p, null, 403);
await call("agency/search", a, {}, 403, "POST", "https://example.invalid");
await call("agency/search", p, {}, 403);
await call("admin/orgs", a, null, 403);
await call("provider/inventory", a, null, 403);
await call("agency/search", a, { exclusion_districts: "LS1" }, 400);
await call(
  "agency/search",
  a,
  { exclusion_districts: ["BD1", "LS1 1AA"] },
  400,
);
await call("agency/search", a, { exclusion_district: ["M1"] }, 400);
const search = async (filters) =>
  (await call("agency/search", a, filters))[0].results;
const districts = async (filters) =>
  (await search(filters)).map((r) => r.postcodeDistrict).sort();
assert.deepEqual(
  await districts({
    exclusion_districts: [" m14 ", "LS1", "m1", "M1"],
    exclusionDistricts: ["S1"],
  }),
  ["LS11", "M4"],
);
const male = { requiredConstraints: { single_sex: "MALE_ONLY" } };
assert.deepEqual(await districts(male), ["M14"]);
assert.deepEqual(await districts({ ...male, acceptsLhaOnly: true }), []);
assert.deepEqual(await districts({ acceptsCouncilGuaranteeOnly: true }), [
  "LS1",
  "LS11",
  "M1",
  "M4",
]);
assert.deepEqual(await districts({ noCouncilGuaranteeRequired: true }), [
  "M1",
  "M14",
  "S1",
]);
const filters = {
  exclusion_districts: ["LS1", "M14"],
  acceptsLhaOnly: true,
  acceptsCouncilGuaranteeOnly: true,
  noCouncilGuaranteeRequired: true,
  requiredConstraints: {
    single_sex: "FEMALE_ONLY",
    wheelchair_accessible: true,
  },
};
assert.deepEqual(await districts(filters), ["M1"]);
const [{ id, availableUnits }] = await search(filters);
const attempt = (filters) =>
  call("agency/holds", a, { inventoryId: id, requestId, filters }, 409);
await attempt({ ...filters, exclusion_districts: ["M14", "M1"] });
await attempt(male);
assert.equal((await search(filters))[0].availableUnits, availableUnits);
const [result] = await call(
  "agency/holds",
  a,
  { filters, inventoryId: id, requestId },
  201,
);
await call("agency/holds", a, { filters, inventoryId: id, requestId }, 409);
assert.equal((await search(filters))[0].availableUnits, availableUnits - 1);
assert.match(result.hold.externalCaseRef, /^VL-[0-9A-F]{16}$/);
const list = async (c) => (await call("agency/holds", c))[0].holds;
assert.equal((await list(a))[0].providerContactEmail, null);
assert.equal((await list(other)).length, 0);
await call(
  "provider/holds/" + result.hold.id,
  p,
  { action: "CONFIRM" },
  200,
  "PATCH",
);
assert.equal(
  (await list(a))[0].providerContactEmail,
  "referrals@example.invalid",
);
const [invite] = await call(
  "admin/orgs/20000000-0000-4000-8000-000000000001/invite",
  admin,
  { email: "new@example.invalid" },
);
const data = {
  token: invite.inviteUrl.split("#token=")[1],
  email: "new@example.invalid",
  password: process.env.SEED_PASSWORD,
};
await call(
  "auth/redeem-invite",
  "",
  { ...data, email: "wrong@example.invalid" },
  400,
);
const [enrolment, challenge] = await call("auth/redeem-invite", "", data, 201);
assert(enrolment.mfa);
await call("desk", challenge, null, 401);
await call("auth/redeem-invite", "", data, 400);
await call("cron/expire-holds", "", null, 401);
const desk = async (c) => (await call("desk", c))[0];
assert.equal((await desk(a)).metrics[0].confirmed, 1);
assert.equal(
  JSON.stringify(await desk(admin)).includes(result.hold.externalCaseRef),
  false,
);
assert.equal(
  JSON.stringify((await call("provider/inventory", p))[0]).includes(
    result.hold.externalCaseRef,
  ),
  false,
);
await call(
  "agency/holds",
  a,
  { requestId, filters, inventoryId: id, externalCaseRef: "CASE-902" },
  400,
);
const candidates = async () =>
  (await call("agency/search", other, {}))[0].results;
assert.equal((await candidates()).length, 0);
await call(
  "agency/holds",
  other,
  { requestId: crypto.randomUUID(), filters: {}, inventoryId: id },
  409,
);
const provider = (await desk(p)).orgId;
await call("desk", other, { op: "invite", id: provider });
const link = (await desk(other)).links[0].id;
await call("desk", other, { op: "accept", id: link }, 403);
assert.equal((await candidates()).length, 0);
await call("desk", p, { op: "accept", id: link });
assert.equal((await candidates()).length, 3);
await call("desk", other, { op: "verify", id }, 409);
await call("desk", p, { op: "suspend", id });
assert.equal((await candidates()).length, 2);
await call("desk", p, { op: "verify", id });
assert.equal((await candidates()).length, 3);
await db.query(
  "UPDATE inventory SET verified_at=now()-interval '25 hours' WHERE id=$1",
  [id],
);
assert.equal((await candidates()).length, 2);
await call(
  "agency/holds",
  other,
  { requestId: crypto.randomUUID(), filters: {}, inventoryId: id },
  409,
);
await call("desk", other, { op: "revoke", id: link });
assert.equal((await candidates()).length, 0);
const csv = await readFile("public/inventory.csv", "utf8");
await call(
  "desk",
  other,
  { op: "import", csv: csv.replace("LS1", "LS1 1AA") },
  400,
);
await call(
  "desk",
  other,
  { op: "import", csv: csv.replace("5800", "=5+1") },
  400,
);
const [preview] = await call("desk", other, { op: "preview", csv });
assert.equal(preview.rows.length, 1);
assert.equal((await candidates()).length, 0);
await call("desk", other, { op: "import", csv });
await call("desk", other, { op: "import", csv }, 409);
const [unit] = await candidates();
assert.equal(unit.postcodeDistrict, "LS1");
assert.equal(
  (await search({})).some((x) => x.id === unit.id),
  false,
);
const [own] = await call(
  "agency/holds",
  other,
  { requestId: crypto.randomUUID(), inventoryId: unit.id, filters: {} },
  201,
);
await call("desk", other, { op: "confirm", id: own.hold.id });
assert.equal((await desk(other)).metrics[0].confirmed, 1);
assert(
  (await desk(admin)).events.some(
    (e) => e.kind === "holds.confirmed" && e.actor,
  ),
);
await db.query(
  "UPDATE holds SET closed_at=now()-interval '91 days' WHERE id=$1",
  [own.hold.id],
);
const cron = await fetch(base + "/api/cron/expire-holds", {
  headers: { Authorization: "Bearer " + process.env.CRON_SECRET },
});
assert.equal(cron.status, 200);
assert.equal((await cron.json()).purged, 1);
const agencyLink = (await desk(a)).links.find(
  (l) => l.name === "Northbank Lodgings",
);
await call("desk", a, { op: "revoke", id: agencyLink.id });
assert.equal((await list(a))[0].providerContactEmail, null);
await call("auth/logout", a, {});
await call("agency/holds", a, null, 403);
await db.end();
console.log(
  "MFA, RBAC, reservations, partner scope, expiry, CSV, reporting, audit, retention and revocation passed",
);
