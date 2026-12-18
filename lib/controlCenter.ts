import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SESSION_COOKIE = "__Secure-control_center";
export const SESSION_SECONDS = 12 * 60 * 60;

export const sources = [
    { id: "game-companion", name: "Game companion", area: "Gaming", staleHours: 30 },
    { id: "deal-watch", name: "Deal watch", area: "Personal", staleHours: 30 },
    { id: "game-rankings", name: "Game rankings", area: "Gaming", staleHours: 24 * 35 },
    { id: "event-watch", name: "Event watch", area: "Gaming", staleHours: 3 },
    { id: "portfolio-watch", name: "Portfolio watch", area: "Finance", staleHours: 30 },
    { id: "agent-workflow", name: "Agent workflow", area: "Development", staleHours: 30 },
] as const;

export type SourceId = typeof sources[number]["id"];
export type ReportStatus = "ok" | "quiet" | "action" | "blocked";

export interface ControlReport {
    sourceId: SourceId;
    status: ReportStatus;
    observedAt: string;
    summary: string;
    action: string | null;
}

function safeEqual(a: string, b: string): boolean {
    const hash = (value: string) => createHash("sha256").update(value).digest();
    return timingSafeEqual(hash(a), hash(b));
}

function configuredKey(value: string | undefined): value is string {
    return typeof value === "string" && value.length >= 32;
}

export function acceptsKey(candidate: unknown, configured: string | undefined): boolean {
    return configuredKey(configured) && typeof candidate === "string" && safeEqual(candidate, configured);
}

export function acceptsIngestKey(candidate: unknown, writeKey: string | undefined, viewKey: string | undefined): boolean {
    return configuredKey(viewKey) && configuredKey(writeKey) && !safeEqual(viewKey, writeKey) && acceptsKey(candidate, writeKey);
}

export function createSession(key: string, now = Date.now()): string {
    const expires = String(Math.floor(now / 1000) + SESSION_SECONDS);
    const signature = createHmac("sha256", key).update("control-center:" + expires).digest("base64url");
    return expires + "." + signature;
}

export function validSession(token: unknown, key: string | undefined, now = Date.now()): boolean {
    if (!configuredKey(key) || typeof token !== "string") return false;
    const match = /^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token);
    if (!match) return false;
    const expires = Number(match[1]);
    const current = Math.floor(now / 1000);
    if (expires <= current || expires > current + SESSION_SECONDS) return false;
    const expected = createHmac("sha256", key).update("control-center:" + match[1]).digest("base64url");
    return safeEqual(match[2], expected);
}

export function parseReport(body: unknown, now = Date.now()): ControlReport | null {
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const b = body as Record<string, unknown>;
    const source = sources.find(item => item.id === b.sourceId);
    if (!source || typeof b.status !== "string" || !["ok", "quiet", "action", "blocked"].includes(b.status)) return null;
    if (typeof b.observedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(b.observedAt)) return null;
    const millis = Date.parse(b.observedAt);
    if (!Number.isFinite(millis) || millis > now + 5 * 60_000) return null;
    if (typeof b.summary !== "string" || !b.summary.trim() || b.summary.length > 2000) return null;
    if (b.action != null && (typeof b.action !== "string" || b.action.length > 500)) return null;
    return {
        sourceId: source.id,
        status: b.status as ReportStatus,
        observedAt: new Date(millis).toISOString(),
        summary: b.summary.trim(),
        action: typeof b.action === "string" ? b.action.trim() || null : null,
    };
}

export function freshness(report: ControlReport | undefined, staleHours: number, now = Date.now()): "not-connected" | "stale" | "fresh" {
    if (!report) return "not-connected";
    const timestamp = Date.parse(report.observedAt);
    return !Number.isFinite(timestamp) || now - timestamp > staleHours * 3600000 ? "stale" : "fresh";
}
