import type { NextApiRequest, NextApiResponse } from "next";
import { acceptsIngestKey, freshness, parseReport, SESSION_COOKIE, sources, validSession } from "../../../lib/controlCenter";
import { listControlReports, saveControlReport } from "../../../lib/controlReports";
import { getGameStatuses } from "../../../lib/gameStatuses";
import snapshot from "../../../rankings/current.json";

export const config = { api: { bodyParser: { sizeLimit: "8kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "no-store");
    if (req.method === "POST") {
        if (!acceptsIngestKey(req.headers["x-control-ingest-key"], process.env.CONTROL_INGEST_KEY, process.env.CONTROL_VIEW_KEY)) return res.status(401).end();
        if (typeof req.headers["content-type"] !== "string" || !/^application\/json(?:;|$)/i.test(req.headers["content-type"])) return res.status(415).end();
        const report = parseReport(req.body);
        if (!report) return res.status(400).json({ error: "Invalid report" });
        try {
            const updated = await saveControlReport(report);
            return res.status(200).json({ updated });
        } catch {
            return res.status(503).json({ error: "Report store unavailable" });
        }
    }

    if (req.method !== "GET") {
        res.setHeader("Allow", "GET, POST");
        return res.status(405).end();
    }
    if (!validSession(req.cookies[SESSION_COOKIE], process.env.CONTROL_VIEW_KEY)) return res.status(401).end();

    const [reports, games] = await Promise.allSettled([listControlReports(), getGameStatuses()]);
    const results = reports.status === "fulfilled" ? reports.value : [];
    const checkedAt = new Date().toISOString();
    return res.status(200).json({
        checkedAt,
        reportStoreAvailable: reports.status === "fulfilled",
        sources: sources.map(source => {
            const result = results.find(report => report.sourceId === source.id);
            return {
                ...source,
                report: result || null,
                freshness: freshness(result, source.staleHours),
            };
        }),
        games: games.status === "fulfilled" ? {
            playing: games.value.filter(game => game.status === "Playing").length,
            completed: games.value.filter(game => game.status === "Completed").length,
            quit: games.value.filter(game => game.status === "Quit").length,
        } : null,
        rankingSnapshot: snapshot === null ? "No verified snapshot bundled" : "Snapshot bundled",
    });
}
