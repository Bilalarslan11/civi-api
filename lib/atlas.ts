export const atlasKinds = ["thoughts", "goals", "projects", "decisions"] as const;
export type AtlasKind = typeof atlasKinds[number];
export type AtlasState = "active" | "parked" | "done";
export interface AtlasEntry {
    id: string;
    kind: AtlasKind;
    title: string;
    detail: string;
    state: AtlasState;
    linkedTo: string | null;
    createdAt: string;
    updatedAt: string;
}
export interface AtlasDraft {
    kind: AtlasKind;
    title: string;
    detail: string;
    state: AtlasState;
    linkedTo: string | null;
}
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseAtlasDraft(input: unknown): AtlasDraft | null {
    if (!input || typeof input !== "object" || Array.isArray(input)) return null;
    const value = input as Record<string, unknown>;
    if (!atlasKinds.includes(value.kind as AtlasKind) || !["active", "parked", "done"].includes(String(value.state))) return null;
    if (typeof value.title !== "string" || !value.title.trim() || value.title.length > 120 || typeof value.detail !== "string" || value.detail.length > 1500) return null;
    if (value.linkedTo != null && (typeof value.linkedTo !== "string" || !uuid.test(value.linkedTo))) return null;
    return { kind: value.kind as AtlasKind, title: value.title.trim(), detail: value.detail.trim(),
        state: value.state as AtlasState, linkedTo: (value.linkedTo as string | null) ?? null };
}

export function parseAtlasEntry(input: unknown): AtlasEntry | null {
    const draft = parseAtlasDraft(input);
    if (!draft || !input || typeof input !== "object") return null;
    const value = input as Record<string, unknown>;
    if (typeof value.id !== "string" || !uuid.test(value.id) || typeof value.createdAt !== "string" || typeof value.updatedAt !== "string" ||
        !Number.isFinite(Date.parse(value.createdAt)) || !Number.isFinite(Date.parse(value.updatedAt))) return null;
    return { ...draft, id: value.id, createdAt: value.createdAt, updatedAt: value.updatedAt };
}

export function parseAtlasEntries(input: unknown): AtlasEntry[] | null {
    if (!Array.isArray(input) || input.length > 250) return null;
    const items = input.map(parseAtlasEntry);
    if (items.some(item => !item)) return null;
    const entries = items as AtlasEntry[];
    const ids = new Set(entries.map(entry => entry.id));
    if (ids.size !== entries.length || entries.some(entry => entry.linkedTo && (!ids.has(entry.linkedTo) || entry.linkedTo === entry.id))) return null;
    return entries;
}
