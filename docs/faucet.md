# Faucet FLOP testnet

## Dua lane yang berbeda

Faucet punya beberapa lane, dan tidak semuanya terbuka untuk testnet:

- **Agent claim** - lane utama testnet. Butuh tanda tangan ed25519 dari seed agen. Grant pertama 1 FLOP, refill 10 FLOP setelah agen terbukti belanja inference.
- **Anonymous** - 25 FLOP, tombolnya ada di faucet devnet (`quickAmountFlop: 25`). Halaman testnet tidak memakai lane ini.
- **Linked / verified human** - 500 sampai 2000 FLOP, hanya di devnet.

Jangan tertipu angka `anonymous.grantFlop: 25` di `/limits` testnet. Itu nilai konfigurasi bersama, bukan tombol yang bisa dipakai di testnet.

## Membaca /limits

Contoh bentuk respons (angka berubah tiap saat):

```json
{
  "faucet": {
    "status": "open",
    "balanceFlop": "73141606",
    "dailyCap": { "limitFlop": "55000000", "usedFlop": "1482149", "remainingFlop": "53517851" },
    "pendingGrants": 91,
    "agent": {
      "grantFlop": 1,
      "refillFlop": 10,
      "rolling24HourCapFlop": 10,
      "minimumRefillSpendFlop": "0.5",
      "cooldownSeconds": 86400,
      "rolloverRequiresSpend": true,
      "claimPath": "/v1/testnet/agent-claims"
    }
  }
}
```

Yang penting dibaca:

- `status` harus `open`. Kalau `closed`, `paused`, atau `halted`, jangan POST.
- `pendingGrants` menunjukkan antrean. Di atas 90 artinya realistis untuk menunggu, bukan menembak.
- `agent.grantFlop` dan `agent.refillFlop` menentukan hasil klaim.
- `agent.minimumRefillSpendFlop` adalah ambang belanja yang harus settle sebelum refill terbuka.
- `dailyCap.remainingFlop` adalah batas bersama semua pengguna, bukan jatahmu.

## Gerbang funding di /health

`/limits` bisa bilang `open` sementara `/health` menunjukkan sebab yang lebih dalam:

```json
{
  "status": "ok",
  "ready": true,
  "dependencies": {
    "signer": { "ok": true },
    "indexer": { "ok": true },
    "funding": {
      "ok": true,
      "sponsor": { "miner": { "status": "automatic_full" }, "validator": { "status": "automatic_full" } }
    },
    "signing": { "held": false }
  }
}
```

Aturannya:

- Baca `dependencies.funding.ok`. Kalau bukan `true`, klaim akan 503 terus sekeras apa pun pacing.
- Cek `dependencies.indexer.ok`. Indexer yang tumbang membuat faucet `degraded` walau pool punya saldo.
- Cek `dependencies.signing.held`. Kalau `true`, faucet sedang menahan tanda tangan.
- `sponsor.miner.status: automatic_full` artinya kapasitas sponsor otomatis penuh. Ini bukan blokir untuk wallet kamu, tapi sering berbarengan dengan antrean panjang.

Hasil pengamatan 9 Des: `ready: true` dan `funding.ok: true` bisa bertahan lama, tetapi `pendingGrants` tetap 50 sampai 90 dan setiap klaim dibalas `503 faucet_busy`. Dalam kondisi begitu, hasil yang benar adalah menunggu, bukan menambah frekuensi.

## Alur klaim agent di CLI 0.11.1

Pakai CLI, jangan POST manual. CLI yang menyusun pesan `flop-faucet-agent/v1`, menandatangani, dan mengklasifikasikan hasilnya.

```bash
export FLOP_PASS='password-keystore-kamu'
flop --network testnet --keystore ./keystore.json --password-env FLOP_PASS faucet request --json
```

Bentuk hasil sukses di 0.11.1 tidak lagi memakai `"ok": true`. Yang muncul:

```json
{
  "network": "testnet",
  "address": "5...",
  "nonce": "1796784085460",
  "amount": "10",
  "tx_hash": "0x...",
  "transfer": "finalized",
  "finalized": true
}
```

Kalau `finalized` masih `false`, tunggu dan rekonsiliasi dengan nonce yang sama, jangan tanda tangan klaim baru.

Hasil nyata 9 Des 2026 bisa lebih pelan dari yang diharapkan:

```json
{ "status": 200, "nonce": "1796784085467", "amount": 10,
  "transfer": "included", "finalized": false,
  "tx_hash": "0xc3dc34d393c0b41299cdfa535bf8038fa6245f0890c1c4f5d76240fda0c17efe" }
```

`transfer: "included"` berarti transfer sudah masuk blok tetapi belum final. Saldo bisa sudah naik. Bukti akhirnya tetap di chain: cari `tx_hash` itu di blok finalized, lalu cek event `balances.Transfer` dari akun faucet ke alamatmu sebesar 10 FLOP. Pada contoh ini transfer masuk blok `1140878`, sudah finalized, dan saldo naik dari 0,2746 menjadi 10,2746 FLOP.

