import type { NextApiRequest, NextApiResponse } from "next";
import { igdbRequest } from "../../../lib/igdb";
import snapshot from "../../../rankings/current.json";

const M = 500;
const C = 82;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const SEARCH_BATCH_SIZE = 4;
const SEARCH_BATCH_DELAY_MS = 1100;

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "https://zehai.dk",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

interface BaseGame {
  id: number;
  name: string;
  first_release_date?: number;
  version_parent?: number;
  rating?: number;
  rating_count?: number;
  total_rating?: number;
  total_rating_count?: number;
  cover?: { id?: number; url?: string };
  [key: string]: unknown;
}

interface TopGameSpec {
  rank: number;
  title: string;
  search: string;
  slug?: string;
  score: number;
  year?: number;
}


type RankedGame = BaseGame & {
  rank: number;
  consensusScore: number;
  weightedRating: number;
  usedRating: "total_rating" | "rating" | "none";
};

const LEGACY_GAMES: TopGameSpec[] = [
  { rank: 1, title: "Red Dead Redemption 2", search: "Red Dead Redemption 2", score: 83, year: 2018 },
  { rank: 2, title: "The Legend of Zelda: Breath of the Wild", search: "The Legend of Zelda: Breath of the Wild", score: 78, year: 2017 },
  { rank: 3, title: "Elden Ring", search: "Elden Ring", score: 73.875, year: 2022 },
  { rank: 4, title: "Baldur's Gate 3", slug: "baldurs-gate-iii", search: "Baldur's Gate 3", score: 65.625, year: 2023 },
  { rank: 5, title: "The Witcher 3: Wild Hunt", search: "The Witcher 3: Wild Hunt", score: 58.625, year: 2015 },
  { rank: 6, title: "Portal 2", search: "Portal 2", score: 56.875, year: 2011 },
  { rank: 7, title: "Persona 5 Royal", search: "Persona 5 Royal", score: 54.75, year: 2019 },
  { rank: 8, title: "Half-Life 2", search: "Half-Life 2", score: 49.5, year: 2004 },
  { rank: 9, title: "Grand Theft Auto V", search: "Grand Theft Auto V", score: 49, year: 2013 },
  { rank: 10, title: "Metroid Prime", search: "Metroid Prime", score: 47.5, year: 2002 },
  { rank: 11, title: "Half-Life: Alyx", search: "Half-Life: Alyx", score: 45.625, year: 2020 },
  { rank: 12, title: "The Legend of Zelda: Ocarina of Time", search: "The Legend of Zelda: Ocarina of Time", score: 45.5, year: 2026 },
  { rank: 13, title: "Bloodborne", search: "Bloodborne", score: 44.375, year: 2015 },
  { rank: 14, title: "Hollow Knight", search: "Hollow Knight", score: 43.75, year: 2017 },
  { rank: 15, title: "Final Fantasy VI", slug: "final-fantasy-iii--7", search: "Final Fantasy VI", score: 43.125, year: 1994 },
  { rank: 16, title: "Hades", search: "Hades", score: 43, year: 2020 },
  { rank: 17, title: "Super Mario Odyssey", search: "Super Mario Odyssey", score: 42.25, year: 2017 },
  { rank: 18, title: "The Elder Scrolls V: Skyrim", search: "The Elder Scrolls V: Skyrim", score: 40.5, year: 2011 },
  { rank: 19, title: "The Legend of Zelda: Ocarina of Time", search: "The Legend of Zelda: Ocarina of Time", score: 39.5, year: 1998 },
  { rank: 20, title: "Disco Elysium", search: "Disco Elysium", score: 39.25, year: 2019 },
  { rank: 21, title: "Fallout: New Vegas", search: "Fallout: New Vegas", score: 39, year: 2010 },
  { rank: 22, title: "God of War", search: "God of War", score: 38.5, year: 2018 },
  { rank: 23, title: "Astro Bot", search: "Astro Bot", score: 38, year: 2024 },
  { rank: 24, title: "Resident Evil 4", search: "Resident Evil 4", score: 37.5, year: 2005 },
  { rank: 25, title: "Super Mario Galaxy", search: "Super Mario Galaxy", score: 37.5, year: 2007 },
  { rank: 26, title: "Grand Theft Auto VI", search: "Grand Theft Auto VI", score: 37.5, year: 2026 },
  { rank: 27, title: "Super Mario Galaxy 2", search: "Super Mario Galaxy 2", score: 36.25, year: 2010 },
  { rank: 28, title: "Clair Obscur: Expedition 33", search: "Clair Obscur: Expedition 33", score: 36, year: 2025 },
  { rank: 29, title: "Mass Effect 2", search: "Mass Effect 2", score: 35.875, year: 2010 },
  { rank: 30, title: "Hollow Knight: Silksong", search: "Hollow Knight: Silksong", score: 35.5, year: 2025 },
  { rank: 31, title: "Metal Gear Solid 3: Snake Eater", search: "Metal Gear Solid 3: Snake Eater", score: 34.875, year: 2004 },
  { rank: 32, title: "Undertale", search: "Undertale", score: 34, year: 2015 },
  { rank: 33, title: "Metaphor: ReFantazio", search: "Metaphor: ReFantazio", score: 33.25, year: 2024 },
  { rank: 34, title: "Sekiro: Shadows Die Twice", search: "Sekiro: Shadows Die Twice", score: 33.25, year: 2019 },
  { rank: 35, title: "The Last of Us", search: "The Last of Us", score: 33.125, year: 2013 },
  { rank: 36, title: "Grand Theft Auto IV", search: "Grand Theft Auto IV", score: 33, year: 2008 },
  { rank: 37, title: "Hades II", search: "Hades II", score: 32.75, year: 2025 },
  { rank: 38, title: "The Legend of Zelda: Tears of the Kingdom", search: "The Legend of Zelda: Tears of the Kingdom", score: 32.625, year: 2023 },
  { rank: 39, title: "Shadow of the Colossus", search: "Shadow of the Colossus", score: 32.375, year: 2005 },
  { rank: 40, title: "Chrono Trigger", search: "Chrono Trigger", score: 31.5, year: 1995 },
  { rank: 41, title: "Metal Gear Solid 2: Sons of Liberty", search: "Metal Gear Solid 2: Sons of Liberty", score: 30.25, year: 2001 },
  { rank: 42, title: "Dark Souls", search: "Dark Souls", score: 30.125, year: 2011 },
  { rank: 43, title: "Resident Evil 4", search: "Resident Evil 4", score: 29.125, year: 2023 },
  { rank: 44, title: "Silent Hill 2", search: "Silent Hill 2", score: 28.75, year: 2001 },
  { rank: 45, title: "Persona 4 Golden", search: "Persona 4 Golden", score: 28.625, year: 2012 },
  { rank: 46, title: "Castlevania: Symphony of the Night", search: "Castlevania: Symphony of the Night", score: 28, year: 1997 },
  { rank: 47, title: "Balatro", search: "Balatro", score: 27.75, year: 2024 },
  { rank: 48, title: "The House in Fata Morgana", search: "The House in Fata Morgana", score: 26.625, year: 2012 },
  { rank: 49, title: "The Legend of Zelda: Majora's Mask", search: "The Legend of Zelda: Majora's Mask", score: 26.625, year: 2000 },
  { rank: 50, title: "Super Metroid", search: "Super Metroid", score: 26.25, year: 1994 },
  { rank: 51, title: "Dark Souls III", search: "Dark Souls III", score: 26, year: 2016 },
  { rank: 52, title: "Resident Evil 2", search: "Resident Evil 2", score: 25.375, year: 2019 },
  { rank: 53, title: "BioShock", search: "BioShock", score: 25.125, year: 2007 },
  { rank: 54, title: "Minecraft", slug: "minecraft-java-edition", search: "Minecraft", score: 24.875, year: 2011 },
  { rank: 55, title: "Stardew Valley", search: "Stardew Valley", score: 24.5, year: 2016 },
  { rank: 56, title: "Final Fantasy VII Rebirth", search: "Final Fantasy VII Rebirth", score: 24.375, year: 2024 },
  { rank: 57, title: "Outer Wilds", search: "Outer Wilds", score: 24.375, year: 2019 },
  { rank: 58, title: "Mother 3", search: "Mother 3", score: 23.5, year: 2006 },
  { rank: 59, title: "Umineko When They Cry - Answer Arcs", search: "Umineko When They Cry Answer Arcs", score: 23.375 },
  { rank: 60, title: "Red Dead Redemption", search: "Red Dead Redemption", score: 23.25, year: 2010 },
  { rank: 61, title: "Batman: Arkham City", search: "Batman: Arkham City", score: 22, year: 2011 },
  { rank: 62, title: "Final Fantasy IX", search: "Final Fantasy IX", score: 21.625, year: 2000 },
  { rank: 63, title: "Half-Life", search: "Half-Life", score: 21.5, year: 1998 },
  { rank: 64, title: "Final Fantasy XIV Online: A Realm Reborn", search: "Final Fantasy XIV Online: A Realm Reborn", score: 21.125, year: 2013 },
  { rank: 65, title: "ULTRAKILL", search: "ULTRAKILL", score: 20.875, year: 2020 },
  { rank: 66, title: "Yakuza 0", search: "Yakuza 0", score: 20.75, year: 2015 },
  { rank: 67, title: "Final Fantasy VII", slug: "final-fantasy-vii", search: "Final Fantasy VII", score: 20.375, year: 1997 },
  { rank: 68, title: "Return of the Obra Dinn", search: "Return of the Obra Dinn", score: 20.375, year: 2018 },
  { rank: 69, title: "Metal Gear Solid", search: "Metal Gear Solid", score: 20.25, year: 1998 },
  { rank: 70, title: "Umineko When They Cry", search: "Umineko When They Cry", score: 20.125 },
  { rank: 71, title: "Divinity: Original Sin II", search: "Divinity: Original Sin II", score: 19.625, year: 2017 },
  { rank: 72, title: "Pokémon HeartGold / SoulSilver", search: "Pokemon HeartGold Version", score: 19.5, year: 2009 },
  { rank: 73, title: "Portal", search: "Portal", score: 19.5, year: 2007 },
  { rank: 74, title: "Halo: Combat Evolved", search: "Halo: Combat Evolved", score: 19.375, year: 2001 },
  { rank: 75, title: "The Legend of Zelda: A Link to the Past", search: "The Legend of Zelda: A Link to the Past", score: 19.125, year: 1991 },
  { rank: 76, title: "EarthBound", search: "EarthBound", score: 18.75, year: 1994 },
  { rank: 77, title: "Left 4 Dead 2", search: "Left 4 Dead 2", score: 18.5, year: 2009 },
  { rank: 78, title: "The Last of Us Part II", search: "The Last of Us Part II", score: 18.125, year: 2020 },
  { rank: 79, title: "Super Smash Bros. Ultimate", search: "Super Smash Bros. Ultimate", score: 18, year: 2018 },
  { rank: 80, title: "Halo 2", search: "Halo 2", score: 17.875, year: 2004 },
  { rank: 81, title: "Super Mario World", search: "Super Mario World", score: 17.625, year: 1990 },
  { rank: 82, title: "Celeste", search: "Celeste", score: 17.5, year: 2018 },
  { rank: 83, title: "The Legend of Zelda: The Wind Waker", search: "The Legend of Zelda: The Wind Waker", score: 17.5, year: 2002 },
  { rank: 84, title: "Dragon Quest XI S: Echoes of an Elusive Age - Definitive Edition", search: "Dragon Quest XI S Echoes of an Elusive Age Definitive Edition", score: 17.5, year: 2019 },
  { rank: 85, title: "Deus Ex", search: "Deus Ex", score: 17.25, year: 2000 },
  { rank: 86, title: "Paper Mario: The Thousand-Year Door", search: "Paper Mario: The Thousand-Year Door", score: 17, year: 2004 },
  { rank: 87, title: "Forza Horizon 5", search: "Forza Horizon 5", score: 16.75, year: 2021 },
  { rank: 88, title: "Deltarune", search: "Deltarune", score: 16.625, year: 2025 },
  { rank: 89, title: "Pokémon Red / Blue / Yellow", search: "Pokemon Red Version", score: 16.375, year: 1996 },
  { rank: 90, title: "Kingdom Come: Deliverance II", search: "Kingdom Come: Deliverance II", score: 16, year: 2025 },
  { rank: 91, title: "Super Mario Bros. 3", search: "Super Mario Bros. 3", score: 15.875, year: 1988 },
  { rank: 92, title: "Super Mario 64", slug: "super-mario-64", search: "Super Mario 64", score: 15.625, year: 1996 },
  { rank: 93, title: "Counter-Strike", search: "Counter-Strike", score: 15.25, year: 2000 },
  { rank: 94, title: "Satisfactory", search: "Satisfactory", score: 14.625, year: 2024 },
  { rank: 95, title: "Ori and the Will of the Wisps", search: "Ori and the Will of the Wisps", score: 14.125, year: 2020 },
  { rank: 96, title: "Mina the Hollower", search: "Mina the Hollower", score: 14.125, year: 2026 },
  { rank: 97, title: "Journey", slug: "journey", search: "Journey", score: 14, year: 2012 },
  { rank: 98, title: "Grand Theft Auto: San Andreas", search: "Grand Theft Auto: San Andreas", score: 13.875, year: 2004 },
  { rank: 99, title: "Factorio", search: "Factorio", score: 13.875, year: 2020 },
  { rank: 100, title: "GoldenEye 007", search: "GoldenEye 007", score: 13.25, year: 1997 },
];

