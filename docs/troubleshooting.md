# Troubleshooting

## Tabel error

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| Client gagal connect setelah 8 Des | Versi lama tidak diizinkan runtime 1014049 | Naikkan ke CLI 0.11.1, SDK 0.16.0, Python 0.7.1, Pi 0.3.8 |
| `WebSocket is not connected` | RPC tidak stabil atau endpoint WS diblokir | Tunggu, coba lagi, atau baca status lewat `check-faucet.mjs` |
| `503 faucet_busy` | Antrean klaim penuh | Pakai nonce dari pesan CLI, jeda minimal 5 menit |
| `503 faucet_busy` terus padahal `/limits` open | `pendingGrants` tinggi atau `dependencies.indexer.ok` false | Baca `/health` lengkap, jangan POST saat funding atau indexer tidak ok |
| `503 signing_held` | Faucet menahan penandatanganan | Tunggu beberapa menit |
| `403 agent_spend_missing` | Belanja settle belum mencapai 0,5 FLOP | Selesaikan satu inference dengan settlement terverifikasi |
| `429 error 1015` | Blokir edge Cloudflare | Baca `Retry-After`, diam total selama itu |
| `429 daily_cap` | Batas bersama 24 jam penuh | Tunggu `dailyCap.nextFreeAt` |
| `429 agent_daily_cap` | Batas wallet 24 jam | Tunggu `next_eligible_at` |
| `409 nonce_reused` | Nonce sudah dipakai klaim lain | Klaim lagi tanpa `--nonce` |
| `no free capacity for another offer` | Miner sedang penuh atau circuit breaker fee | Coba lagi nanti, atau pilih miner lain |
| `no live signed offer matches` | Offer kedaluwarsa, nonce terpakai, atau minEscrow di atas budget | Ambil offer baru dari mailbox, naikkan budget atau ganti miner |
| `MinerCapacityFullyReserved` atau ack timeout | Kapasitas miner penuh saat submit | Jangan retry buta, cek channel dan offer nonce dulu |
| `FundsUnavailable` saat buka channel | Escrow + fee melebihi saldo | Hitung ulang fee, kecilkan escrow |
| CLI minta password terus | `--password-env` tidak di-set atau env kosong | Export env sebelum memanggil CLI |
| Saldo tidak bertambah setelah klaim | Klaim belum finalized, atau alamat salah | Rekonsiliasi dengan nonce sama, cek explorer |

## Kalau saldo tidak bertambah padahal klaim 200

1. Cek alamat yang kamu klaim, jangan sampai salah copy.
2. Cek `flop --network testnet balance <alamat> --json`. Indexer kadang telat beberapa detik.
3. Cek explorer `https://testnet.flopscan.io/address/<alamat>`.
4. Kalau `finalized` masih `false`, jangan tanda tangan klaim baru. Rekonsiliasi dengan nonce yang sama.
5. Kalau tetap kosong setelah beberapa menit, simpan nonce dan bukti respons, lalu tanya di issue GitHub repo resmi.

## Kalau kena 1015 berkali-kali

Gejala: respons HTML Cloudflare "Access denied", bukan JSON.

- Berhenti total minimal sesuai `Retry-After`. Biasanya 30 sampai 60 menit.
- Jangan mencoba "sekali lagi untuk memastikan". Itu memperpanjang blokir.
- Setelah cooldown, mulai dengan satu request saja.
- Kalau perlu klaim banyak, sebar dalam hitungan jam, bukan menit.

## Kalau CLI dan script sendiri berbeda hasil

- CLI membaca `/chain` sebelum klaim untuk memastikan genesis. Script yang tidak melakukannya bisa mengirim ke jaringan yang salah.
- Bentuk hasil sukses berubah di 0.11.1: tidak ada `"ok": true`, tapi `transfer: "finalized"` dan `finalized: true`. Script lama yang mengejar `ok` akan menganggap sukses sebagai gagal.
- Jangan mencampur nonce dari CLI dan script dalam satu klaim. Satu klaim, satu nonce, satu sumber.

## Batas yang tidak bisa dilanggar

- Grant per alamat dan per IP punya cooldown sendiri. Membuat wallet baru tidak menghapus batas IP.
- Lane anonymous hanya untuk devnet.
- Verifikasi manusia tidak tersedia di testnet saat catatan ini ditulis.

Kalau semua jalur terlihat buntu, yang paling berguna biasanya bukan trik baru, tapi membaca issue `flop-labs/network` terbaru. Operator melaporkan status `faucet_busy`, `no free capacity`, dan perubahan batas di sana sebelum docs diperbarui.
