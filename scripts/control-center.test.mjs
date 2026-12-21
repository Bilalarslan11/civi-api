import { test } from "node:test";
import assert from "node:assert/strict";
import { isControlOwner, parseReport, freshness, serviceTargets } from "../lib/controlCenter.ts";

const tid = "11111111-1111-1111-1111-111111111111", oid = "22222222-2222-2222-2222-222222222222";
const owner = tid + "/" + oid;
const header = (claims, auth_typ="aad") => Buffer.from(JSON.stringify({auth_typ, claims})).toString("base64");
const principal = header([{typ:"tid",val:tid},{typ:"oid",val:oid}]);
const now = Date.parse("2026-12-18T12:00:00Z");
const valid = { sourceId: "game-companion", status: "ok", observedAt: "2026-12-18T11:00:00Z", summary: "Checked successfully." };

test("only exact authenticated tenant and object identifier are allowed", () => {
    assert.equal(isControlOwner(principal, owner), true);
    assert.equal(isControlOwner(undefined, owner), false);
    assert.equal(isControlOwner(principal, undefined), false);
    assert.equal(isControlOwner(principal, tid + "/" + tid), false);
    assert.equal(isControlOwner(header([{typ:"tid",val:tid},{typ:"oid",val:oid}],"github"), owner), false);
    assert.equal(isControlOwner(header([{typ:"tid",val:tid},{typ:"oid",val:oid},{typ:"oid",val:tid}]), owner), false);
    assert.equal(isControlOwner(header([{typ:"http://schemas.microsoft.com/identity/claims/tenantid",val:tid},{typ:"http://schemas.microsoft.com/identity/claims/objectidentifier",val:oid}]), owner), true);
    assert.equal(isControlOwner("bad base64", owner), false);
});

test("validation rejects unknown sources, invalid states, future report and oversized content", () => {
    assert.equal(parseReport(valid, now)?.sourceId, "game-companion");
    for (const bad of [null, {...valid,sourceId:"unknown"}, {...valid,status:"success"},
        {...valid,observedAt:"invalid"}, {...valid,observedAt:"2026-12-19T13:00:00Z"},
        {...valid,summary:""}, {...valid,summary:"a".repeat(2001)}, {...valid,action:{text:"bad"}}]) {
        assert.equal(parseReport(bad, now), null);
    }
});
test("normalizes real automation timestamps with microsecond precision", () => {
    const report = parseReport({...valid, observedAt:"2026-12-18T07:15:47.729134Z"}, now);
    assert.equal(report?.observedAt, "2026-12-18T07:15:47.729Z");
    assert.equal(parseReport({...valid, observedAt:"2026-12-18T07:15:47.729134567+00:00"}, now)?.observedAt, "2026-12-18T07:15:47.729Z");
});
test("missing and stale results never appear fresh", () => {
    const report = parseReport(valid, now);
    assert.equal(freshness(undefined, 2, now), "not-connected");
    assert.equal(freshness(report, 2, now), "fresh");
    assert.equal(freshness(report, 0.5, now), "stale");
});

test("service health validates one result per known resource and is separate from automation reports",()=>{
    const checks=serviceTargets.map(target=>({id:target.id,state:"ok",detail:"Verified",httpStatus:200,durationMs:120}));
    const health={...valid,sourceId:"service-health",checks,action:null};
    assert.equal(parseReport(health,now)?.checks.length,serviceTargets.length);
    assert.equal(parseReport({...health,checks:checks.slice(1)},now),null);
    assert.equal(parseReport({...health,checks:[checks[0],...checks.slice(0,-1)]},now),null);
    assert.equal(parseReport({...valid,checks},now),null);
    assert.equal(parseReport({...health,checks:checks.map((c,i)=>i===0?{...c,state:"failed"}:c)},now),null);
    assert.equal(parseReport({...health,status:"blocked",checks:checks.map((c,i)=>i===0?{...c,state:"failed"}:c)},now)?.status,"blocked");
    assert.equal(parseReport({...health,checks:checks.map((c,i)=>i===0?{...c,httpStatus:999}:c)},now),null);
});
