# Control center

Open `https://api.zehai.dk/.auth/login/aad?post_login_redirect_uri=/control` using the existing Microsoft Entra login. The dashboard only discloses data to the exact tenant/object identifier configured in `CONTROL_OWNER_PRINCIPAL` (format: tenant GUID / user object GUID, with no spaces). Keep App Service authentication **enabled and required**: its injected client principal is the trust boundary. No separate password is required.

## Existing Azure resources only

Reports are stored as private, atomically replaced JSON files under `/home/data/control-center`, outside the read-only run-from-package web root. This is appropriate for the existing single-instance App Service. In a multi-instance deployment replace the in-process write queue with a distributed transactional store. Azure SQL is never touched by regular dashboard polling, so the existing free serverless tier can auto-pause. Game counts are fetched on demand.

## Automation bridge

Set two App Service environment variables:

- `CONTROL_BRIDGE_REPO`: owner/private-repo name, kept out of the public app configuration.
- `CONTROL_GITHUB_READ_TOKEN`: a fine-grained GitHub token restricted to that one private repository, Contents read-only. Store it here only, not in code, URLs, prompts, or logs. Rotate it before expiry.

Each existing scheduled monitor updates its own file on the dedicated `control-center-feed` branch at `control-center/<sourceId>.json` using the user's authorized GitHub connector. It does this only after completing its original monitoring and notifications. It must not publish sensitive account details, holdings, balances, credentials, or raw reports. The Azure app reads the five fixed files on owner dashboard access (at most once every five minutes per process), validates each result and atomically caches it in Azure; unavailable sources retain their last genuinely observed report with a visible bridge warning. No additional automation slot or paid Azure service is needed. The dashboard does not invent reports when a bridge is not configured.

## Producer contract

Source IDs: `game-companion`, `deal-watch`, `game-rankings`, `event-watch`, `portfolio-watch`, `agent-workflow`. Body: `sourceId`, `status` (ok, quiet, action, blocked), `observedAt` (ISO timestamp with timezone), `summary` (1–2000 characters), optional `action` (up to 500 characters). Each source is a separate file; GitHub update_file requires a fresh blob SHA. An owner-authenticated local producer may also POST the same JSON to `/api/control` using its existing Azure authentication, never an anonymous endpoint or a token in a prompt. An equal/older observation is ignored.

## Verification

Run `node --test scripts/control-center.test.mjs`, `npm run build`, and `node scripts/control-center-smoke.mjs`. The app uses Azure's authenticated principal; the standalone smoke test injects local test-only fixture claims, not production user IDs. Confirm the real App Service denies anonymous requests and that the configured owner can sign in. Check that the bridge has received five current monitor results; do not claim a healthy feed until this is verified.

## Atlas personal overview

The existing authenticated `/control` page now presents a visual map with Thoughts, Goals, Projects, Automations and Decisions. The four editable entry types are stored separately from monitor reports in `overview-v1.json` within `CONTROL_STORE_DIR`. Entries and relationships are private; no personal entries belong in the application's source repository.

- `GET /api/control/overview` returns the current owner's entries.
- `POST /api/control/overview` creates a record when no `id` is supplied, or updates a record using its existing UUID. The JSON body contains `kind` (thoughts/goals/projects/decisions), `title`, `detail`, `state` (active/parked/done), and `linkedTo` (null or another entry's UUID).
- The same App Service Easy Auth owner check protects both operations. Writes are serialized and atomically persisted; a record can be completed or parked without destructive deletion. Max 250 records.
- Monitor reports feed the Automations constellation and automatically derive Decisions from actionable, blocked, or stale reports. Unavailable coverage is explicitly surfaced.
- New thoughts can be captured directly; an authorized assistant may also create/update entries when acting on behalf of the owner. There is no automatic access to all private chats or an unapproved LLM service. The monitor feed still requires a functioning private transport.
- The procedural Canvas visual is responsive and respects reduced-motion preferences. No external fonts, visual assets, tracking or paid rendering services are required.

## Restricted push delivery
The replacement for the pull token is a dedicated single-tenant Microsoft Entra application with no Azure resource roles, no client secret and only a GitHub Actions federated credential scoped to the private reporting branch. Configure `CONTROL_REPORT_PUBLISHER` as `tenant-id/service-principal-object-id/application-client-id` before granting the credential. The App Service authentication policy must continue to require authentication and allow only the existing client application plus the exact publisher. No wildcard allow-list or public path is needed.

`POST /api/control/ingest` accepts only app-only tokens from the configured tenant, service principal and client. It accepts only the five pre-existing monitor report sources and cannot read or edit the owner's overview. The Next.js proxy rejects publisher access to all other application routes; the owner checks on the control APIs remain unchanged. Authenticated publish receipts, not source observation timestamps, indicate transport health. Verify that the publisher's GET to the overview and status API is rejected before enabling recurring publication. Revoke the old GitHub PAT after the replacement is verified.
