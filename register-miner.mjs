// Registers the RugReceipt honeypot-simulator miner on the Telegraph contract (Sepolia):
// re-checks the pinned YAML's sha256, approves exactly the quoted bond (1 test USDC), then registerMiner.
// Saves tx hashes + the registrationId from the event to evidence/. Spends the bond + gas: run only with the user's yes.
// Usage: node --env-file=.env register-miner.mjs
import { privateKeyToAccount } from "viem/accounts";
import { createWalletClient, createPublicClient, http, parseAbi, erc20Abi, formatUnits, decodeEventLog } from "viem";
import { sepolia } from "viem/chains";
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { CONFIG } from "./lib/config.mjs";

const YAML_URL = "https://raw.githubusercontent.com/gajanand27-05/rugreceipt/e0804085b82f0b0cdaf70971d3d890df440ee6a5/miner/rugreceipt-honeypot-sim.yaml";
const YAML_HASH = "0xc1384d75371d105c1fcc65846a72443c82be7e1ccf3c5fcae97b9c5e4ccb4fd6";
const INTENTS = ["FRAUD_DETECTION_GENERAL"];
const MIN_PRICE = 10000n; // $0.01

const transport = http(CONFIG.sepoliaRpc);
const account = privateKeyToAccount(process.env.EVM_PRIVATE_KEY);
const wallet = createWalletClient({ account, chain: sepolia, transport });
const client = createPublicClient({ chain: sepolia, transport });
const abi = parseAbi([
  "function quoteMinerBond(uint256) view returns (uint256)",
  "function registerMiner(string,bytes32,address,uint256,string[]) returns (uint256)",
]);
const ev = { at: new Date().toISOString(), wallet: account.address, diamond: CONFIG.diamond, yamlUrl: YAML_URL, yamlHash: YAML_HASH, intents: INTENTS, minPrice: MIN_PRICE.toString() };

const body = Buffer.from(await (await fetch(YAML_URL)).arrayBuffer());
const sha = "0x" + createHash("sha256").update(body).digest("hex");
if (sha !== YAML_HASH) { console.error(`YAML hash changed (${sha}). Stopping, nothing sent.`); process.exit(1); }
const bond = await client.readContract({ address: CONFIG.diamond, abi, functionName: "quoteMinerBond", args: [1n] });
if (bond !== 1_000_000n) { console.error(`Bond quote is ${formatUnits(bond, 6)} USDC, not 1.00. Stopping, nothing sent.`); process.exit(1); }
console.log(`YAML sha256 OK (${body.length} B), bond 1.00 USDC. Sending approve + registerMiner from ${account.address} ...`);

async function send(label, request) {
  const hash = await wallet.writeContract(request);
  console.log(`${label} tx: https://sepolia.etherscan.io/tx/${hash}`);
  const receipt = await client.waitForTransactionReceipt({ hash });
  ev[label] = { hash, status: receipt.status, block: receipt.blockNumber.toString(), gasUsed: receipt.gasUsed.toString() };
  if (receipt.status !== "success") { save(); console.error(`${label} failed (${receipt.status}). Stopping.`); process.exit(1); }
  return receipt;
}
const save = () => { const f = `evidence/miner-registration-${ev.at.replace(/[:.]/g, "-")}.json`; writeFileSync(f, JSON.stringify(ev, null, 2) + "\n"); console.log(`Saved ${f}`); };

await send("approve", { address: CONFIG.usdc, abi: erc20Abi, functionName: "approve", args: [CONFIG.diamond, bond] });
const reg = await send("registerMiner", { address: CONFIG.diamond, abi, functionName: "registerMiner", args: [YAML_URL, YAML_HASH, account.address, MIN_PRICE, INTENTS] });

// The Diamond's event ABI isn't published to us: keep every log raw, and pick the registrationId as the
// topic/word equal to a small integer emitted by the Diamond (checked by hand against GET /api/miners/<id>).
ev.logs = reg.logs.map((l) => ({ address: l.address, topics: l.topics, data: l.data }));
ev.diamondLogTopics = reg.logs.filter((l) => l.address.toLowerCase() === CONFIG.diamond.toLowerCase()).map((l) => l.topics.slice(1).map((t) => BigInt(t).toString()));
save();
console.log("Diamond log indexed args (decimal):", JSON.stringify(ev.diamondLogTopics));
