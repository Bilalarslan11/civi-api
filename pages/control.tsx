import Head from "next/head";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import AtlasCanvas, { orbitNodes } from "../components/AtlasCanvas";
import AtlasConnections from "../components/AtlasConnections";
import { relationshipLinks, reportText, previewText, stateLabel, stateColor, sourcePriority, type MonitorSource } from "../lib/atlasProgress";
import { serviceTargets, serviceHealthStaleHours, type ControlReport } from "../lib/controlCenter";
import type { AtlasDraft, AtlasEntry, AtlasKind } from "../lib/atlas";
import styles from "../styles/control.module.css";

type Category = AtlasKind | "automations";
type Source = MonitorSource;
interface Dashboard {
    checkedAt: string;
    reportStoreAvailable: boolean;
    sources: Source[];
    bridge: { state: "not-configured" | "connected" | "partial" | "unavailable"; checkedAt: string | null; received: number };
    rankingSnapshot: string;
    serviceHealth?: {report:ControlReport|null; freshness:"fresh"|"stale"|"not-connected"};
}
const categories: Record<Category, { label: string; icon: string; color: string }> = {
    thoughts: {label:"Thoughts",icon:"🧠",color:"#f5a1f2"},
    goals: {label:"Goals",icon:"🎯",color:"#b5f878"},
    projects: {label:"Projects",icon:"🚀",color:"#a69aff"},
    automations: {label:"Automations",icon:"🤖",color:"#55e5ed"},
    decisions: {label:"Decisions",icon:"⚡",color:"#ffb66c"},
};
const formatDate = (value:string) => new Date(value).toLocaleString("en-GB",{timeZone:"Europe/Copenhagen",dateStyle:"medium",timeStyle:"short"});
const sourceIcons: Record<string,string> = {"game-companion":"🎮","deal-watch":"🧥","game-rankings":"🏆","event-watch":"🔔","portfolio-watch":"📈","agent-workflow":"🛠️"};
const sourceNames: Record<string,string> = {"game-companion":"WoW companion","deal-watch":"Coat watch","game-rankings":"Game rankings","event-watch":"WoW comments","portfolio-watch":"Portfolio watch","agent-workflow":"Local agents"};
const draftFor = (kind:AtlasKind):AtlasDraft => ({kind,title:"",detail:"",state:"active",linkedTo:null});
const active = (entry:AtlasEntry) => entry.state === "active";
const styleColor=(color:string) => ({"--accent":color} as CSSProperties);

