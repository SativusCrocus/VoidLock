// Run on a trusted administration host only after independent identity checks.
import { pool } from "./index";
import { hashPassword } from "../lib/password";
import { z } from "zod";
async function reset() {
  const email = z
    .string()
    .email()
    .parse(process.env.RECOVERY_EMAIL)
    .toLowerCase();
  const password = z
    .string()
    .min(20)
    .max(128)
    .parse(process.env.RECOVERY_PASSWORD);
  if (process.env.RECOVERY_CONFIRMED !== "yes") throw Error();
  const r = await pool.query(
    `WITH changed AS (
 UPDATE users SET password_hash=$2, mfa_secret=null,mfa_pending=null,challenge=null,
 challenge_until=null,attempts=0,last_step=0,session_id=null,retry_after=null WHERE email=$1 RETURNING id)
 INSERT INTO events(kind,subject) SELECT 'mfa.offline_reset',id FROM changed RETURNING id`,
    [email, hashPassword(password)],
  );
  if (r.rowCount !== 1) throw Error();
  console.log(
    "Account reset. Authenticator enrolment required on next sign-in.",
  );
}
reset()
  .catch(() => {
    console.error(
      "Reset failed. Check verification, account and secret configuration.",
    );
    process.exitCode = 1;
  })
  .finally(() => pool.end());
