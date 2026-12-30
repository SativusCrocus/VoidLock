// A strict, unquoted subset of the private import format. Return aggregate counts only.
const fields =
  "district,tier,total,available,rate_pence,period,lha,guarantee,single_sex,wheelchair,pets,family";
export function inspect(csv) {
  if (new TextEncoder().encode(csv).length > 14000)
    throw Error("Use a file no larger than 14,000 bytes.");
  const rows = csv
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .filter((x) => x.trim());
  if (rows.shift() !== fields || rows.length < 1 || rows.length > 80)
    throw Error("Keep the exact template header and include 1 to 80 rows.");
  let total = 0,
    available = 0,
    accessible = 0;
  const seen = new Set();
  rows.forEach((line, i) => {
    const values = line.split(",").map((x) => x.trim());
    const [
      district,
      tier,
      n,
      a,
      pence,
      period,
      lha,
      guarantee,
      policy,
      access,
      pets,
      family,
    ] = values;
    const reject = (reason) => {
      throw Error("Data row " + (i + 1) + " · " + reason);
    };
    if (values.length !== 12 || line.includes('"'))
      reject("Use 12 plain fields without quotation marks.");
    if (!/^[A-Z]{1,2}\d[A-Z0-9]?$/.test(district))
      reject("Use an uppercase outward district only.");
    if (!["EMERGENCY_BED", "TEMP_UNIT", "PRIVATE_RENTAL"].includes(tier))
      reject("Check the inventory tier.");
    if (
      ![n, a, pence].every((v) => /^\d+$/.test(v)) ||
      +n < 1 ||
      +n > 500 ||
      +a > +n ||
      +pence > 10000000
    )
      reject("Check unit counts and the whole-pence rate.");
    if (
      !["NIGHTLY", "MONTHLY"].includes(period) ||
      !["unknown", "optional", "required"].includes(guarantee) ||
      !["FEMALE_ONLY", "MALE_ONLY", "NONE"].includes(policy) ||
      ![lha, access, pets, family].every((v) => ["yes", "no"].includes(v))
    )
      reject("Check period, guarantee, policy and yes/no fields.");
    const key = [district, tier, +n, +a, +pence, ...values.slice(5)].join(",");
    if (seen.has(key)) reject("This listing repeats a previous row.");
    seen.add(key);
    total += +n;
    available += +a;
    if (access === "yes") accessible += +a;
  });
  return { listings: rows.length, total, available, accessible };
}
if (typeof document !== "undefined") {
  const file = document.querySelector("#stockFile"),
    output = document.querySelector("#stockResult");
  let version = 0;
  document.querySelector("#stockClear").onclick = () => {
    version++;
    file.value = "";
    output.textContent = "";
  };
  file.onchange = async () => {
    const item = file.files[0],
      ticket = ++version;
    output.textContent = "";
    if (!item) return;
    try {
      if (item.size > 14000)
        throw Error("Use a file no larger than 14,000 bytes.");
      const csv = await item.text();
      if (version !== ticket) return;
      const r = inspect(csv);
      output.textContent =
        "Format check passed · " +
        r.listings +
        (r.listings===1?" listing · ":" listings · ") +
        r.available +
        " of " +
        r.total +
        " units marked available · " +
        r.accessible +
        " marked available and wheelchair accessible. Check availability with the provider before import.";
    } catch (e) {
      if (version === ticket)
        output.textContent =
          e.name === "Error" ? e.message : "Could not read this file.";
    }
  };
}
