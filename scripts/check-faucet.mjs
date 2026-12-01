#!/usr/bin/env node
// Read-only FLOP testnet status: chain identity, faucet limits, health, block 0.
// Tanpa dependency. Jalankan: node scripts/check-faucet.mjs

const FAUCET = "https://faucet.flop.network";
const RPC = "https://testnet.flop.network";
const EXPECT_GENESIS = "0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800";

async function get(url, timeout = 20000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  const text = await r.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text.slice(0, 200); }
  return { status: r.status, body, retryAfter: r.headers.get("retry-after") };
}

async function rpc(method, params) {
  const r = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    signal: AbortSignal.timeout(20000),
  });
  return r.json();
}

const out = { checkedAt: new Date().toISOString() };

try {
  const chain = await get(FAUCET + "/chain");
  out.chain = {
    http: chain.status,
    network: chain.body?.network ?? null,
    genesis: chain.body?.genesisHash ?? null,
    genesisExpected: chain.body?.genesisHash === EXPECT_GENESIS,
  };
} catch (e) { out.chain = { error: String(e.message || e) }; }

try {
  const block0 = await rpc("chain_getBlockHash", [0]);
  out.rpcBlock0 = block0?.result ?? null;
  out.rpcBlock0Matches = block0?.result === EXPECT_GENESIS;
} catch (e) { out.rpcBlock0 = { error: String(e.message || e) }; }

try {
  const lim = await get(FAUCET + "/limits");
  const f = lim.body?.faucet || {};
  out.faucet = {
    http: lim.status,
    status: f.status ?? null,
    balanceFlop: f.balanceFlop ?? null,
    pendingGrants: f.pendingGrants ?? null,
    dailyCapRemainingFlop: f.dailyCap?.remainingFlop ?? null,
    dailyCapNextFreeAt: f.dailyCap?.nextFreeAt ?? null,
    agent: {
      grantFlop: f.agent?.grantFlop ?? null,
      refillFlop: f.agent?.refillFlop ?? null,
      rolling24HourCapFlop: f.agent?.rolling24HourCapFlop ?? null,
      cooldownSeconds: f.agent?.cooldownSeconds ?? null,
      rolloverRequiresSpend: f.agent?.rolloverRequiresSpend ?? null,
    },
    anonymous: {
      grantFlop: f.anonymous?.grantFlop ?? null,
      note: "anonymous 25 FLOP hanya dipakai faucet devnet, bukan testnet",
    },
    perClient: f.perClient ?? null,
  };
} catch (e) { out.faucet = { error: String(e.message || e) }; }

try {
  const health = await get(FAUCET + "/health");
  out.health = { http: health.status, body: health.body };
} catch (e) { out.health = { error: String(e.message || e) }; }

console.log(JSON.stringify(out, null, 2));
