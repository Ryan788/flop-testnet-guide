#!/usr/bin/env node
// Klaim faucet FLOP testnet dengan pacing dan nonce yang dijaga.
// Hanya memakai CLI resmi. Berhenti sendiri pada 429, policy, atau sukses.
//
// Pemakaian:
//   FLOP_PASS=... node scripts/claim-paced.mjs --keystore ./keystore.json --address 5... \
//     [--max-attempts 24] [--hours 4] [--state ./claim-state.json]
//
// Aturan nonce mengikuti CLI 0.11.1:
//   - penolakan pre-submit "nothing was paid" -> pakai nonce yang dicetak CLI
//   - outcome unknown -> pakai nonce yang sama untuk rekonsiliasi
//   - sukses (finalized) -> berhenti dan tulis receipt

import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const argv = process.argv.slice(2);
const arg = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const num = (name, fallback) => { const v = Number(arg(name)); return Number.isFinite(v) && v > 0 ? v : fallback; };

const KEYSTORE = arg('--keystore') ?? process.env.FLOP_KEYSTORE;
const ADDRESS = arg('--address') ?? process.env.FLOP_ADDR;
const PASS_ENV = arg('--password-env') ?? process.env.FLOP_PASS_ENV ?? 'FLOP_PASS';
const STATE = resolve(arg('--state') ?? 'claim-state.json');
const MAX_ATTEMPTS = num('--max-attempts', 24);
const MAX_HOURS = num('--hours', 4);
const CLI = process.env.FLOP_CLI ?? 'flop';
const FAUCET = 'https://faucet.flop.network';

if (!KEYSTORE || !ADDRESS) {
  console.error('butuh --keystore dan --address (atau FLOP_KEYSTORE dan FLOP_ADDR)');
  process.exit(2);
}
if (!process.env[PASS_ENV]) {
  console.error(`env ${PASS_ENV} kosong; export password keystore dulu`);
  process.exit(2);
}

const HERE = dirname(STATE);
mkdirSync(HERE, { recursive: true });
const LOG = join(HERE, 'claim.log');
const ATTEMPTS = join(HERE, 'claim-attempts.jsonl');
const COOLDOWN = join(HERE, 'faucet-cooldown');
const SUCCESS = join(HERE, 'claim-success.json');
const POLICY = /agent_spend_missing|spend_required|daily_cap|agent_daily_cap|ip_cooldown|identity_cooldown|address_cooldown|not_eligible|nonce_reused/i;

const state = existsSync(STATE) ? JSON.parse(readFileSync(STATE, 'utf8'))
  : { nonce: null, attempts: 0, startedAt: new Date().toISOString() };
const save = () => writeFileSync(STATE, JSON.stringify(state, null, 2));
const say = (msg) => {
  const line = `[${new Date().toISOString()}] ${msg}`;
  appendFileSync(LOG, line + '\n');
  console.error(line);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pickJson = (text) => {
  const raw = (text || '').trim();
  try { return JSON.parse(raw); } catch {}
  const a = raw.indexOf('{'), b = raw.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(raw.slice(a, b + 1)); } catch {} }
  return null;
};
const run = (args, timeoutMs = 150000) => new Promise((done) => {
  const child = spawn(CLI, args, { env: process.env });
  let out = '', err = '';
  const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, timeoutMs);
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  child.on('error', (e) => { clearTimeout(timer); done({ code: 127, out, err: `${err}\n${e.message}` }); });
  child.on('close', (code) => { clearTimeout(timer); done({ code, out, err }); });
});

const cooldownLeft = () => {
  if (!existsSync(COOLDOWN)) return 0;
  const until = Number(readFileSync(COOLDOWN, 'utf8').trim());
  return Number.isFinite(until) ? Math.max(0, Math.round(until - Date.now() / 1000)) : 0;
};

const chainOk = async () => {
  try {
    const r = await fetch(`${FAUCET}/chain`, { signal: AbortSignal.timeout(15000) });
    const j = await r.json();
    return typeof j.genesisHash === 'string' && j.network === 'testnet';
  } catch (error) { return { error: String(error.message || error) }; }
};

const left = cooldownLeft();
if (left > 0) { say(`cooldown aktif ${left}s, tidak mengirim klaim`); process.exit(0); }
const chain = await chainOk();
if (chain !== true) { say(`identity faucet tidak terbaca: ${JSON.stringify(chain)}`); process.exit(1); }

const deadline = Date.now() + MAX_HOURS * 3600 * 1000;
say(`mulai: attempts=${state.attempts}/${MAX_ATTEMPTS} nonce=${state.nonce ?? 'baru'} maxHours=${MAX_HOURS}`);

