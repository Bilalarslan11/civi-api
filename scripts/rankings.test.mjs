import { test } from "node:test";
import assert from "node:assert/strict";
import { calculate } from "./rankings.mjs";

function fixture() {
  const catalog = {};
  const charts = {};
  for (const domain of ["metacritic.com", "opencritic.com", "ign.com", "steam250.com",
    "gamefaqs.gamespot.com", "glitchwave.com", "backloggd.com", "mobygames.com"]) {
    const entries = Array.from({ length: 100 }, (_, i) => {
      const id = i + 1;
      catalog[id] = { title: "Game " + id, year: 2000 };
      return { position: id, label: catalog[id].title, id };
    });
    charts[domain.split(".")[0]] = { date: "2026-01-01", url: "https://" + domain + "/", entries };
  }
  return { charts, catalog };
}

test("ports collapse, remakes remain distinct, verified absence scores zero", () => {
  const { charts, catalog } = fixture();
  catalog[101] = { title: "Game 1", year: 2020 };
  const rows = charts.ign.entries;
  rows.splice(1, 0, { id: 1, label: "Game 1 HD" });
  rows[100] = { id: 101, label: "Game 1 remake" };
  rows.forEach((entry, i) => entry.position = i + 1);
  const results = calculate(charts, catalog);
  assert.equal(results.length, 101);
  assert.equal(results[0].score, 100);
  assert.deepEqual(results[1].contributions.ign, { position: 3, rank: 2, points: 99 });
  assert.equal(results[99].score, 0.875);
  assert.equal(results[100].score, 0.125);
});

test("incomplete inputs fail closed and exact ties use ascending ID", () => {
  const { charts, catalog } = fixture();
  for (const chart of Object.values(charts).slice(0, 4)) {
    chart.entries[0].id = 2;
    chart.entries[1].id = 1;
  }
  assert.deepEqual(calculate(charts, catalog).slice(0, 2).map(row => row.id), [1, 2]);
  charts.ign.entries.pop();
  assert.throws(() => calculate(charts, catalog), /100 distinct/);
  delete charts.ign;
  assert.throws(() => calculate(charts, catalog), /eight charts/);
});

test("reject edition errors and preserve the original and remake", () => {
  const { charts, catalog } = fixture();
  catalog[1] = { title: "Resident Evil 4", year: 2005 };
  catalog[2] = { title: "Resident Evil 4", year: 2023 };
  catalog[3] = { title: "The Legend of Zelda: Ocarina of Time", year: 1998 };
  catalog[4] = { title: "The Legend of Zelda: Ocarina of Time", year: 2026 };
  assert.equal(calculate(charts, catalog).length, 100);
  catalog[5] = { title: "Journey", year: 2020 };
  assert.throws(() => calculate(charts, catalog), /Wrong release/);
  catalog[5] = { title: "Baldur's Gate 3", year: 2023 };
  assert.throws(() => calculate(charts, catalog), /Wrong identity/);
  catalog[5] = { title: "Umineko: When They Cry - Saku", year: 2019 };
  assert.throws(() => calculate(charts, catalog), /Unrelated/);
});
