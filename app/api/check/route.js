import { after } from "next/server";
import { handleCheck } from "../../../lib/web/handler.mjs";
import { getServerDeps } from "../../../lib/web/server.mjs";
import { toLine, finalMessage } from "../../../lib/web/stream.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;   // Vercel Hobby max; one check ≈ 75 s worst case (pool 15 + free 15 + paid 45)

const HEADERS = { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store", "X-Accel-Buffering": "no" };
const JSON_HEADERS = { "Cache-Control": "no-store" };

export async function POST(req) {
  const body = await req.json().catch(() => null);
  const asJson = new URL(req.url).searchParams.get("format") === "json";
  const ip = req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  let deps;
  try { deps = await getServerDeps(); }
  catch (e) {
    const msg = { type: "error", message: `${e.message} Nothing was charged.`, charged: false };
    return asJson ? Response.json(msg, { headers: JSON_HEADERS }) : new Response(toLine(msg), { headers: HEADERS });
  }
  const stream = handleCheck(body, ip, { ...deps, keepAlive: (p) => after(p) });
  // ?format=json: wait for the end and return only the last message (done + report, or the error): for agents' HTTP tools.
  return asJson ? Response.json(await finalMessage(stream), { headers: JSON_HEADERS }) : new Response(stream, { headers: HEADERS });
}
