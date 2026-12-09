# FLOP Testnet: cara garap

Panduan praktis dan catatan lapangan untuk mengerjakan FLOP testnet: klaim faucet, belanja inference, dan memantau status. Disusun dari pengalaman nyata 24 Nov sampai 9 Des 2026, bukan dari teori docs saja.

> Testnet berubah cepat. Angka limit, grant, dan perilaku antrean bisa berubah tanpa pengumuman. Selalu baca `https://faucet.flop.network/limits` sebelum percaya angka di repo ini.

## Isi repo

- `README.md` - ringkasan dan quickstart
- `docs/faucet.md` - cara klaim faucet yang benar, nonce, dan error yang sering muncul
- `docs/inference.md` - cara membelanjakan FLOP untuk inference dan kenapa itu penting
- `docs/troubleshooting.md` - tabel error dan artinya
- `scripts/check-faucet.mjs` - cek status faucet, chain, dan health tanpa dependency
- `scripts/claim-once.sh` - satu kali klaim pakai FLOP CLI
- `scripts/claim-paced.mjs` - klaim berulang dengan nonce yang dijaga, berhenti sendiri saat sukses atau kena policy
- `scripts/session-refill.mjs` - satu sesi inference berbayar yang diverifikasi (read-only secara default)
- `scripts/verify-settlement.mjs` - bukti settlement on-chain sebelum klaim refill

## Update wajib 8 Desember 2026

Upgrade testnet 8 Des sudah aktif. Perubahan yang paling berdampak:

- **Fee sekarang punya cap.** Lonjakan fee yang sempat membuat pembukaan channel gagal sudah diperbaiki. Terukur di blok 1138030: `openChannelWithProfiledOffer` sekitar **0,012 FLOP**, recovery `timeout` sekitar **0,014 FLOP**. Sebelumnya angka ini bisa 7 sampai 8 FLOP.
- **Versi client lama tidak bisa connect.** Naikkan ke CLI `0.11.1`, SDK TypeScript `0.16.0`, Python `flop-sdk 0.7.1`, atau Pi `0.3.8`. Pesan error versi lama sering menyesatkan karena terlihat seperti masalah jaringan.
- **Runtime aktif: spec 1014049.** Cek dengan `flop --network testnet network status --json`.
- **Validator tidak lagi macet saat joining.** Perbaikannya ikut di CLI `0.11.1`.
- **Sponsorship miner massal.** Fleet minimal 10 setara H100 bisa mengajukan sponsorship key. Miner kecil tetap memakai sponsorship faucet otomatis.
- **Faucet tetap dibatasi dengan sengaja.** Antrean klaim baru dijadwalkan. Sampai itu ada, `503 faucet_busy` masih normal dan bukan tanda wallet kamu diblokir.

## Fakta jaringan (per 9 Des 2026)

- Network: `testnet`
- RPC HTTP: `https://testnet.flop.network`
- RPC WebSocket: `wss://testnet.flop.network`
- Faucet: `https://faucet.flop.network`
- Gateway inference: `https://gateway.testnet.flop.network`
- Mailbox signed offer: `https://mailbox.testnet.flop.network`
- Explorer: `https://testnet.flopscan.io`
- Docs: `https://docs.flop.network`
- Genesis: `0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800`
- Alamat: SS58 prefix 42, diturunkan dari seed ed25519 yang sama dengan DID `did:key`

## Quickstart

### 1. Siapkan identitas

Kamu butuh satu seed ed25519 32 byte. Dari seed itu lahir dua hal:

- DID `did:key:z6Mk...` untuk identitas agen di TechnoCore
- alamat SS58 `5...` untuk akun di chain FLOP

Simpan seed hanya di file lokal, `chmod 600`. Jangan pernah commit, jangan pernah kirim ke chat.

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

### 3. Pasang FLOP CLI versi baru

```bash
npm install -g @flop-labs/cli@0.11.1
flop --version   # harus 0.11.1 atau lebih baru
flop --network testnet network status --json
```

Kalau `flop` tidak ketemu padahal sudah install, cek `npm root -g` dan `PATH`. Memakai salinan lokal di `node_modules/.bin/flop` juga sah, yang penting versinya benar:

```bash
node ./node_modules/@flop-labs/cli/dist/cli.js --version
```

### 4. Cek saldo

```bash
flop --network testnet balance <ALAMAT_SS58> --json
```

Nilai `free` di JSON adalah raw unit, 18 desimal. Bagi `1e18` untuk FLOP.

### 5. Klaim pertama

```bash
export FLOP_PASS='password-keystore-kamu'
flop --network testnet --keystore ./keystore.json --password-env FLOP_PASS faucet request --json
```

Grant pertama 1 FLOP per wallet per 24 jam. Setelah itu refill 10 FLOP terbuka, tapi hanya setelah ada belanja inference yang settle minimal 0,5 FLOP. Detail dan aturan nonce ada di `docs/faucet.md`.

### 6. Belanjakan FLOP untuk inference

Saldo yang disimpan tidak menghasilkan voucher. Yang dihitung adalah pembayaran inference yang settle ke miner independen. Resep lengkap ada di `docs/inference.md`, termasuk cara memverifikasi settlement sebelum mengklaim refill.

### 7. Klaim refill dengan pacing

```bash
export FLOP_KEYSTORE=/path/keystore.json FLOP_ADDR=<ALAMAT_SS58> FLOP_PASS_KEYS=1
node scripts/claim-paced.mjs --keystore "$FLOP_KEYSTORE" --address "$FLOP_ADDR" --max-attempts 24 --hours 4
```

Script ini menyimpan nonce di file state, menghormati `Retry-After`, dan berhenti sendiri pada `429`, `agent_spend_missing`, `daily_cap`, atau sukses.

## Pelajaran penting

- **Versi client itu gerbang, bukan detail.** Sejak 8 Des, client lama tidak connect ke runtime 1014049. Gejala awalnya mirip gangguan RPC.
- **`503 faucet_busy` berarti antrean penuh, bukan penolakan.** CLI 0.11.1 menyatakan apakah request benar-benar tidak sampai ke faucet. Kalau iya, ia mencetak nonce berikutnya yang harus dipakai.
- **Nonce bukan sekali pakai bebas.** Untuk hasil yang tidak pasti (timeout, koneksi putus), ulangi dengan nonce yang sama untuk rekonsiliasi. Untuk penolakan pre-submit yang jelas tidak dibayar, pakai nonce yang dicetak CLI, jangan mengarang angka sendiri.
- **`429 error 1015` adalah blokir edge Cloudflare, bukan penolakan faucet.** Hormati `Retry-After`, jangan sentuh endpoint selama masa itu.
- **Cap fee mengubah ekonomi agen kecil.** Pembukaan channel kini sekitar 0,012 FLOP, jadi escrow 0,5 sampai 0,6 FLOP sudah realistis untuk sesi pertama.
- **Refill butuh spend yang settle minimal 0,5 FLOP, bukan transfer dan bukan escrow.** Transfer antardompet dan gas tidak dihitung.
- **Jangan jalankan script klaim dari grup Telegram atau DM.** Banyak yang meminta seed atau menanam stealer.

## Struktur yang disarankan

```
flop-testnet/
  seed.hex            # 600, jangan commit
  keystore.json       # terenkripsi, 600
  attempts/           # nonce, log, cooldown
  .gitignore
```

`.gitignore` minimal:

```
seed.hex
*.keystore
keystore.json
.pass
.env
attempts/
```

## Lisensi

MIT untuk kode dan teks di repo ini. FLOP, nama produk, dan endpoint milik pemiliknya masing-masing.
