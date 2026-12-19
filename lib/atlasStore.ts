import { mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { parseAtlasEntries, type AtlasDraft, type AtlasEntry } from "./atlas";

const directory = () => process.env.CONTROL_STORE_DIR || "/home/data/control-center";
const file = () => join(directory(), "overview-v1.json");

export async function listAtlasEntries(): Promise<AtlasEntry[]> {
    try {
        const input = JSON.parse(await readFile(file(), "utf8"));
        const entries = parseAtlasEntries(input);
        if (!entries) throw new Error("Invalid stored overview");
        return entries;
    } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw error;
    }
}

let queue: Promise<unknown> = Promise.resolve();
export function saveAtlasEntry(draft: AtlasDraft, id?: string): Promise<AtlasEntry | null> {
    const task = queue.then(async () => {
        const entries = await listAtlasEntries();
        const previous = id ? entries.find(entry => entry.id === id) : undefined;
        if ((id && !previous) || (!id && entries.length >= 250) ||
            (draft.linkedTo && (draft.linkedTo === id || !entries.some(entry => entry.id === draft.linkedTo)))) return null;
        const now = new Date().toISOString();
        const entry = { ...draft, id: previous?.id ?? randomUUID(), createdAt: previous?.createdAt ?? now, updatedAt: now };
        const next = previous ? entries.map(item => item.id === entry.id ? entry : item) : [...entries, entry];
        await mkdir(directory(), { recursive: true, mode: 0o700 });
        const temp = file() + "." + randomUUID() + ".tmp";
        try {
            await writeFile(temp, JSON.stringify(next), { mode: 0o600, flag: "wx" });
            await rename(temp, file());
            return entry;
        } finally {
            await unlink(temp).catch(() => undefined);
        }
    });
    queue = task.catch(() => undefined);
    return task;
}
