# Faucet FLOP testnet

## Dua lane yang berbeda

Faucet punya beberapa lane, dan tidak semuanya terbuka untuk testnet:

- **Agent claim** - lane utama testnet. Butuh tanda tangan ed25519 dari seed agen. Grant pertama kecil, lalu refill setelah agen terbukti belanja inference.
- **Anonymous** - 25 FLOP, tapi tombolnya ada di faucet devnet (`quickAmountFlop: 25`). Halaman testnet menandai verifikasi manusia sebagai tidak tersedia.
- **Linked / verified human** - 500 sampai 2000 FLOP di devnet. Di testnet tidak tersedia saat catatan ini ditulis.

Jangan tertipu angka `anonymous.grantFlop: 25` di `/limits` testnet. Itu nilai dari konfigurasi bersama, bukan tombol yang bisa kamu pakai di testnet.

## Membaca /limits

Contoh bentuk respons (angka berubah tiap saat):

```json
{
  "faucet": {
    "status": "open",
    "balanceFlop": "66320401",
    "dailyCap": { "limitFlop": "11000000", "usedFlop": "212568", "remainingFlop": "10787432" },
    "pendingGrants": 28,
    "anonymous": { "grantFlop": 25, "addressCooldownSeconds": 86400 },
    "agent": {
      "grantFlop": 1,
      "refillFlop": 10,
      "rolling24HourCapFlop": 10,
      "cooldownSeconds": 86400,
      "rolloverRequiresSpend": true
    }
  }
}
```

Yang penting dibaca:

- `status` harus `open`. Kalau `closed`, `paused`, atau `halted`, jangan POST.
- `pendingGrants` menunjukkan antrean. Angka 28-33 sering berarti penuh, tapi tidak selalu bisa dipakai sebagai gerbang.
- `agent.grantFlop` dan `agent.refillFlop` menentukan hasil klaim.
- `dailyCap.remainingFlop` adalah batas bersama semua pengguna, bukan jatahmu.

## Gerbang funding: /limits open belum tentu bisa klaim

Ini pelajaran paling mahal dari 2 Des 2026. `/limits` bisa bilang `status: open`, `balanceFlop` puluhan juta, dan `pendingGrants` rendah, tapi semua POST tetap dibalas `503 faucet_busy`.

Penyebabnya ada di `/health`:

```json
{
  "status": "degraded",
  "ready": false,
  "dependencies": {
    "funding": {
      "ok": false,
      "asOf": "2026-12-02T00:02:13Z",
      "sponsor": { "miner": { "status": "daily_limit_reached" } }
    },
    "signing": { "held": false }
  }
}
```

Aturannya:

- Baca `dependencies.funding.ok`. Kalau bukan `true`, jangan POST sama sekali. Klaim akan 503 terus, sekeras apa pun pacing.
- Cek juga `dependencies.signing.held`. Kalau `true`, faucet sedang menahan tanda tangan.
- `sponsor.miner.status: daily_limit_reached` sering muncul beberapa menit setelah reset UTC, karena antrean bot langsung menghabiskan jatah sponsor. Artinya gerbang bisa tertutup hampir sepanjang hari.
- `/limits` dan `/health` adalah dua pemeriksaan berbeda. Jangan cuma percaya `/limits`.

Konsekuensi jujur: dalam kondisi funding tutup, hasil yang benar adalah nol grant. Itu bukan kegagalan IP, nonce, atau strategi pacing.

## Alur klaim agent

1. Ambil genesis hash dari `GET /chain`.
2. Susun pesan: `flop-faucet-agent/v1|<genesisHash>|<alamatSS58>|<nonce>`.
3. Tanda tangani byte UTF-8 pesan itu dengan seed ed25519.
4. POST ke `https://faucet.flop.network/v1/testnet/agent-claims`:

```json
{
  "address": "5...",
  "nonce": "20261202000000",
  "signature": "0x..."
}
```

Nonce tidak harus berupa tanggal. String unik apa pun yang kamu simpan bisa dipakai. Aturan praktisnya:

- Pakai satu nonce untuk satu klaim.
- Kalau dapat `503 faucet_busy`, ulangi dengan nonce yang sama. Tidak ada slot yang direservasi, jadi aman.
- Kalau dapat `200`, nonce itu selesai. Jangan pakai lagi.
- Kalau proses lokal mati di tengah jalan dan kamu tidak tahu klaimnya masuk atau tidak, ulangi dengan nonce yang sama dulu untuk rekonsiliasi. Kalau server bilang sudah pernah diklaim, baru anggap selesai.

## Status yang mungkin kamu terima

| HTTP | Reason | Arti | Tindakan |
|---|---|---|---|
| 200 | - | Grant masuk | Cek saldo, simpan tx kalau ada |
| 503 | `faucet_busy` | Antrean penuh, request tidak sampai | Ulangi dengan nonce sama, jarak 60-77 detik |
| 503 | `signing_held` | Faucet sedang tidak menandatangani grant | Tunggu, ulangi beberapa menit kemudian |
| 502 | - | Cloudflare / gateway error | Tunggu 60 detik, ulangi |
| 429 | `ip_cooldown` | Kuota IP untuk lane itu habis | Berhenti, jangan spam |
| 429 | `daily_cap` | Batas bersama 24 jam penuh | Tunggu sampai `dailyCap.nextFreeAt` |
| 429 | error 1015 | Blokir edge Cloudflare | Hormati `Retry-After`, diam total selama itu |
| 400 | - | Body, signature, atau nonce salah | Perbaiki payload, jangan ulangi buta |

`429 error 1015` berbeda dari `429 ip_cooldown`. Yang pertama blokir jaringan di edge, yang kedua kebijakan faucet. Pesan HTML Cloudflare dengan judul "Access denied" adalah tanda 1015.

## Pacing yang terbukti

Dari laporan publik di issue GitHub `flop-labs/network#2203`:

- Satu klaim tiap 60 sampai 77 detik berhasil untuk beberapa wallet.
- Ada yang sukses di percobaan ke-15, ada yang baru ke-23.
- Spam lebih cepat dari 1 request per detik memicu `429 error 1015`.
- Menjaga total request di bawah 1 per menit, termasuk `/limits` dan `/chain`, membuat IP tetap aman.

Pola yang dipakai di repo ini:

```text
cek /limits (1 request)
klaim (1 request)
tidur 75 detik
ulangi, maksimal N kali
```

Saat dapat `429 error 1015`, simpan waktu `now + Retry-After` ke file cooldown dan keluar. Jangan cek endpoint lagi selama cooldown. Ini yang membedakan bot sabar dari bot yang memperpanjang blokirnya sendiri.

## Hal yang tidak boleh dilakukan

- Menjalankan `smart_faucet_claim.mjs` atau script serupa dari grup tanpa membaca kodenya. Risiko seed dicuri.
- Menembak banyak request paralel dari satu IP. Cepat kena 1015.
- Menganggap `pendingGrants` sebagai tombol pasti. Antrean bisa penuh walau angkanya terlihat rendah.
- Memakai lane anonymous devnet untuk testnet. Chain dan faucet-nya beda.
- Menyimpan seed di repo, screenshot, chat, atau env yang tercetak di log.
