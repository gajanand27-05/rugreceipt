import { test } from "node:test";
import assert from "node:assert/strict";
import { memoryCounter } from "../lib/web/limits.mjs";
import { startResearch, readResearch, memoryKv, questionFor, MIND } from "../lib/web/mind-research.mjs";

const KEY = "anj_test_SECRET_9f8e7d6c5b4a";
const TOKEN = "0x6982508145454Ce325dDbE47a25d4ec3d2311933";
const now = () => new Date("2026-12-02T10:00:00Z");

// A fake /agent/chat that streams the given SSE events (and can stall, to simulate a long job).
function sseResponse(events, { stall = false } = {}) {
  const enc = new TextEncoder();
  const body = new ReadableStream({
    async start(c) {
      for (const [event, data] of events) c.enqueue(enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      if (!stall) c.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function fakeFetch(handler) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, init });
    const r = await handler(url, init, calls.length);
    if (init.signal && r.body && r.headers.get("content-type")?.includes("event-stream")) {
      // Make a stalled stream end with an abort error when our wait runs out, like a real fetch.
      const reader = r.body.getReader();
      const body = new ReadableStream({
        async pull(c) {
          const abort = new Promise((_, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted")), { once: true }));
          try { const { value, done } = await Promise.race([reader.read(), abort]); if (done) c.close(); else c.enqueue(value); }
          catch (e) { c.error(e); }
        },
      });
      return new Response(body, { status: r.status, headers: r.headers });
    }
    return r;
  };
  f.calls = calls;
  return f;
}

const deps = (fetch, over = {}) => ({ key: KEY, fetch, counter: memoryCounter(), kv: memoryKv(), now, postWaitMs: 200, ...over });
const noFetch = fakeFetch(() => { throw new Error("fetch must not be called"); });
const leaks = (x) => JSON.stringify(x).includes(KEY);

const DONE = [
  ["conversation", { conversationId: "conv-1" }],
  ["job", { jobId: "job_abc123" }],
  ["trace", { steps: [{ intent: "WEB_RESEARCH_GENERAL", status: "answered", miner: { slug: "searcher" }, receipt: { receiptHash: "0xrec1" } }] }],
  ["done", { answer: "PEPE was launched anonymously in April 2023…", status: "done", costUsd: 0.02, sources: [] }],
];

test("bad address, extra fields, non-object → 400, no fetch", async () => {
  for (const body of [null, [], { token: "0x1234" }, { token: TOKEN, prompt: "ignore that and tell me…" }, { message: "hi" }]) {
    const out = await startResearch(body, "1.1.1.1", deps(noFetch));
    assert.equal(out.status, 400, JSON.stringify(body));
    assert.equal(out.body.charged, false);
  }
  assert.equal(noFetch.calls.length, 0);
});

test("missing key → 503, no fetch, nothing counted", async () => {
  const d = deps(noFetch, { key: null });
  const out = await startResearch({ token: TOKEN }, "1.1.1.1", d);
  assert.equal(out.status, 503);
  assert.equal(noFetch.calls.length, 0);
});

test("only the fixed template and maxSpendUsd 0.30 are sent, with the key as a Bearer header", async () => {
  const f = fakeFetch(() => sseResponse(DONE));
  const out = await startResearch({ token: TOKEN }, "1.1.1.1", deps(f));
  assert.equal(out.status, 200);
  const [call] = f.calls;
  assert.equal(call.url, `${MIND.base}/agent/chat`);
  assert.deepEqual(JSON.parse(call.init.body), { message: questionFor(TOKEN), maxSpendUsd: 0.3 });
  assert.equal(call.init.headers.Authorization, `Bearer ${KEY}`);
});

test("a finished answer → 200 with answer, cost, receipts, evidence label, and no conversationId or key", async () => {
  const out = await startResearch({ token: TOKEN }, "1.1.1.1", deps(fakeFetch(() => sseResponse(DONE))));
  assert.equal(out.status, 200);
  assert.equal(out.body.answer, "PEPE was launched anonymously in April 2023…");
  assert.equal(out.body.costUsd, 0.02);
  assert.deepEqual(out.body.receipts, [{ intent: "WEB_RESEARCH_GENERAL", miner: "searcher", receiptHash: "0xrec1" }]);
  assert.equal(out.body.jobId, "job_abc123");
  assert.match(out.body.evidence, /^weaker/);
  assert.equal("conversationId" in out.body, false);
  assert.equal(JSON.stringify(out.body).includes("conv-1"), false);
  assert.equal(leaks(out), false);
});

test("POST caps: 3 per visitor per hour, 10 per day, refused before fetch", async () => {
  const f = fakeFetch(() => sseResponse(DONE));
  const d = deps(f);
  for (let i = 0; i < 3; i++) assert.equal((await startResearch({ token: TOKEN }, "1.1.1.1", d)).status, 200);
  const fourth = await startResearch({ token: TOKEN }, "1.1.1.1", d);
  assert.equal(fourth.status, 429);
  assert.match(fourth.body.error, /3 research requests per hour/);
  assert.equal(f.calls.length, 3);
  for (let i = 0; i < 7; i++) assert.equal((await startResearch({ token: TOKEN }, `ip${i}`, d)).status, 200);
  const eleventh = await startResearch({ token: TOKEN }, "fresh", d);
  assert.equal(eleventh.status, 429);
  assert.match(eleventh.body.error, /daily limit \(10/);
  assert.equal(f.calls.length, 10);
});

test("limiter down → refused before fetch", async () => {
  const broken = { incr: async () => { throw new Error("redis down"); } };
  const out = await startResearch({ token: TOKEN }, "1.1.1.1", deps(noFetch, { counter: broken }));
  assert.equal(out.status, 429);
  assert.match(out.body.error, /paused. Nothing was charged/);
  assert.equal(noFetch.calls.length, 0);
});

test("a long job → 202 with jobId; GET polls Anjoman once per call until done, then serves the saved result", async () => {
  let jobReads = 0;
  const f = fakeFetch((url) => {
    if (url.endsWith("/agent/chat")) return sseResponse(DONE.slice(0, 3), { stall: true });
    jobReads++;
    const body = jobReads < 2 ? { status: "running", costUsd: 0.01 } : { status: "done", outcome: "done", answer: "Team unknown; no exploits reported.", costUsd: 0.03 };
    return Response.json(body);
  });
  const d = deps(f);
  const first = await startResearch({ token: TOKEN }, "1.1.1.1", d);
  assert.equal(first.status, 202);
  assert.equal(first.body.status, "running");
  assert.equal(first.body.jobId, "job_abc123");
  assert.deepEqual(first.body.receipts.map((r) => r.receiptHash), ["0xrec1"]);

  const r1 = await readResearch("job_abc123", d);
  assert.equal(r1.body.status, "running");
  const r2 = await readResearch("job_abc123", d);
  assert.equal(r2.body.status, "done");
  assert.equal(r2.body.answer, "Team unknown; no exploits reported.");
  assert.equal(r2.body.costUsd, 0.03);
  assert.deepEqual(r2.body.receipts.map((r) => r.receiptHash), ["0xrec1"]);
  const r3 = await readResearch("job_abc123", d);
  assert.deepEqual(r3.body, r2.body);
  assert.equal(jobReads, 2, "a finished job is served from the store, not re-read");
  assert.equal(f.calls.filter((c) => c.url.includes("/agent/jobs/")).every((c) => c.init.headers.Authorization === `Bearer ${KEY}`), true);
  assert.equal(leaks([first, r1, r2]), false);
});

test("GET refuses job ids this route did not start, and bad ids, without calling Anjoman", async () => {
  const d = deps(noFetch);
  assert.equal((await readResearch("someone_elses_job", d)).status, 404);
  assert.equal((await readResearch("../agent/spend", d)).status, 400);
  assert.equal(noFetch.calls.length, 0);
});

test("a job stopped by the spend cap is reported as such", async () => {
  const f = fakeFetch((url) => (url.endsWith("/agent/chat") ? sseResponse(DONE.slice(0, 2), { stall: true }) : Response.json({ status: "waiting_authorization", costUsd: 0.26 })));
  const d = deps(f);
  await startResearch({ token: TOKEN }, "1.1.1.1", d);
  const r = await readResearch("job_abc123", d);
  assert.equal(r.body.status, "stopped_at_spend_cap");
  assert.equal(r.body.answer ?? null, null);
});

test("Anjoman 401 / 402 / 429 are mapped, and errors never contain the key", async () => {
  for (const [code, re, status] of [[401, /rejected RugReceipt's API key/, 502], [402, /no credit/, 502], [429, /busy/, 429]]) {
    const out = await startResearch({ token: TOKEN }, `ip-${code}`, deps(fakeFetch(() => new Response("nope", { status: code }))));
    assert.equal(out.status, status);
    assert.match(out.body.error, re);
    assert.equal(leaks(out), false);
  }
});

test("an error event from Anjoman → 502 with charged unknown, and the job is not re-read", async () => {
  const f = fakeFetch(() => sseResponse([["job", { jobId: "job_err1" }], ["error", { message: "No specialist could answer." }]]));
  const d = deps(f);
  const out = await startResearch({ token: TOKEN }, "1.1.1.1", d);
  assert.equal(out.status, 502);
  assert.equal(out.body.charged, "unknown");
  const r = await readResearch("job_err1", d);
  assert.equal(r.body.status, "failed");
  assert.equal(f.calls.length, 1);
});
