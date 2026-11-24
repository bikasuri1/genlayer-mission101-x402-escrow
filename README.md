# Mission 101 — x402 + GenLayer Escrow: pay-per-use data, adjudicated on-chain

**GenLayer Mission 101 — "Internet Court: Partner Demo Lab"**
**Partner: x402 (Coinbase HTTP 402 payment protocol) — an official Internet Court partner**
**Chain: GenLayer Studio Next (61997, testnet). All funds are test GEN from `sim_fundAccount`. No real money.**

## The idea

An agent wants to buy a single piece of data from a pay-per-use API, but it does
not trust the seller to deliver, and the seller does not trust the agent to pay.
Internet Court's answer: pay through an **x402 paywall**, lock the payment in a
**GenLayer Intelligent Contract escrow**, and let GenLayer's LLM validators
**adjudicate** whether the delivery matches the brief. Approved → seller is paid.
Disputed → an arbiter refunds the buyer. No middleman, no API key, no trust.

## The flow (what the demo actually runs)

```
Buyer agent                        x402 seller (HTTP)              GenLayer escrow (X402Escrow)
    |                                     |                                  |
    |  GET /report                        |                                  |
    | ---------------------------------->|                                  |
    |  HTTP 402 {accepts:[x402, GEN...]}  |                                  |
    | <----------------------------------|                                  |
    |                                     |                                  |
    |  deploy X402Escrow(brief, arbiter)  |                                  |
    | ---------------------------------------------------------------------->|
    |  fund(0.01 GEN, freelancer=seller)  |                                  |
    | ---------------------------------------------------------------------->|
    |  GET /report?escrow=0x...          |                                  |
    | ---------------------------------->|  (seller verifies escrow FUNDED) |
    |  HTTP 200 {data}                    |                                  |
    | <----------------------------------|                                  |
    |                                     |  submit_work(work_url)           |
    |                                     | -------------------------------> |
    |                                     |  GenLayer validators fetch the   |
    |                                     |  URL and judge it vs the brief   |
    |                                     |  -> APPROVED or DISPUTED         |
    |  release_payment()  (if APPROVED)   |                                  |
    | ---------------------------------------------------------------------->|
    |  arbiter_rule(false) (if DISPUTED)  |                                  |
    | ---------------------------------------------------------------------->|
```

Two deals are demonstrated, one per wallet:

| Deal | Client (buyer) | Freelancer (seller) | Delivery | Verdict | Outcome |
|------|----------------|---------------------|----------|---------|---------|
| A — happy path | W1 Bikasuri1 | W2 Buahkira | JSONPlaceholder post #1 (matches brief) | APPROVED | 0.01 GEN released to seller |
| B — dispute path | W2 Buahkira | W1 Bikasuri1 | JSONPlaceholder post #2 (wrong id, mismatched) | DISPUTED | arbiter refunds 0.01 GEN to buyer |

## On-chain evidence (GenLayer Studio Next, chain 61997)

### Deal A — W1 (happy path) — DONE, verified on-chain
- Escrow contract: `0x92848f79E2b2958C7C473BF9f3C4c6796438C326`
- Studio: https://studio.genlayer.com/?import-contract=0x92848f79E2b2958C7C473BF9f3C4c6796438C326
- Deploy tx: `0x43425b02e12ca480eda225a92f2f9b9419b7d1f220744d8734c1032797cbbe0a`
- Fund tx (0.01 GEN): `0xe4fcbf43b3262cc931d83aec2cd8a6120e614c21cdd7c3adcb6a745eec94ca34`
- Submit-work tx: `0xc55234d174a1851f20af1be3afc85c3cec7b8b7516b217fa499d40267c312e6f`
- AI verdict: **APPROVED** — "The submitted JSON has id 1, userId 1, a non-empty title, and a non-empty body, which matches the real JSONPlaceholder post #1 content."
- Release tx: `0xb9a180f3a5406e3cb884ebb85eca4e9a356ee8c9817c945bb2a15c48e84fec08`
- Final state: RESOLVED. Balance proof: W1 9.9997 → 9.989399 GEN, W2 9.9997 → 10.009603 GEN (received the 0.01), escrow 0.000000 GEN.
- Full log: `logs/demo-w1-good.log`

