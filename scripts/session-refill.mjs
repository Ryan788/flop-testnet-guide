#!/usr/bin/env node
// Satu sesi inference berbayar yang diverifikasi lebih dulu, lalu bukti untuk syarat refill.
//
// Default READ-ONLY: memeriksa miner, offer, endpoint, fee, dan anggaran, lalu abort sebelum
// tanda tangan. Tambahkan --execute untuk benar-benar membuka channel dan membayar miner.
//
// Pemakaian:
//   FLOP_PASS=... node scripts/session-refill.mjs --keystore ./keystore.json \
//     --miner 5... --endpoint https://miner.example --model qwen/qwen3-8b --escrow 0.6 \
//     [--max-tokens 96] [--state ./state] [--execute]
//
// Butuh @flop-labs/cli 0.11.1 / @flop-labs/sdk 0.16.0 dan @polkadot/keyring 14.

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Keyring } from '@polkadot/keyring';
import { cryptoWaitReady, decodeAddress } from '@polkadot/util-crypto';
import { u8aToHex, hexToU8a } from '@polkadot/util';
import {
  computeChannel, connectFlopApi, getFlopNetworkProfile, listDirectSessionOffers, runDirectSession,
} from '@flop-labs/sdk';

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const EXECUTE = argv.includes('--execute');
const KEYSTORE = resolve(arg('--keystore') ?? process.env.FLOP_KEYSTORE ?? '');
const PASS_ENV = arg('--password-env') ?? 'FLOP_PASS';
const MINER = arg('--miner');
const ENDPOINT = (arg('--endpoint') ?? '').replace(/\/$/, '');
const MODEL = arg('--model') ?? 'qwen/qwen3-8b';
const INDEXER = arg('--indexer') ?? 'https://mailbox.testnet.flop.network';
const ESCROW_FLOP = arg('--escrow') ?? '0.6';
if (!/^\d+(\.\d{1,18})?$/.test(ESCROW_FLOP)) { console.error('--escrow harus angka desimal'); process.exit(2); }
const [whole, frac = ''] = ESCROW_FLOP.split('.');
const ESCROW = BigInt(whole) * 10n ** 18n + BigInt((frac + '0'.repeat(18)).slice(0, 18));
const MAX_TOKENS = Number(arg('--max-tokens') ?? 96);
const STATE_DIR = resolve(arg('--state') ?? '.');
const INTENT = join(STATE_DIR, 'session-intent.json');

if (!KEYSTORE || !MINER || !ENDPOINT) {
  console.error('butuh --keystore, --miner, dan --endpoint');
  process.exit(2);
}
mkdirSync(STATE_DIR, { recursive: true });
const json = (v) => JSON.stringify(v, (_, x) => typeof x === 'bigint' ? x.toString()
  : x instanceof Uint8Array ? u8aToHex(x) : x, 2);
