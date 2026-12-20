import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { setTimeout as wait } from "node:timers/promises";

const snapshot = JSON.parse(await readFile("rankings/current.json", "utf8"));
const token = execFileSync("az", [
  "account", "get-access-token", "--resource", process.env.CIVI_API_RESOURCE,
  "--query", "accessToken", "-o", "tsv",
], { encoding: "utf8" }).trim();
assert(token, "Azure returned no access token");

for (let attempt = 1; attempt <= 6; attempt++) {
  try {
    const response = await fetch("https://api.zehai.dk/api/games/top-rated", {
      headers: { Authorization: "Bearer " + token },
      redirect: "error",
      signal: AbortSignal.timeout(90000),
    });
    if (!response.ok) throw new Error("Ranking API returned HTTP " + response.status);
    const { meta, games } = await response.json();
    assert.equal(meta.total, 100);
    if (snapshot?.coverage) {
      assert.equal(meta.coverage.count, snapshot.coverage.count);
      assert.equal(meta.coverage.total, 8);
      assert.deepEqual(meta.coverage.included, snapshot.coverage.included);
      assert.deepEqual(meta.coverage.unavailable, snapshot.coverage.unavailable);
      assert.equal(meta.coverage.state, snapshot.coverage.complete ? "complete" : "partial");
    } else if (!snapshot) {
      assert.equal(meta.coverage.state, "historical-unverified");
    }
    assert.deepEqual(meta.missing, []);
    assert.equal(games.length, 100);
    assert.equal(new Set(games.map(game => game.id)).size, 100);
    for (const [i, game] of games.entries()) {
      assert.equal(game.rank, i + 1);
      assert(Number.isSafeInteger(game.id) && game.id > 0);
      assert(!game.version_parent && !/umineko.*saku/i.test(game.name), "Wrong edition at " + game.rank);
      if (snapshot) {
        const expected = snapshot.results[i];
        assert.equal(game.id, expected.id);
        assert.equal(game.consensusScore, expected.score);
      }
    }
    console.log("Verified 100 unique live game IDs and ranks");
    break;
  } catch (error) {
    if (attempt === 6 || /HTTP (401|403)/.test(error.message)) throw error;
    await wait(10000);
  }
}
