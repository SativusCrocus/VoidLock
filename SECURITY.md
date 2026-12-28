# Security and pilot readiness

Report issues privately to the repository owner. Do not post credentials, live references, invitation links or housing details in public issues.

## Before using real cases

- Have the responsible organisations review data flows, safeguarding, retention, access reviews, data sharing and incident procedures. Treat district, constraint and reference combinations as potentially identifying. Validate that showing agency names and opaque references to the owning provider is appropriate.
- Independently verify each partner and the recipient of each invitation. The invite is a bearer credential valid for 48 hours. Send it through a trusted channel. Rotate it if misdirected. Email ownership is not verified by the application.
- Put the workspace behind a managed identity gateway with MFA, abuse protection and request limits. Enforce a 16 KiB API body cap there, including chunked requests. The built-in login delay is per known account and cannot replace network throttling.
- Use a restricted runtime database role and a separate migration identity. Require TLS, encrypted backups, tested restores and monitored expiry sweeps. Protect server logs and strip cookies, authorisation headers, request bodies, database queries and references from telemetry.
- Establish an access-controlled audit sink for operator activity and set deletion and review schedules. The four-table design has no immutable history or automated retention job.
- Test the system with representative workloads and independent security and accessibility reviews. Confirm that staff have a fallback if a request fails mid-hold. Check existing holds before retrying.

## Containment

Set an affected organisation’s verified flag to false and clear its invite digest and expiry via controlled database administration. The next server session check consults membership. Revoke gateway access, review active holds and investigate contact exposure. Rotate JWT_SECRET to invalidate all sessions if necessary. Rotate affected secrets through the hosting provider and check logs for unauthorised access before restoring service.
