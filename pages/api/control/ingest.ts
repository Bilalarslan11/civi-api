import type { NextApiRequest, NextApiResponse } from "next";
import { isReportPublisher } from "../../../lib/reportPublisher";
import { parseReport } from "../../../lib/controlCenter";
import { saveControlReport, recordPushReceipt } from "../../../lib/controlReports";

export const config = {api:{bodyParser:{sizeLimit:"8kb"}}};
export default async function handler(req:NextApiRequest,res:NextApiResponse) {
    res.setHeader("Cache-Control","private, no-store");
    if(req.method!=="POST"||!isReportPublisher(req.headers["x-ms-client-principal"]))return res.status(403).end();
    if(typeof req.headers["content-type"]!=="string"||!/^application\/json(?:;|$)/i.test(req.headers["content-type"])) return res.status(415).end();
    const report=parseReport(req.body);
    if(!report||report.sourceId==="agent-workflow")return res.status(400).json({error:"Invalid approved monitor report"});
    try {
        const updated=await saveControlReport(report);
        await recordPushReceipt(report.sourceId);
        return res.status(200).json({updated});
    } catch {return res.status(503).json({error:"Report store unavailable"});}
}
