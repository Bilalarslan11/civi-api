import { test } from "node:test";
import assert from "node:assert/strict";
import { goalPlan, relationshipLinks, triage, reportText, previewText, stateLabel, sourcePriority, plainStatusText, parseAtlasSections, toggleAtlasSection } from "../lib/atlasProgress.ts";
const now = "2026-12-20T17:00:00.000Z";
const entry = (id,kind,title,detail="",linkedTo=null,state="active") => ({id,kind,title,detail,linkedTo,state,createdAt:now,updatedAt:now});
const monitor=(id,status="ok",freshness="fresh",reviewed=false)=>({id,name:id,area:"Gaming",staleHours:30,report:{sourceId:id,status,summary:"Report",action:status==="action"?"Decide":null,observedAt:now},freshness,reviewed});
const monitors = ["game-companion","deal-watch","game-rankings","event-watch","portfolio-watch"].map(id=>monitor(id));

test("milestones are derived from real source state and detect missing/blocked data",()=>{
    const goal=entry("g","goals","Reduce manual management");
    assert.equal(goalPlan(goal,[goal],monitors,true,true).completed,4);
    const blocked=[...monitors.slice(1),monitor("game-companion","blocked")];
    const plan=goalPlan(goal,[goal],blocked,true,true);
    assert.equal(plan.completed,3);
    assert.equal(plan.next.target,"automations");
    assert.equal(goalPlan(goal,[goal],[],false,true).completed,0);
    assert.equal(goalPlan(goal,[goal],monitors.slice(1),true,true).completed,2);
});
test("only fresh unreviewed action reports need decisions; issues are separate",()=>{
    const rows=[monitor("a","action"),monitor("b","blocked"),monitor("c","action","stale"),monitor("d","action","fresh",true),monitor("e","quiet")];
    const result=triage(rows,true);
    assert.deepEqual(result.decisions.map(s=>s.id),["a"]);
    assert.deepEqual(result.issues.map(s=>s.id),["b","c"]);
    assert.deepEqual(result.reviewed.map(s=>s.id),["d"]);
    assert.deepEqual(triage(rows,false).decisions,[]);
});
test("saved links and unambiguous suggestions remain distinct",()=>{
    const goals=[entry("g1","goals","Reduce manual management"),entry("g2","goals","Make thoughts visible")];
    const items=[...goals,entry("t1","thoughts","Automate repetitive tasks"),entry("t2","thoughts","Visualize my ideas","", "g2"),entry("t3","thoughts","Visualize and automate"),entry("p1","projects","Already linked","", "g1")];
    assert.deepEqual(relationshipLinks(items),[{from:"t1",to:"g1",suggested:true},{from:"t2",to:"g2",suggested:false},{from:"p1",to:"g1",suggested:false}]);
    const plan=goalPlan(goals[1],items,monitors,true,true);
    assert.equal(plan.completed,2);
    assert.equal(plan.next.target,"link");
});
test("custom goals cannot be completed without actual linked projects",()=>{
    const goal=entry("g","goals","New goal");
    assert.equal(goalPlan(goal,[goal],monitors,true,true).completed,0);
    const project=entry("p","projects","Concrete project","",goal.id);
    assert.equal(goalPlan(goal,[goal,project],monitors,true,true).completed,1);
    assert.equal(goalPlan(goal,[goal,{...project,state:"done"}],monitors,true,true).completed,2);
});

test("generic private-monitor alerts remain visible without inventing a decision",()=>{
    const source=monitor("portfolio-watch","action");
    source.report.summary="An alert was issued.";
    source.report.action="Review the original private monitor.";
    assert.equal(reportText(source),"");
    assert.equal(previewText(source),"");
    assert.equal(stateLabel(source),"Alert in ChatGPT");
    assert.equal(sourcePriority(source),1);
});
test("automation summaries retain factual coverage and real failures",()=>{
    const source=monitor("game-rankings");
    source.report.summary="Published and verified Top 100: 2/8 verified sources (OpenCritic, Steam250; Dec 20 charts). Additional source details.";
    assert.match(previewText(source),/2\/8 verified sources/);
    assert.match(reportText(source),/Additional source details/);
    assert.equal(stateLabel(source),"Completed");
    const quiet=monitor("deal-watch","quiet");
    assert.equal(previewText(quiet),"");
    assert.equal(stateLabel(quiet),"No changes");
    const blocked=monitor("event-watch","blocked");
    assert.equal(stateLabel(blocked),"Blocked");
    assert.equal(sourcePriority(blocked),0);
    const stale=monitor("game-companion","action","stale");
    assert.equal(stateLabel(stale),"Overdue");
    assert.equal(sourcePriority(stale),0);
});

test("each panel folds independently and its preference round-trips safely",()=>{
    const initial=parseAtlasSections(null);
    assert.deepEqual(initial,{world:true,monitoring:true,details:true});
    const world=toggleAtlasSection(initial,"world");
    assert.deepEqual(world,{world:false,monitoring:true,details:true});
    const both=toggleAtlasSection(world,"monitoring");
    assert.deepEqual(parseAtlasSections(JSON.stringify(both)),{world:false,monitoring:false,details:true});
    assert.deepEqual(toggleAtlasSection(both,"details"),{world:false,monitoring:false,details:false});
    assert.deepEqual(parseAtlasSections('{"world":"false","monitoring":false}'),{world:true,monitoring:false,details:true});
    assert.deepEqual(parseAtlasSections("invalid"),initial);
});
test("technical response codes are rendered as ordinary language",()=>{
    assert.equal(plainStatusText("API returned HTTP 200"),"API returned success");
    assert.equal(plainStatusText("HTTP 403; HTTP 503; HTTP 429"),"access denied; service error; rate limited");
    const source=monitor("game-rankings");
    source.report.summary="Published Top 100 with HTTP 200.";
    assert.equal(reportText(source),"Published Top 100 with success.");
    assert(!previewText(source).includes("HTTP"));
});
