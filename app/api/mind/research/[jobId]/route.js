import { readResearch } from "../../../../../lib/web/mind-research.mjs";
import { getMindDeps } from "../../../../../lib/web/mind-server.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const HEADERS = { "Cache-Control": "no-store" };

export async function GET(_req, { params }) {
  const { jobId } = await params;
  let deps;
  try { deps = await getMindDeps(); }
  catch (e) { return Response.json({ error: e.message }, { status: 503, headers: HEADERS }); }
  const out = await readResearch(jobId, deps);
  return Response.json(out.body, { status: out.status, headers: HEADERS });
}
