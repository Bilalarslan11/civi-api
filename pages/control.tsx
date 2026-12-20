import Head from "next/head";
import { useCallback, useEffect, useMemo, useState, type CSSProperties, type FormEvent } from "react";
import AtlasCanvas, { orbitNodes } from "../components/AtlasCanvas";
import AtlasConnections from "../components/AtlasConnections";
import { goalPlan, relationshipLinks, triage, type MonitorSource, type Milestone } from "../lib/atlasProgress";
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
}
const categories: Record<Category, { label: string; icon: string; description: string; color: string }> = {
    thoughts: {label:"Thoughts",icon:"🧠",description:"Ideas, questions, and things on your mind.",color:"#f5a1f2"},
    goals: {label:"Goals",icon:"🎯",description:"The outcomes you are working toward.",color:"#b5f878"},
    projects: {label:"Projects",icon:"◈",description:"The work that brings goals into reality.",color:"#a69aff"},
    automations: {label:"Automations",icon:"🤖",description:"Work delegated to your agents and monitors.",color:"#55e5ed"},
    decisions: {label:"Decisions",icon:"⚡",description:"The few things that actually need you.",color:"#ffb66c"},
};
const formatDate = (value:string) => new Date(value).toLocaleString("en-GB",{timeZone:"Europe/Copenhagen",dateStyle:"medium",timeStyle:"short"});
const stateLabel = (source:Source) => source.freshness === "not-connected" ? "Not connected" : source.freshness === "stale" ? "Stale" : ({ok:"Completed",quiet:"No changes",action:"Action needed",blocked:"Blocked"}[source.report!.status]);
const stateColor = (source:Source) => source.freshness === "fresh" ? source.report!.status : source.freshness;
const draftFor = (kind:AtlasKind):AtlasDraft => ({kind,title:"",detail:"",state:"active",linkedTo:null});
const active = (entry:AtlasEntry) => entry.state === "active";
const styleColor=(color:string) => ({"--accent":color} as CSSProperties);

