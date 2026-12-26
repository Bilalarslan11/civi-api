export const sources = [
    { id: "game-companion", name: "Game companion", area: "Gaming", staleHours: 30 },
    { id: "deal-watch", name: "Deal watch", area: "Personal", staleHours: 30 },
    { id: "game-rankings", name: "Game rankings", area: "Gaming", staleHours: 24 * 35 },
    { id: "event-watch", name: "Event watch", area: "Gaming", staleHours: 3 },
    { id: "portfolio-watch", name: "Portfolio watch", area: "Finance", staleHours: 30 },
    { id: "agent-workflow", name: "Agent workflow", area: "Development", staleHours: 30 },
] as const;

// Keep retired sources valid for historical reports and publisher compatibility.
export const dashboardSources = sources.filter(source => source.id !== "deal-watch");

// Independently checked resources; track separately from automation connections.
export const serviceTargets = [
    { id:"homepage", label:"Zehai", icon:"🌐", href:"https://zehai.dk/" },
    { id:"rankings-page", label:"Games", icon:"🏆", href:"https://zehai.dk/games" },
    { id:"library-page", label:"Gaming", icon:"🎮", href:"https://zehai.dk/gaming" },
    { id:"azure-api", label:"Azure API / Atlas", icon:"☁️", href:null },
    { id:"website-deploy", label:"Website deployment", icon:"🚀", href:"https://github.com/Bilalarslan11/Bilalarslan11.github.io/actions" },
    { id:"api-deploy", label:"API deployment", icon:"🚀", href:"https://github.com/Bilalarslan11/civi-api/actions" },
] as const;
export type ServiceId = typeof serviceTargets[number]["id"];
export type ServiceState = "ok" | "failed" | "unknown" | "running";
export interface ServiceCheck {
    id: ServiceId;
    state: ServiceState;
    detail: string;
    httpStatus: number | null;
    durationMs: number | null;
}
export const serviceHealthSource = "service-health" as const;
export const serviceHealthStaleHours = 3;
export type SourceId = typeof sources[number]["id"] | typeof serviceHealthSource;
export type ReportStatus = "ok" | "quiet" | "action" | "blocked";

export interface ControlReport {
    sourceId: SourceId;
    status: ReportStatus;
    observedAt: string;
    summary: string;
    action: string | null;
    checks?: ServiceCheck[];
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

function parseServiceChecks(input: unknown): ServiceCheck[] | null {
    if (!Array.isArray(input) || input.length !== serviceTargets.length) return null;
    const checks: ServiceCheck[] = [];
    for (const raw of input) {
        if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
        const row = raw as Record<string, unknown>;
        const target = serviceTargets.find(t => t.id === row.id);
        if (!target || checks.some(x => x.id === target.id) ||
            !["ok", "failed", "unknown", "running"].includes(String(row.state)) ||
            typeof row.detail !== "string" || !row.detail.trim() || row.detail.length > 200 ||
            !(row.httpStatus === null || (Number.isInteger(row.httpStatus) && Number(row.httpStatus) >= 100 && Number(row.httpStatus) <= 599)) ||
            !(row.durationMs === null || (Number.isInteger(row.durationMs) && Number(row.durationMs) >= 0 && Number(row.durationMs) <= 120000))) return null;
        checks.push({ id:target.id, state:row.state as ServiceState, detail:row.detail.trim(),
            httpStatus:row.httpStatus as number|null, durationMs:row.durationMs as number|null });
    }
    return checks;
}

export function parseReport(body: unknown, now = Date.now()): ControlReport | null {
    if (!body || typeof body !== "object" || Array.isArray(body)) return null;
    const b = body as Record<string, unknown>;
    const source = sources.find(item => item.id === b.sourceId);
    if ((!source && b.sourceId !== serviceHealthSource) || typeof b.status !== "string" || !["ok", "quiet", "action", "blocked"].includes(b.status)) return null;
    if (typeof b.observedAt !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}:\d{2})$/.test(b.observedAt)) return null;
    const millis = Date.parse(b.observedAt);
    if (!Number.isFinite(millis) || millis > now + 5 * 60_000) return null;
    if (typeof b.summary !== "string" || !b.summary.trim() || b.summary.length > 2000) return null;
    if (b.action != null && (typeof b.action !== "string" || b.action.length > 500)) return null;
    const checks = b.sourceId === serviceHealthSource ? parseServiceChecks(b.checks) : null;
    if (b.sourceId === serviceHealthSource && (!checks || b.action != null ||
        b.status !== (checks.every(check=>check.state==="ok") ? "ok" : "blocked"))) return null;
    if (source && b.checks != null) return null;
    return {
        sourceId: source?.id ?? serviceHealthSource,
        status: b.status as ReportStatus,
        observedAt: new Date(millis).toISOString(),
        summary: b.summary.trim(),
        action: typeof b.action === "string" ? b.action.trim() || null : null,
        ...(checks ? { checks } : {}),
    };
}

export function freshness(report: ControlReport | undefined, staleHours: number, now = Date.now()): "not-connected" | "stale" | "fresh" {
    if (!report) return "not-connected";
    const timestamp = Date.parse(report.observedAt);
    return !Number.isFinite(timestamp) || now - timestamp > staleHours * 3600000 ? "stale" : "fresh";
}
