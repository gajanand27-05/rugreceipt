// code/lib/web/mind-research.mjs: POST /api/mind/research and GET /api/mind/research/{jobId}.
// The RugReceipt Mind's "who is behind this token?" step through Anjoman (/agent/chat), with the Anjoman key kept
// server-side (ANJOMAN_API_KEY). Not an open relay: the only input is a token address, the question is a fixed template,
// maxSpendUsd is fixed, POSTs are capped per visitor and per UTC day, and GET only reads jobs this route started.
// Evidence is weaker than /api/check: Anjoman's key route gives a receiptHash per step but no epoch or signal proof.

export const MIND = {
  base: "https://backend.telegraphprotocol.com",
  maxSpendUsd: 0.3,
  perIpPerHour: 3,
  perDay: 10,
  postWaitMs: 50_000,      // the Mind's HTTP call allows ~120 s; a POST hands back a jobId well before that
  jobTtlSec: 6 * 3600,
  evidence: "weaker: Anjoman key route (/agent/chat); a receiptHash per step, no epoch or signal proof. RugReceipt's /api/check is the primary evidence.",
};

const ADDRESS = /^0x[0-9a-fA-F]{40}$/;
const JOB_ID = /^[A-Za-z0-9_-]{1,100}$/;
const jobKey = (id) => `rr:mind:job:${id}`;

export const questionFor = (token) =>
  `Who is behind the Ethereum token ${token}? Give the team, the project's links, and any reported scams or exploits. Answer in under 120 words, with sources.`;

const refuse = (status, message, charged = false) => ({ status, body: { error: message, charged } });

function anjomanFailure(status) {
  if (status === 401 || status === 403) return "Anjoman rejected RugReceipt's API key.";
  if (status === 402) return "RugReceipt's Anjoman account has no credit for this.";
  if (status === 429) return "Anjoman is busy (rate limit). Try again in a minute.";
  return `Anjoman answered ${status}.`;
}

function receiptOf(s) {
  const r = s.receipt ?? s;
  const id = r?.receiptHash ?? r?.receipt_hash ?? r?.hash ?? r?.txHash;
  return typeof id === "string" ? id : null;
}

const receiptsFrom = (steps = [], sources = []) =>
  [...steps, ...sources]
    .map((s) => ({ intent: s.intent ?? null, miner: s.miner?.slug ?? s.miner?.name ?? null, receiptHash: receiptOf(s) }))
    .filter((r) => r.receiptHash)
    .filter((r, i, all) => all.findIndex((x) => x.receiptHash === r.receiptHash) === i);

// Server-sent events from /agent/chat (same framing as Anjoman's own skill script).
async function* sseEvents(body) {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n/g, "\n");
    let end;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const frame = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      let event = "message";
      const data = [];
      for (const line of frame.split("\n")) {
        if (line.startsWith("event:")) event = line.slice(6).trim();
        else if (line.startsWith("data:")) data.push(line.slice(5).trimStart());
      }
      if (!data.length) continue;
      try { yield { event, data: JSON.parse(data.join("\n")) }; } catch { /* not JSON: nothing we use */ }
    }
  }
}

function result(token, job, { answer, status, costUsd, receipts }) {
  const running = status === "running";
  return {
    token, jobId: job, status: running ? "running" : status,
    answer: running ? null : answer ?? null,
    costUsd: costUsd ?? null,
    receipts: receipts ?? [],
    maxSpendUsd: MIND.maxSpendUsd,
    evidence: MIND.evidence,
    ...(running ? { next: `GET /api/mind/research/${job} every 5 s` } : {}),
  };
}

async function takeMindSlot(counter, ip, now) {
  const iso = now.toISOString();
  if ((await counter.incr(`rr:mind:ip:${ip}:${iso.slice(0, 13)}`, 3600)) > MIND.perIpPerHour)
    return `Limit reached: ${MIND.perIpPerHour} research requests per hour per visitor. Nothing was charged.`;
  if ((await counter.incr(`rr:mind:day:${iso.slice(0, 10)}`, 86400)) > MIND.perDay)
    return `The daily limit (${MIND.perDay} research requests) is reached. Nothing was charged. Try again tomorrow (UTC).`;
  return null;
}