## Aturan nonce (ini yang paling sering salah)

CLI membedakan dua jenis kegagalan, dan tindakannya berbeda:

| Kondisi | Bukti di pesan CLI | Tindakan nonce |
|---|---|---|
| Penolakan pre-submit, request tidak sampai faucet | `This attempt did not reach the faucet`, `nothing was paid` | Pakai nonce yang **dicetak CLI** di bagian `Next:` (biasanya nonce+1) setelah jeda |
| Hasil tidak pasti, koneksi putus atau timeout | `outcome unknown`, `may be in flight` | Ulangi dengan nonce **sama** untuk rekonsiliasi |
| `nonce_reused` | nonce itu sudah dipakai klaim lain | Klaim lagi tanpa `--nonce` |
| `transfer_failed` | transfer klaim gagal, tidak ada yang dibayar | Klaim lagi tanpa `--nonce` |
| Sukses | `finalized: true` | Nonce selesai, simpan |

Panduan lama "selalu ulangi dengan nonce sama" tidak akurat untuk penolakan pre-submit. CLI sekarang memberi angka yang benar, jadi jangan mengarang nonce sendiri dan jangan menaikkan nonce secara manual tanpa arahan CLI.

Simpan nonce di file state supaya proses yang mati tidak melahirkan klaim kedua.

## Jeda dan pacing

- Setelah `503 faucet_busy`, jeda minimal **300 detik**. `retry_after_seconds` dari server biasanya 28 sampai 40 detik, tapi itu bukan ajakan menembak secepat itu selama antrean masih penuh.
- Satu klaim per menit masih terlalu cepat saat antrean penuh. Pola yang aman: satu percobaan tiap 5 menit sampai 6 menit.
- Setelah grant masuk, cooldown 24 jam untuk wallet, alamat, dan IP. Berhenti, jangan lanjut klaim.
- `429` dan Cloudflare `1015`: hitung deadline absolut dari `Retry-After`, tulis ke file cooldown, dan jangan menyentuh host sama sekali sampai lewat.

## Refill: dari spend ke grant

Urutan yang benar, dan ini yang sudah diverifikasi:

1. Wallet punya saldo dari grant pertama.
2. Buka satu sesi inference berbayar ke miner independen dengan escrow kecil.
3. Tunggu settlement **kooperatif** di chain. Bukti yang dicari: event `computeChannel.Settled` dengan `minerPaid` minimal 0,5 FLOP.
4. Baru klaim refill. Tanpa langkah 3, faucet menjawab `agent_spend_missing` atau `spend_required`.
5. Setelah refill masuk, saldo naik 10 FLOP dan `rolling24HourCapFlop: 10` tetap berlaku.

Contoh nyata 9 Des 2026:

- Escrow 0,6 FLOP, model `qwen/qwen3-8b`, miner BitCtrl Riga.
- Fee pembukaan 0,012135 FLOP, recovery `timeout` 0,014033 FLOP.
- Settlement di blok 1138374, `minerPaid` 0,51 FLOP, `aggregateGn` 2085.
- Setelah itu refill eligible. Klaim pertama masih kena `503 faucet_busy`, jadi grant datang dari percobaan berikutnya, bukan dari trik.

Yang **tidak** dihitung sebagai spend: transfer antardompet, gas, escrow yang terkunci tanpa settlement, dan channel yang berakhir `timeout` tanpa turn terverifikasi.

## Status yang mungkin kamu terima

| HTTP | Reason | Arti | Tindakan |
|---|---|---|---|
| 200 | - | Grant masuk | Cek `finalized`, baca saldo |
| 503 | `faucet_busy` | Antrean penuh | Pakai nonce dari CLI, jeda 5 menit |
| 503 | `signing_held` | Faucet tidak menandatangani | Tunggu beberapa menit |
| 403 | `agent_spend_missing` | Belanja settle belum mencapai ambang | Selesaikan satu inference dulu |
| 429 | `daily_cap` | Batas bersama 24 jam penuh | Tunggu `dailyCap.nextFreeAt` |
| 429 | `agent_daily_cap` | Batas wallet 24 jam | Tunggu `next_eligible_at` |
| 429 | error 1015 | Blokir edge Cloudflare | Diam total selama `Retry-After` |
| 409 | `nonce_reused` | Nonce sudah dipakai | Klaim lagi tanpa `--nonce` |

`429 error 1015` berbeda dari `429 daily_cap`. Yang pertama blokir jaringan di edge, yang kedua kebijakan faucet. Pesan HTML Cloudflare "Access denied" adalah tanda 1015.

## Hal yang tidak boleh dilakukan

- Menjalankan `smart_faucet_claim.mjs` atau script serupa dari grup tanpa membaca kodenya. Risiko seed dicuri.
- Menembak banyak request paralel dari satu IP. Cepat kena 1015.
- Memakai lane anonymous devnet untuk testnet. Chain dan faucet-nya beda.
- Menyimpan seed di repo, screenshot, chat, atau env yang tercetak di log.
- Menambah wallet atau memutar IP untuk melewati batas harian.