export default function ControlCenter() {
    const [data,setData] = useState<Dashboard|null>(null);
    const [entries,setEntries] = useState<AtlasEntry[]>([]);
    const [overviewAvailable,setOverviewAvailable] = useState(false);
    const [session,setSession] = useState<"checking"|"locked"|"denied"|"ready">("checking");
    const [error,setError] = useState("");
    const [selection,setSelection] = useState<Category>("decisions");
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
    const [reviewing,setReviewing] = useState<string|null>(null);
    const [reviewError,setReviewError] = useState("");
    const [showReviewed,setShowReviewed] = useState(false);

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
    const {decisions:attention,issues,reviewed} = useMemo(()=>triage(data?.sources??[],!!data?.reportStoreAvailable),[data]);
    const links = useMemo(()=>overviewAvailable?relationshipLinks(entries):[],[entries,overviewAvailable]);
    const counts = useMemo(()=>({
        thoughts:entries.filter(e=>e.kind==="thoughts"&&active(e)).length,
        goals:entries.filter(e=>e.kind==="goals"&&active(e)).length,
        projects:entries.filter(e=>e.kind==="projects"&&active(e)).length,
        automations:data?.sources.length??0,
        decisions:entries.filter(e=>e.kind==="decisions"&&active(e)).length+attention.length,
    }),[entries,data,attention]);
    const visibleEntries = useMemo(()=>entries.filter(entry=>entry.kind===selection&&(includeInactive||active(entry)))
        .sort((a,b)=>Date.parse(b.updatedAt)-Date.parse(a.updatedAt)),[entries,selection,includeInactive]);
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
    function runMilestone(item:Milestone,goal:AtlasEntry) {
        if(item.target==="map"){setMapView("connections");return;}
        if(item.target==="automations"||item.target==="decisions"){choose(item.target);return;}
        if(item.target==="link"&&item.entryId){
            const thought=entries.find(e=>e.id===item.entryId);
            if(!thought)return;
            choose(thought.kind);
            edit(thought);
            const suggestion=links.find(l=>l.from===thought.id&&l.suggested);
            if(suggestion)setDraft(old=>old?{...old,linkedTo:suggestion.to}:old);
            return;
        }
        if(item.target==="project"){
            const project=entries.find(e=>e.id===item.entryId);
            if(project){focus(project);return;}
            choose("projects");setDraft({...draftFor("projects"),linkedTo:goal.id});
        }
    }
    async function review(source:Source) {
        if(!source.report)return;
        setReviewing(source.id);setReviewError("");
        try {
            const response=await fetch("/api/control/review",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({sourceId:source.id,observedAt:source.report.observedAt})});
            if(!response.ok)throw new Error();
            setData(old=>old?{...old,sources:old.sources.map(item=>item.id===source.id&&item.report?.observedAt===source.report?.observedAt?{...item,reviewed:true}:item)}:old);
            await refresh();
        } catch {setReviewError("Could not save your review. Refresh and retry.");}
        finally {setReviewing(null);}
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
                    <div><p className={styles.overline}>YOUR PERSONAL COMMAND CENTER</p><h1>Your universe<span>.</span></h1><p className={styles.subtitle}>One place for your thoughts, ambitions and delegated work.</p></div>
                    <div className={styles.summary}>
                        <div><span>Active goals</span><strong>{overviewAvailable?counts.goals:"—"}</strong></div>
                        <div><span>Connected</span><strong>{autoConnected}</strong></div>
                        <div className={styles.attentionMetric}><span>Needs your decision</span><strong>{data?.reportStoreAvailable&&overviewAvailable?counts.decisions:"—"}</strong></div>
                    </div>
                </div>
                {error&&<p role="alert" className={styles.notice}>{error}</p>}
                {data&&!isBridgeHealthy&&<div className={styles.syncNotice}><span className={styles.statusDot}/><span><b>Automatic report sync incomplete.</b> Stored reports remain visible; absence of reports does not mean all clear.</span><button onClick={()=>choose("automations")}>Inspect ↗</button></div>}
                <div className={styles.workspace}>
                    <section className={styles.mapCard} aria-label="Interactive mind map">
                        <div className={styles.mapHeader}><div><span className={styles.liveTag}><i/>YOUR MAP</span><p>{mapView==="universe"?"Select a constellation to focus.":"Explore individual entries and their relationships."}</p></div><div className={styles.mapControls}><button className={styles.mapToggle} aria-pressed={mapView==="connections"} onClick={()=>setMapView(view=>view==="universe"?"connections":"universe")} disabled={!overviewAvailable}>{mapView==="universe"?"🧠 Ideas & links":"✦ Universe"}</button><button className={styles.capture} onClick={()=>create("thoughts")} disabled={!overviewAvailable}>＋ Capture thought</button></div></div>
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
                        <div className={styles.mapFooter}><span><i/>Live overview · {data?formatDate(data.checkedAt):"Awaiting update"}</span><span>Azure · private</span></div>
                    </section>
                    <section className={styles.detailCard} style={styleColor(selected.color)} aria-label={selected.label}>
                        <div className={styles.detailHeader}>
                            <div className={styles.categoryIcon}>{selected.icon}</div>
                            <div><h2>{selected.label}</h2><p>{selected.description}</p></div>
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
                                <div className={styles.feedStatus}><strong>{autoConnected}</strong><div><b>Connected sources</b><p>{issues.length} system issues · {isBridgeHealthy?"Sync healthy":"Sync needs attention"}</p></div></div>
                                {data?.sources.map(source=><article key={source.id} className={styles.entry}><div className={styles.entryTop}><h3>{source.name}</h3><span data-state={stateColor(source)} className={styles.badge}>{data.reportStoreAvailable?stateLabel(source):"Unavailable"}</span></div><p>{source.report?.summary||"Waiting for an authenticated report."}</p>{source.report&&<small>{formatDate(source.report.observedAt)}</small>}</article>)}
                                {!data&&<p className={styles.empty}>Automation reports are unavailable.</p>}
                            </>:<>
                                {!overviewAvailable&&<p className={styles.empty}>Overview storage is unavailable. Entries cannot be verified or changed.</p>}
                                {selection==="decisions"&&<>
                                    {issues.length>0&&<button className={styles.systemIssue} onClick={()=>choose("automations")}>⚙ {issues.length} automation health {issues.length===1?"issue":"issues"} — inspect separately ↗</button>}
                                    {data?.reportStoreAvailable&&<div className={styles.autoDecisions}>
                                        <h3 className={styles.sectionLabel}>FROM AUTOMATIONS · {attention.length} TO REVIEW</h3>
                                        {attention.length===0&&<p className={styles.empty}>No new owner decisions reported.</p>}
                                        {attention.map(source=><article key={source.id} className={styles.entry}><div className={styles.entryTop}><h3>{source.name}</h3><span data-state="action" className={styles.badge}>Your decision</span></div><p>{source.report!.action||source.report!.summary}</p><details className={styles.reportContext}><summary>Report context</summary><p>{source.report!.summary}</p></details><div className={styles.entryBottom}><small>{formatDate(source.report!.observedAt)}</small><button className={styles.done} onClick={()=>void review(source)} disabled={reviewing!==null}>{reviewing===source.id?"Saving…":"✓ Reviewed"}</button></div></article>)}
                                        {reviewError&&<p role="alert" className={styles.formError}>{reviewError}</p>}
                                        {reviewed.length>0&&<><button className={styles.textButton} onClick={()=>setShowReviewed(v=>!v)}>{showReviewed?"Hide":"Show"} {reviewed.length} reviewed</button>{showReviewed&&reviewed.map(source=><article key={source.id} className={styles.entry}><div className={styles.entryTop}><h3>{source.name}</h3><span className={styles.badge}>Reviewed</span></div><p>{source.report!.action||source.report!.summary}</p><small>Reopens if the report changes.</small></article>)}</>}
                                    </div>}
                                </>}
                                {selection==="decisions"&&data&&connected===0&&<p className={styles.inlineNotice}>No monitor reports are connected yet. Automation decisions cannot be verified.</p>}
                                {overviewAvailable&&<><div className={styles.entryFilters}><span>{visibleEntries.length} {includeInactive?"entries":"open"}</span><button onClick={()=>setIncludeInactive(value=>!value)} aria-pressed={includeInactive}>{includeInactive?"Open only":"Show all"}</button></div>
                                {visibleEntries.length===0&&<p className={styles.empty}>No {includeInactive?"entries":"open entries"} yet.</p>}
                                {visibleEntries.map(entry=>{
                                    const linked=entries.find(item=>item.id===entry.linkedTo);
                                    const suggestion=links.find(link=>link.from===entry.id&&link.suggested);
                                    const suggested=entries.find(item=>item.id===suggestion?.to);
                                    const plan=entry.kind==="goals"?goalPlan(entry,entries,data?.sources??[],!!data?.reportStoreAvailable,overviewAvailable):null;
                                    return <article className={styles.entry+(plan?" "+styles.goalCard:"")} key={entry.id} id={"entry-"+entry.id} data-focused={focusedEntry===entry.id}><div className={styles.entryTop}><h3>{entry.title}</h3><button className={styles.textButton} onClick={()=>edit(entry)} aria-label={"Edit "+entry.title}>Edit ↗</button></div>
                                        {entry.detail&&<p>{entry.detail}</p>}
                                        {linked&&<button className={styles.linked} onClick={()=>focus(linked)}>{categories[linked.kind].icon} {linked.title} ↗</button>}
                                        {!linked&&suggested&&<div className={styles.entryBottom}><small>Suggested: {suggested.title}</small><button className={styles.linked} disabled={saving} onClick={()=>void persist({kind:entry.kind,title:entry.title,detail:entry.detail,state:entry.state,linkedTo:suggested.id},entry.id)}>Save link ↗</button></div>}
                                        {plan&&<>
                                            <div className={styles.progressHeader}><span>Live milestones</span><strong>{plan.completed}/{plan.total} verified</strong></div>
                                            <div className={styles.progressTrack} role="progressbar" aria-label="Verified milestones" aria-valuenow={plan.completed} aria-valuemax={plan.total}><span style={{width:100*plan.completed/Math.max(1,plan.total)+"%"}}/></div>
                                            <ul className={styles.milestones}>{plan.milestones.map((item,index)=><li data-state={item.state} key={index}><span className={styles.milestoneIcon}>{item.state==="achieved"?"✓":item.state==="unavailable"?"?":"○"}</span><div className={styles.milestoneCopy}><strong>{item.label}</strong><small>{item.state==="unavailable"?"Data unavailable.":item.evidence}</small></div></li>)}</ul>
                                            {plan.next&&<div className={styles.nextStep}><b>NEXT ACTION</b><span>{plan.next.label}</span>{plan.next.target&&<button onClick={()=>runMilestone(plan.next!,entry)}>{plan.next.target==="automations"?"Inspect monitors":plan.next.target==="decisions"?"See decisions":plan.next.target==="map"?"Open idea map":plan.next.target==="link"?"Review suggested link":plan.next.entryId?"Open project":"Create linked project"} ↗</button>}</div>}
                                            {!plan.next&&plan.completed===plan.total&&<p>✓ All current milestones verified. Progress stays live rather than marking this goal permanently done.</p>}
                                        </>}
                                        {!plan&&<div className={styles.entryBottom}><small>{entry.state==="active"?"Open":entry.state==="parked"?"Parked":"Done"}</small>{entry.state==="active"&&<button className={styles.done} disabled={saving} onClick={()=>void persist({kind:entry.kind,title:entry.title,detail:entry.detail,state:"done",linkedTo:entry.linkedTo},entry.id)}>✓ Done</button>}</div>}
                                    </article>;
                                })}
                                {saveError&&<p role="alert" className={styles.formError}>{saveError}</p>}
                                </>}
                                {selection==="projects"&&data?.reportStoreAvailable&&<div className={styles.projectLinks}><h3 className={styles.sectionLabel}>AUTOMATIC WORKSTREAMS</h3>{data.sources.map(source=><article className={styles.entry+" "+styles.autoProject} key={source.id}><div className={styles.entryTop}><h3>{source.name}</h3><span className={styles.badge} data-state={stateColor(source)}>{stateLabel(source)}</span></div><p>{source.report?.summary||"Waiting for first report."}</p>{source.report?.status==="action"&&<button onClick={()=>choose("decisions")}>Review decision ↗</button>}{(source.freshness!=="fresh"||source.report?.status==="blocked")&&<button onClick={()=>choose("automations")}>Inspect monitor ↗</button>}</article>)}</div>}
                                {selection==="projects"&&<div className={styles.projectLinks}><h3 className={styles.sectionLabel}>EXISTING SERVICES</h3><a href="https://zehai.dk/games" target="_blank" rel="noreferrer">Game rankings ↗</a><a href="https://zehai.dk/gaming" target="_blank" rel="noreferrer">Game library ↗</a><button onClick={()=>void loadGames()} disabled={loadingGames}>{loadingGames?"Loading…":"Load game counts"}</button>{games&&<p>{games.playing} playing · {games.completed} completed · {games.quit} quit</p>}{gamesError&&<p role="alert">{gamesError}</p>}</div>}
                            </>}
                        </div>
                    </section>
                </div>
                <footer className={styles.footer}><span>Atlas is your private space. Your entries stay in Azure.</span><span>Monitor reports and milestone progress update automatically · saved entries remain under your control.</span></footer>
            </>}
        </div>
    </main>;
}
