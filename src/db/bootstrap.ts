import { db, pool } from "./index";
import { organizations, users } from "./schema";
import { hashPassword } from "../lib/password";
import { sql } from "drizzle-orm";
import { z } from "zod";
async function bootstrap() {
  const email = z.string().email().parse(process.env.ADMIN_EMAIL).toLowerCase();
  const password = z
    .string()
    .min(16)
    .max(128)
    .parse(process.env.ADMIN_PASSWORD);
  const phone = z.string().min(7).max(30).parse(process.env.ADMIN_PHONE);
  await db.transaction(async (tx) => {
    await tx.execute(sql`LOCK TABLE organizations IN EXCLUSIVE MODE`);
    if (
      (await tx.select({ id: organizations.id }).from(organizations).limit(1))
        .length
    )
      throw Error("Requires empty database");
    const [org] = await tx
      .insert(organizations)
      .values({
        role: "ADMIN",
        name: "VoidLock Operations",
        contactEmail: email,
        contactPhone: phone,
        verified: true,
      })
      .returning();
    await tx
      .insert(users)
      .values({ email, orgId: org.id, passwordHash: hashPassword(password) });
  });
}
bootstrap()
  .catch(() => {
    console.error(
      "Bootstrap failed. Check configuration and ensure the database is empty.",
    );
    process.exitCode = 1;
  })
  .finally(() => pool.end());
