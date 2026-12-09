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

export function calculate(charts, catalog, today = new Date()) {
  const games = new Map();
  const identities = new Map();
  assert.deepEqual(Object.keys(charts).sort(), [...sources].sort(), "Expected all eight charts");

  for (const source of sources) {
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
          contributions: Object.fromEntries(sources.map(name => [name, { position: null, rank: null, points: 0 }])),
        });
      }
      games.get(id).contributions[source] = { position, rank: seen.size, points: 101 - seen.size };
      if (seen.size === 100) break;
    }
    assert.equal(seen.size, 100, source + " requires 100 distinct games");
  }
  const scores = [...games.values()].map(game => {
    const points = Object.values(game.contributions).map(entry => entry.points);
    return { ...game, score: points.reduce((a, b) => a + b, 0) / sources.length };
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
  const { charts, catalog } = data;
  const results = calculate(charts, catalog);
  if (check) {
    assert.deepEqual(data.results, results, "Stored scores differ from inputs");
    return;
  }
  const previous = JSON.parse(await readFile(output, "utf8"));
  for (const [name, chart] of Object.entries(charts)) {
    assert(Date.now() - Date.parse(chart.date) < 7 * 86400000, "Stale observation: " + name);
    if (previous) assert(chart.date >= previous.charts[name].date, "Older observation: " + name);
  }
  const entries = snapshot => sources.map(name => snapshot.charts[name].entries);
  if (previous && JSON.stringify(entries(previous)) === JSON.stringify(entries(data)) &&
      JSON.stringify(previous.results) === JSON.stringify(results)) {
    console.log("No chart or score changes");
    return;
  }
  const temporary = output + "." + process.pid + ".tmp";
  await writeFile(temporary, JSON.stringify({ charts, catalog, results }, null, 2) + "\n");
  await rename(temporary, output);
  console.log("Generated", results.length, "candidate scores");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
