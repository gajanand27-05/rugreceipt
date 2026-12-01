// code/lib/miner-handler.mjs: POST /api/miner/fraud, the RugReceipt honeypot-simulator miner (FRAUD_DETECTION_GENERAL).
// Free inputs only (public Ethereum RPCs): no wallet key, no paid calls. Errors are real HTTP errors, so the
// node does not bill the caller for a non-answer.
export async function handleMiner(body, { assess, takeSlot }) {
  if (takeSlot) {
    const slot = await takeSlot();
    if (!slot.ok) return { status: 429, body: { error: slot.message } };
  }
  try {
    return { status: 200, body: await assess(String(body?.subject ?? "")) };
  } catch (e) {
    if (e.code === "rpc_unavailable") return { status: 503, body: { error: "Ethereum RPCs unavailable; try again later." } };
    return { status: 500, body: { error: `Simulation failed: ${e.message}` } };
  }
}

// GET /api/miner/fraud: ?subject=0x… runs the same handler as POST (same limit, same JSON); without a subject it
// returns a short usage page, so the link works when someone opens it in a browser. POST stays the node's interface.
const EXAMPLES = [
  ["vensa, a known honeypot", "0x5599811ff441f045d64cad51ce4d74462faf7a1d"],
  ["PEPE, a large token", "0x6982508145454Ce325dDbE47a25d4ec3d2311933"],
  ["a wallet, not a token", "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"],
];
const USAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RugReceipt Honeypot Simulator: Telegraph miner 6257</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 16px}code,pre{background:#f3f3f3;padding:2px 4px}pre{padding:12px;overflow-x:auto}</style>
<h1>RugReceipt Honeypot Simulator</h1>
<p>Telegraph miner <b>6257</b> for <b>FRAUD_DETECTION_GENERAL</b> (registered on Ethereum Sepolia; testnet). For an Ethereum token it simulates a buy, a transfer and a sell through the Uniswap V2 / SushiSwap V2 router from plain wallets, pinned to one block, and answers <code>verdict</code>, <code>risk_score</code>, <code>signals</code>, <code>summary</code>, <code>confidence</code>. It never answers LEGITIMATE: a simulation is not an audit. Free to call; 30 requests per minute per IP.</p>
<h2>Try it in the browser</h2>
<ul>${EXAMPLES.map(([l, a]) => `<li><a href="?subject=${a}">${l}</a></li>`).join("")}</ul>
<h2>Call it</h2>
<pre>curl -s -X POST https://rugreceipt-rho.vercel.app/api/miner/fraud \
  -H "Content-Type: application/json" -d '{"subject":"0x5599811ff441f045d64cad51ce4d74462faf7a1d"}'</pre>
<p>The Telegraph node calls it with POST and the body <code>{"subject":"0x…"}</code>; <code>GET ?subject=0x…</code> returns the same JSON.</p>
<p>Code and limits: <a href="https://github.com/gajanand27-05/rugreceipt">github.com/gajanand27-05/rugreceipt</a>. Hackathon entry by Team Tripod; the same team runs the RugReceipt app, which never routes this intent to its own miner.</p>`;

export async function handleMinerGet(params, deps) {
  const subject = params.get("subject");
  if (subject === null || subject.trim() === "") return { status: 200, html: USAGE };
  return handleMiner({ subject }, deps);
}
