import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { inspect } from "../showcase/inventory.mjs";
const { readInventory } = await import("../src/lib/import.ts").then(
  (m) => m.default ?? m,
);
const { createOrgSchema } = await import("../src/lib/validation.ts").then(
  (m) => m.default ?? m,
);
const sample = readFileSync("public/inventory.csv", "utf8").trim();
assert.equal(
  inspect(sample).available,
  readInventory(sample)[0].availableUnits,
);
for (const bad of [
  sample.replace("LS1", "LS1 1AA"),
  sample.replace("2,1", "2,3"),
  sample + "\n" + sample.split("\n")[1],
  sample.replace("5800", "-1"),
  sample.replace("LS1", "=1+2"),
]) {
  assert.throws(() => inspect(bad));
  assert.throws(() => readInventory(bad));
}
const org = {
  name: "QA",
  contactEmail: "qa@example.invalid",
  contactPhone: "00000000000",
  role: "AGENCY",
};
assert.equal(createOrgSchema.safeParse(org).success, false);
assert.equal(
  createOrgSchema.safeParse({ ...org, verified: true }).success,
  true,
);