/** POST: validate → cap → ask Anjoman (stream) → 200 with the answer, or 202 with a jobId to poll. */
export async function startResearch(body, ip, deps) {
  const { key, fetch, counter, kv, now = () => new Date(), postWaitMs = MIND.postWaitMs } = deps;
  if (!body || typeof body !== "object" || Array.isArray(body)) return refuse(400, 'Send JSON: {"token":"0x…"}.');
  const extra = Object.keys(body).filter((k) => k !== "token");
  if (extra.length) return refuse(400, `Only "token" is accepted (got: ${extra.join(", ")}).`);
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!ADDRESS.test(token)) return refuse(400, "That is not a token address (0x followed by 40 hex characters).");
  if (!key) return refuse(503, "Research is not configured on this server. Nothing was charged.");
  const limited = await takeMindSlot(counter, ip, now()).catch(() => "The rate limiter is unavailable, so research is paused. Nothing was charged.");
  if (limited) return refuse(429, limited);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), postWaitMs);
  const run = { jobId: null, steps: [], done: null, error: null };
  try {
    let res;
    try {
      res = await fetch(`${MIND.base}/agent/chat`, {
        method: "POST",
        headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", Accept: "text/event-stream, application/json" },
        body: JSON.stringify({ message: questionFor(token), maxSpendUsd: MIND.maxSpendUsd }),
        signal: controller.signal,
      });
    } catch {
      if (controller.signal.aborted) return refuse(504, "Anjoman did not start answering in time; the request may still run there.", "unknown");
      return refuse(502, "Could not reach Anjoman. Nothing was charged.");
    }
    if (!res.ok) return refuse(res.status === 429 ? 429 : 502, anjomanFailure(res.status), res.status === 402 || res.status === 401 || res.status === 403 ? false : "unknown");
    const isJson = (res.headers.get?.("content-type") ?? "").includes("application/json");
    try {
      if (isJson) {
        const j = await res.json();
        run.jobId = j.jobId ?? null; run.done = j.answer ? j : null; run.steps = j.steps ?? [];
        if (j.status === "running") run.done = null;
      } else {
        for await (const { event, data } of sseEvents(res.body)) {
          if (event === "job") run.jobId = data.jobId;
          else if (event === "trace") run.steps = data.steps ?? [];
          else if (event === "done") run.done = data;
          else if (event === "error") run.error = data.message || "The request failed.";
        }
      }
    } catch {
      // Our wait ran out (or the connection dropped). The job keeps running on Anjoman's side; it is followed by GET.
    }
  } finally {
    clearTimeout(timer);
  }

  if (!run.jobId && !run.done) return refuse(502, run.error ?? "Anjoman ended the request before it started. Nothing was charged.");
  const receipts = receiptsFrom(run.steps, run.done?.sources);
  const jobId = run.jobId && JOB_ID.test(run.jobId) ? run.jobId : null;
  if (run.error) {
    if (jobId) await kv.set(jobKey(jobId), { token, receipts, final: { status: "failed", error: run.error } }, MIND.jobTtlSec);
    return { status: 502, body: { ...result(token, jobId, { status: "failed", receipts }), error: run.error, charged: "unknown" } };
  }
  if (run.done) {
    const out = result(token, jobId, { answer: run.done.answer, status: run.done.status ?? "done", costUsd: run.done.costUsd, receipts });
    if (jobId) await kv.set(jobKey(jobId), { token, receipts, final: out }, MIND.jobTtlSec);
    return { status: 200, body: out };
  }
  if (!jobId) return refuse(502, "Anjoman returned no usable job id.", "unknown");
  await kv.set(jobKey(jobId), { token, receipts, final: null }, MIND.jobTtlSec);
  return { status: 202, body: result(token, jobId, { status: "running", receipts }) };
}

/** GET: only jobs this route started (kept in the store with a TTL); one Anjoman read per call; no rate cap. */
export async function readResearch(jobId, deps) {
  const { key, fetch, kv } = deps;
  if (typeof jobId !== "string" || !JOB_ID.test(jobId)) return refuse(400, "Bad job id.");
  const saved = await kv.get(jobKey(jobId)).catch(() => null);
  if (!saved) return refuse(404, "Unknown job (only jobs started by this route, for 6 hours).");
  if (saved.final) return { status: 200, body: saved.final };
  if (!key) return refuse(503, "Research is not configured on this server.");
  let res;
  try {
    res = await fetch(`${MIND.base}/agent/jobs/${encodeURIComponent(jobId)}`, { headers: { Authorization: `Bearer ${key}`, Accept: "application/json" } });
  } catch {
    return { status: 200, body: result(saved.token, jobId, { status: "running", receipts: saved.receipts }) };
  }
  if (!res.ok) return refuse(res.status === 429 ? 429 : 502, anjomanFailure(res.status), "unknown");
  const job = await res.json().catch(() => ({}));
  if (job.status === "running") return { status: 200, body: result(saved.token, jobId, { status: "running", costUsd: job.costUsd, receipts: saved.receipts }) };
  const status = job.status === "waiting_authorization" ? "stopped_at_spend_cap" : (job.outcome ?? job.status ?? "unknown");
  const out = result(saved.token, jobId, { answer: job.answer, status, costUsd: job.costUsd, receipts: saved.receipts });
  await kv.set(jobKey(jobId), { ...saved, final: out }, MIND.jobTtlSec);
  return { status: 200, body: out };
}

// Stores: Redis in production (shared), memory for tests and local dev. Values are JSON.
export function memoryKv() {
  const m = new Map();
  return {
    async get(k) { const e = m.get(k); return e && e.until > Date.now() ? structuredClone(e.v) : null; },
    async set(k, v, ttlSec) { m.set(k, { v: structuredClone(v), until: Date.now() + ttlSec * 1000 }); },
  };
}
export function redisKv(redis) {
  return {
    async get(k) { return (await redis.get(k)) ?? null; },
    async set(k, v, ttlSec) { await redis.set(k, v, { ex: ttlSec }); },
  };
}