export default function ControlCenter() {
    const [data,setData] = useState<Dashboard|null>(null);
    const [entries,setEntries] = useState<AtlasEntry[]>([]);
    const [overviewAvailable,setOverviewAvailable] = useState(false);
    const [session,setSession] = useState<"checking"|"locked"|"denied"|"ready">("checking");
    const [error,setError] = useState("");
    const [selection,setSelection] = useState<Category>("automations");
    const [editing,setEditing] = useState<AtlasEntry|null>(null);
    const [draft,setDraft] = useState<AtlasDraft|null>(null);
    const [includeInactive,setIncludeInactive] = useState(false);
    const [saving,setSaving] = useState(false);
    const [saveError,setSaveError] = useState("");
    const [refreshing,setRefreshing] = useState(false);
    const [games,setGames] = useState<{playing:number;completed:number;quit:number}|null>(null);
    const [gamesError,setGamesError] = useState("");
    const [loadingGames,setLoadingGames] = useState(false);
    const [mapView,setMapView] = useState<"universe"|"connections">("universe");
    const [focusedEntry,setFocusedEntry] = useState<string|null>(null);

    const refresh = useCallback(async () => {
        setRefreshing(true);
        try {
            const [reports,overview] = await Promise.allSettled([
                fetch("/api/control",{cache:"no-store"}),fetch("/api/control/overview",{cache:"no-store"})
            ]);
            const a = reports.status === "fulfilled" ? reports.value : null;
            const b = overview.status === "fulfilled" ? overview.value : null;
            if (a?.status===401 || a?.status===403 || b?.status===401 || b?.status===403) {
                setSession(a?.status===403||b?.status===403?"denied":"locked");
                setData(null);setEntries([]);setOverviewAvailable(false);return;
            }
            if (a?.ok) setData(await a.json());
            if (b?.ok) {const result = await b.json();setEntries(result.entries);setOverviewAvailable(true);}
            else setOverviewAvailable(false);
            if(a?.ok||b?.ok) setSession("ready");
            setError(!a?.ok||!b?.ok?"Some information could not be refreshed. Last loaded data is shown where available.":"");
        } catch {setError("Connection unavailable. Retry to load your private overview.");}
        finally {setRefreshing(false);}
    },[]);
    useEffect(()=>{void refresh();},[refresh]);
    useEffect(()=>{
        if(session!=="ready")return;
        const timer=window.setInterval(()=>{if(!document.hidden)void refresh();},60000);
        return ()=>window.clearInterval(timer);
    },[session,refresh]);

    const connected = data?.sources.filter(source=>source.report).length??0;
    const sortedSources = useMemo(()=>(data?.sources??[]).slice().sort((a,b)=>sourcePriority(a)-sourcePriority(b)),[data]);
    const issues = sortedSources.filter(source=>sourcePriority(source)===0).length;
    const alerts = sortedSources.filter(source=>sourcePriority(source)===1).length;
    const links = useMemo(()=>overviewAvailable?relationshipLinks(entries).filter(link=>!link.suggested):[],[entries,overviewAvailable]);
    const counts = useMemo(()=>({
        thoughts:entries.filter(e=>e.kind==="thoughts"&&active(e)).length,
        goals:entries.filter(e=>e.kind==="goals"&&active(e)).length,
        projects:entries.filter(e=>e.kind==="projects"&&active(e)).length,
        automations:data?.sources.length??0,
        decisions:entries.filter(e=>e.kind==="decisions"&&active(e)).length,
    }),[entries,data]);
    const visibleEntries = useMemo(()=>entries.filter(entry=>entry.kind===selection&&(includeInactive||active(entry)))
        .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)),[entries,selection,includeInactive]);
    const healthReport = data?.serviceHealth?.report;
    const healthFresh = !!healthReport && data?.serviceHealth?.freshness==="fresh" &&
        Date.now() - Date.parse(healthReport.observedAt) <= serviceHealthStaleHours*3600000;
    const healthChecks = healthReport?.checks ?? [];
    const healthyServices = healthFresh ? healthChecks.filter(c=>c.state==="ok").length : null;
    const selected = categories[selection];
    const isBridgeHealthy = data?.bridge.state === "connected";
    const autoConnected = data?.reportStoreAvailable ? connected+"/"+data.sources.length : "—";

    function choose(category:Category) {
        setSelection(category);setDraft(null);setEditing(null);setSaveError("");setIncludeInactive(false);setFocusedEntry(null);
    }
    function focus(entry:AtlasEntry) {
        choose(entry.kind);
        setFocusedEntry(entry.id);
        if(entry.state!=="active")setIncludeInactive(true);
    }
    useEffect(()=>{
        if(focusedEntry)document.getElementById("entry-"+focusedEntry)?.scrollIntoView({block:"nearest",behavior:"instant"});
    },[focusedEntry]);
    function create(kind:AtlasKind=selection==="automations"?"thoughts":selection) {
        setEditing(null);setDraft(draftFor(kind));setSaveError("");
    }
    function edit(entry:AtlasEntry) {
        setEditing(entry);setDraft({kind:entry.kind,title:entry.title,detail:entry.detail,state:entry.state,linkedTo:entry.linkedTo});setSaveError("");
    }
    async function persist(value:AtlasDraft,id?:string) {
        setSaving(true);setSaveError("");
        try {
            const response=await fetch("/api/control/overview",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...value,...(id?{id}:{})})});
            if(!response.ok)throw new Error();
            const {entry}=await response.json() as {entry:AtlasEntry};
            setEntries(old=>old.some(item=>item.id===entry.id)?old.map(item=>item.id===entry.id?entry:item):[...old,entry]);
            setSelection(entry.kind);setDraft(null);setEditing(null);setOverviewAvailable(true);
        } catch {setSaveError("Could not save your entry. Nothing was marked complete. Please retry.");}
        finally {setSaving(false);}
    }
    function submit(event:FormEvent) {event.preventDefault();if(draft?.title.trim())void persist(draft,editing?.id);}
    async function loadGames() {
        setLoadingGames(true);setGamesError("");
        try {
            const res=await fetch("/api/control?games=1",{cache:"no-store"});if(!res.ok)throw new Error();setGames(await res.json());
        }catch{setGamesError("Game database unavailable; it may be resuming from auto-pause.");}
        finally{setLoadingGames(false);}
    }

    return <main className={styles.shell}>
        <Head><title>Atlas — Zehai</title><meta name="robots" content="noindex, nofollow"/><meta name="theme-color" content="#080b14"/></Head>
        <div className={styles.frame}>
            <header className={styles.header}>
                <a className={styles.brand} href="/control" aria-label="Atlas home"><span className={styles.brandMark} aria-hidden="true">✳</span><strong>atlas<span>.</span></strong><span className={styles.brandSub}>ZEHAI</span></a>
                <div className={styles.headerRight}>
                    {session==="ready"&&<><span className={styles.secure}><i/>Private space</span><button className={styles.secondary} onClick={()=>void refresh()} disabled={refreshing}>{refreshing?"Syncing…":"↻ Refresh"}</button><a className={styles.signOut} href="/.auth/logout?post_logout_redirect_uri=/">Sign out</a></>}
                </div>
            </header>
            {session!=="ready" ? <section className={styles.login}>
                <div className={styles.loginOrb}>✳</div><h1>Your personal universe.</h1>
                {session==="checking" ? <><p>{error||"Connecting to your private space…"}</p>{error&&<button className={styles.primary} onClick={()=>void refresh()}>Retry</button>}</>:
                    <><p>{session==="denied"?"This Microsoft identity is not the configured owner.":"Sign in to enter your private command center."}</p><a className={styles.primary} href="/.auth/login/aad?post_login_redirect_uri=/control">Sign in with Microsoft</a></>}
            </section> : <>
                <div className={styles.intro}>
                    <div><h1>Overview<span>.</span></h1></div>
                    <div className={styles.summary}>
                        <div><span>Connected</span><strong>{autoConnected}</strong></div>
                        <div className={styles.attentionMetric}><span>Alerts</span><strong>{data?.reportStoreAvailable?alerts:"—"}</strong></div>
                        <div className={styles.attentionMetric}><span>Issues</span><strong>{data?.reportStoreAvailable?issues:"—"}</strong></div>
                    </div>
                </div>
                {error&&<p role="alert" className={styles.notice}>{error}</p>}
                {data&&!isBridgeHealthy&&<div className={styles.syncNotice}><span className={styles.statusDot}/><span>Report sync incomplete</span><button onClick={()=>choose("automations")}>Automations ↗</button></div>}
                <section className={styles.servicePanel} aria-label="Website and setup health">
                    <div className={styles.serviceHeader}>
                        <div><h2>🌐 Websites &amp; setups</h2><p>{healthReport ? `Checked ${formatDate(healthReport.observedAt)}` : "Waiting for first health check"}{healthReport&&!healthFresh?" · Outdated":""}</p></div>
                        <span className={styles.healthCount} data-state={healthyServices===serviceTargets.length?"ok":healthyServices===null?"unknown":"failed"}>{healthyServices===null?"—":healthyServices+"/"+serviceTargets.length+" passed"}</span>
                    </div>
                    <div className={styles.serviceGrid}>
                        {serviceTargets.map(target=>{
                            const check=healthChecks.find(row=>row.id===target.id);
                            const state=healthFresh?check?.state??"unknown":"unknown";
                            const okLabel=target.id==="azure-api"?"Connected":target.id.endsWith("-deploy")?"Deployed":"Reachable";
                            const label=!check?"Not checked":!healthFresh?"Outdated":({ok:okLabel,failed:"Issue",unknown:"Unknown",running:"Running"}[state]);
                            return <article className={styles.serviceItem} data-state={state} key={target.id}>
                                <div className={styles.serviceItemTop}><span aria-hidden="true">{target.icon}</span>{target.href?<a href={target.href} target="_blank" rel="noreferrer">{target.label} ↗</a>:<strong>{target.label}</strong>}</div>
                                <div className={styles.serviceState}><i/>{label}</div>
                                {check&&<p>{check.detail}{check.durationMs!==null?` · ${check.durationMs} ms`:""}</p>}
                            </article>;
                        })}
                    </div>
                    <div className={styles.serviceFooter}><span>🗄️ SQL database · {loadingGames?"Checking…":gamesError?"Check failed":games?"Last query succeeded":"On demand"}</span><button onClick={()=>void loadGames()} disabled={loadingGames}>Check SQL (may wake database)</button>{gamesError&&<span role="alert">{gamesError}</span>}</div>
                </section>
                <div className={styles.workspace}>
                    <section className={styles.mapCard} aria-label="Interactive mind map">
                        <div className={styles.mapHeader}><div><span className={styles.liveTag}><i/>YOUR MAP</span></div><div className={styles.mapControls}><button className={styles.mapToggle} aria-pressed={mapView==="connections"} onClick={()=>setMapView(view=>view==="universe"?"connections":"universe")} disabled={!overviewAvailable}>{mapView==="universe"?"🧠 Ideas & links":"✦ Universe"}</button><button className={styles.capture} onClick={()=>create("thoughts")} disabled={!overviewAvailable}>＋ Capture thought</button></div></div>
                        {mapView==="connections"?<AtlasConnections entries={overviewAvailable?entries:[]} links={links} selected={focusedEntry} onSelect={focus}/>:<div className={styles.mapStage}>
                            <AtlasCanvas selected={selection}/>
                            <div className={styles.centerLabel}><span>✦</span><b>YOU</b><small>ATLAS</small></div>
                            {orbitNodes.map(node=>{
                                const meta=categories[node.id];const current=selection===node.id;
                                const count=node.id==="automations"?(data?autoConnected:"—"):(overviewAvailable?counts[node.id]:"—");
                                return <button key={node.id} className={styles.node} data-active={current}
                                    style={{...styleColor(meta.color),left:node.x+"%",top:node.y+"%"}}
                                    onClick={()=>choose(node.id)} aria-pressed={current}>
                                    <span className={styles.nodeIcon}>{meta.icon}</span><span className={styles.nodeText}><b>{meta.label}</b><small>{count} {node.id==="automations"?"connected":"open"}</small></span>
                                </button>;
                            })}
                        </div>}
                        <div className={styles.mapFooter}><span><i/>Updated · {data?formatDate(data.checkedAt):"Awaiting update"}</span><span>Azure · private</span></div>
                    </section>
                    <section className={styles.detailCard} style={styleColor(selected.color)} aria-label={selected.label}>
                        <div className={styles.detailHeader}>
                            <div className={styles.categoryIcon}>{selected.icon}</div>
                            <div><h2>{selected.label}</h2></div>
                            {selection!=="automations"&&<button className={styles.addButton} onClick={()=>create()} disabled={!overviewAvailable} aria-label={"Add "+selection}>＋</button>}
                        </div>
                        <div className={styles.detailBody}>
                            {draft?<form className={styles.editor} onSubmit={submit}>
                                <div className={styles.editorTitle}><h3>{editing?"Edit entry":"Capture something"}</h3><button type="button" className={styles.textButton} onClick={()=>{setDraft(null);setEditing(null);setSaveError("");}}>Cancel</button></div>
                                <label>Category<select value={draft.kind} onChange={event=>setDraft({...draft,kind:event.target.value as AtlasKind})}>{(["thoughts","goals","projects","decisions"] as const).map(kind=><option key={kind} value={kind}>{categories[kind].label}</option>)}</select></label>
                                <label>Title<input autoFocus required maxLength={120} value={draft.title} placeholder="What is on your mind?" onChange={event=>setDraft({...draft,title:event.target.value})}/></label>
                                <label>Details<textarea maxLength={1500} rows={3} value={draft.detail} placeholder="Optional context" onChange={event=>setDraft({...draft,detail:event.target.value})}/></label>
                                <label>Link to another entry<select value={draft.linkedTo||""} onChange={event=>setDraft({...draft,linkedTo:event.target.value||null})}><option value="">No link</option>{entries.filter(entry=>entry.id!==editing?.id && active(entry)).map(entry=><option key={entry.id} value={entry.id}>{categories[entry.kind].icon} {entry.title}</option>)}</select></label>
                                <label>Status<select value={draft.state} onChange={event=>setDraft({...draft,state:event.target.value as AtlasDraft["state"]})}><option value="active">Open</option><option value="parked">Parked</option><option value="done">Done</option></select></label>
                                {saveError&&<p role="alert" className={styles.formError}>{saveError}</p>}
                                <button className={styles.primary} type="submit" disabled={saving||!draft.title.trim()}>{saving?"Saving…":"Save to Atlas"}</button>
                            </form>:selection==="automations"?<>
                                {data?.reportStoreAvailable?sortedSources.map(source=>{
                                    const preview=previewText(source);
                                    const full=reportText(source);
                                    return <article key={source.id} className={styles.entry}>
                                        <div className={styles.entryTop}><h3>{sourceIcons[source.id]||"🤖"} {sourceNames[source.id]||source.name}</h3><span data-state={stateColor(source)} className={styles.badge}>{stateLabel(source)}</span></div>
                                        {preview&&<p>{preview}</p>}
                                        <div className={styles.entryBottom}><small>{source.report?formatDate(source.report.observedAt):"—"}</small></div>
                                        {full&&full!==preview&&<details className={styles.reportContext}><summary>Details</summary><p>{full}</p></details>}
                                    </article>;
                                }):<p className={styles.empty}>Reports unavailable</p>}
                            </>:<>
                                {!overviewAvailable&&<p className={styles.empty}>Overview unavailable</p>}
                                {overviewAvailable&&<><div className={styles.entryFilters}><span>{visibleEntries.length} {includeInactive?"entries":"open"}</span><button onClick={()=>setIncludeInactive(value=>!value)} aria-pressed={includeInactive}>{includeInactive?"Open only":"Show all"}</button></div>
                                {visibleEntries.length===0&&<p className={styles.empty}>No {includeInactive?"entries":"open entries"} yet.</p>}
                                {visibleEntries.map(entry=>{
                                    const linked=entries.find(item=>item.id===entry.linkedTo);
                                    const projects=entry.kind==="goals"?entries.filter(item=>item.kind==="projects"&&item.linkedTo===entry.id&&item.state!=="parked"):[];
                                    return <article className={styles.entry} key={entry.id} id={"entry-"+entry.id} data-focused={focusedEntry===entry.id}><div className={styles.entryTop}><h3>{entry.title}</h3><button className={styles.textButton} onClick={()=>edit(entry)} aria-label={"Edit "+entry.title}>Edit ↗</button></div>
                                        {entry.detail&&<p>{entry.detail}</p>}
                                        {linked&&<button className={styles.linked} onClick={()=>focus(linked)}>{categories[linked.kind].icon} {linked.title} ↗</button>}
                                        {projects.length>0&&<div className={styles.entryBottom}><small>{projects.filter(project=>project.state==="done").length}/{projects.length} projects done</small></div>}
                                        {entry.state==="active"&&<div className={styles.entryBottom}><small>Open</small><button className={styles.done} disabled={saving} onClick={()=>void persist({kind:entry.kind,title:entry.title,detail:entry.detail,state:"done",linkedTo:entry.linkedTo},entry.id)}>✓ Done</button></div>}
                                        {entry.state!=="active"&&<small>{entry.state==="parked"?"Parked":"Done"}</small>}
                                    </article>;
                                })}
                                {saveError&&<p role="alert" className={styles.formError}>{saveError}</p>}
                                </>}
                                {selection==="projects"&&<div className={styles.projectLinks}><h3 className={styles.sectionLabel}>EXISTING SERVICES</h3><a href="https://zehai.dk/games" target="_blank" rel="noreferrer">Game rankings ↗</a><a href="https://zehai.dk/gaming" target="_blank" rel="noreferrer">Game library ↗</a><button onClick={()=>void loadGames()} disabled={loadingGames}>{loadingGames?"Loading…":"Load game counts"}</button>{games&&<p>{games.playing} playing · {games.completed} completed · {games.quit} quit</p>}{gamesError&&<p role="alert">{gamesError}</p>}</div>}
                            </>}
                        </div>
                    </section>
                </div>
                <footer className={styles.footer}><span>🔒 Private · Azure</span></footer>
            </>}
        </div>
    </main>;
}
