# Consensus refresh

Use a fresh working directory outside the repository for each observation.
Run `python3 scripts/collect-charts.py /tmp/charts-DATE`. Steam250 and
OpenCritic are collected directly. For each missing chart, supply an authorized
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

Review all IDs through the 100th distinct game. Add each canonical game to
catalog.json, e.g. `{"52189":{"title":"Grand Theft Auto VI","year":2026}}`.
Use the same original IGDB ID for ports, editions and remasters and different
IDs for true remakes. Check ambiguous releases against their source links,
especially Umineko arcs and Deltarune. Preserve the displayed label. A repeat
consumes no points slot. Re-run the collector to combine the files, then
run `node scripts/rankings.mjs /tmp/charts-DATE/candidate.json`.
Review the diff, run `node scripts/rankings.mjs --check` and `npm run build`.
Commit rankings/current.json with the dated inputs and results. Git history
preserves prior snapshots. A null file selects the historical list until the
first complete refresh.

The first 100 unique IDs per chart earn 100 down to 1. Other IDs earn zero.
Divide by eight and break exact ties by ascending IGDB ID. Each result stores
the raw position, deduplicated rank and points for each chart.

## Deployment verification

In GitHub Actions repository variables set CIVI_API_RESOURCE to the Application
ID URI exposed by the API in Microsoft Entra. Authorize the workload identity
used by the existing Azure login for read access to that API. This is separate
from Azure management access. The workflow requests a short-lived access token
and checks the protected production URL. No user session cookie is required.