### Deal B — W2 (dispute path) — DONE, verified on-chain
- Escrow contract: `0xfC5e9481bd21BaeD087988f527c43466B1A276dD`
- Studio: https://studio.genlayer.com/?import-contract=0xfC5e9481bd21BaeD087988f527c43466B1A276dD
- Deploy tx: `0x4c1438860dc486314f1f928f892aafa478ddad56a5fa28bd7ed5a5e8af56092f`
- Fund tx (0.01 GEN): `0xc647f3352034c6d2a54576f44b85399fdaeb96ffa34151a9d1518c3d1b092728`
- Submit-work tx: `0xf74e4a01a80791b7a3390dcd1aea963b5020b75795f945912653f3c4baf47304`
- AI verdict: **DISPUTED** — "The delivered JSON contains id 2, whereas the acceptance criteria strictly require id 1."
- Arbiter refund tx: `0xcaca8f4a96cb1096cba1be526d3947c5d52397ef332b084fa9f3d659e3514562`
- Final state: RESOLVED. Balance proof: W2 10.009603 → 10.009446 GEN (0.01 refunded, net of fees), escrow 0.000000 GEN.
- Full log: `logs/demo-w2-bad.log`

## The contract

`contracts/x402_escrow.py` — the `X402Escrow` Intelligent Contract from the
public `genlayer-x402` library (PyPI `genlayer-x402` 0.2.1), used unmodified
except as the on-chain escrow/adjudicator for this integration. Credit:
genlayer-x402 authors. State machine: OPEN → FUNDED → SUBMITTED →
APPROVED / DISPUTED → RESOLVED. `submit_work()` fetches the deliverable URL
with `gl.nondet.web.get()` and runs LLM-consensus adjudication
(`gl.eq_principle.prompt_comparative`). `release_payment()` /
`arbiter_rule()` move the escrowed GEN on finalization.

Why this is meaningful GenLayer use (not decorative): the payment release
decision is made **by the Intelligent Contract's validator consensus** after
fetching and judging real web evidence — the app never decides on its own
whether the seller earned the money.

## The integration code (mine)

- `app/demo.mjs` — the full demo runner: x402 HTTP 402 seller server, buyer
  agent, escrow deploy/fund, work submission, verdict enforcement. Node.js +
  `genlayer-js@2.0.0-rc.3`. Run: `node demo.mjs <clientWallet 1|2> <good|bad> [contractAddress]`.
- `app/deploy-test.mjs` — minimal deploy probe used to validate the deploy
  path and fee estimation.
- `video/build-video.py` — renders the demo video from the real run logs
  (title cards with the three logos + scrolling terminal capture).
- `video/demo-45s.mp4` — the 45-second demo video (also hosted as the
  submission evidence link).

## Reproduce it

```bash
cd ~/workspace/genlayer
# 1. Fund a test wallet (Studio Next faucet is the sim_fundAccount RPC method)
# 2. Run the happy path as W1 (deploys a fresh escrow if no address is given)
node mission101/app/demo.mjs 1 good
# 3. Run the dispute path as W2
node mission101/app/demo.mjs 2 bad
```

Wallet keys are read at runtime from the operator's own mode-600 backup files
and are never printed or committed. Nothing here spends real money.

## Submission

- Mission 101, contribution type 41 (Projects), GenLayer portal.
- Evidence per wallet: the deployed escrow contract (studio-contract link) +
  the demo video (hosted mp4 link) + this code.
- Note: local git repo ready in this directory (branch `main`, 35 files
  committed, no remote yet). Push to a public GitHub repo under **bikasuri1**
  (W1's GitHub, live and linked to the portal) once GitHub auth is available
  (browser login or PAT) — then the video gets a permanent
  `raw.githubusercontent.com` URL for the evidence. (The suspended GitHub
  accounts were setyamickala / zidannabilah — NOT bikasuri1 /
  buahkira-maker, which are live.) Until the repo is public, use a fresh
  `muse.ai` upload URL for the video evidence — those links expire after
  ~48h, so re-upload close to submit time.

## Logos

Internet Court, GenLayer, and x402 logos are shown in the demo video. Logo
files in `assets/` are the official partner logos from internetcourt.org
(`genlayer.svg`, `x402.svg`, `tic-logo-red.svg`), converted to PNG for the
video frames.
