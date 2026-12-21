# Consensus refresh

Use a fresh working directory outside the repository for each observation.
Run `python3 scripts/collect-charts.py /tmp/charts-DATE`. Steam250 and
OpenCritic are collected directly. For each missing chart, try its current public chart or supply an authorized
export in that directory named metacritic.json, ign.json, gamefaqs.json,
glitchwave.json, backloggd.json or mobygames.json. Use the actual observation
date, the public all-time chart URL and its displayed order. Never save cookies,
credentials or private URLs here.

Example of the first row of a source file:

```json
{"date":"2026-12-09","url":"https://opencritic.com/browse/all","entries":[
  {"position":1,"label":"Grand Theft Auto VI","link":"https://opencritic.com/game/15398/grand-theft-auto-vi","id":52189}
]}
```

The existing Azure App Service has the IGDB integration needed to resolve new chart rows without sharing its credentials. In an authorized environment, run `node scripts/resolve-charts.mjs candidate.json resolved.json`. It reuses reviewed IDs when titles and source links are unchanged, and leaves uncertain matches unresolved for review. Review all IDs through the 100th distinct game. Add each canonical game to
catalog.json, e.g. `{"52189":{"title":"Grand Theft Auto VI","year":2026}}`.
Use the same original IGDB ID for ports, editions and remasters and different
IDs for true remakes. Check ambiguous releases against their source links,
especially Umineko arcs and Deltarune. Preserve the displayed label. A repeat
consumes no points slot. Re-run the collector to combine the files, then
run `node scripts/rankings.mjs /tmp/charts-DATE/candidate.json`.
Review the diff, run `node scripts/rankings.mjs --check` and `npm run build`.
Commit rankings/current.json with the dated inputs and results. Git history
preserves prior snapshots. A null file selects the historical list until the
first verified refresh.

The first 100 unique IDs per verified chart earn 100 down to 1. Other IDs earn zero only for verified charts.
If a source is inaccessible or cannot be verified through its 100th distinct eligible game, remove that source from
the candidate's charts and record its specific reason in `unavailable`. At least two complete, current charts must remain.
Divide by the number of verified charts (eight when all are available) and break exact ties by ascending IGDB ID.
Unavailable source contributions have null points, not zero. Each result stores the raw position, deduplicated rank
and points for each chart. The snapshot and API disclose included sources, excluded sources, dates and coverage.
Attempt all eight every refresh; restore sources automatically once fully verified. Never overwrite historical observation dates.
The legacy hardcoded list is explicitly marked historical-unverified until a verified snapshot is published.

## Deployment verification

In GitHub Actions repository variables set CIVI_API_RESOURCE to the Application
ID URI exposed by the API in Microsoft Entra. Authorize the workload identity
used by the existing Azure login for read access to that API. This is separate
from Azure management access. The workflow requests a short-lived access token
and checks the protected production URL. No user session cookie is required.
