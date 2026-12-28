import { z } from "zod";
import { sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import { db, pool } from "@/db";
import { inventory } from "@/db/schema";
import { getSession } from "@/lib/session";
import { readInventory } from "@/lib/import";
import {
  adjustProviderUnits,
  confirmHold,
  expireStaleHolds,
  HoldConflictError,
} from "@/lib/voidlock-engine";
const fail = (error: string, status = 400) =>
  Response.json({ error }, { status });
export async function GET() {
  const s = await getSession();
  if (!s) return fail("Sign in again", 401);
  if (s.role === "ADMIN") {
    const r = await pool.query(
      "select occurred_at,kind,actor,subject from events order by occurred_at desc limit 100",
    );
    return Response.json({ events: r.rows });
  }
  await expireStaleHolds(db);
  const id = s.orgId;
  const stock = await pool.query(
    `select id,postcode_district,tier,available_units,total_units,rate_pence,rate_period,verified_at,coalesce(verified_at>now()-interval '24 hours',false) as fresh from inventory where provider_org_id=$1 order by postcode_district,id`,
    [id],
  );
  const links = await pool.query(
    `select p.id,p.status,o.name,p.changed_at,o.verified from partners p join organizations o on o.id=case when p.agency_id=$1 then p.provider_id else p.agency_id end where (p.provider_id=$1 or p.agency_id=$1) and p.status!='REVOKED' order by p.changed_at desc`,
    [id],
  );
  const metrics = await pool.query(
    `select o.name,count(*)::int total,count(*) filter(where h.status='CONFIRMED')::int confirmed,count(*) filter(where h.status='EXPIRED')::int expired,count(*) filter(where h.status='RELEASED')::int released,round(avg(extract(epoch from (h.closed_at-h.created_at))/60) filter(where h.status='CONFIRMED'),1) as minutes from holds h join inventory i on h.inventory_id=i.id join organizations o on o.id=i.provider_org_id where h.created_at>=now()-interval '30 days' and h.status<>'HELD' and o.verified and (i.provider_org_id=$1 or (h.agency_org_id=$1 and exists(select 1 from partners p where p.provider_id=i.provider_org_id and p.agency_id=$1 and p.status='ACTIVE'))) group by o.id,o.name`,
    [id],
  );
  const own = await pool.query(
    `select h.id,i.postcode_district from holds h join inventory i on i.id=h.inventory_id where h.agency_org_id=$1 and i.provider_org_id=$1 and h.status='HELD'`,
    [id],
  );
  return Response.json({
    orgId: id,
    stock: stock.rows,
    links: links.rows,
    metrics: metrics.rows,
    own: own.rows,
  });
}
const action = z.discriminatedUnion("op", [
  z.strictObject({
    op: z.enum(["invite", "accept", "revoke", "verify", "suspend", "confirm"]),
    id: z.string().uuid(),
  }),
  z.strictObject({
    op: z.literal("adjust"),
    id: z.string().uuid(),
    delta: z.union([z.literal(1), z.literal(-1)]),
  }),
  z.strictObject({
    op: z.enum(["preview", "import"]),
    csv: z.string().max(14000),
  }),
]);
export async function POST(req: Request) {
  const s = await getSession();
  if (!s || s.role === "ADMIN") return fail("Forbidden", 403);
  const parsed = action.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail("Check the organisation ID or file size.");
  const a = parsed.data,
    org = s.orgId;
  try {
    if (a.op === "adjust") {
      await adjustProviderUnits(db, {
        inventoryId: a.id,
        providerOrgId: org,
        delta: a.delta,
        actor: s.sub,
      });
      return Response.json({ ok: true });
    }
    if (a.op === "confirm") {
      if (s.role !== "AGENCY") return fail("Forbidden", 403);
      await confirmHold(db, { holdId: a.id, providerOrgId: org, actor: s.sub });
      return Response.json({ ok: true });
    }
    return await db.transaction(async (tx) => {
      await tx.execute(sql`select set_config('voidlock.actor',${s.sub},true)`);
      if ("csv" in a) {
        let rows;
        try {
          rows = readInventory(a.csv);
        } catch (e) {
          return fail((e as Error).message);
        }
        if (a.op === "preview") return Response.json({ rows });
        await tx.insert(inventory).values(
          rows.map((row) => ({
            ...row,
            providerOrgId: org,
            verifiedAt: new Date(),
            importKey: createHash("sha256")
              .update(org + JSON.stringify(row))
              .digest("hex"),
          })),
        );
        return Response.json({ ok: true, count: rows.length });
      }
      let result;
      if (a.op === "invite" && s.role === "AGENCY") {
        result = await tx.execute(
          sql`insert into partners(agency_id,provider_id,status) select ${org},id,'PENDING' from organizations where id=${a.id} and verified and role='PROVIDER' on conflict(agency_id,provider_id) do update set status='PENDING',changed_at=now() where partners.status='REVOKED' or (partners.status='PENDING' and partners.changed_at<=now()-interval '7 days') returning id`,
        );
      } else if (a.op === "accept" && s.role === "PROVIDER") {
        result = await tx.execute(
          sql`update partners set status='ACTIVE',changed_at=now() where id=${a.id} and provider_id=${org} and status='PENDING' and changed_at>now()-interval '7 days' and exists(select 1 from organizations where id=partners.agency_id and verified) returning id`,
        );
      } else if (a.op === "revoke") {
        result = await tx.execute(
          sql`update partners set status='REVOKED',changed_at=now() where id=${a.id} and (agency_id=${org} or provider_id=${org}) and status<>'REVOKED' returning id`,
        );
      } else if (a.op === "verify" || a.op === "suspend") {
        result = await tx.execute(
          sql`update inventory set verified_at=case when ${a.op === "verify"} then clock_timestamp() else null end where id=${a.id} and provider_org_id=${org} returning id`,
        );
      } else return fail("Forbidden", 403);
      return result.rows.length
        ? Response.json({ ok: true })
        : fail("Unavailable, expired or already linked.", 409);
    });
  } catch (e) {
    if (e instanceof HoldConflictError) return fail(e.message, 409);
    if ((e as any)?.cause?.code === "23505")
      return fail("A listing has already been imported. Nothing added.", 409);
    return fail("Update unavailable. Refresh before retrying.", 500);
  }
}
