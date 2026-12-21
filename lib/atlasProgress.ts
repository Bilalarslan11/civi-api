import type { AtlasEntry } from "./atlas";
import type { ControlReport } from "./controlCenter";

export type Freshness = "fresh" | "stale" | "not-connected";
export interface MonitorSource {
    id: string;
    name: string;
    area: string;
    staleHours: number;
    report: ControlReport | null;
    freshness: Freshness;
    reviewed?: boolean;
}
export interface Link {
    from: string;
    to: string;
    suggested: boolean;
}
export type MilestoneState = "achieved" | "next" | "unavailable";
export interface Milestone {
    label: string;
    evidence: string;
    state: MilestoneState;
    target?: "automations" | "decisions" | "map" | "project" | "link";
    entryId?: string;
}
export interface GoalPlan {
    milestones: Milestone[];
    completed: number;
    total: number;
    next: Milestone | null;
}
const normalize = (s: string) => s.trim().toLowerCase();
const manualGoal = "reduce manual management";
const visualGoal = "make thoughts visible";

/** Saved links take precedence. Topic-based suggestions are clearly identified,
 * never persisted or counted as owner-confirmed relationships. */
export function relationshipLinks(entries: AtlasEntry[]): Link[] {
    const active = entries.filter(entry => entry.state === "active");
    const ids = new Set(active.map(entry => entry.id));
    const goals = active.filter(entry => entry.kind === "goals");
    const links: Link[] = [];
    for (const entry of active) {
        if (entry.linkedTo && ids.has(entry.linkedTo)) {
            links.push({from: entry.id, to: entry.linkedTo, suggested: false});
            continue;
        }
        if (entry.linkedTo || (entry.kind !== "thoughts" && entry.kind !== "projects")) continue;
        const text = normalize(entry.title + " " + entry.detail);
        const manual = /\b(automat\w*|delegat\w*|repetitive|manual management|agent workflow)\b/.test(text);
        const visual = /\b(visualiz\w*|mind map|thoughts|ideas|visual space|map my)\b/.test(text);
        if (manual === visual) continue;
        const matches = goals.filter(goal => normalize(goal.title) === (manual ? manualGoal : visualGoal));
        if (matches.length === 1) links.push({from: entry.id, to: matches[0].id, suggested: true});
    }
    return links;
}

export function triage(sources: MonitorSource[], available: boolean) {
    if (!available) return {decisions: [] as MonitorSource[], reviewed: [] as MonitorSource[], issues: [] as MonitorSource[]};
    const decisions = sources.filter(s => s.freshness === "fresh" && s.report?.status === "action");
    return {
        decisions: decisions.filter(s => !s.reviewed),
        reviewed: decisions.filter(s => s.reviewed),
        issues: sources.filter(s => s.freshness !== "fresh" || s.report?.status === "blocked"),
    };
}

function result(milestones: Milestone[]): GoalPlan {
    return {milestones, completed: milestones.filter(m => m.state === "achieved").length,
        total: milestones.length, next: milestones.find(m => m.state === "next") ?? null};
}
const milestone = (label: string, evidence: string, done: boolean, available = true,
    target?: Milestone["target"], entryId?: string): Milestone =>
    ({label, evidence, state: !available ? "unavailable" : done ? "achieved" : "next", target, entryId});

