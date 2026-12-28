import { parse } from "csv-parse/sync";
import { createInventorySchema } from "./validation";

const columns =
  "district,tier,total,available,rate_pence,period,lha,guarantee,single_sex,wheelchair,pets,family";
function flag(value: string) {
  if (!["yes", "no"].includes(value)) throw Error();
  return value === "yes";
}
export function readInventory(csv: string) {
  if (Buffer.byteLength(csv) > 14000) throw Error("CSV exceeds 14,000 bytes.");
  let records: string[][];
  try {
    records = parse(csv, {
      bom: true,
      trim: true,
      skip_empty_lines: true,
      max_record_size: 512,
    });
  } catch {
    throw Error("Invalid CSV structure. Check columns and quoting.");
  }
  if (
    records.shift()?.join(",") !== columns ||
    records.length < 1 ||
    records.length > 80
  )
    throw Error("Use the template with 1–80 data rows.");
  const seen = new Set<string>();
  return records.map((values, index) => {
    try {
      const [
        postcodeDistrict,
        tier,
        total,
        available,
        rate,
        ratePeriod,
        lha,
        guarantee,
        single_sex,
        wheelchair,
        pets,
        family,
      ] = values;
      if (
        values.length !== 12 ||
        ![total, available, rate].every((v) => /^\d+$/.test(v)) ||
        !["unknown", "optional", "required"].includes(guarantee)
      )
        throw Error();
      const row = createInventorySchema.parse({
        postcodeDistrict,
        tier,
        totalUnits: Number(total),
        availableUnits: Number(available),
        ratePence: Number(rate),
        ratePeriod,
        acceptsLha: flag(lha),
        acceptsCouncilGuarantee: guarantee !== "unknown",
        requiresCouncilGuarantee: guarantee === "required",
        constraints: {
          single_sex,
          wheelchair_accessible: flag(wheelchair),
          pets_allowed: flag(pets),
          family_sized: flag(family),
        },
      });
      const key = JSON.stringify(row);
      if (seen.has(key)) throw Error();
      seen.add(key);
      return row;
    } catch {
      throw Error(
        "Invalid or duplicate listing on data row " +
          (index + 1) +
          ". Nothing imported.",
      );
    }
  });
}
