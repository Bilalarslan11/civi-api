import { mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { publisherConfigured } from "./reportPublisher";
import { parseReport, dashboardSources, serviceHealthSource, type ControlReport, type SourceId } from "./controlCenter";

const directory = () => process.env.CONTROL_STORE_DIR || "/home/data/control-center";
const file = (id: SourceId) => join(directory(), id + ".json");

async function readReport(id: SourceId): Promise<ControlReport | null> {
    try {
        const raw = await readFile(file(id), "utf8");
        const report = parseReport(JSON.parse(raw));
        if (!report || report.sourceId !== id) throw new Error("Invalid stored report");
        return report;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
    }
}

export async function listControlReports(): Promise<ControlReport[]> {
    const rows = await Promise.all(dashboardSources.map(source => readReport(source.id)));
    return rows.filter((row): row is ControlReport => row !== null);
}

export function readServiceHealthReport(): Promise<ControlReport | null> {
    return readReport(serviceHealthSource);
}

// The existing App Service runs one instance. Serialize writes in its Node process,
// and atomically replace a source's file so readers cannot observe partial JSON.
let writeQueue: Promise<unknown> = Promise.resolve();
export function saveControlReport(report: ControlReport): Promise<boolean> {
    const task = writeQueue.then(async () => {
        if (!parseReport(report)) throw new Error("Invalid report");
        const previous = await readReport(report.sourceId);
        if (previous && Date.parse(previous.observedAt) >= Date.parse(report.observedAt)) return false;
        await mkdir(directory(), { recursive: true, mode: 0o700 });
        const temp = file(report.sourceId) + "." + randomUUID() + ".tmp";
        try {
            await writeFile(temp, JSON.stringify(report), { mode: 0o600, flag: "wx" });
            await rename(temp, file(report.sourceId));
            return true;
        } finally {
            await unlink(temp).catch(() => undefined);
        }
    });
    writeQueue = task.catch(() => undefined);
    return task;
}

// A receipt is updated only after an authenticated publish; it is separate
// from report freshness and does not invent a fresh observation.
const receipt = (id: SourceId) => join(directory(), "push-" + id + ".json");
export async function recordPushReceipt(id: SourceId): Promise<void> {
    await mkdir(directory(), {recursive:true,mode:0o700});
    const tmp = receipt(id) + "." + randomUUID() + ".tmp";
    try {
        await writeFile(tmp, JSON.stringify({receivedAt:new Date().toISOString()}), {mode:0o600,flag:"wx"});
        await rename(tmp, receipt(id));
    } finally {await unlink(tmp).catch(()=>undefined);}
}
async function pushBridge():Promise<BridgeResult> {
    const monitorSources = dashboardSources.filter(s=>s.id!=="agent-workflow");
    const checks=await Promise.all(monitorSources.map(async s=>{
        try {
            const row=JSON.parse(await readFile(receipt(s.id),"utf8"));
            const time=Date.parse(row.receivedAt);
            return Number.isFinite(time)&&time<=Date.now()&&Date.now()-time<3*3600000;
        }catch{return false;}
    }));
    const received=checks.filter(Boolean).length;
    return {state:received===monitorSources.length?"connected":received>0?"partial":"unavailable",checkedAt:new Date().toISOString(),received};
}
type BridgeState = "not-configured" | "connected" | "partial" | "unavailable";
interface BridgeResult { state: BridgeState; checkedAt: string | null; received: number }

let lastBridge: BridgeResult = { state: "not-configured", checkedAt: null, received: 0 };
let expiresAt = 0;
let working: Promise<BridgeResult> | undefined;

export function refreshBridge(): Promise<BridgeResult> {
    if(publisherConfigured())return pushBridge();
    if (working) return working;
    if (Date.now() < expiresAt) return Promise.resolve(lastBridge);
    working = (async () => {
        const repository = process.env.CONTROL_BRIDGE_REPO || "";
        const token = process.env.CONTROL_GITHUB_READ_TOKEN;
        if (!token || !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
            return { state: "not-configured", checkedAt: null, received: 0 } as BridgeResult;
        }
        // Only active approved monitor sources are read from this repository.
        // The local agent can publish directly using owner-authenticated POST.
        const monitorSources = dashboardSources.filter(source => source.id !== "agent-workflow");
        const results = await Promise.allSettled(monitorSources.map(async source => {
            const path = "control-center/" + source.id + ".json";
            const url = "https://api.github.com/repos/" + repository + "/contents/" + path + "?ref=control-center-feed";
            const response = await fetch(url, {
                headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github.raw+json", "X-GitHub-Api-Version": "2022-11-28" },
                cache: "no-store",
                redirect: "error",
                signal: AbortSignal.timeout(8000),
            });
            if (!response.ok) throw new Error("Bridge source unavailable");
            const raw = await response.text();
            if (raw.length > 12000) throw new Error("Bridge source too large");
            const report = parseReport(JSON.parse(raw));
            if (!report || report.sourceId !== source.id) throw new Error("Invalid bridge report");
            await saveControlReport(report);
        }));
        const received = results.filter(result => result.status === "fulfilled").length;
        return { state: received === monitorSources.length ? "connected" : received > 0 ? "partial" : "unavailable", checkedAt: new Date().toISOString(), received } as BridgeResult;
    })().then(result => {
        lastBridge = result;
        expiresAt = Date.now() + 5 * 60_000;
        return result;
    }).finally(() => { working = undefined; });
    return working;
}
