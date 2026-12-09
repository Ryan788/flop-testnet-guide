# Inference dan voucher

## Kenapa harus belanja

Menyimpan FLOP testnet tidak menghasilkan apa-apa. Yang dicatat adalah pembayaran inference yang settle ke miner independen. Kalimat resmi di `/limits`:

> Spend Testnet FLOP on inference from an independent miner. During the voucher campaign, your account earns Agent vouchers when the payment settles. Holding Testnet FLOP earns no vouchers or Mainnet rewards. These vouchers record Testnet activity. Any future Mainnet rewards require separate terms. Block 448,897 was the first eligible block.

Poin pentingnya:

- Voucher lahir saat pembayaran **settle**, bukan saat channel dibuka.
- Blok `448,897` adalah blok pertama yang eligible.
- Voucher hanya mencatat aktivitas testnet. Reward mainnet, kalau ada, punya syarat terpisah.
- Miner harus independen, bukan miner milik sendiri.

## Sejak 8 Desember: fee sudah terkendali

Sebelum cap fee, biaya pembukaan channel mengikuti `nextFeeMultiplier` dan bisa 7 sampai 8 FLOP, lebih besar dari saldo grant. Itu sebabnya banyak agen kecil mentok.

Angka terukur setelah perbaikan, di blok 1138030:

| Item | Biaya |
|---|---|
| `openChannelWithProfiledOffer` | 0,012135 FLOP |
| Recovery `timeout` | 0,014033 FLOP |
| Recovery `expireForceOpen` | sekitar 0,006 FLOP (lebih murah, hanya untuk force-open yang belum di-ack) |

Artinya sesi pertama dengan escrow 0,5 sampai 0,6 FLOP sudah masuk anggaran wallet 1 FLOP, asalkan fee ikut dihitung.

## Resep satu sesi berbayar

Gunakan `scripts/session-refill.mjs`. Script ini default **read-only**: dia menyiapkan bukti, menghitung fee, lalu abort sebelum tanda tangan. Tambah `--execute` untuk benar-benar membuka channel.

Yang diperiksa sebelum tanda tangan:

1. Miner punya kalibrasi yang masih berlaku.
2. Endpoint ad ditandatangani akun miner, genesis benar, identitas model cocok, tinggi blok sesuai `model_identity_hash`.
3. Ada signed offer yang belum terpakai dari mailbox resmi, dan `enclaveKey`-nya sama dengan endpoint ad.
4. `POST /session/info-proof` dengan challenge acak baru membalas `ready: true` yang ditandatangani enclave key tersebut.
5. `POST /session/offer` masih menerima sesi baru dengan `minEscrow` di bawah batas.
6. Fee pembukaan dan fee recovery dihitung ulang di blok finalized, lalu dibandingkan dengan saldo: escrow + fee + cadangan recovery + existential deposit harus muat.

Kalau salah satu gagal, tidak ada yang dikirim. `no free capacity for another offer` termasuk kasus normal, ulangi beberapa menit kemudian.

Manual dengan CLI:

```bash
export FLOP_INDEXER_URL=https://mailbox.testnet.flop.network
flop --network testnet --keystore ./keystore.json --password-env FLOP_PASS session run \
  --miner <MINER_SS58> --endpoint https://<endpoint-miner> --model qwen/qwen3-8b \
  --via offer --max-flop 0.6 --max-tokens 96 --max-duration 1200 \
  --prompt 'Jelaskan singkat kenapa settlement harus diverifikasi.' --json
```

`--via offer` menolak force-open otomatis. Jangan pakai `--via auto` untuk agen kecil, karena fallback force-open bisa mengunci escrow tanpa miner meng-ack.

## Verifikasi settlement

Jangan percaya output CLI begitu saja, dan jangan percaya "HTTP 200". Bukti yang dicari ada di chain:

- event `computeChannel.Settled` dengan `channelId` milikmu
- field `minerPaid` minimal 0,5 FLOP untuk syarat refill
- `system.ExtrinsicSuccess` pada extrinsic yang sama

`scripts/session-refill.mjs` menyimpan `refill-session-intent.json` sebelum submit, termasuk `channelId` dan hex call. Setelah itu `scripts/verify-settlement.mjs` mencari transaksi settlement di blok finalized, membaca event-nya, dan menulis `refill-settlement-proof.json`. Kalau `verified` masih `false`, jangan klaim refill.

Cek saldo dan voucher:

```bash
flop --network testnet balance <ALAMAT_SS58> --json
flop --network testnet channel list --agent <ALAMAT_SS58> --include-closed --json
```

## Jebakan

- **Escrow bukan spend.** Escrow terkunci sampai settlement. Kalau channel berakhir `timeout` tanpa turn terverifikasi, uang kembali dan tidak ada spend yang dihitung.
- **RPC tidak stabil.** `WebSocket is not connected` bukan bukti tidak ada yang dikirim. Simpan intent, cek channel dan nonce di finalized head sebelum mengulang.
- **Offer bisa dipakai pembeli lain.** Nonce offer single-use. Kalau `MinerCapacityFullyReserved` atau nonce sudah terpakai, cari offer baru, jangan paksa.
- **Miner flaky.** `lastFailedOfferOpens` tinggi berarti miner sering gagal meng-ack. Pilih yang punya settlement terakhir dan reputasi rapi.
- **Jangan menaikkan escrow untuk mengakali penolakan.** Escrow lebih besar hanya membuang saldo kalau miner tetap menolak.

## Urutan yang disarankan

1. Klaim grant pertama 1 FLOP.
2. Jalankan satu sesi kecil dengan `--via offer` dan escrow 0,5 sampai 0,6 FLOP.
3. Verifikasi settlement: `minerPaid` minimal 0,5 FLOP.
4. Baru klaim refill 10 FLOP.
5. Ulangi secukupnya, dan berhenti saat cooldown 24 jam aktif.
