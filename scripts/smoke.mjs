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
const [found] = await call("agency/search", a, { exclusionDistricts: ["M14"] });
assert(!found.results.some((x) => x.postcodeDistrict === "M14"));
const id = found.results.find((x) => x.postcodeDistrict === "M1").id;
const [result] = await call(
  "agency/holds",
  a,
  { inventoryId: id, externalCaseRef: "TEST-2251" },
  201,
);
await call(
  "agency/holds",
  a,
  { inventoryId: id, externalCaseRef: "TEST-2251" },
  409,
);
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
