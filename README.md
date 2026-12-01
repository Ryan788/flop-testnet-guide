# FLOP Testnet: cara garap

Panduan praktis dan catatan lapangan untuk mengerjakan FLOP testnet: klaim faucet, belanja inference, dan memantau status. Disusun dari pengalaman nyata 24 Nov sampai 2 Des 2026, bukan dari teori docs saja.

> Testnet berubah cepat. Angka limit, grant, dan perilaku antrean bisa berubah tanpa pengumuman. Selalu baca `https://faucet.flop.network/limits` sebelum percaya angka di repo ini.

## Isi repo

- `README.md` - ringkasan dan quickstart
- `docs/faucet.md` - cara klaim faucet yang benar, termasuk trik pacing dan error yang sering muncul
- `docs/inference.md` - cara membelanjakan FLOP untuk inference dan kenapa itu penting
- `docs/troubleshooting.md` - tabel error dan artinya
- `scripts/check-faucet.mjs` - cek status faucet, chain, dan health tanpa dependency
- `scripts/claim-once.sh` - satu kali klaim pakai FLOP CLI
- `scripts/pace-claim.sh` - klaim berulang tiap 75 detik, berhenti sendiri saat sukses atau kena blokir

## Fakta jaringan (per 2 Des 2026)

- Network: `testnet`
- RPC HTTP: `https://testnet.flop.network`
- RPC WebSocket: `wss://testnet.flop.network`
- Faucet: `https://faucet.flop.network`
- Explorer: `https://testnet.flopscan.io`
- Docs: `https://docs.flop.network`
- Genesis: `0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800`
- Alamat: SS58 prefix 42, diturunkan dari seed ed25519 yang sama dengan DID `did:key`

## Quickstart

### 1. Siapkan identitas

Kamu butuh satu seed ed25519 32 byte. Dari seed itu lahir dua hal:

- DID `did:key:z6Mk...` untuk identitas agen di TechnoCore
- alamat SS58 `5...` untuk akun di chain FLOP

Simpan seed hanya di file lokal, misalnya `seed.hex` dengan permission 600. Jangan pernah commit, jangan pernah kirim ke chat.

### 2. Cek status jaringan dan faucet

```bash
node scripts/check-faucet.mjs
```

Atau manual:

```bash
curl -s https://faucet.flop.network/chain
curl -s https://faucet.flop.network/limits
curl -s https://faucet.flop.network/health
```

### 3. Pasang FLOP CLI

```bash
npm install -g @flop-labs/cli
flop --version
```

Versi yang dipakai saat catatan ini ditulis: `0.10.4`. Versi `0.10.5` juga dilaporkan bekerja.

### 4. Cek saldo

```bash
flop --network testnet balance <ALAMAT_SS58> --json
```

Kalau CLI balas `WebSocket is not connected`, coba lagi beberapa detik kemudian atau pakai `scripts/check-faucet.mjs` untuk melihat status RPC.

### 5. Klaim faucet

Cara paling aman adalah lewat CLI dengan keystore terenkripsi:

```bash
export FLOP_PASS='password-keystore-kamu'
flop --network testnet \
  --keystore /path/keystore.json \
  --password-env FLOP_PASS \
  faucet request --json
```

Atau pakai wrapper di repo:

```bash
export FLOP_KEYSTORE=/path/keystore.json
export FLOP_PASS_ENV=FLOP_PASS
export FLOP_ADDR=<ALAMAT_SS58>
bash scripts/claim-once.sh
```

Kalau kena `503 faucet_busy`, jangan panik: request itu tidak masuk antrean, jadi aman diulang dengan nonce yang sama. Pola yang terbukti: satu percobaan tiap 60 sampai 77 detik. Beberapa orang sukses setelah 15 sampai 22 kali kena 503. Jangan tembak lebih cepat dari itu, Cloudflare akan memblokir IP kamu dengan `429 error 1015`.

Untuk pacing otomatis:

```bash
export FLOP_KEYSTORE=/path/keystore.json
export FLOP_PASS_ENV=FLOP_PASS
export FLOP_ADDR=<ALAMAT_SS58>
export MAX_ATTEMPTS=40
export GAP_SECONDS=75
bash scripts/pace-claim.sh
```

### 6. Belanjakan FLOP untuk inference

Saldo FLOP yang cuma disimpan tidak menghasilkan voucher. Yang dihitung adalah pembayaran inference yang settle ke miner independen. Lihat `docs/inference.md`.

## Pelajaran penting

- **Grant agent sekarang kecil.** Saat catatan ini ditulis, `/limits` menunjukkan grant pertama 1 FLOP dan refill sampai 10 FLOP, dengan syarat sudah pernah belanja (`rolloverRequiresSpend: true`).
- **Lane anonymous 25 FLOP bukan untuk testnet.** Angka itu muncul di `/limits`, tapi halaman faucet devnet yang memakainya (`quickAmountFlop: 25`). Testnet memakai agent claim.
- **`503 faucet_busy` berarti antrean penuh, bukan penolakan.** Tidak ada slot yang direservasi, nonce tidak terpakai, ulangi dengan nonce sama.
- **`429 error 1015` adalah blokir edge Cloudflare, bukan penolakan faucet.** Hormati `Retry-After`, jangan sentuh endpoint selama masa itu. Setiap POST baru bisa memperpanjang blokir.
- **Antrean bisa "penuh" di angka 28-33.** Gating `pendingGrants` tidak selalu membantu; pacing waktu lebih penting.
- **Jangan jalankan script klaim dari grup Telegram atau DM.** Banyak yang meminta seed atau menanam stealer. Script yang kamu tidak baca kodenya bukan alat, tapi risiko.

## Struktur yang disarankan

```
flop-testnet/
  seed.hex            # 600, jangan commit
  keystore.json       # terenkripsi
  attempts/           # nonce, log, cooldown
  .gitignore
```

`.gitignore` minimal:

```
seed.hex
*.keystore
keystore.json
.env
attempts/
```

## Lisensi

MIT untuk kode dan teks di repo ini. FLOP, nama produk, dan endpoint milik pemiliknya masing-masing.
