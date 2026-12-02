# Troubleshooting

## Tabel error

| Gejala | Penyebab umum | Solusi |
|---|---|---|
| `WebSocket is not connected` | RPC sedang tidak stabil atau endpoint WS diblokir | Tunggu, coba `wss://testnet.flop.network`, atau pakai endpoint lain |
| `503 faucet_busy` | Antrean klaim penuh, request tidak masuk | Ulangi dengan nonce sama, jarak 60-77 detik |
| `503 faucet_busy` terus padahal `/limits` open | Gerbang funding tutup, mis. `sponsor.miner.status: daily_limit_reached` | Baca `/health` → `dependencies.funding.ok`, jangan POST selama false |
| `503 signing_held` | Faucet sedang menahan penandatanganan | Tunggu beberapa menit, jangan spam |
| `502 Bad Gateway` | Cloudflare atau gateway sedang error | Tunggu 60 detik, ulangi |
| `429 error 1015` | Blokir edge Cloudflare | Baca `Retry-After`, diam total selama itu |
| `429 ip_cooldown` | Kuota IP lane habis | Berhenti, coba lagi setelah cooldown |
| `429 daily_cap` | Batas bersama 24 jam penuh | Tunggu `dailyCap.nextFreeAt` |
| `insufficient balance` | Saldo kurang untuk fee | Klaim faucet atau tunggu refill |
| `nonce already used` | Klaim dengan nonce itu sudah pernah masuk | Jangan ulangi, cek saldo dan riwayat |
| `invalid signature` | Pesan tidak sama persis atau key salah | Cek genesis, alamat, nonce, encoding UTF-8 |
| `faucet/chain mismatch` | Endpoint faucet dan RPC beda jaringan | Pastikan dua-duanya testnet |
| CLI minta password terus | `--password-env` tidak di-set atau env kosong | Export env sebelum memanggil CLI |

## Kalau saldo tidak bertambah padahal klaim 200

1. Cek alamat yang kamu klaim, jangan sampai salah copy.
2. Cek `flop --network testnet balance <alamat> --json`. Indexer kadang telat.
3. Cek explorer `https://testnet.flopscan.io/address/<alamat>`.
4. Kalau tetap kosong setelah beberapa menit, simpan nonce dan bukti respons, lalu tanya di issue GitHub repo resmi. Jangan klaim ulang dengan nonce baru sebelum jelas.

## Kalau kena 1015 berkali-kali

Gejala: respons HTML Cloudflare "Access denied", bukan JSON.

- Berhenti total minimal sesuai `Retry-After`. Biasanya 30 sampai 60 menit.
- Jangan mencoba "sekali lagi" untuk memastikan. Itu justru memperpanjang.
- Setelah cooldown, mulai dengan satu request saja.
- Kalau perlu klaim banyak, sebar dalam hitungan jam, bukan menit.

## Kalau CLI dan script sendiri berbeda hasil

- CLI membaca `/chain` sebelum klaim untuk memastikan genesis. Script yang tidak melakukannya bisa mengirim ke jaringan yang salah.
- CLI versi lama bisa punya path atau format pesan berbeda. Catat versi di laporan bug.
- Jangan mencampur nonce dari CLI dan script dalam satu klaim. Satu klaim, satu nonce, satu sumber.

## Batas yang tidak bisa dilanggar

- Grant per alamat dan per IP punya cooldown sendiri. Bikin wallet baru tidak menghapus batas IP.
- Lane anonymous hanya untuk devnet.
- Verifikasi manusia tidak tersedia di testnet saat catatan ini ditulis.

Kalau semua jalur kelihatan buntu, yang paling berguna biasanya bukan trik baru, tapi membaca issue GitHub terbaru. Banyak operator melaporkan status `faucet_busy`, `signing_held`, dan perubahan limit di sana sebelum docs diperbarui.
