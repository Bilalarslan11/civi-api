import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const owner = "11111111-1111-1111-1111-111111111111/22222222-2222-2222-2222-222222222222";
const [tid, oid] = owner.split("/");
const claim = Buffer.from(JSON.stringify({auth_typ:"aad",claims:[{typ:"tid",val:tid},{typ:"oid",val:oid}]})).toString("base64");
const publisherObject="33333333-3333-3333-3333-333333333333";
const publisherApp="44444444-4444-4444-4444-444444444444";
const publisher=Buffer.from(JSON.stringify({auth_typ:"aad",claims:[{typ:"tid",val:tid},{typ:"oid",val:publisherObject},{typ:"appid",val:publisherApp}]})).toString("base64");
const dir = await mkdtemp(join(tmpdir(),"control-center-test-"));
const probe = createServer();
await new Promise((resolve,reject)=>{probe.once("error",reject);probe.listen(0,"127.0.0.1",resolve)});
const port=probe.address().port;
await new Promise(resolve=>probe.close(resolve));
const base="http://127.0.0.1:"+port;
const proc=spawn(process.execPath,[".next/standalone/server.js"],{
    env:{...process.env,PORT:String(port),HOSTNAME:"127.0.0.1",CONTROL_OWNER_PRINCIPAL:owner,CONTROL_REPORT_PUBLISHER:tid+"/"+publisherObject+"/"+publisherApp,CONTROL_STORE_DIR:dir,CONTROL_GITHUB_READ_TOKEN:"",CONTROL_BRIDGE_REPO:"",AZURE_SQL_CONNECTION_STRING:""},
    stdio:"ignore",
});
try {
    let live=false;
    for(let i=0;i<80;i++){try{if((await fetch(base+"/control")).ok){live=true;break;}}catch{}await delay(100);}
    assert(live,"server failed to start");
    assert.equal((await fetch(base+"/api/control")).status,403);
    const headers={"x-ms-client-principal":claim};
    const get=()=>fetch(base+"/api/control",{headers});
    const post=body=>fetch(base+"/api/control",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify(body)});
    const first=await (await get()).json();
    assert.equal(first.bridge.state,"unavailable");
    assert.equal(first.reportStoreAvailable,true);
    assert(first.sources.every(s=>s.report===null&&s.freshness==="not-connected"));
    assert.equal(first.sources.length,4,"deferred local workflow must not count as a missing monitor");
    assert(!first.sources.some(s=>s.id==="agent-workflow" || s.id==="deal-watch"));
    assert.equal((await post({})).status,400);
    const report={sourceId:"agent-workflow",status:"ok",observedAt:new Date().toISOString(),summary:"Test only."};
    assert.deepEqual(await (await post(report)).json(),{updated:true});
    assert.deepEqual(await (await post({...report,summary:"Duplicate."})).json(),{updated:false});
    assert.deepEqual(await (await post({...report,observedAt:new Date(Date.now()-100000).toISOString()})).json(),{updated:false});
    const latest=await (await get()).json();
    assert.equal(latest.sources.length,5,"a real owner-published workflow report activates its source");
    assert.equal(latest.sources.find(s=>s.id==="agent-workflow").report.summary,"Test only.");
    assert.equal((await fetch(base+"/api/control?games=1",{headers})).status,503);
    const overview=()=>fetch(base+"/api/control/overview",{headers});
    const save=body=>fetch(base+"/api/control/overview",{method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify(body)});
    assert.equal((await fetch(base+"/api/control/overview")).status,403);
    assert.deepEqual(await (await overview()).json(),{entries:[]});
    assert.equal((await save({title:"Invalid"})).status,400);
    const draft={kind:"goals",title:"Test goal",detail:"Test detail",state:"active",linkedTo:null};
    const created=(await (await save(draft)).json()).entry;
    assert.equal(created.title,"Test goal");
    const linked=(await (await save({...draft,kind:"projects",title:"Test project",linkedTo:created.id})).json()).entry;
    assert.equal(linked.linkedTo,created.id);
    assert.equal((await save({...draft,id:created.id,linkedTo:created.id})).status,409);
    const complete=(await (await save({...draft,id:created.id,state:"done"})).json()).entry;
    assert.equal(complete.state,"done");
    assert.equal((await (await overview()).json()).entries.length,2);
    const publish=(report,identity=publisher)=>fetch(base+"/api/control/ingest",{method:"POST",headers:{"x-ms-client-principal":identity,"content-type":"application/json"},body:JSON.stringify(report)});
    const publicReport={...report,sourceId:"game-companion"};
    assert.equal((await publish(publicReport,claim)).status,403);
    assert.equal((await publish(report)).status,400);
    assert.equal((await publish(publicReport)).status,200);
    // Health results use the same report-only connection, but are never counted as automations.
    const checks=["homepage","rankings-page","library-page","azure-api","website-deploy","api-deploy"].map(id=>({id,state:"ok",detail:"Verified fixture",httpStatus:200,durationMs:20}));
    const health={sourceId:"service-health",status:"ok",summary:"6/6 checks healthy",observedAt:new Date().toISOString(),action:null,checks};
    assert.equal((await publish({...health,checks:checks.slice(1)})).status,400);
    assert.equal((await publish(health)).status,200);
    const healthDashboard=await (await get()).json();
    assert.equal(healthDashboard.serviceHealth.freshness,"fresh");
    assert.equal(healthDashboard.serviceHealth.report.checks.length,6);
    assert(!healthDashboard.sources.some(s=>s.id==="service-health"));

    assert.deepEqual(await (await publish(publicReport)).json(),{updated:false});
    // An owner can acknowledge a live decision; the publisher cannot.
    const actionReport={...publicReport,status:"action",summary:"Choose a next step.",action:"Review this recommendation.",observedAt:new Date(Math.max(Date.now(),Date.parse(publicReport.observedAt)+1)).toISOString()};
    assert.equal((await publish(actionReport)).status,200);
    const review=(body,identity=claim)=>fetch(base+"/api/control/review",{method:"POST",headers:{"x-ms-client-principal":identity,"content-type":"application/json"},body:JSON.stringify(body)});
    const receipt={sourceId:actionReport.sourceId,observedAt:actionReport.observedAt};
    assert.equal((await review(receipt,publisher)).status,403);
    assert.equal((await review({...receipt,observedAt:publicReport.observedAt})).status,409);
    assert.deepEqual(await (await review(receipt)).json(),{reviewed:true});
    const getAction=async()=>((await (await get()).json()).sources.find(s=>s.id===actionReport.sourceId));
    assert.equal((await getAction()).reviewed,true);
    const repeated={...actionReport,observedAt:new Date(Math.max(Date.now(),Date.parse(actionReport.observedAt)+1)).toISOString()};
    assert.equal((await publish(repeated)).status,200);
    assert.equal((await getAction()).reviewed,true);
    const changed={...repeated,observedAt:new Date(Math.max(Date.now(),Date.parse(repeated.observedAt)+1)).toISOString(),action:"A different decision."};
    assert.equal((await publish(changed)).status,200);
    assert.equal((await getAction()).reviewed,false);

    for(const path of ["/control","/api/control","/api/control/overview","/api/control/review","/api/statuses","/statuses","/api/games","/api/control/ingest"]){
        assert.equal((await fetch(base+path,{headers:{"x-ms-client-principal":publisher}})).status,403,path);
    }
    assert.equal((await fetch(base+"/api/statuses",{method:"DELETE",headers:{"x-ms-client-principal":publisher}})).status,403);
    assert.equal((await (await get()).json()).bridge.state,"partial");
    console.log("Control center HTTP smoke test passed (owner authorization, report persistence, retry/idempotency and isolated SQL).");
}finally{
    proc.kill("SIGTERM");
    await rm(dir,{recursive:true,force:true});
}
