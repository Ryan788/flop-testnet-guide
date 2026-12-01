#!/usr/bin/env bash
# Satu kali klaim faucet FLOP testnet lewat CLI resmi.
# Wajib di-set: FLOP_KEYSTORE, FLOP_ADDR. Password: export FLOP_PASS (atau ubah FLOP_PASS_ENV).
# Opsional: FLOP_NONCE untuk mengulang klaim yang sama (rekonsiliasi).
set -u

: "${FLOP_KEYSTORE:?set FLOP_KEYSTORE ke file keystore.json}"
: "${FLOP_ADDR:?set FLOP_ADDR ke alamat SS58 kamu}"
PASS_ENV="${FLOP_PASS_ENV:-FLOP_PASS}"

if [ -z "$(printenv "$PASS_ENV" 2>/dev/null || true)" ]; then
  echo "env $PASS_ENV kosong; export password keystore dulu" >&2
  exit 2
fi

args=(--network testnet --keystore "$FLOP_KEYSTORE" --password-env "$PASS_ENV" faucet request "$FLOP_ADDR" --json)
if [ -n "${FLOP_NONCE:-}" ]; then
  args+=(--nonce "$FLOP_NONCE")
fi

exec flop "${args[@]}"
