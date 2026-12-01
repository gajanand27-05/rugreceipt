import { handleMiner, handleMinerGet } from "../../../../lib/miner-handler.mjs";
import { assess } from "../../../../lib/sim-assess.mjs";
import { makeRpc, simulateToken } from "../../../../lib/sim-run.mjs";
import { fetchRealSells } from "../../../../lib/sim-logs.mjs";
import { minerCounter, minerSlot } from "../../../../lib/miner-limit.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;   // target p95 ≤ 8 s (task4-miner-plan.md R6)

async function depsFor(req) {
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const counter = await minerCounter(process.env);
  const rpc = makeRpc();
  return { takeSlot: () => minerSlot(counter, ip), assess: (s) => assess(s, { rpc, simulate: simulateToken, realSells: (t, p, b) => fetchRealSells(t, p, rpc, b) }) };
}
const reply = (r) => r.html
  ? new Response(r.html, { status: r.status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } })
  : Response.json(r.body, { status: r.status, headers: { "Cache-Control": "no-store" } });

export async function POST(req) {
  const body = await req.json().catch(() => null);
  return reply(await handleMiner(body, await depsFor(req)));
}

// Browser-friendly: a usage page, or ?subject=0x… for the same JSON as POST.
export async function GET(req) {
  const params = new URL(req.url).searchParams;
  if (!params.get("subject")?.trim()) return reply(await handleMinerGet(params, {}));
  return reply(await handleMinerGet(params, await depsFor(req)));
}
