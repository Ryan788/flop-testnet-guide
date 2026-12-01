#!/usr/bin/env bash
# Klaim faucet FLOP testnet dengan pacing 60-77 detik, berhenti sendiri saat sukses,
# kena blokir Cloudflare (1015), atau penolakan policy.
# Env wajib: FLOP_KEYSTORE, FLOP_ADDR, dan password di FLOP_PASS (atau FLOP_PASS_ENV).
# Env opsional: MAX_ATTEMPTS (default 40), GAP_SECONDS (default 75), COOLDOWN_FILE, LOG_FILE.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
MAX="${MAX_ATTEMPTS:-40}"
GAP="${GAP_SECONDS:-75}"
COOLDOWN="${COOLDOWN_FILE:-$HERE/../faucet-cooldown}"
LOG="${LOG_FILE:-$HERE/../faucet.log}"
now="$(date +%s)"

if [ -f "$COOLDOWN" ] && [ "$now" -lt "$(cat "$COOLDOWN" 2>/dev/null || echo 0)" ]; then
  echo "cooldown aktif sampai $(date -d "@$(cat "$COOLDOWN")" '+%Y-%m-%d %H:%M:%S' 2>/dev/null || cat "$COOLDOWN")" >&2
  exit 3
fi

for ((i = 1; i <= MAX; i++)); do
  out="$(bash "$HERE/claim-once.sh" 2>&1)" || true
  printf '%s\t%s\t%s\n' "$(date -u +%FT%TZ)" "$i" "$(printf '%s' "$out" | tr '\n' ' ' | head -c 300)" >> "$LOG"

  if printf '%s' "$out" | grep -q '"ok": true'; then
    echo "$out"
    exit 0
  fi

  if printf '%s' "$out" | grep -qiE '1015|"status": 429'; then
    ra="$(printf '%s' "$out" | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{const j=JSON.parse(s);console.log(j.retry_after_seconds||1800)}catch(e){console.log(1800)}})")"
    case "$ra" in ''|*[!0-9]*) ra=1800 ;; esac
    echo $(( $(date +%s) + ra )) > "$COOLDOWN"
    echo "kena 429/1015, cooldown $ra detik" >&2
    exit 3
  fi

  if printf '%s' "$out" | grep -qiE 'ip_cooldown|daily_cap|spend_required|rollover'; then
    echo "$out" >&2
    exit 4
  fi

  sleep "$GAP"
done

echo "selesai $MAX percobaan tanpa grant" >&2
exit 1