export function goalPlan(entry: AtlasEntry, entries: AtlasEntry[], sources: MonitorSource[],
    reportsAvailable: boolean, overviewAvailable: boolean): GoalPlan {
    const title = normalize(entry.title);
    if (title === manualGoal) {
        const monitorSources = sources.filter(s => s.id !== "agent-workflow");
        const connected = monitorSources.filter(s => s.report).length;
        const fresh = monitorSources.filter(s => s.freshness === "fresh" && s.report?.status !== "blocked").length;
        const expected = 5; // The five monitors Bilal has already connected; local Copilot is deferred.
        const actions = triage(monitorSources, reportsAvailable);
        return result([
            milestone("Connect the recurring monitors", `${connected}/${expected} sources have delivered a report.`, connected === expected, reportsAvailable, "automations"),
            milestone("Keep recurring work running", `${fresh}/${expected} sources have a recent, unblocked report.`, fresh === expected, reportsAvailable, "automations"),
            milestone("Route genuine decisions to you", `${actions.decisions.length} pending decisions; ${actions.issues.length} system issues tracked separately.`, true, reportsAvailable, "decisions"),
            milestone("Maintain live progress automatically", "Milestones and recurring project status are calculated from Azure reports, without manual edits.", true, reportsAvailable && overviewAvailable, "automations"),
        ]);
    }
    if (title === visualGoal) {
        const thoughts = entries.filter(e => e.kind === "thoughts" && e.state === "active");
        const links = relationshipLinks(entries);
        const linked = thoughts.filter(e => links.some(link => link.from === e.id && !link.suggested));
        const suggested = thoughts.filter(e => links.some(link => link.from === e.id && link.suggested));
        const firstUnlinked = thoughts.find(e => !links.some(l => l.from === e.id && !l.suggested));
        return result([
            milestone("Capture individual ideas", `${thoughts.length} active thoughts in your private map.`, thoughts.length > 0, overviewAvailable, "map"),
            milestone("Show real connections", "Individual thoughts, goals, projects and decisions are visible in the relationship map.", true, overviewAvailable, "map"),
            milestone("Link ideas to related work", `${linked.length}/${thoughts.length} saved links; ${suggested.length} suggested links.`, thoughts.length > 0 && linked.length === thoughts.length, overviewAvailable, firstUnlinked ? "link" : "map", firstUnlinked?.id),
        ]);
    }
    const projects = entries.filter(e => e.kind === "projects" && e.linkedTo === entry.id && e.state !== "parked");
    return result([
        milestone("Define the work", `${projects.length} linked projects.`, projects.length > 0, overviewAvailable, "project"),
        ...projects.map(project => milestone(project.title, project.state === "done" ? "Project completed." : "Project still active.", project.state === "done", overviewAvailable, "project", project.id)),
    ]);
}

// Atlas displays reports as results, not automatically generated tasks.
const genericReport = (value: string | null | undefined) => !value?.trim() || /^(an alert was issued|review the original private monitor|review the original report|check the original report|action required|action needed|see the original report|an alert was sent)[.!]?$/i.test(value.trim());
// Only display human-readable outcomes; retain raw report evidence on the server.
export function plainStatusText(value:string):string {
    return value.replace(/\bHTTP\s*([1-5]\d{2})\b/gi,(_,code:string)=>{
        if(code.startsWith("2"))return "success";
        if(code==="401"||code==="403")return "access denied";
        if(code==="404")return "not found";
        if(code==="429")return "rate limited";
        if(code.startsWith("5"))return "service error";
        if(code.startsWith("3"))return "redirect";
        return "unexpected response";
    });
}
export type AtlasSections = {world:boolean; monitoring:boolean; details:boolean};
export const defaultAtlasSections:AtlasSections={world:true,monitoring:true,details:true};
export function toggleAtlasSection(sections:AtlasSections, id:keyof AtlasSections):AtlasSections {
    return {...sections,[id]:!sections[id]};
}
export function parseAtlasSections(raw:string|null):AtlasSections {
    try {
        const value:unknown=raw?JSON.parse(raw):null;
        if(!value||typeof value!=="object"||Array.isArray(value))return {...defaultAtlasSections};
        const record=value as Record<string,unknown>;
        return {world:typeof record.world==="boolean"?record.world:true,
            monitoring:typeof record.monitoring==="boolean"?record.monitoring:true,
            details:typeof record.details==="boolean"?record.details:true};
    } catch {return {...defaultAtlasSections};}
}
export const reportText = (source:MonitorSource) => {
    const report=source.report;
    if(!report)return "";
    return [report.summary,report.action].filter((value):value is string=>!genericReport(value)).map(plainStatusText).join("\n");
};
export const previewText = (source:MonitorSource) => {
    const report=source.report;
    if(!report||report.status==="quiet")return "";
    const text=reportText(source);
    if(!text)return "";
    const first=text.split(/(?<=[.!?])\s+(?=[A-Z])|\n/)[0];
    return first.length<=145?first:first.slice(0,142).replace(/\s+\S*$/,"")+"…";
};
export const stateLabel = (source:MonitorSource) => {
    if(source.freshness==="not-connected" || !source.report)return "No report";
    if(source.freshness==="stale")return "Overdue";
    if(source.report.status==="action")return reportText(source)?"Alert":"Alert in ChatGPT";
    return {ok:"Completed",quiet:"No changes",blocked:"Blocked"}[source.report.status];
};
export const stateColor = (source:MonitorSource) => source.freshness === "fresh" ? source.report?.status ?? "not-connected" : source.freshness;
export const sourcePriority = (source:MonitorSource) => source.freshness!=="fresh"||source.report?.status==="blocked"?0:source.report?.status==="action"?1:2;
