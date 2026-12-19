import type { NextApiRequest, NextApiResponse } from "next";
import { isControlOwner } from "../../../lib/controlCenter";
import { listAtlasEntries, saveAtlasEntry } from "../../../lib/atlasStore";
import { parseAtlasDraft, uuid } from "../../../lib/atlas";

export const config = { api: { bodyParser: { sizeLimit: "8kb" } } };

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    res.setHeader("Cache-Control", "private, no-store");
    if (!isControlOwner(req.headers["x-ms-client-principal"], process.env.CONTROL_OWNER_PRINCIPAL)) return res.status(403).json({ error: "Owner access required" });
    if (req.method === "GET") {
        try { return res.status(200).json({ entries: await listAtlasEntries() }); }
        catch { return res.status(503).json({ error: "Overview store unavailable" }); }
    }
    if (req.method !== "POST") {
        res.setHeader("Allow", "GET, POST");
        return res.status(405).end();
    }
    if (typeof req.headers["content-type"] !== "string" || !/^application\/json(?:;|$)/i.test(req.headers["content-type"])) return res.status(415).end();
    const draft = parseAtlasDraft(req.body);
    const id = req.body?.id;
    if (!draft || (id !== undefined && (typeof id !== "string" || !uuid.test(id)))) return res.status(400).json({ error: "Invalid entry" });
    try {
        const entry = await saveAtlasEntry(draft, id);
        return entry ? res.status(200).json({ entry }) : res.status(409).json({ error: "Entry or link does not exist, or storage limit reached" });
    } catch { return res.status(503).json({ error: "Overview store unavailable" }); }
}
