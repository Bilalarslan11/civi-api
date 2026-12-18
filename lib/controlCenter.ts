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

/** Trust this header only behind App Service's enabled, required Easy Auth middleware. */
export function isControlOwner(header: unknown, configuredPrincipal: string | undefined): boolean {
    const guid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
    const pattern = new RegExp("^" + guid + "/" + guid + "$", "i");
    if (typeof header !== "string" || header.length > 32768 || !configuredPrincipal || !pattern.test(configuredPrincipal)) return false;
    try {
        const principal = JSON.parse(Buffer.from(header, "base64").toString("utf8"));
        if (principal.auth_typ !== "aad" || !Array.isArray(principal.claims)) return false;
        const claim = (names: string[]) => {
            const values = principal.claims.filter((c: unknown) => {
                if (!c || typeof c !== "object") return false;
                const record = c as Record<string, unknown>;
                return typeof record.typ === "string" && names.includes(record.typ) && typeof record.val === "string";
            }).map((c: { val: string }) => c.val.toLowerCase());
            const unique = [...new Set(values)];
            return unique.length === 1 ? unique[0] : null;
        };
        const tenant = claim(["tid", "http://schemas.microsoft.com/identity/claims/tenantid"]);
        const owner = claim(["oid", "http://schemas.microsoft.com/identity/claims/objectidentifier"]);
        return tenant !== null && owner !== null && tenant + "/" + owner === configuredPrincipal.toLowerCase();
    } catch { return false; }
}

export function parseReport(body: unknown, now = Date.now()): ControlReport | null {
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const b = body as Record<string, unknown>;
    const source = sources.find(item => item.id === b.sourceId);
    if (!source || typeof b.status !== "string" || !["ok", "quiet", "action", "blocked"].includes(b.status)) return null;
    if (typeof b.observedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(b.observedAt)) return null;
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
