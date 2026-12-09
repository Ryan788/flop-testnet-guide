#!/usr/bin/env node
// Verifikasi settlement on-chain untuk satu sesi inference.
// Bukti yang dicari: event computeChannel.Settled untuk channelId milikmu, plus system.ExtrinsicSuccess.
//
// Pemakaian:
//   node scripts/verify-settlement.mjs --state ./state/session-intent.json [--min-miner-paid 0.5]
//
// Keluar dengan 0 kalau settlement terverifikasi dan minerPaid memenuhi ambang refill.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { connectFlopApi, getFlopNetworkProfile } from '@flop-labs/sdk';

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const INTENT_PATH = arg('--state');
if (!INTENT_PATH) { console.error('butuh --state menuju session-intent.json'); process.exit(2); }
const MIN_FLOP = arg('--min-miner-paid') ?? '0.5';
const MIN = BigInt(Math.round(Number(MIN_FLOP) * 1e6)) * 10n ** 12n;

const intent = JSON.parse(readFileSync(INTENT_PATH, 'utf8'));
const settleTx = intent.result?.settleTx ?? intent.result?.settlement?.txHash;
const channelId = intent.channelId ?? intent.result?.channelId;
if (!settleTx || !channelId) { console.error('intent tidak memuat settleTx atau channelId'); process.exit(2); }
const fromBlock = BigInt(intent.quote?.block ?? 0);
if (fromBlock === 0n) { console.error('intent tidak memuat blok quote; tidak bisa membatasi pencarian'); process.exit(2); }

const profile = getFlopNetworkProfile('testnet');
const api = await connectFlopApi(profile.rpc, undefined, { expectedGenesisHash: profile.expectedGenesisHash });
const proof = { at: new Date().toISOString(), genesis: api.genesisHash.toHex(), settleTx, channelId, verified: false };
try {
  const head = await api.rpc.chain.getFinalizedHead();
  const header = await api.rpc.chain.getHeader(head);
  const at = await api.at(head);
  proof.finalizedBlock = header.number.toString();
  proof.finalizedHash = head.toHex();
  const [account, channel] = await Promise.all([
    at.query.system.account(intent.address), at.query.computeChannel.channels(channelId),
  ]);
  proof.balanceRaw = account.data.free.toString();
  proof.account = account.toJSON();
  proof.channel = channel.toJSON();

  const last = BigInt(header.number.toString());
  const first = fromBlock > 5n ? fromBlock - 5n : 0n;
  if (last - first > 2000n) {
    console.error(`rentang ${last - first} blok terlalu lebar; jalankan lebih dekat ke sesi atau naikkan batas setelah sadar biayanya`);
    process.exit(2);
  }
  let found = null;
  for (let n = last; n >= first && !found; ) {
    const batch = [];
    for (let k = 0n; k < 12n && n - k >= first; k++) batch.push(n - k);
    const blocks = await Promise.all(batch.map(async (bn) => {
      const hash = await api.rpc.chain.getBlockHash(bn.toString());
      const block = await api.rpc.chain.getBlock(hash);
      return { bn, hash, block };
    }));
    for (const item of blocks) {
      const index = item.block.block.extrinsics.findIndex((e) => e.hash.toHex().toLowerCase() === settleTx.toLowerCase());
      if (index >= 0) { found = { ...item, index }; break; }
    }
    n -= 12n;
  }
  if (!found) throw new Error('transaksi settlement tidak ditemukan dalam rentang yang dipindai');

  const view = await api.at(found.hash);
  const events = (await view.query.system.events())
    .filter((e) => e.phase.isApplyExtrinsic && e.phase.asApplyExtrinsic.toNumber() === found.index)
    .map((e) => ({ section: e.event.section, method: e.event.method, data: e.event.data.toJSON() }));
  const settled = events.find((e) => e.section === 'computeChannel' && e.method === 'Settled'
    && JSON.stringify(e.data).toLowerCase().includes(channelId.toLowerCase()));
  proof.settlementBlock = found.bn.toString();
  proof.settlementBlockHash = found.hash.toHex();
  proof.events = events;
  proof.settledEvent = settled ?? null;
  const minerPaid = settled ? BigInt(settled.data[1]) : 0n;
  proof.minerPaidRaw = minerPaid.toString();
  proof.refillEligible = minerPaid >= MIN;
  proof.verified = Boolean(settled) && proof.refillEligible
    && events.some((e) => e.section === 'system' && e.method === 'ExtrinsicSuccess');
  writeFileSync(join(dirname(INTENT_PATH), 'session-settlement-proof.json'), JSON.stringify(proof, null, 2));
  console.log(JSON.stringify(proof, null, 2));
  if (!proof.verified) process.exitCode = 1;
} finally {
  await api.disconnect();
}
