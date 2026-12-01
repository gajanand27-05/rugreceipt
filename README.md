# RugReceipt

A pre-listing check for a token, with a receipt for every answer. Give it an Ethereum token address and it buys three
checks from [Telegraph](https://anjoman.ai/docs) (liquidity, holders, price; plus sanctions if you give a team name, and
wash trading only if you opt in with `"wash": true`), cross-checks each paid answer against a free source, and returns **LIST / CAUTION / REJECT** with the reasons,
the cost and a Telegraph receipt per paid row.

Live (testnet): **https://rugreceipt-rho.vercel.app**

Team Tripod (gajanand27-05, Likith2005-coder, Yashash4) · Telegraph Season II hackathon, three tracks:

| Track | What | Where |
|---|---|---|
| Apps & Agents | RugReceipt: missions [#189 Exchange](https://github.com/telegraphprotocol/bounties/issues/189) and [#202 Web3 & DeFi](https://github.com/telegraphprotocol/bounties/issues/202) | this app, the [agent API](#for-agents-the-check-api) |
| Miners / Providers | RugReceipt Honeypot Simulator, **miner 6257**, FRAUD_DETECTION_GENERAL | [section](#our-telegraph-miner-rugreceipt-honeypot-simulator-fraud_detection_general) |
| Evaluators | 22 attested evaluation rows for FRAUD_DETECTION_GENERAL | [section](#our-evaluation-data-fraud_detection_general-30-nov-2026) |

Everything runs on testnet (Ethereum Sepolia, test USDC, no real value); token data is read from Ethereum mainnet.
*Disclosure: this is a hackathon entry; the team may win a prize for it. The same team builds the app, runs miner 6257 and contributed the evaluation rows, from one wallet (0x7D43…Afe7); the app never routes FRAUD_DETECTION_GENERAL to its own miner.*

> **Season II judges: 3-minute path**
> 1. Open https://rugreceipt-rho.vercel.app and check PEPE: `0x6982508145454Ce325dDbE47a25d4ec3d2311933`.
> 2. Watch the rows arrive; each paid row shows the miner, the cost and a **receipt** link (Telegraph's delivery proof for that call).
> 3. The verdict is at the top, with the reasons. The share link (`/r/<id>`) is the saved report.
> 4. A failure case: check `0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D` (a router, no pool). It stops before paying: "Nothing was charged."
> 5. Verify a receipt yourself: [this delivery proof](https://devnode.telegraphprotocol.com/v1/blocks/18/deliveries/0x69b02c53216b910105e33ba82860ca21d0f2c87766cd0c01dfd7094fd26d2c13) (our first escrow call, CRYPTO_PRICE_USD, $0.01, epoch 18) returns the payer, the miner and a Merkle proof against the epoch's deliveries root.
> 6. Agent API, one JSON object: `curl -s -X POST "https://rugreceipt-rho.vercel.app/api/check?format=json" -H "Content-Type: application/json" -d '{"token":"0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D"}'` → `{"type":"error",…,"charged":false}` ($0).
> 7. Our miner, free to call: `curl -s -X POST https://rugreceipt-rho.vercel.app/api/miner/fraud -H "Content-Type: application/json" -d '{"subject":"0x5599811ff441f045d64cad51ce4d74462faf7a1d"}'` → `FRAUD` 0.95 (a honeypot). On the node: https://devnode.telegraphprotocol.com/api/miners/6257 (active since 30 Nov).
> 8. Our evaluation rows: [`evidence/evalpool-upload-2026-11-30.json`](evidence/evalpool-upload-2026-11-30.json) (22 accepted, attested), or live: https://devnode.telegraphprotocol.com/api/evalpool/submissions/mine?submitter=0x7D4388962ED6bb057DCB975d8aAf1e3746a2Afe7&intent_id=FRAUD_DETECTION_GENERAL
> 9. Costs and limits: [Costs](#costs) and [Known limits](#known-limits).

## Telegraph intents used

Telegraph always picks the miner; RugReceipt never pins one. Every paid answer is compared with a free reference
(within 10% = confirmed); a paid answer that disagrees is shown as "looks wrong" and the reference is used.

| Check | Intent | Sent | Field read | Cross-checked against |
|---|---|---|---|---|
| Pool liquidity | `LIQUIDITY_DEPTH_VERIFY_GENERAL` | params `{pool, chain: "ethereum"}` | `liquidity_usd` | DexScreener pair liquidity |
| Holders | `TOKEN_HOLDER_COUNT_GENERAL` | params `{token, chain: "ethereum"}` | `holders_count` | honeypot.is `token.totalHolders` |
| Price | `CRYPTO_PRICE_USD` | params `{symbol}` | `price_usd` | DexScreener pair price |
| Wash trading (info only; opt-in since 28 Nov: `"wash": true`) | `WASH_TRADING_DETECTION_GENERAL` | plain-English query naming the pool | `verdict`, `wash_volume_pct` | none (shown, not used for the verdict) |
| Sanctions (with `--name`) | `SANCTIONS_SCREENING_MATCH_GENERAL` | the team/company name as the query | `matched` | US Treasury OFAC SDN list (an OFAC match always means REJECT) |

Free rows, labelled with their source: on-chain total supply (info only) and the honeypot.is sell simulation.
That honeypot row is not Telegraph intelligence. Since 30 Nov our own miner 6257 answers honeypot questions under FRAUD_DETECTION_GENERAL, but the app does not route to it (no self-routing).

## Reproduce in 5 minutes

You need Node.js 20+, git, and about 0.01 Sepolia ETH for gas (any Sepolia faucet). Everything is testnet: the USDC is a
test token anyone can mint. Use a throwaway key only. Commands work in Git Bash, PowerShell 5.1 and PowerShell 7 (one per line).

```bash
git clone https://github.com/gajanand27-05/rugreceipt && cd rugreceipt
npm install
npm test                 # offline, free: 199 tests (engine, payment rail, website, miner)
npm run wallet           # creates a throwaway wallet in .env, prints address + balances; send it ~0.01 Sepolia ETH
npm run mint             # mints 10 test USDC to that wallet
npm run deposit -- 1     # puts 1 test USDC into your Telegraph escrow (2 transactions; max 3)
npm run ask              # one paid CRYPTO_PRICE_USD request: $0.01, prints the answer and the receipt
npm run check -- 0x6982508145454Ce325dDbE47a25d4ec3d2311933    # PEPE: about $0.03, 15-30 s
```

Expected from `npm run check` on PEPE: one line per row as it finishes (value, miner, cost, ✓/⚠/✗), then
`VERDICT: LIST` (or CAUTION if a provider failed), the reasons, the total from receipts, the escrow balance before and
after, and `Saved: evidence/reports/<time>-PEPE.json`.

Failure case (free): `npm run check -- 0x7a250d5630B4cF539739dF2C5dAcb4c659F2488D` stops with "Stopped before paying: No Ethereum pool …".

Website without paying anything: `RUGRECEIPT_REPLAY=1 npx next dev -H 127.0.0.1` replays a saved PEPE report.
Without `RUGRECEIPT_REPLAY=1` the local site pays from the `.env` wallet's escrow.

### Costs

| What | Cost (test USDC) |
|---|---|
| One paid row | $0.01 (from its receipt) |
| One check | $0.03, +$0.01 with `--name`, +$0.01 with the opt-in wash check |
| Free rows (DexScreener, OFAC, on-chain supply, honeypot.is) | $0 |
| A refused check (bad address, no pool, rate limit, low balance) | $0 |
| Live site caps | 10 checks per visitor per hour, 100 per day |

**Payment rail:** requests pay from Telegraph escrow by default (one deposit, then a signed message per request, no
facilitator). Set `TELEGRAPH_PAY=x402` to pay per call with x402 instead (capped at $0.10 per request); x402 settlement
through facilitator.x402.rs has been timing out since 18 Nov 2026. On escrow a failed request is never billed.
Requests to Telegraph are public, so don't put private data in them.

### Known limits

- Testnet only (Ethereum Sepolia, test USDC); mainnet tokens are looked up, payments are testnet.
- Some providers answer wrongly; that is why every paid row is cross-checked. Reported: [#207](https://github.com/telegraphprotocol/bounties/issues/207) (liquidity $28M for a $0 pool), [#208](https://github.com/telegraphprotocol/bounties/issues/208) (sanctions), [#209](https://github.com/telegraphprotocol/bounties/issues/209) (~9.59M holders for every token).
- Holders are only trusted when they match honeypot.is; for pools it does not support (e.g. Uniswap v4) the row is "not cross-checked" and the verdict is at most CAUTION.
- Escrow receipt links (`/v1/blocks/<epoch>/deliveries/<receipt_hash>`) return 404 until Telegraph records that epoch's block (up to about an hour).
- Right after a deposit the node may still refuse a request for "insufficient escrow" for a few minutes (seen 19 Nov); nothing is charged.
- Not checked: owner mint functions, unlocked liquidity, proxy upgrades.

### Provider notes: sanctions miners (free test, 19 Nov 2026)

Three keyless sanctions miners, called directly (not through Telegraph routing), one request each, against the OFAC SDN
file of 18 Nov (`Last-Modified: Wed, 18 Nov 2026 17:35:53 GMT`). Raw responses: `evidence/sanctions-compare-2026-11-19T13-34-09-277Z.json`.

| Input | OFAC SDN (reference) | Miner 302 | Miner 64175 | Miner 5289 |
|---|---|---|---|---|
| `0x098B…2f96` (ETH) | listed: LAZARUS GROUP, entry 27307 | match, LAZARUS GROUP | match, LAZARUS GROUP | match, LAZARUS GROUP |
| Rosneft Oil Company | listed: entry 17022 | match | match | match |
| `0xd8dA…6045` (vitalik.eth) | not listed | clear | clear | clear |
| Microsoft | not listed | clear | clear | clear |
| Tether | no entry with that name (word appears in ABAN TETHER EXCHANGE) | match: ABAN TETHER EXCHANGE | clear | clear |
| Capital | no entry with that name (word in 59 names) | match: MARSHALL CAPITAL PARTNERS | clear | clear |
| Phoenix | no exact entry (vessel PHOENIX I, entry 52687) | match: GOLDEN PHOENIX | possible: PHOENIX I (score 0.875) | possible: PHOENIX I (score 0.75) |
| Diana | vessel DIANA, entry 56644 | match: a person "TORO DIAZ, Diana Lorena" | match: vessel DIANA (1.0) | match: vessel DIANA (1.0) |
| Latency (8 calls) | | 1.0-3.7 s | 0.6-2.1 s | 0.7-2.9 s |

All three are right on the listed address, the listed company and the two clean inputs. They differ on one-word names,
which is why RugReceipt treats a one-word hit as "possible match" (CAUTION, a human judges) and only a multi-word,
whole-word OFAC match as REJECT.

### What the missions measure

- **Cost per decision:** $0.03 (receipts only; +$0.01 with a name). Wash trading became opt-in on 28 Nov: it billed $0.01 per run for no usable answer.
- **Latency:** 14-32 s per check on 19 Nov, measured while the wash check was still on by default (the paid rows run in parallel; each has a 45 s limit). Not re-measured since wash became opt-in. [TODO 1 Dec: replace with the video run's measured time]
- **False clearance rate on our fixtures:** 0 of 3: the 100%-sell-tax honeypot `0x5599…a1d` → REJECT, Macca → CAUTION, PEPE → LIST.
- **Traceable evidence:** every billed row carries its receipt (and signal hash); every free row names its source. When no miner answers, the node may answer itself ("last resort", shown as miner `openai`, cost 0, no receipt): RugReceipt labels that row "node fallback, not billed" and never counts it as paid intelligence.

## Our Telegraph miner: RugReceipt Honeypot Simulator (FRAUD_DETECTION_GENERAL)

`POST /api/miner/fraud {"subject": "<Ethereum token address>"}` answers the intent's five fields (`subject`, `verdict`, `risk_score`, `signals`, `summary`). Config: [`miner/rugreceipt-honeypot-sim.yaml`](miner/rugreceipt-honeypot-sim.yaml). Free inputs only (public Ethereum RPCs), no key, no wallet.

- **How:** one `eth_simulateV1` request per step, pinned to one block, runs a buy (0.01 ETH), a transfer to a second wallet and a sell through the DEX's Router02, all from plain wallets (no funds, no helper contract). Each tax is measured against the router quote taken just before that swap, in the same simulated state.
- **Pool coverage today:** Ethereum mainnet, WETH pairs on **Uniswap V2** and **SushiSwap V2**. Uniswap V3/V4, other DEXes, non-WETH pairs, other chains, wallets (incl. EIP-7702 delegated wallets) and non-ERC-20 contracts → `INCONCLUSIVE` 0.5. V3 may be added later as a code-only change.
- **Verdicts:** sell reverts → `FRAUD` 0.95; sell tax ≥ 50% → `LIKELY_FRAUD` 0.85; 10-50% tax, blocked transfer or failed buy → `SUSPICIOUS` 0.6; all clean → `LOW` 0.15. Never `LEGITIMATE`: a simulation is not an audit (owner powers, proxies and liquidity locks are not checked).
- **Anti-bot guard:** before `FRAUD`/`LIKELY_FRAUD` it reads the pool's logs for the last ~2,000 blocks; ≥ 3 real sells from ≥ 2 wallets that received WETH → downgraded to `SUSPICIOUS` ("may be an anti-bot / contract restriction").
- **Known limits:** it simulates from fresh, clean wallets, so a token that blocks only some addresses (a per-address blacklist, or a sell limit that applies to earlier buyers) can still come back `LOW`. Seen 30 Nov: honeypot.is reported 4 of 20 holders failing to sell token 0x578c…43Af, while our simulated sell succeeded at 0% tax. Rug pulls (the liquidity owner removing the pool later) are not predicted either: a clean sell today says nothing about tomorrow's liquidity.
- **Errors:** all RPCs down → HTTP 503 (the node does not bill a failed call). Any other failure → 500, never a made-up verdict.
- **Free fixtures (27 Nov):** vensa honeypot → FRAUD (sell reverts `TRANSFER_FROM_FAILED`, 0 real sells); PEPE → LOW; USDC → LOW; Macca → INCONCLUSIVE (no V2 pool); a wallet → INCONCLUSIVE; the V2 router → INCONCLUSIVE (not an ERC-20). Evidence: `evidence/miner-fixtures-*.json`.
- **Registration:** registered on the Telegraph contract (Ethereum Sepolia) on 30 Nov 2026 as miner **6257** for FRAUD_DETECTION_GENERAL, minimum price $0.01, 1 test-USDC bond: [registerMiner tx](https://sepolia.etherscan.io/tx/0xabe41a6d8df03f98a49ce67059df98961e166c4cebf08c7940b0874a55fad84b). Active on the node since 10:54 UTC. Evidence: `evidence/miner-registration-2026-11-30T10-42-19-877Z.json`.
- **Disclosure:** the same team (Tripod) builds the RugReceipt app, runs this miner and contributes FRAUD_DETECTION evaluation rows, from the same wallet. RugReceipt does **not** route FRAUD_DETECTION_GENERAL through Telegraph to itself. Its honeypot row uses honeypot.is.

## Our evaluation data: FRAUD_DETECTION_GENERAL (30 Nov 2026)

We uploaded 22 signed question/answer pairs to Telegraph's evaluation pool for FRAUD_DETECTION_GENERAL (the pool had 90 rows from 1 contributor; it needs 3 before its questions are used). All 22 were accepted, admitted and classed `attested`. Receipt (counts, body sha256, per-row status; no row text): [`evidence/evalpool-upload-2026-11-30.json`](evidence/evalpool-upload-2026-11-30.json).

- **Mix:** 12 established tokens with no tax → `LOW 0.05` (never `LEGITIMATE`: no audit); 1 established token with a small disclosed tax → `LOW 0.10`; 1 honeypot → `FRAUD 0.95`; 8 tokens whose liquidity was pulled by the same wallet that added it, after other wallets had traded → `LIKELY_FRAUD 0.85`.
- **Sources:** Etherscan (verified token pages; the removeLiquidity transaction for every liquidity-pull row, each re-checked on-chain), honeypot.is (taxes, holder sells), CoinGecko. Candidates came from Uniswap V2 `PairCreated`, `Mint`, `Burn` and `Swap` logs over 14 days. A token was dropped whenever two sources disagreed, never relabelled (e.g. MKR, and a token that honeypot.is calls a honeypot while our simulator sells it fine).
- **Better/worse answers:** every better answer states only facts from its evidence, with the source named; the worse answers are plausible wrong verdicts (over-claiming "audited and safe", a confident false positive, or "it simulates cleanly, so it's safe" for a pulled pool), not our miner's output.
- **Disclosure:** labels from public on-chain evidence (Etherscan) and honeypot.is; row text generated from templates written with Claude (AI); every row reviewed by the team before upload; the same team runs miner 6257 for this intent.
- **Why the rows are not in this repo:** half of each pool is a hidden test set that only validators see. Publishing our questions and answers would let any miner, ours included, read the test answers.

## For agents: the check API

`POST https://rugreceipt-rho.vercel.app/api/check` with `{"token": "0x…", "name": "<optional team name>"}` (add `"wash": true` to opt in to the wash-trading check).
- Default: newline-delimited JSON, one `{"type":"row"}` line per check as it finishes, then `{"type":"done","id","report"}`.
- `?format=json`: one JSON object, sent when the check ends: the same `done` message (with the full `report`), or `{"type":"error","message","charged"}`. For agent HTTP tools that can't read a stream.
- `charged: false` on an error means nothing was paid. Saved reports: `/r/<id>` (page) and `/r/<id>/json`.

## Try it and tell us

We want to know how it does on tokens we haven't tried. Run one check (or the free replay site), then
[open an issue with the "Tried it" template](../../issues/new?template=tried-it.md): the token, the verdict, the cost, a
receipt hash, and what broke or looked wrong. Wrong verdicts are the most useful reports.

## More commands

```bash
npm run ask -- '{"query":"Will London get rain in the next 24 hours?"}'           # any routed question, $0.01
npm run check -- <token address> --name "Team or company name"                    # adds the sanctions check, about $0.05
```

Before paying anything `npm run check` checks the token address, `EVM_PRIVATE_KEY`, the balance it pays from, and that
the token has an Ethereum pool. Discover intents and miners for free:
`https://devnode.telegraphprotocol.com/engine/v1/intents` and `https://devnode.telegraphprotocol.com/api/miners?intent=FX_NOW_EUR`.

## License

MIT, see [LICENSE](LICENSE).
