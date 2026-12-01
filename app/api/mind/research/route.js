import { startResearch } from "../../../../lib/web/mind-research.mjs";
import { getMindDeps, clientIp } from "../../../../lib/web/mind-server.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;   // a POST waits ≤ 50 s for Anjoman, then hands back a jobId to poll

const HEADERS = { "Cache-Control": "no-store" };

export async function POST(req) {
  const body = await req.json().catch(() => null);
  let deps;
  try { deps = await getMindDeps(); }
  catch (e) { return Response.json({ error: `${e.message} Nothing was charged.`, charged: false }, { status: 503, headers: HEADERS }); }
  const out = await startResearch(body, clientIp(req), deps);
  return Response.json(out.body, { status: out.status, headers: HEADERS });
}
