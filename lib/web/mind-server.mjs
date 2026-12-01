// code/lib/web/mind-server.mjs: real dependencies for /api/mind/research, from environment variables.
//   ANJOMAN_API_KEY → the Anjoman key (server only; set in the Vercel dashboard, never in the repo)
//   KV_REST_API_URL/_TOKEN or UPSTASH_REDIS_REST_URL/_TOKEN → caps + the job list (required on Vercel)
import { memoryCounter, redisCounter } from "./limits.mjs";
import { memoryKv, redisKv } from "./mind-research.mjs";

let deps = null;

export async function getMindDeps(env = process.env) {
  if (deps) return deps;
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  let counter, kv;
  if (url && token) {
    const { Redis } = await import("@upstash/redis");
    const redis = new Redis({ url, token });
    counter = redisCounter(redis); kv = redisKv(redis);
  } else if (env.VERCEL) {
    throw new Error("Rate-limit store missing: connect Upstash Redis to this Vercel project.");
  } else {
    counter = memoryCounter(); kv = memoryKv();
  }
  return (deps = { key: env.ANJOMAN_API_KEY || null, fetch: globalThis.fetch, counter, kv });
}

export const clientIp = (req) => req.headers.get("x-real-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
