import Head from "next/head";
import { useCallback, useEffect, useState } from "react";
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
    bridge: { state: "not-configured" | "connected" | "partial" | "unavailable"; checkedAt: string | null; received: number };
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
    const [session, setSession] = useState<"checking" | "locked" | "denied" | "ready">("checking");
    const [error, setError] = useState("");
    const [games, setGames] = useState<{ playing: number; completed: number; quit: number } | null>(null);
    const [loadingGames, setLoadingGames] = useState(false);
    const [gamesError, setGamesError] = useState("");

    const refresh = useCallback(async () => {
        try {
            const response = await fetch("/api/control", { cache: "no-store" });
            if (response.status === 401 || response.status === 403) {
                setSession(response.status === 401 ? "locked" : "denied");
                setData(null);
                return;
            }
            if (!response.ok) throw new Error();
            setData(await response.json() as Dashboard);
            setSession("ready");
            setError("");
        } catch {
            setError("Connection unavailable. The dashboard may be showing old data.");
        }
    }, []);

    useEffect(() => { void refresh(); }, [refresh]);

    useEffect(() => {
        if (session !== "ready") return;
        const timer = setInterval(() => { void refresh(); }, 60000);
        return () => clearInterval(timer);
    }, [session, refresh]);

    async function loadGames() {
        setLoadingGames(true);
        setGamesError("");
        try {
            const response = await fetch("/api/control?games=1", { cache: "no-store" });
            if (!response.ok) throw new Error();
            setGames(await response.json());
        } catch {
            setGamesError("Game database unavailable; it may be resuming from auto-pause.");
        } finally {
            setLoadingGames(false);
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
                        <a className={styles.signOut} href="/.auth/logout?post_logout_redirect_uri=/">Sign out</a>
                    </div>}
                </header>
                {error && <p role="alert" className={styles.warning}>{error}</p>}
                {session === "checking" && <p>Connecting…</p>}
                {(session === "locked" || session === "denied") && (
                    <div className={styles.login}>
                        <h2>Private dashboard</h2>
                        <p>{session === "denied" ? "This Microsoft identity is not the configured owner." : "Sign in with the Microsoft account that owns this Azure application."}</p>
                        <a href="/.auth/login/aad?post_login_redirect_uri=/control">Sign in with Microsoft</a>
                    </div>
                )}
                {session === "ready" && data && <>
                    <p className={styles.muted}>Last retrieved {formatDate(data.checkedAt)} · Copenhagen · refreshes every minute</p>
                    {data.bridge.state !== "connected" && <p role="status" className={styles.warning}>{data.bridge.state === "not-configured" ? "Automation bridge awaits its read-only GitHub credential." : "Automation bridge coverage is incomplete. Latest stored reports remain visible."}</p>}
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
                                {games && <p>{games.playing} playing · {games.completed} completed · {games.quit} quit</p>}
                                {gamesError && <p role="alert" className={styles.warning}>{gamesError}</p>}
                                <button onClick={() => void loadGames()} disabled={loadingGames}>{loadingGames ? "Loading…" : "Load game counts"}</button> <p className={styles.muted}>SQL is queried only on request.</p>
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
