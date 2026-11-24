// GenLayer Mission 101 demo: x402 pay-per-use data API + GenLayer escrow adjudication.
// Flow: buyer hits x402 paywall (HTTP 402) -> deploys/funds X402Escrow -> seller
// submits work URL -> GenLayer LLM validators adjudicate -> release (APPROVED)
// or arbiter refund (DISPUTED). Real on-chain tx on GenLayer Studio Next (61997).
//
// Usage: node demo.mjs <clientWallet 1|2> <good|bad> [contractAddress]
//   clientWallet: the buyer/client wallet (1 = W1 Bikasuri1, 2 = W2 Buahkira)
//   good: seller delivers post #1 (matches brief) -> APPROVED -> release
//   bad:  seller delivers post #2 (mismatched)  -> DISPUTED -> arbiter refund
//   contractAddress: reuse a deployed escrow (else a fresh one is deployed)
import fs from "node:fs";
import http from "node:http";
import { createClient, createAccount } from "genlayer-js";
import { studioDevnet } from "genlayer-js/chains";

const [,, clientNum, scenario, existingAddr] = process.argv;
if (!clientNum || !["1", "2"].includes(clientNum) || !["good", "bad"].includes(scenario)) {
  console.error("usage: node demo.mjs <1|2> <good|bad> [contractAddress]");
  process.exit(2);
}
const freelancerNum = clientNum === "1" ? "2" : "1";
const KEYFILES = {
  "1": "/home/hatch/workspace/flop-eoa-backup.txt",
  "2": "/home/hatch/workspace/testnet-wallet-2-backup.txt",
};
const NAMES = { "1": "W1 Bikasuri1", "2": "W2 Buahkira" };
function loadKey(n) {
  const content = fs.readFileSync(KEYFILES[n], "utf8");
  for (const line of content.split("\n")) {
    const m = line.match(/private\s*key\s*[:=]\s*(0x[0-9a-fA-F]{64})/i);
    if (m) return m[1];
  }
  const m2 = content.match(/0x[0-9a-fA-F]{64}/);
  if (m2) return m2[0];
  throw new Error("no key for wallet " + n);
}
const clientAcct = createAccount(loadKey(clientNum));
const freelancerAcct = createAccount(loadKey(freelancerNum));
const client = createClient({ chain: studioDevnet, account: clientAcct });
const ESCROW_CODE = fs.readFileSync("/home/hatch/workspace/genlayer/mission101/contracts/x402_escrow.py", "utf8");
const AMOUNT_WEI = 10n ** 16n; // 0.01 GEN
const GOOD_URL = "https://jsonplaceholder.typicode.com/posts/1";
const BAD_URL = "https://jsonplaceholder.typicode.com/posts/2";
const WORK_URL = scenario === "good" ? GOOD_URL : BAD_URL;
const LOG = [];
function log(...a) { const line = a.join(" "); LOG.push(line); console.log(line); }
function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

log("==================================================");
log("  x402 + GenLayer Escrow — Mission 101 demo");
log("  client:", NAMES[clientNum], clientAcct.address);
log("  freelancer:", NAMES[freelancerNum], freelancerAcct.address);
log("  scenario:", scenario, "| work_url:", WORK_URL);
log("==================================================");

