import assert from "node:assert/strict";
import { readFile, writeFile, rename } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const domains = {
  metacritic: "metacritic.com",
  opencritic: "opencritic.com",
  ign: "ign.com",
  steam250: "steam250.com",
  gamefaqs: "gamefaqs.gamespot.com",
  glitchwave: "glitchwave.com",
  backloggd: "backloggd.com",
  mobygames: "mobygames.com",
};
const sources = Object.keys(domains);
const originals = new Map([
  ["journey", { year: 2012 }],
  ["baldur's gate 3", { year: 2023, id: 119171 }],
  ["final fantasy vi", { year: 1994, id: 426 }],
  ["minecraft", { year: 2011, id: 121 }],
  ["super mario 64", { year: 1996 }],
  ["grand theft auto vi", { year: 2026, id: 52189 }],
]);
const output = "rankings/current.json";

// Every unavailable chart must be identified explicitly; one chart is not a consensus.
export function coverage(charts, unavailable = {}) {
  const included = sources.filter(name => Object.hasOwn(charts, name));
  const excluded = sources.filter(name => !Object.hasOwn(charts, name));
  assert.deepEqual(Object.keys(charts).sort(), [...included].sort(), "Unknown chart");
  assert.deepEqual(Object.keys(unavailable).sort(), [...excluded].sort(), "Expected all eight charts or explicit unavailable reasons");
  assert(included.length >= 2, "At least two complete verified charts required");
  for (const name of excluded) assert(typeof unavailable[name] === "string" && unavailable[name].trim(), "Missing exclusion reason: " + name);
  return { included, unavailable, count: included.length, total: sources.length, complete: excluded.length === 0 };
}

export function calculate(charts, catalog, today = new Date(), unavailable = {}) {
  const games = new Map();
  const identities = new Map();
  const verified = coverage(charts, unavailable);

  for (const source of verified.included) {
    const { url, date, entries } = charts[source];
    const page = new URL(url);
    assert.equal(page.protocol, "https:");
    assert(!page.username && !page.password && !page.hash);
    assert.equal(page.hostname.replace(/^www\./, ""), domains[source], source);
    assert.equal(new Date(date).toISOString().slice(0, 10), date);
    assert(date <= today.toISOString().slice(0, 10), "Future chart");
    const seen = new Set();
    for (const [index, row] of entries.entries()) {
      const { id, label, position } = row;
      assert.equal(position, index + 1, source + " has missing or unordered rows");
      assert(typeof label === "string" && label.trim());
      assert(Number.isSafeInteger(id) && id > 0, source + ": unresolved " + label);
      const game = catalog[id];
      assert(game?.title?.trim() && Number.isInteger(game.year) && game.year >= 1950 && game.year <= today.getUTCFullYear(), label);
      assert(!/umineko.*saku/i.test(game.title + " " + label), "Unrelated Umineko collection");
      const original = originals.get(game.title.toLowerCase());
      if (original) {
        assert.equal(game.year, original.year, "Wrong release: " + game.title);
        if (original.id) assert.equal(id, original.id, "Wrong identity: " + game.title);
      }
      const key = game.title.toLowerCase().trim() + "/" + game.year;
      assert(!identities.has(key) || identities.get(key) === id, "Conflicting IDs: " + key);
      identities.set(key, id);
      if (seen.has(id)) continue;
      seen.add(id);
      if (!games.has(id)) {
        games.set(id, {
          id, title: game.title, year: game.year,
          contributions: Object.fromEntries(sources.map(name => [name, { position: null, rank: null, points: verified.included.includes(name) ? 0 : null }])),
        });
      }
      games.get(id).contributions[source] = { position, rank: seen.size, points: 101 - seen.size };
      if (seen.size === 100) break;
    }
    assert.equal(seen.size, 100, source + " requires 100 distinct games");
  }
  const scores = [...games.values()].map(game => {
    const points = verified.included.map(name => game.contributions[name].points);
    return { ...game, score: points.reduce((a, b) => a + b, 0) / verified.count };
  });
  // An immutable numeric ID breaks exact ties independently of source order.
  scores.sort((a, b) => b.score - a.score || a.id - b.id);
  return scores.map((game, i) => ({ ...game, rank: i + 1 }));
}

async function main() {
  const input = process.argv[2];
  const check = input === "--check";
  assert(input, "Pass a reviewed snapshot file or --check");
  const data = JSON.parse(await readFile(check ? output : input, "utf8"));
  if (check && data === null) return;
  const { charts, catalog, unavailable = {} } = data;
  const verified = coverage(charts, unavailable);
  const results = calculate(charts, catalog, new Date(), unavailable);
  if (check) {
    assert.deepEqual(data.results, results, "Stored scores differ from inputs");
    if (data.coverage) assert.deepEqual(data.coverage, verified, "Stored coverage differs from inputs");
    else assert(verified.complete, "Partial snapshot must disclose coverage");
    return;
  }
  const previous = JSON.parse(await readFile(output, "utf8"));
  for (const [name, chart] of Object.entries(charts)) {
    assert(Date.now() - Date.parse(chart.date) < 7 * 86400000, "Stale observation: " + name);
    if (previous?.charts[name]) assert(chart.date >= previous.charts[name].date, "Older observation: " + name);
  }
  const entries = snapshot => sources.map(name => snapshot.charts[name]?.entries ?? null);
  if (previous && JSON.stringify(previous.unavailable ?? {}) === JSON.stringify(unavailable) && JSON.stringify(entries(previous)) === JSON.stringify(entries(data)) &&
      JSON.stringify(previous.results) === JSON.stringify(results)) {
    console.log("No chart or score changes");
    return;
  }
  const temporary = output + "." + process.pid + ".tmp";
  await writeFile(temporary, JSON.stringify({ charts, catalog, unavailable, coverage: verified, results }, null, 2) + "\n");
  await rename(temporary, output);
  console.log("Generated", results.length, "candidate scores from", verified.count + "/" + verified.total, "verified sources");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