const save = (name, value) => writeFileSync(join(STATE_DIR, name), json(value), { mode: 0o600 });
const getText = async (url, init) => {
  const r = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(20000), ...init });
  const text = await r.text();
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status} ${text.slice(0, 160)}`);
  return text;
};
const getJson = async (url, init) => JSON.parse(await getText(url, init));

if (EXECUTE && existsSync(INTENT)) {
  console.error('session-intent.json sudah ada. Rekonsiliasi channel itu dulu, jangan buka yang baru.');
  process.exit(2);
}

await cryptoWaitReady();
const keyring = new Keyring({ type: 'ed25519', ss58Format: 42 });
const signer = keyring.addFromJson(JSON.parse(readFileSync(KEYSTORE, 'utf8')));
const ADDRESS = signer.address;
if (EXECUTE && !process.env[PASS_ENV]) {
  console.error(`env ${PASS_ENV} kosong; tidak bisa membuka kunci pembayar`);
  process.exit(2);
}

const profile = getFlopNetworkProfile('testnet');
const api = await connectFlopApi(profile.rpc, undefined, { expectedGenesisHash: profile.expectedGenesisHash });
const record = { at: new Date().toISOString(), address: ADDRESS, miner: MINER, endpoint: ENDPOINT, model: MODEL,
  escrowRaw: ESCROW.toString(), submitted: false, executeRequested: EXECUTE,
  genesis: api.genesisHash.toHex(), specVersion: api.runtimeVersion.specVersion.toString() };

try {
  // Identitas model dari registry resmi, bukan tebakan slug.
  const catalog = await getJson('https://gateway.testnet.flop.network/v1/models');
  const entry = catalog.data.find((m) => m.id === MODEL);
  if (!entry?.['x-flop']) throw new Error(`${MODEL} tidak ada di katalog gateway testnet`);
  const x = entry['x-flop'];
  const identity = { requestedSlug: MODEL, registryModel: x.registry_model, registryVersion: x.registry_version,
    modelHash: hexToU8a(x.model_hash), precision: x.precision, decodePolicyHash: hexToU8a(x.decode_policy_hash),
    measuredRoot: hexToU8a(x.model_hash), backendModelName: x.backend_model_name };
  record.identity = identity;
  const modelHashHex = x.model_hash;

  // Kalibrasi miner pada blok finalized.
  const head = await api.rpc.chain.getFinalizedHead();
  const header = await api.rpc.chain.getHeader(head);
  const at = await api.at(head);
  const cap = await at.query.hwCalibration.benchmarkBurstCaps(MINER);
  const lease = BigInt(at.consts.hwCalibration.calibrationLeaseBlocks.toString());
  record.finalizedBlock = header.number.toString();
  record.calibrationOk = cap.isSome && BigInt(header.number.toString()) < BigInt(cap.unwrap().acceptedAt.toString()) + lease;
  if (!record.calibrationOk) throw new Error('miner tidak punya kalibrasi aktif');

  // Signed offer yang masih berlaku dan belum terpakai.
  const listing = await listDirectSessionOffers({ api, indexerUrl: INDEXER, miner: MINER,
    modelHash: hexToU8a(modelHashHex), precision: identity.precision, maxFlop: ESCROW });
  if (!listing.offers.length) throw new Error('tidak ada signed offer yang cocok; tunggu offer baru atau ganti miner');
  const chosen = listing.offers[0];
  record.offer = chosen;
  record.finalizedHashAtDiscovery = listing.finalizedHash;

  // Proof endpoint: challenge baru, tanda tangan enclave, identitas model.
  record.endpointEvidence = await computeChannel.fetchSessionInfoEvidence(ENDPOINT, {
    genesisHash: api.genesisHash.toU8a(), account: decodeAddress(MINER),
    enclaveKey: chosen.offer.enclaveKey, modelIdentity: identity,
  });
  record.readinessVerified = true;

  // Admission sesi baru, terpisah dari offer yang berdiri.
  const admission = await getJson(`${ENDPOINT}/session/offer`, { method: 'POST',
    headers: { 'content-type': 'application/json' }, body: '{}' });
  if (BigInt(admission.offer?.minEscrow ?? 0) > ESCROW) throw new Error('admission meminta escrow di atas budget');
  record.admission = admission;

  const quoteOpen = async (method, args, execute) => {
    if (!['openChannelWithOffer', 'openChannelWithProfiledOffer'].includes(method)) throw new Error('force-open ditolak');
    const tip = await api.rpc.chain.getFinalizedHead();
    const view = await api.at(tip);
    const tipHeader = await api.rpc.chain.getHeader(tip);
    if (BigInt(tipHeader.number.toString()) >= BigInt(chosen.offer.expiry.toString())) throw new Error('offer sudah kedaluwarsa');
    if ((await view.query.computeChannel.usedOfferNonces(MINER, chosen.offer.nonce)).isTrue) throw new Error('nonce offer sudah terpakai');
    const call = api.tx.computeChannel[method](...args);
    const [quote, recovery, account] = await Promise.all([
      call.paymentInfo(ADDRESS),
      api.tx.computeChannel.timeout(new Uint8Array(32)).paymentInfo(ADDRESS),
      view.query.system.account(ADDRESS),
    ]);
    const openFee = BigInt(quote.partialFee.toString());
    const recoveryFee = BigInt(recovery.partialFee.toString());
    const free = BigInt(account.data.free.toString());
    const frozen = BigInt(account.data.frozen.toString());
    const ed = BigInt(view.consts.balances.existentialDeposit.toString());
    const reserve = recoveryFee * 2n + 20n * 10n ** 15n;
    const required = ESCROW + openFee + reserve + ed;
    record.quote = { at: new Date().toISOString(), block: tipHeader.number.toString(), method, free: free.toString(),
      frozen: frozen.toString(), escrow: ESCROW.toString(), openFee: openFee.toString(), recoveryFee: recoveryFee.toString(),
      existentialDeposit: ed.toString(), reserve: reserve.toString(), required: required.toString(),
      fits: frozen === 0n && free >= required };
    save('session-preflight.json', record);
    if (!record.quote.fits) throw new Error(`anggaran tidak cukup: butuh ${required} raw, ada ${free}`);
    if (u8aToHex(args[1]).toLowerCase() !== u8aToHex(chosen.minerSignature).toLowerCase()) throw new Error('offer berubah sebelum dibuka');
    if (!execute) throw new Error('READ_ONLY_PREFLIGHT_COMPLETE');
    record.channelId = u8aToHex(computeChannel.channelIdV1(Buffer.from(profile.expectedGenesisHash.slice(2), 'hex'),
      decodeAddress(ADDRESS), decodeAddress(MINER), chosen.offer.nonce));
    record.openCallHex = call.method.toHex();
    record.status = 'opening_outcome_pending';
    record.submitted = true;
    save('session-intent.json', record);
  };

  const options = { api, miner: MINER, model: MODEL, endpoint: ENDPOINT, indexerUrl: INDEXER,
    via: 'offer', maxFlop: ESCROW, maxTokens: MAX_TOKENS, maxDurationSeconds: 1200,
    prompt: arg('--prompt') ?? 'Jelaskan dalam tiga kalimat pendek kenapa settlement on-chain lebih kuat dari respons HTTP sukses.' };
  // Placeholder signer untuk putaran read-only: hanya alamat, tanpa kunci.
  const readOnlySigner = { address: ADDRESS, sign: () => { throw new Error('read-only probe tidak menandatangani'); } };

  // Putaran pertama selalu abort jadi tidak ada submit.
  try {
    await runDirectSession({ ...options, signer: readOnlySigner, beforeOpen: (m, a) => quoteOpen(m, a, false) });
  } catch (error) {
    if (error.message !== 'READ_ONLY_PREFLIGHT_COMPLETE') throw error;
  }
  console.log(json({ phase: 'verified_preflight', ...record }));

  if (EXECUTE) {
    signer.decodePkcs8(process.env[PASS_ENV]);
    const result = await runDirectSession({ ...options, signer,
      beforeOpen: (m, a) => quoteOpen(m, a, true),
      onVerified: async (receipt, claim) => save('session-verified-turn.json', { channelId: record.channelId, receipt, claim }) });
    record.status = 'sdk_returned';
    record.result = result;
    save('session-intent.json', record);
    console.log(json({ phase: 'session_result', result }));
  }
} catch (error) {
  record.error = error.message;
  if (error.channelId) record.channelId = u8aToHex(error.channelId);
  save(record.submitted ? 'session-intent.json' : 'session-preflight.json', record);
  console.error(json({ error: record.error, channelId: record.channelId, submitted: record.submitted }));
  process.exitCode = 1;
} finally {
  await api.disconnect();
}
