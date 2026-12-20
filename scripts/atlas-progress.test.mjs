import { test } from "node:test";
import assert from "node:assert/strict";
import { goalPlan, relationshipLinks, triage } from "../lib/atlasProgress.ts";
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
