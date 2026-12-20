import type { NextApiRequest, NextApiResponse } from "next";
import { isControlOwner, sources, freshness } from "../../../lib/controlCenter";
import { listControlReports } from "../../../lib/controlReports";
import { acknowledgeReport } from "../../../lib/atlasDecisions";
export const config = {api:{bodyParser:{sizeLimit:"1kb"}}};
export default async function handler(req:NextApiRequest,res:NextApiResponse) {
    res.setHeader("Cache-Control","private, no-store");
    if(!isControlOwner(req.headers["x-ms-client-principal"],process.env.CONTROL_OWNER_PRINCIPAL)) return res.status(403).end();
    if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).end();}
    if(typeof req.headers["content-type"]!=="string"||!/^application\/json(?:;|$)/i.test(req.headers["content-type"])) return res.status(415).end();
    const source=sources.find(s=>s.id===req.body?.sourceId);
    if(!source || typeof req.body?.observedAt!=="string") return res.status(400).end();
    try {
        const report=(await listControlReports()).find(r=>r.sourceId===source.id);
        if(!report || report.status!=="action" || report.observedAt!==req.body.observedAt || freshness(report,source.staleHours)!=="fresh") return res.status(409).json({error:"The report changed or is no longer actionable."});
        await acknowledgeReport(report);
        return res.status(200).json({reviewed:true});
    } catch {return res.status(503).json({error:"Review storage unavailable"});}
}
