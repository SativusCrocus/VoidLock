<div align="center">

<img src="showcase/mark.svg" width="66" alt="">

# VoidLock

**A placement desk for housing agencies and accommodation providers**

[Try the interactive demo](https://voidlock-rho.vercel.app/#desk)　·　[Product film · 50s](https://voidlock-rho.vercel.app/film.mp4)　·　[Guided walkthrough · 50s](https://voidlock-rho.vercel.app/walk.mp4)

<img src="showcase/district.svg" width="500" alt="Illustrated housing district with a single marked unit">

</div>

Set a £65 nightly limit and exclude both BD1 and LS6. Choose female-only accommodation, wheelchair access, LHA acceptance and council guarantee acceptance. In the [fictional scenario](showcase/), one temporary unit in LS1 meets those criteria at £58. Place a 30-minute hold, switch to the provider desk and confirm. Return to the agency desk to see the switchboard. Try releasing the hold instead to restore capacity.

**Deployment boundary** · The public site serves the browser simulation and films only. The separate Next.js application requires a private database and operator-issued access. Public demo actions never reserve accommodation.

## Private workspace

1. **Work independently.** An agency can preview and import its own [inventory CSV](public/inventory.csv), search it and confirm internal holds from My inventory. Limit each import to 80 rows and 14,000 bytes. Use outward districts only.
2. **Verify availability.** Suspend unavailable listings immediately. Recheck remaining stock every day. Search hides listings after 24 hours without verification.
3. **Connect providers.** An agency invites a verified provider by organisation ID. The provider has seven days to accept. Approval shares all eligible stock with the agency. Either party can revoke access. Review outstanding holds separately.
4. **Review outcomes.** Reliability shows closed outcomes and average confirmation time over 30 days. Check sample sizes and discuss expired holds with partners before drawing conclusions.

## Matching rules

Enter up to 50 comma-separated outward districts in the agency desk. The public demo uses four fictional districts with independent checkboxes. Both apply every selected exclusion. A zero-result search keeps all restrictions in place.

The private agency desk posts JSON to `/api/agency/search`. A hold request to `/api/agency/holds` must include the same search object under `filters` alongside `inventoryId` and a unique UUID `requestId`. Reuse that ID when retrying the same request. Duplicate IDs are rejected while retained. This cannot detect separate requests for the same person. Upgrade clients together. The older `exclusionDistricts` array remains supported. If both forms are supplied, the server combines them.

```json
{
  "exclusion_districts": ["BD1", "LS6"],
  "ratePeriod": "NIGHTLY",
  "maxBudgetPence": 6500,
  "requiredConstraints": {"single_sex": "FEMALE_ONLY", "wheelchair_accessible": true},
  "acceptsLhaOnly": true,
  "acceptsCouncilGuaranteeOnly": true,
  "noCouncilGuaranteeRequired": true
}
```

- Single-sex options are `FEMALE_ONLY`, `MALE_ONLY` and `NONE` (no preference). They describe a listing policy.
- LHA (Local Housing Allowance) and council guarantee acceptance are independent. Selecting both requires both. Combining guarantee acceptance with no guarantee required matches only providers who accept it optionally.
- Apply [migration 0001](drizzle/0001_council_guarantees.sql) after the initial schema. Listings requiring a guarantee are marked as accepting one. Other existing listings stay unconfirmed until the provider supplies a verified update. Do not infer acceptance from the absence of a requirement.
- The [server](src/lib/voidlock-engine.ts) checks the submitted criteria again under the inventory lock. Exclusions are per request. They are not stored as a case policy. Staff must supply all relevant districts for each search and recheck suitability before placement.

## How a hold moves through the system

![Agency search, server checks, PostgreSQL transaction, provider approval and the release path](showcase/flow.svg)

| Desk | Operator action | Server behaviour |
| --- | --- | --- |
| Agency | Filter by tier, rate period, budget, exclusion districts, access and terms | SQL applies exclusions and JSONB constraints. Search omits provider identity and contact. |
| Provider | Adjust stock and confirm or release an incoming hold | Ownership checks scope changes. Active holds count against capacity. |
| Administration | Add verified partners, rotate single-use invitations and inspect recent holds | Each organisation has one current invite digest. The activity view records changes with actor IDs where available. |

The [transaction engine](src/lib/voidlock-engine.ts) locks a listing with PostgreSQL `SKIP LOCKED` and conditionally decrements free units in the same transaction as the hold insert. A busy row can return a conflict even when another unit exists. Refresh before retrying. Confirmation keeps capacity allocated. Release and expiry return it once. An operator must update free stock after a confirmed stay ends.

The server generates a placement reference for the agency. The hold form has no tenant details field. Keep names, exact addresses and case notes in the agency’s own system. References can still identify someone when linked to another record. Staff accounts and organisational contact information are stored. No payment collection, tenancy documents or automatic placement decisions are included.

## Run the private workspace locally

Use Node.js 24, npm and Docker Compose. Use a new local database. The following shell session creates random local credentials and binds PostgreSQL to loopback.

```bash
export POSTGRES_PASSWORD="$(openssl rand -hex 24)"
export DATABASE_URL="postgresql://voidlock:${POSTGRES_PASSWORD}@127.0.0.1:5432/voidlock"
export MFA_KEY="$(openssl rand -hex 32)"
export JWT_SECRET="$(openssl rand -hex 32)"
export CRON_SECRET="$(openssl rand -hex 32)"
export SEED_PASSWORD="$(openssl rand -hex 18)"
export NEXT_PUBLIC_APP_URL=http://localhost:3000
docker compose up -d --wait
npm ci
npm run db:migrate
npm run db:seed
TEST_LOCAL_DB=yes npm test
npm run typecheck
npm run build
npm run dev
```

Open [localhost:3000](http://localhost:3000). Use the generated SEED_PASSWORD with the local accounts below. Enrol an authenticator using the QR code or manual key and enter its six-digit code. Preserve the database password and MFA_KEY securely for subsequent starts. Reseeding does not rotate existing account passwords.

| Role | Local fixture accounts |
| --- | --- |
| Admin | admin@example.invalid |
| Agency | caseworker@example.invalid, placements@example.invalid |
| Provider | ops@example.invalid, manager@example.invalid |

The eight unit tests run with `npm test`. The opt-in ninth test needs a freshly seeded, disposable PostgreSQL database. It races 12 requests for one unit and checks ownership, expiry and capacity restoration. Run `node scripts/smoke.mjs` against a fresh local server with the same SEED_PASSWORD to exercise the API. It enrols authenticators, mutates fixtures and checks access controls, invitation redemption, inventory, partner sharing, expiry, reporting and retention. Use a fresh seed before manual sign-in. Never run it on partner data.

## Deployment

**Public preview** · Import this repository into Vercel with root directory `showcase`, framework Other, no build command and no secrets. For a local preview use `python3 -m http.server 8080 --directory showcase --bind 127.0.0.1`. Manrope and Instrument Serif are served locally under the bundled font licences.

**Private pilot** · Use a separate environment. Review [operational controls](SECURITY.md) before onboarding. Provision an empty PostgreSQL database with verified TLS, then inject DATABASE_URL, independent JWT_SECRET, CRON_SECRET and MFA_KEY values (generate each separately with `openssl rand -hex 32`), and NEXT_PUBLIC_APP_URL set to the exact HTTPS origin without a trailing slash. Run from a trusted administration host with Node 24.

```bash
npm ci
# Review the versioned SQL files in drizzle/
npx drizzle-kit migrate
# Inject ADMIN_EMAIL, ADMIN_PHONE and ADMIN_PASSWORD (16+ characters) once.
node --import tsx src/db/bootstrap.ts
unset ADMIN_PASSWORD ADMIN_EMAIL ADMIN_PHONE
docker build -t voidlock:pilot .
docker run -d --name voidlock --restart unless-stopped \
  -p 127.0.0.1:3000:3000 -e DATABASE_URL -e JWT_SECRET -e CRON_SECRET -e MFA_KEY \
  -e NEXT_PUBLIC_APP_URL voidlock:pilot
```

**Upgrades** · Back up and test on a copy first. Use versioned migrations because the SQL installs event and closure triggers. Reconcile any previously untracked schema before migrating. [Migration 0002](drizzle/0002_private_network.sql) invalidates outstanding invitations, leaves existing stock hidden pending verification and timestamps previously closed holds at migration time. Reissue invitations and establish partner links. Exclude legacy outcomes from timing analysis until they age out.

Terminate HTTPS at a reverse proxy. Configure a trusted scheduler to call `GET /api/cron/expire-holds` every five minutes with the CRON_SECRET as a bearer token. Check the response and alert on failures. Root vercel.json describes the schedule for a compatible separate Next.js project. Searches and hold actions also check expiry. Never run the development seed against a live database.

Keep the previous image and a tested database backup. Roll back the application only with a compatible schema. Restore into a separate database and reconcile outstanding holds before switching traffic if data recovery is required.

## Before onboarding

Use the [local stock check](https://voidlock-rho.vercel.app/#inventory) for the unquoted CSV template. It reports aggregate counts from the chosen file. It cannot establish live availability or submit a hold. Recheck stock in the private desk. Use only district-level data and keep all case details separate.

An administrator must independently verify the partner and recipient, record that check in the agency register and explicitly confirm it when creating the organisation. The API requires an affirmative verification field. This is a human attestation. Run `node --import tsx scripts/check-import.mjs` for CSV and attestation checks.