type PublishedGame = Pick<TopGameSpec, "rank" | "title" | "year" | "score"> & { id: number };
interface PublishedSnapshot {
  results: PublishedGame[];
  charts: Record<string, {date: string}>;
  coverage?: {included: string[]; unavailable: Record<string, string>; count: number; total: number; complete: boolean};
}
const rankingSnapshot = snapshot as PublishedSnapshot | null;
const published = rankingSnapshot?.results.slice(0, 100);
const rankingCoverage = rankingSnapshot
  ? {...(rankingSnapshot.coverage ?? {included: Object.keys(rankingSnapshot.charts), unavailable: {}, count: 8, total: 8, complete: true}),
     state: rankingSnapshot.coverage?.complete === false ? "partial" : "complete",
     dates: Object.fromEntries(Object.entries(rankingSnapshot.charts).map(([name, chart]) => [name, chart.date]))}
  : {state: "historical-unverified", included: [], unavailable: {}, count: 0, total: 8, complete: false, dates: {}};
const fields = "fields id,name,first_release_date,version_parent,total_rating,total_rating_count,rating,rating_count,cover.url;";

let cache: { games: RankedGame[]; missing: string[]; expiresAt: number } | null = null;

function weightedRating(rating: number, votes: number): number {
  return (votes / (votes + M)) * rating + (M / (votes + M)) * C;
}