while (state.attempts < MAX_ATTEMPTS && Date.now() < deadline) {
  state.attempts++;
  const started = Date.now();
  const args = ['--network', 'testnet', '--keystore', KEYSTORE, '--password-env', PASS_ENV, 'faucet', 'request', ADDRESS, '--json'];
  if (state.nonce) args.push('--nonce', state.nonce);
  const { code, out, err } = await run(args);
  const res = pickJson(out) ?? pickJson(err);
  const entry = {
    at: new Date().toISOString(), n: state.attempts, exit: code, ms: Date.now() - started,
    status: res?.status ?? null, reason: res?.reason ?? null, nonce: res?.nonce ?? state.nonce,
    finalized: res?.finalized ?? null, retry_after_seconds: res?.retry_after_seconds ?? null,
    raw: res ? undefined : (out + err).slice(0, 400),
  };
  appendFileSync(ATTEMPTS, JSON.stringify(entry) + '\n');
  state.last = entry;
  say(`#${entry.n} exit=${code} status=${entry.status} reason=${entry.reason ?? '-'} nonce=${entry.nonce} ${Math.round(entry.ms / 1000)}s`);

  if (!res) {
    save();
    say('hasil tidak terbaca sebagai JSON; berhenti supaya tidak menebak status klaim');
    process.exit(1);
  }

  // Sukses 0.11.1: { finalized: true, transfer: "finalized", tx_hash, amount }
  if (res.finalized === true || res.transfer === 'finalized' || res.transferStatus === 'finalized') {
    writeFileSync(SUCCESS, JSON.stringify({ at: new Date().toISOString(), result: res }, null, 2));
    writeFileSync(COOLDOWN, String(Math.floor(Date.now() / 1000) + 86400));
    state.nonce = null;
    save();
    say(`SUKSES nonce ${res.nonce} amount ${res.amount ?? '?'} tx ${res.tx_hash ?? '?'}`);
    process.exit(0);
  }

  if (res.status === 429 || /1015|1010|RATE_LIMITED/i.test(`${res.code ?? ''} ${res.message ?? ''}`)) {
    const wait = Math.max(300, Number(res.retry_after_seconds) || 3600);
    writeFileSync(COOLDOWN, String(Math.floor(Date.now() / 1000) + wait));
    save();
    say(`rate limit / edge block, cooldown ${wait}s, berhenti`);
    process.exit(3);
  }

  const message = `${res.message ?? ''}\n${res.next ?? ''}`;
  if (POLICY.test(res.reason ?? '')) {
    if (res.next_eligible_at) writeFileSync(COOLDOWN, String(Math.floor(Date.parse(res.next_eligible_at) / 1000)));
    save();
    say(`policy stop: ${res.reason}, nonce ${res.nonce}`);
    process.exit(4);
  }

  const directNonce = /--nonce (\d{1,19})(?:\s|$)/.exec(res.next ?? '');
  const unpaid = /nothing was paid/i.test(message) && /did not reach the faucet/i.test(message);
  if (res.reason === 'nonce_reused' || res.reason === 'transfer_failed' || res.reason === 'transfer_preparation_failed') {
    state.nonce = null;
    save();
    say(`nonce dibuang (${res.reason}); percobaan berikutnya memakai nonce baru dari CLI`);
    await sleep(300000);
    continue;
  }
  if (res.reason === 'faucet_busy') {
    // Penolakan pre-submit yang jelas: ikuti nonce CLI. Hasil tidak pasti: pertahankan nonce.
    state.nonce = unpaid && directNonce ? directNonce[1] : (res.nonce ?? state.nonce);
    save();
    const wait = Math.max(300000, (Number(res.retry_after_seconds) || 0) * 1000);
    say(`antrean penuh, tidur ${Math.round(wait / 1000)}s, lanjut nonce ${state.nonce}`);
    await sleep(wait);
    continue;
  }
  if (res.status === 200 || res.status === 202) {
    save();
    say(`HTTP ${res.status} belum finalized; rekonsiliasi dengan nonce ${res.nonce ?? state.nonce}`);
    state.nonce = res.nonce ?? state.nonce;
    save();
    await sleep(120000);
    continue;
  }
  save();
  say(`respons tak dikenal, berhenti: ${JSON.stringify(entry).slice(0, 300)}`);
  process.exit(1);
}

save();
say(`berhenti tanpa grant setelah ${state.attempts} percobaan`);
process.exit(1);
