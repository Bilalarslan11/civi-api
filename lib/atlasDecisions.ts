import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { ControlReport } from "./controlCenter";

const directory = () => process.env.CONTROL_STORE_DIR || "/home/data/control-center";
const file = (sourceId: ControlReport["sourceId"]) => join(directory(), "review-" + sourceId + ".json");
const digest = (report: ControlReport) => createHash("sha256").update(JSON.stringify([report.status,report.summary,report.action])).digest("hex");

export async function isReportReviewed(report: ControlReport): Promise<boolean> {
    if (report.status !== "action") return false;
    try {
        const receipt = JSON.parse(await readFile(file(report.sourceId), "utf8"));
        return receipt.fingerprint === digest(report);
    } catch { return false; }
}

/** An acknowledgement is not approval of any transaction or claim of task completion. */
export async function acknowledgeReport(report: ControlReport): Promise<void> {
    await mkdir(directory(), {recursive:true, mode:0o700});
    const tmp = file(report.sourceId) + "." + randomUUID() + ".tmp";
    try {
        await writeFile(tmp, JSON.stringify({fingerprint:digest(report), reviewedAt:new Date().toISOString()}), {mode:0o600,flag:"wx"});
        await rename(tmp, file(report.sourceId));
    } finally { await unlink(tmp).catch(()=>undefined); }
}
