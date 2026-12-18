import Head from "next/head";
import { useCallback, useEffect, useState, useRef, type FormEvent } from "react";
import type { ControlReport } from "../lib/controlCenter";
import styles from "../styles/control.module.css";

type Freshness = "fresh" | "stale" | "not-connected";

interface Source {
    id: string;
    name: string;
    area: string;
    staleHours: number;
    report: ControlReport | null;
    freshness: Freshness;
}

interface Dashboard {
    checkedAt: string;
    reportStoreAvailable: boolean;
    sources: Source[];
    games: { playing: number; completed: number; quit: number } | null;
    rankingSnapshot: string;
}

const stateLabel = (source: Source) => {
    if (source.freshness === "not-connected") return "Not connected";
    if (source.freshness === "stale") return "Stale";
    return { ok: "Completed", quiet: "No changes", action: "Action needed", blocked: "Blocked" }[source.report!.status];
};

const stateColor = (source: Source) =>
    source.freshness !== "fresh" ? source.freshness : source.report!.status;

const formatDate = (value: string) => new Date(value).toLocaleString("en-GB", { timeZone: "Europe/Copenhagen", dateStyle: "medium", timeStyle: "short" });

export default function ControlCenter() {
    const [data, setData] = useState<Dashboard | null>(null);
    const [session, setSession] = useState<"checking" | "locked" | "ready">("checking");
    const [key, setKey] = useState("");
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const generation = useRef(0);

    const refresh = useCallback(async () => {
        const current = generation.current;
        try {
            const response = await fetch("/api/control", { cache: "no-store" });
            if (current !== generation.current) return;
            if (response.status === 401) {
                setSession("locked");
                setData(null);
                return;
            }
            if (!response.ok) throw new Error("The control center is temporarily unavailable.");
            const result = await response.json() as Dashboard;
            if (current !== generation.current) return;
            setData(result);
            setSession("ready");
            setError("");
        } catch {
            if (current !== generation.current) return;
            setError("Connection unavailable. The dashboard may be showing old data.");
            setSession(previous => previous === "checking" ? "locked" : previous);
        }
    }, []);

    useEffect(() => { void refresh(); }, [refresh]);

    useEffect(() => {
        if (session !== "ready") return;
        const timer = setInterval(() => { void refresh(); }, 60000);
        return () => clearInterval(timer);
    }, [session, refresh]);

    async function signIn(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setLoading(true);
        setError("");
        try {
            const response = await fetch("/api/control/session", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ key }),
            });
            if (!response.ok) throw new Error(response.status === 503 ? "The Azure access key is not configured." : "Access denied. Check your key.");
            setKey("");
            await refresh();
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Sign-in failed.");
        } finally {
            setLoading(false);
        }
    }

    async function signOut() {
        try {
            const response = await fetch("/api/control/session", { method: "DELETE" });
            if (!response.ok) throw new Error();
            generation.current++;
            setData(null);
            setSession("locked");
            setError("");
        } catch {
            setError("Sign-out failed. Try again.");
        }
    }

    const attention = data?.sources.filter(source => source.report && (
        source.report.status === "action" || source.report.status === "blocked"
    )) ?? [];
    const connected = data?.sources.filter(source => source.report).length ?? 0;
    const stale = data?.sources.filter(source => source.freshness === "stale").length ?? 0;

    return (
        <main className={styles.shell}>
            <Head><title>Control center</title><meta name="robots" content="noindex, nofollow" /></Head>
            <div className={styles.frame}>
                <header className={styles.header}>
                    <div><p className={styles.eyebrow}>ZEHAI</p><h1>Control center</h1></div>
                    {session === "ready" && <div className={styles.controls}>
                        <button onClick={() => void refresh()}>Refresh</button>
                        <button onClick={() => void signOut()}>Sign out</button>
                    </div>}
                </header>
                {error && <p role="alert" className={styles.warning}>{error}</p>}
                {session === "checking" && <p>Connecting…</p>}
                {session === "locked" && (
                    <form className={styles.login} onSubmit={signIn}>
                        <h2>Private dashboard</h2>
                        <label htmlFor="access-key">Access key</label>
                        <input id="access-key" type="password" autoComplete="current-password" value={key} onChange={event => setKey(event.target.value)} required />
                        <button type="submit" disabled={loading}>{loading ? "Signing in…" : "Sign in"}</button>
                    </form>
                )}
                {session === "ready" && data && <>
                    <p className={styles.muted}>Last retrieved {formatDate(data.checkedAt)} · Copenhagen · refreshes every minute</p>
                    {!data.reportStoreAvailable && <p role="alert" className={styles.warning}>Report store unavailable. Source states below cannot be verified.</p>}
                    <div className={styles.metrics}>
                        <div><span>Needs attention</span><strong>{data.reportStoreAvailable ? attention.length : "—"}</strong></div>
                        <div><span>Connected sources</span><strong>{data.reportStoreAvailable ? connected + "/" + data.sources.length : "—"}</strong></div>
                        <div><span>Stale reports</span><strong>{data.reportStoreAvailable ? stale : "—"}</strong></div>
                    </div>
                    <section className={styles.section}>
                        <h2>Attention inbox</h2>
                        {!data.reportStoreAvailable ? <p className={styles.muted}>Unavailable until the report store reconnects.</p> :
                            attention.length === 0 ? <p className={styles.muted}>{connected === 0 ? "No automation reports connected yet." : "No action or blocked reports in the connected feed."}</p> :
                            <div className={styles.list}>{attention.map(source => (
                                <article key={source.id} className={styles.ticket}>
                                    <div className={styles.row}><h3>{source.name}</h3><span data-state={stateColor(source)} className={styles.badge}>{stateLabel(source)}</span></div>
                                    <p>{source.report!.action || source.report!.summary}</p>
                                    <small>{formatDate(source.report!.observedAt)} · {source.report!.status}</small>
                                </article>
                            ))}</div>}
                    </section>
                    <section className={styles.section}>
                        <h2>Automations</h2>
                        <div className={styles.grid}>
                            {data.sources.map(source => (
                                <article key={source.id} className={styles.card}>
                                    <p className={styles.muted}>{source.area}</p>
                                    <div className={styles.row}><h3>{source.name}</h3><span data-state={stateColor(source)} className={styles.badge}>{data.reportStoreAvailable ? stateLabel(source) : "Unavailable"}</span></div>
                                    <p>{data.reportStoreAvailable ? (source.report?.summary ?? "Waiting for the first authenticated report.") : "The report store is unavailable."}</p>
                                    {source.report && <small>{formatDate(source.report.observedAt)}</small>}
                                </article>
                            ))}
                        </div>
                    </section>
                    <section className={styles.section}>
                        <h2>Existing services</h2>
                        <div className={styles.grid}>
                            <article className={styles.card}><h3>Game library</h3>
                                {data.games ? <p>{data.games.playing} playing · {data.games.completed} completed · {data.games.quit} quit</p> : <p className={styles.warning}>Azure SQL data unavailable</p>}
                                <a href="https://zehai.dk/gaming" target="_blank" rel="noreferrer">Open library ↗</a>
                            </article>
                            <article className={styles.card}><h3>Consensus rankings</h3><p>{data.rankingSnapshot}</p>
                                <a href="https://zehai.dk/games" target="_blank" rel="noreferrer">Open rankings ↗</a>
                            </article>
                        </div>
                    </section>
                </>}
            </div>
        </main>
    );
}
