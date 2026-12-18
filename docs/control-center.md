# Control center

A private route at `/control` in the existing civi-api Azure App Service. The dashboard reads current game-status counts from the existing Azure SQL database and shows the latest report from each producer, whether it's a scheduled monitor or a local agent. It never uses sample reports or considers a missing or stale report healthy.

## Deploy and configure

1. Apply `scripts/control-center.sql` once to the existing application database using an authorized database identity. No existing game table is modified. Give the app's database identity only SELECT, INSERT and UPDATE on the new table if using explicit privileges.
2. Keep App Service HTTPS-only and retain its existing authentication and access restrictions. Add two **different, randomly generated** high-entropy keys (at least 32 characters) as secret app settings: `CONTROL_VIEW_KEY` and `CONTROL_INGEST_KEY`. Never commit keys, put them in URLs or include them in AI prompts. This additional app-level access control intentionally fails closed if settings are missing. The view key signs a Secure, HttpOnly, SameSite=Strict cookie valid for 12 hours. The ingestion key has no read access. Rotating the view key revokes sessions.
3. Deploy through the existing pipeline. Open `https://api.zehai.dk/control` (the hostname used by the existing deployment verifier). Test successful owner sign-in and confirm an unauthenticated GET and an ingestion request with a wrong key fail.
4. Configure each producer to POST its genuine latest result to `/api/control` with `Content-Type: application/json` and the secret `x-control-ingest-key` header provided by its approved runtime secret store. If the existing App Service requires upstream Microsoft Entra authentication, the caller also needs its own authorized identity; do not make the application anonymous to bypass that requirement. The ingestion endpoint returns `{"updated":true}` for a new report and `{"updated":false}` for an equal/older observation, allowing safe retries. An unsuccessful ingestion should be retried with bounded backoff.

## Producer contract

Send a heartbeat every planned execution, including a quiet result; budget freshness is source-specific. Report genuine blockers rather than claiming success. Never copy credentials, account IDs, raw private messages or financial account data into reports. Include only the result and an optional next action.

| Source ID | Intended producer |
| --- | --- |
| game-companion | Daily game progress monitor |
| deal-watch | Daily deal monitor |
| game-rankings | Monthly ranking refresh |
| event-watch | Hourly event monitor |
| portfolio-watch | Daily portfolio alert monitor |
| agent-workflow | Local agent workflow |

The body has fields `sourceId`, `status` (ok, quiet, action, blocked), `observedAt` (ISO timestamp with timezone), `summary` (1–2000 characters), and optional `action` (up to 500 characters). Missing or old reports are shown as not connected or stale; they are not silently replaced with mock data.

Example with generic test information, replace the timestamp and endpoint at runtime:

```bash
curl --fail-with-body --request POST "$CONTROL_URL/api/control" \
  --header "Content-Type: application/json" \
  --header "x-control-ingest-key: $CONTROL_INGEST_KEY" \
  --data '{"sourceId":"agent-workflow","status":"quiet","observedAt":"2026-12-18T12:00:00Z","summary":"No new tasks."}'
```

The example shows the wire format only. Use a securely configured runtime to deliver actual results; a ChatGPT schedule is not automatically an Azure publisher. Do not copy secret keys to scheduled prompts.

## Verification

Run `node --test scripts/control-center.test.mjs`, then `npm run build` using the existing package lock, followed by `node scripts/control-center-smoke.mjs`. The dashboard polls once per minute while unlocked; refresh errors keep the last data and display a warning. A successful scheduled job is not the same as a successful downstream result: use `blocked` when the work failed despite a completed scheduling run.

No new Azure infrastructure, database server or automated trading/purchasing is required. Existing jobs and endpoints should remain unchanged. Production rollout requires live configuration, migration, producer wiring and a smoke test.
