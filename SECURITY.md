# Security and pilot readiness

Report issues privately to the repository owner. Do not post credentials, live references, invitation links or housing details in public issues.

## Before using real cases

- Have the responsible organisations review data flows, safeguarding, retention, access reviews, data sharing and incident procedures. Treat district, constraint and reference combinations as potentially identifying. Keep confidential locations and refuge inventory out of this pilot. Use fictional data until review is complete.
- Independently verify each partner and the recipient of each invitation. The invite is bound to a supplied work email and is a sensitive credential valid for 48 hours. Send it through a trusted channel. Rotate it if misdirected. Email ownership is not verified by the application.
- Supervise first authenticator enrolment. The app requires password and TOTP. Put the workspace behind a managed gateway with abuse protection and request limits. Enforce a 16 KiB API body cap there, including chunked requests. The built-in login delay is per known account and cannot replace network throttling.
- Use a restricted runtime database role and a separate migration identity. Require TLS, encrypted backups, tested restores and monitored expiry sweeps. Protect server logs and strip cookies, authorisation headers, request bodies, database queries and references from telemetry.
- Establish an access-controlled audit sink for operator activity and set deletion and review schedules. Application events are mutable by privileged database users. The authenticated sweep removes closed holds and revoked partnerships after 90 days and events after 180 days. Review these defaults, account deletion and backup retention with each organisation before enabling the scheduler.
- Test the system with representative workloads and independent security and accessibility reviews. Confirm that staff have a fallback if a request fails mid-hold. Check existing holds before retrying.

## Authenticator recovery

Keep MFA_KEY separate from the database and session key. Protect a recoverable copy. Losing it prevents decryption of enrolled secrets. A challenge lasts five minutes with at most five attempts. Check server time synchronisation.

After independently verifying staff identity and recording approval, inject DATABASE_URL, RECOVERY_EMAIL, a unique RECOVERY_PASSWORD (20–128 characters) and RECOVERY_CONFIRMED=yes on a trusted host. Run `node --import tsx src/db/recover.ts` and clear the recovery environment. The reset removes the existing authenticator and session and records an event. Transfer the new password privately and supervise re-enrolment.

## Containment

Set an affected organisation’s verified flag to false and clear its invite digest and expiry via controlled database administration. The next server session check consults membership. Revoke gateway access, review active holds and investigate contact exposure. Rotate JWT_SECRET to invalidate all sessions if necessary. Rotate affected secrets through the hosting provider and check logs for unauthorised access before restoring service.