function normalizeName(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getReleaseYear(game: BaseGame): number | null {
  if (typeof game.first_release_date !== "number") {
    return null;
  }

  return new Date(game.first_release_date * 1000).getUTCFullYear();
}

function getCandidateScore(spec: TopGameSpec, game: BaseGame): number {
  const target = normalizeName(spec.title);
  const search = normalizeName(spec.search);
  const candidate = normalizeName(game.name);

  let score = 0;

  if (candidate === target) {
    score += 1000;
  } else if (candidate === search) {
    score += 900;
  } else if (candidate.includes(target) || target.includes(candidate)) {
    score += 300;
  }

  if (spec.year) {
    const releaseYear = getReleaseYear(game);

    if (releaseYear === spec.year) {
      score += 600;
    } else if (releaseYear !== null) {
      score += Math.max(0, 100 - Math.abs(releaseYear - spec.year) * 25);
    }
  }

  if (game.version_parent == null) {
    score += 50;
  }

  return score;
}

function toRankedGame(spec: Pick<TopGameSpec, "rank" | "score">, game: BaseGame): RankedGame {
  const hasTotalRating =
    typeof game.total_rating === "number" &&
    typeof game.total_rating_count === "number";
  const hasUserRating =
    typeof game.rating === "number" &&
    typeof game.rating_count === "number";

  let weighted = 0;
  let usedRating: RankedGame["usedRating"] = "none";

  if (hasTotalRating) {
    weighted = weightedRating(
      game.total_rating as number,
      game.total_rating_count as number
    );
    usedRating = "total_rating";
  } else if (hasUserRating) {
    weighted = weightedRating(
      game.rating as number,
      game.rating_count as number
    );
    usedRating = "rating";
  }

  return {
    ...game,
    rank: spec.rank,
    consensusScore: spec.score,
    weightedRating: Number(weighted.toFixed(2)),
    usedRating,
  };
}


function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function resolveTopGames(): Promise<{
  games: RankedGame[];
  missing: string[];
}> {
  if (published) {
    const ids = published.map(game => game.id);
    const rows = await igdbRequest("games", [
      fields, "where id = (" + ids.join(",") + ");", "limit 100;",
    ].join("\n")) as BaseGame[];
    const byId = new Map(rows.map(game => [game.id, game]));
    const games = published.map(spec => {
      const game = byId.get(spec.id);
      if (!game || game.version_parent != null || getReleaseYear(game) !== spec.year) {
        throw new Error("IGDB identity mismatch for " + spec.title);
      }
      if (/umineko.*saku/i.test(game.name)) {
        throw new Error("Unrelated Umineko collection");
      }
      return toRankedGame(spec, game);
    });
    return { games, missing: [] };
  }

  const resolved = new Map<number, RankedGame>();
  const missing: string[] = [];

  for (let start = 0; start < LEGACY_GAMES.length; start += SEARCH_BATCH_SIZE) {
    const batch = LEGACY_GAMES.slice(start, start + SEARCH_BATCH_SIZE);

    const batchResults = await Promise.all(
      batch.map(async (spec) => {
        const queryBody = [
          fields,
          spec.slug
            ? "where slug = " + JSON.stringify(spec.slug) + ";"
            : "search " + JSON.stringify(spec.search) + ";",
          "limit 10;",
        ].join("\n");

        const candidates = (await igdbRequest("games", queryBody)) as BaseGame[];
        const candidate = candidates
          .filter(game => !/umineko.*saku/i.test(game.name))
          .filter(game => !spec.slug || (game.version_parent == null && getReleaseYear(game) === spec.year))
          .sort(
            (a, b) =>
              getCandidateScore(spec, b) - getCandidateScore(spec, a)
          )[0];

        return { spec, candidate };
      })
    );

    for (const { spec, candidate } of batchResults) {
      if (!candidate) {
        missing.push(spec.title);
        continue;
      }

      if (resolved.has(candidate.id)) {
        missing.push(spec.title);
        continue;
      }
      resolved.set(candidate.id, toRankedGame(spec, candidate));
    }

    if (start + SEARCH_BATCH_SIZE < LEGACY_GAMES.length) {
      await sleep(SEARCH_BATCH_DELAY_MS);
    }
  }

  return {
    games: [...resolved.values()].sort((a, b) => a.rank - b.rank),
    missing,
  };
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method === "OPTIONS") {
    Object.entries(CORS_HEADERS).forEach(([key, value]) => {
      res.setHeader(key, value);
    });

    return res.status(200).end();
  }

  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  Object.entries(CORS_HEADERS).forEach(([key, value]) => {
    res.setHeader(key, value);
  });

  try {
    if (!cache || cache.expiresAt <= Date.now()) {
      const result = await resolveTopGames();
      cache = {
        ...result,
        expiresAt: Date.now() + (result.missing.length ? 60_000 : CACHE_TTL_MS),
      };
    }

    return res.status(200).json({
      meta: {
        source: rankingCoverage.state === "historical-unverified"
          ? "Historical Top 100 (current source coverage unverified)"
          : "Consensus Top 100 from " + rankingCoverage.count + "/8 verified charts: " + rankingCoverage.included.join(", "),
        ranking: "100 points for #1 down to 1 point for #100; verified absence = 0; unavailable charts excluded from the average",
        coverage: rankingCoverage,
        total: cache.games.length,
        missing: cache.missing,
      },
      games: cache.games,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return res.status(500).json({ error: message });
  }
}