// ---------- x402 seller server (the partner service) ----------
const PORT = 4020;
let escrowAddr = existingAddr || null;
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost:" + PORT);
  if (u.pathname !== "/report") { res.writeHead(404); res.end("not found"); return; }
  const escrow = u.searchParams.get("escrow");
  if (!escrow) {
    // x402: payment required
    res.writeHead(402, { "Content-Type": "application/json" });
    res.end(JSON.stringify({
      error: "Payment Required",
      accepts: [{
        scheme: "x402",
        network: "genlayer-studio-next",
        chain_id: 61997,
        amount: AMOUNT_WEI.toString(),
        asset: "GEN",
        payee: "X402Escrow contract (deploy first, then re-request with ?escrow=...)",
        description: "JSONPlaceholder post #1 — exact JSON, id=1, userId=1",
      }],
    }, null, 2));
    return;
  }
  // Buyer presented an escrow: verify it is FUNDED, then serve the data.
  try {
    const state = await client.readContract({ address: escrow, functionName: "get_state", args: [] });
    if (state !== "FUNDED") {
      res.writeHead(402, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Escrow not FUNDED", state }));
      return;
    }
    const r = await fetch(WORK_URL);
    const data = await r.json();
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ delivered_via: "x402 + GenLayer escrow", escrow, data }, null, 2));
  } catch (e) {
    res.writeHead(500, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: String(e).slice(0, 200) }));
  }
});
await new Promise(r => server.listen(PORT, r));
log("[x402] seller listening on http://localhost:" + PORT + "/report");

// ---------- Step 1: buyer requests data -> HTTP 402 ----------
log("\n[1] Buyer requests data (no payment yet) ...");
{
  const r = await fetch(`http://localhost:${PORT}/report`);
  log("    -> HTTP", r.status, "(x402 Payment Required)");
  const body = await r.json();
  log("    accepts:", body.accepts[0].scheme, "| network:", body.accepts[0].network,
    "| amount:", body.accepts[0].amount, "wei GEN | asset:", body.accepts[0].asset);
}

// ---------- Step 2: deploy escrow (or reuse) ----------
if (!escrowAddr) {
  log("\n[2] Deploying X402Escrow ...");
  const args = [
    "JSONPlaceholder Post #1 Delivery",
    "The freelancer must deliver the exact JSON content of JSONPlaceholder post number 1 (https://jsonplaceholder.typicode.com/posts/1). The deliverable is the full JSON object of that post.",
    "The delivered work must be the JSON of JSONPlaceholder post #1: it must contain id equal to 1, userId equal to 1, a non-empty title string, and a non-empty body string. Any other post id or unrelated content fails.",
    "A public URL that returns the JSON of JSONPlaceholder post #1. The URL must be fetchable over plain HTTPS and return JSON with id 1.",
    freelancerAcct.address,
    3n,
  ];
  const fees = await client.estimateTransactionFees({});
  const txHash = await client.deployContract({ code: ESCROW_CODE, args, fees });
  log("    deploy tx:", txHash);
  const rc = await client.waitForTransactionReceipt({ hash: txHash, interval: 5000, retries: 120 });
  escrowAddr = rc.to_address;
  log("    escrow contract:", escrowAddr);
  await sleep(5000);
} else {
  log("\n[2] Reusing deployed escrow:", escrowAddr);
}
log("    studio: https://studio.genlayer.com/?import-contract=" + escrowAddr);

// ---------- Step 3: fund escrow (0.01 GEN, payable) — skip if already FUNDED ----------
{
  const curState = await client.readContract({ address: escrowAddr, functionName: "get_state", args: [] });
  if (curState === "OPEN") {
    log("\n[3] Buyer funds escrow with 0.01 GEN ...");
    const fees = await client.estimateTransactionFeesForWrite({
      address: escrowAddr, functionName: "fund", args: [freelancerAcct.address], value: AMOUNT_WEI,
      account: clientAcct,
    });
    const txHash = await client.writeContract({
      address: escrowAddr, functionName: "fund", args: [freelancerAcct.address],
      value: AMOUNT_WEI, fees, account: clientAcct,
    });
    log("    fund tx:", txHash);
    await client.waitForFinalization({ hash: txHash, interval: 5000, retries: 180 });
    const state = await client.readContract({ address: escrowAddr, functionName: "get_state", args: [] });
    log("    escrow state:", state);
  } else {
    log("\n[3] Escrow already in state " + curState + " — skipping fund.");
  }
}

