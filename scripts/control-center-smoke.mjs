import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const view = randomBytes(32).toString("hex");
const write = randomBytes(32).toString("hex");
const probe = createServer();
await new Promise((resolve, reject) => {
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", resolve);
});
const port = probe.address().port;
await new Promise(resolve => probe.close(resolve));

const base = "http://127.0.0.1:" + port;
const proc = spawn(process.execPath, [".next/standalone/server.js"], {
    env: { ...process.env, PORT: String(port), HOSTNAME: "127.0.0.1", CONTROL_VIEW_KEY: view, CONTROL_INGEST_KEY: write, AZURE_SQL_CONNECTION_STRING: "" },
    stdio: "ignore",
});
try {
    let live = false;
    for (let i = 0; i < 80; i++) {
        try {
            const response = await fetch(base + "/control");
            if (response.ok) { live = true; break; }
        } catch { /* Wait for local server startup. */ }
        await delay(100);
    }
    assert(live, "server failed to start");
    const post = (path, body, extra = {}) => fetch(base + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...extra },
        body: JSON.stringify(body),
    });
    assert.equal((await fetch(base + "/api/control")).status, 401);
    assert.equal((await post("/api/control/session", { key: "wrong" })).status, 401);
    const login = await post("/api/control/session", { key: view });
    assert.equal(login.status, 204);
    const session = login.headers.get("set-cookie");
    assert(session.includes("HttpOnly") && session.includes("Secure") && session.includes("SameSite=Strict"));
    const cookie = session.split(";")[0];
    const response = await fetch(base + "/api/control", { headers: { Cookie: cookie } });
    assert.equal(response.status, 200);
    const dashboard = await response.json();
    assert.equal(dashboard.reportStoreAvailable, false);
    assert.equal(dashboard.games, null);
    assert.equal(dashboard.sources.length, 6);
    assert(dashboard.sources.every(source => source.report === null && source.freshness === "not-connected"));
    assert.equal((await post("/api/control", {}, { "x-control-ingest-key": "bad" })).status, 401);
    assert.equal((await post("/api/control", {}, { "x-control-ingest-key": write })).status, 400);
    const ingest = await post("/api/control", {
        sourceId: "agent-workflow",
        status: "quiet",
        observedAt: new Date().toISOString(),
        summary: "Test only.",
    }, { "x-control-ingest-key": write });
    assert.equal(ingest.status, 503, "an unavailable database must fail visibly");
    const logout = await fetch(base + "/api/control/session", { method: "DELETE", headers: { Cookie: cookie } });
    assert.equal(logout.status, 204);
    assert(logout.headers.get("set-cookie").includes("Max-Age=0"));
    console.log("Control center HTTP smoke test passed.");
} finally {
    proc.kill("SIGTERM");
}
