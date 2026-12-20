import type { NextApiRequest, NextApiResponse } from "next";
import { freshness, isControlOwner, parseReport, sources } from "../../../lib/controlCenter";
import { listControlReports, refreshBridge, saveControlReport } from "../../../lib/controlReports";
import { getGameStatuses } from "../../../lib/gameStatuses";
import snapshot from "../../../rankings/current.json";

export const config = { api: { bodyParser: { sizeLimit: "8kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "private, no-store");
    if (!isControlOwner(req.headers["x-ms-client-principal"], process.env.CONTROL_OWNER_PRINCIPAL)) return res.status(403).json({ error: "Owner access required" });

    if (req.method === "POST") {
        if (typeof req.headers["content-type"] !== "string" || !/^application\/json(?:;|$)/i.test(req.headers["content-type"])) return res.status(415).end();
        // Browser cross-origin JSON requests require preflight; no CORS is enabled.
        const report = parseReport(req.body);
        if (!report) return res.status(400).json({ error: "Invalid report" });
        try {
            return res.status(200).json({ updated: await saveControlReport(report) });
        } catch {
            return res.status(503).json({ error: "Report store unavailable" });
        }
    }
    if (req.method !== "GET") {
        res.setHeader("Allow", "GET, POST");
        return res.status(405).end();
    }

    // SQL serverless is deliberately excluded from dashboard polling.
    if (req.query.games === "1") {
        try {
            const games = await getGameStatuses();
            return res.status(200).json({
                playing: games.filter(game => game.status === "Playing").length,
                completed: games.filter(game => game.status === "Completed").length,
                quit: games.filter(game => game.status === "Quit").length,
            });
        } catch {
            return res.status(503).json({ error: "Game database unavailable" });
        }
    }

    const bridge = await refreshBridge().catch(() => ({ state: "unavailable", checkedAt: null, received: 0 }));
    let results: Awaited<ReturnType<typeof listControlReports>> = [];
    let reportStoreAvailable = true;
    try { results = await listControlReports(); } catch { reportStoreAvailable = false; }

    // The local workflow is deferred until the owner actually publishes a report.
    const activeSources = sources.filter(source => source.id !== "agent-workflow" || results.some(report => report.sourceId === source.id));
    return res.status(200).json({
        checkedAt: new Date().toISOString(),
        reportStoreAvailable,
        bridge,
        sources: activeSources.map(source => {
            const result = results.find(report => report.sourceId === source.id);
            return { ...source, report: result || null, freshness: freshness(result, source.staleHours) };
        }),
        rankingSnapshot: snapshot === null ? "No verified snapshot bundled" : "Snapshot bundled",
    });
}
