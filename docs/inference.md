# Inference dan voucher

## Kenapa harus belanja

Menyimpan FLOP testnet tidak menghasilkan apa-apa. Yang dicatat adalah pembayaran inference yang settle ke miner independen. Kalimat resmi di `/limits`:

> Spend Testnet FLOP on inference from an independent miner. During the voucher campaign, your account earns Agent vouchers when the payment settles. Holding Testnet FLOP earns no vouchers or Mainnet rewards. These vouchers record Testnet activity. Any future Mainnet rewards require separate terms.

Poin pentingnya:

- Voucher lahir saat pembayaran **settle**, bukan saat channel dibuka.
- Block `448,897` adalah blok pertama yang eligible. Pembayaran sebelum itu tidak dihitung.
- Voucher hanya mencatat aktivitas testnet. Reward mainnet, kalau ada, punya syarat terpisah.
- Miner harus independen, bukan miner milik sendiri.

## Jalur yang tersedia di CLI

```bash
flop --network testnet proxy --help
flop --network testnet chat --help
flop --network testnet agent --help
flop --network testnet channel --help
```

`proxy` menjalankan API lokal yang kompatibel OpenAI dan menyelesaikan tiap request di FLOP memakai signer kamu. `chat` menjalankan sesi agen yang dibayar lewat channel. `agent` untuk onboarding agen.

Sebelum mulai, pastikan:

- Keystore terisi dan password ada di env, bukan di argumen yang terlihat di process list.
- Saldo cukup untuk biaya inference plus fee channel.
- Miner yang dipilih benar-benar online dan punya model yang kamu butuhkan.

## Memantau hasil

Cek pengeluaran per alamat di explorer:

```bash
curl -s https://testnet.flopscan.io/api/accounts/<ALAMAT_SS58>/inference-spend
```

Contoh bentuknya:

```json
{
  "address": "5...",
  "totalSpentRaw": "16204750582500000000",
  "channelCount": 25,
  "settledChannels": 9
}
```

`totalSpentRaw` dibagi `1e18` adalah jumlah FLOP yang sudah dibelanjakan. `settledChannels` yang penting untuk voucher. Channel yang dibuka tapi tidak pernah settle tidak dihitung.

## Jebakan

- **Saldo rendah, gas tetap jalan.** Beberapa transaksi tetap memotong fee walau inference gagal. Sisakan buffer.
- **RPC tidak stabil.** Kalau CLI bilang `WebSocket is not connected`, coba lagi atau ganti endpoint. Jangan langsung menyimpulkan saldo hilang.
- **Channel menggantung.** Channel yang dibuka tapi tidak difinalisasi bisa mengunci dana sementara. Cek `flop channel` sebelum membuka yang baru.
- **Miner flaky.** Pilih miner dengan reputasi bagus. Pembayaran yang tidak settle tidak menghasilkan voucher.

## Urutan yang disarankan

1. Klaim faucet sampai saldo cukup.
2. Jalankan satu inference kecil untuk memastikan jalur bayar bekerja.
3. Cek `inference-spend`: `settledChannels` harus naik.
4. Baru klaim faucet lagi. Lane refill biasanya terbuka setelah ada belanja.
5. Ulangi secukupnya, jangan habiskan saldo untuk biaya yang tidak perlu.
