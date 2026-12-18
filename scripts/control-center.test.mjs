import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptsKey, acceptsIngestKey, createSession, validSession, parseReport, freshness, SESSION_SECONDS } from "../lib/controlCenter.ts";

const view = "v".repeat(48);
const write = "w".repeat(48);
const now = Date.parse("2026-12-18T12:00:00Z");
const valid = { sourceId: "game-companion", status: "ok", observedAt: "2026-12-18T11:00:00Z", summary: "Checked successfully." };

test("fails closed when keys are absent, incorrect or weak; write key must be separate", () => {
    assert.equal(acceptsKey(view, undefined), false);
    assert.equal(acceptsKey("small", "small"), false);
    assert.equal(acceptsKey(view, view), true);
    assert.equal(acceptsKey(write, view), false);
    assert.equal(acceptsIngestKey(write, write, view), true);
    assert.equal(acceptsIngestKey(view, view, view), false);
    assert.equal(acceptsIngestKey(write, write, undefined), false);
    assert.equal(acceptsIngestKey(view, write, view), false);
});

test("session expires, rejects tampering and is revoked by key rotation", () => {
    const session = createSession(view, now);
    assert.equal(validSession(session, view, now), true);
    assert.equal(validSession(session + "x", view, now), false);
    assert.equal(validSession(session, write, now), false);
    assert.equal(validSession(session, undefined, now), false);
    assert.equal(validSession(session, view, now + SESSION_SECONDS * 1000), false);
});

test("validation rejects unknown sources, invalid states, future report and oversized content", () => {
    assert.equal(parseReport(valid, now)?.sourceId, "game-companion");
    for (const bad of [
        null, { ...valid, sourceId: "unknown" }, { ...valid, status: "success" },
        { ...valid, observedAt: "invalid" }, { ...valid, observedAt: "2026-12-19T13:00:00Z" },
        { ...valid, summary: "" }, { ...valid, summary: "a".repeat(2001) },
        { ...valid, action: { text: "bad" } },
    ]) assert.equal(parseReport(bad, now), null);
});

test("freshness represented separately from result; absent data never looks healthy", () => {
    const report = parseReport(valid, now);
    assert.equal(freshness(undefined, 2, now), "not-connected");
    assert.equal(freshness(report, 2, now), "fresh");
    assert.equal(freshness(report, 0.5, now), "stale");
});