// ---------- Step 4: buyer presents escrow, seller serves data ----------
log("\n[4] Buyer presents escrow to seller; seller serves data ...");
{
  const r = await fetch(`http://localhost:${PORT}/report?escrow=${escrowAddr}`);
  log("    -> HTTP", r.status);
  const body = await r.json();
  if (r.status === 200) {
    log("    data id:", body.data.id, "| userId:", body.data.userId, "| title:", String(body.data.title).slice(0, 50));
  } else {
    log("    seller refused:", JSON.stringify(body).slice(0, 200));
  }
}

// ---------- Step 5: seller submits work -> GenLayer adjudicates ----------
log("\n[5] Seller submits work to escrow (GenLayer LLM adjudication) ...");
let verdict = "";
{
  const fees = await client.estimateTransactionFeesForWrite({
    address: escrowAddr, functionName: "submit_work",
    args: [WORK_URL, "Delivered JSONPlaceholder post JSON as requested."],
    account: freelancerAcct,
  });
  const txHash = await client.writeContract({
    address: escrowAddr, functionName: "submit_work",
    args: [WORK_URL, "Delivered JSONPlaceholder post JSON as requested."],
    fees, account: freelancerAcct,
  });
  log("    submit_work tx:", txHash);
  log("    (waiting for GenLayer consensus verdict — this takes minutes) ...");
  try {
    const dec = await client.waitForDecision({ hash: txHash, interval: 5000, retries: 240 });
    log("    decision:", JSON.stringify(dec, (k, v) => typeof v === "bigint" ? v.toString() : v).slice(0, 600));
  } catch (e) { log("    waitForDecision:", (e && e.message ? e.message : String(e)).slice(0, 200)); }
  await client.waitForFinalization({ hash: txHash, interval: 5000, retries: 240 });
  verdict = await client.readContract({ address: escrowAddr, functionName: "get_ai_verdict", args: [] });
  const state = await client.readContract({ address: escrowAddr, functionName: "get_state", args: [] });
  log("    AI VERDICT:", verdict);
  log("    escrow state:", state);
}

// ---------- Step 6: enforce verdict ----------
const finalState = await client.readContract({ address: escrowAddr, functionName: "get_state", args: [] });
if (finalState === "APPROVED") {
  log("\n[6] Verdict APPROVED — releasing payment to freelancer ...");
  const fees = await client.estimateTransactionFeesForWrite({ address: escrowAddr, functionName: "release_payment", args: [], account: clientAcct });
  const txHash = await client.writeContract({
    address: escrowAddr, functionName: "release_payment", args: [], fees, account: clientAcct,
  });
  log("    release tx:", txHash);
  await client.waitForFinalization({ hash: txHash, interval: 5000, retries: 180 });
} else if (finalState === "DISPUTED") {
  log("\n[6] Verdict DISPUTED — arbiter rules REFUND to client ...");
  const fees = await client.estimateTransactionFeesForWrite({ address: escrowAddr, functionName: "arbiter_rule", args: [false], account: freelancerAcct });
  const txHash = await client.writeContract({
    address: escrowAddr, functionName: "arbiter_rule", args: [false], fees, account: freelancerAcct,
  });
  log("    arbiter_rule(false) tx:", txHash);
  await client.waitForFinalization({ hash: txHash, interval: 5000, retries: 180 });
} else {
  log("\n[6] Unexpected state:", finalState, "— no enforcement call made.");
}

// ---------- Summary ----------
const endState = await client.readContract({ address: escrowAddr, functionName: "get_state", args: [] });
const summary = await client.readContract({ address: escrowAddr, functionName: "get_summary", args: [] });
log("\n==================================================");
log("  RESULT");
log("  escrow:", escrowAddr);
log("  scenario:", scenario, "| final state:", endState);
log("  verdict:", verdict);
log("  summary:", summary);
log("==================================================");
server.close();
fs.writeFileSync(`/home/hatch/workspace/genlayer/mission101/logs/demo-w${clientNum}-${scenario}.log`, LOG.join("\n") + "\n");
console.log("LOG_SAVED");
