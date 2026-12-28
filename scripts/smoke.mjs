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
    r.headers.get("set-cookie")?.split(";")[0],
  ];
}
const login = async (name) =>
  (
    await call("auth/login", "", {
      email: name + "@example.invalid",
      password: process.env.SEED_PASSWORD,
    })
  )[1];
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
  call(
    "agency/holds",
    a,
    { inventoryId: id, externalCaseRef: "TEST-2251", filters },
    409,
  );
await attempt({ ...filters, exclusion_districts: ["M14", "M1"] });
await attempt(male);
assert.equal((await search(filters))[0].availableUnits, availableUnits);
const [result] = await call(
  "agency/holds",
  a,
  { filters, inventoryId: id, externalCaseRef: "TEST-2251" },
  201,
);
await call(
  "agency/holds",
  a,
  { filters, inventoryId: id, externalCaseRef: "TEST-2251" },
  409,
);
assert.equal((await search(filters))[0].availableUnits, availableUnits - 1);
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
  {},
);
const data = {
  token: invite.inviteUrl.split("#token=")[1],
  email: "new@example.invalid",
  password: process.env.SEED_PASSWORD,
};
await call("auth/redeem-invite", "", data, 201);
await call("auth/redeem-invite", "", data, 400);
await call("cron/expire-holds", "", null, 401);
console.log("HTTP workflow passed");
