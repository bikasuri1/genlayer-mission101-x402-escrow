// Test: deploy X402Escrow for W1 and discover the contract address from the receipt.
// Usage: node deploy-test.mjs 1
import fs from "node:fs";
import { createClient, createAccount } from "genlayer-js";
import { studioDevnet } from "genlayer-js/chains";

const [,, walletNum] = process.argv;
const keyFile = walletNum === "2"
  ? "/home/hatch/workspace/testnet-wallet-2-backup.txt"
  : "/home/hatch/workspace/flop-eoa-backup.txt";
const content = fs.readFileSync(keyFile, "utf8");
let pk = null;
for (const line of content.split("\n")) {
  const m = line.match(/private\s*key\s*[:=]\s*(0x[0-9a-fA-F]{64})/i);
  if (m) { pk = m[1]; break; }
}
if (!pk) { const m2 = content.match(/0x[0-9a-fA-F]{64}/); if (m2) pk = m2[0]; }
if (!pk) { console.error("no key"); process.exit(2); }

const account = createAccount(pk);
console.log("deployer:", account.address);
const client = createClient({ chain: studioDevnet, account });
const code = fs.readFileSync("/home/hatch/workspace/genlayer/mission101/contracts/x402_escrow.py", "utf8");
console.log("code bytes:", code.length);

const arbiter = walletNum === "2"
  ? "0xA54cFB28BDfba7f8A6A0bD67B6191Cfb4356996B"
  : "0x4b026810de5a160a5F51edeA1b1cc039E57B6B23";

const args = [
  "JSONPlaceholder Post #1 Delivery",
  "The freelancer must deliver the exact JSON content of JSONPlaceholder post number 1 (https://jsonplaceholder.typicode.com/posts/1). The deliverable is the full JSON object of that post.",
  "The delivered work must be the JSON of JSONPlaceholder post #1: it must contain id equal to 1, userId equal to 1, a non-empty title string, and a non-empty body string. Any other post id or unrelated content fails.",
  "A public URL that returns the JSON of JSONPlaceholder post #1. The URL must be fetchable over plain HTTPS and return JSON with id 1.",
  arbiter,
  3n,
];
console.log("--- estimateTransactionFees (deploy) ---");
const fees = await client.estimateTransactionFees({});
console.log("fees feeValue:", fees.feeValue?.toString());
console.log("--- deployContract ---");
const txHash = await client.deployContract({ code, args, fees });
console.log("DEPLOY_TX_HASH:", txHash);
console.log("--- waitForTransactionReceipt ---");
try {
  const rc = await client.waitForTransactionReceipt({ hash: txHash, interval: 5000, retries: 60 });
  console.log("RECEIPT:", JSON.stringify(rc, (k, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 2500));
} catch (e) {
  console.log("receipt error:", (e && e.message ? e.message : String(e)).slice(0, 500));
}
console.log("DONE");
