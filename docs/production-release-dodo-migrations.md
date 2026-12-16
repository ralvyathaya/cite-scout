# Prosedur rilis produksi: migrasi D1 0002-0016 dan billing Dodo

Status: draf untuk owner. Belum ada satu langkah pun yang dijalankan pada database remote, Cloudflare, atau Dodo. Semua bukti di dokumen ini berasal dari simulasi lokal dengan data sintetis.

## 1. Keadaan yang diketahui

| Lingkungan                                            | Migrasi terakhir               | Sumber                                   |
| ----------------------------------------------------- | ------------------------------ | ---------------------------------------- |
| Produksi (`promptwatch`, `wrangler.production.jsonc`) | `0001_sticky_the_hand`         | audit owner, belum dicek ulang dari sini |
| Staging                                               | `0016_remove_lemonsqueezy`     | audit owner, belum dicek ulang dari sini |
| `master`                                              | `0000` sampai `0016` (17 file) | `migrations/`                            |

Yang terjadi bila produksi dinaikkan dari 0001 ke 0016:

- `0014_dodo_billing` menambah kolom `subscriptions.billing_provider` dengan default `'lemonsqueezy'`. Semua baris langganan yang sudah ada di produksi ikut berlabel Lemon Squeezy.
- `0016_remove_lemonsqueezy` lalu menghapus **semua** baris `subscriptions` dengan `billing_provider <> 'dodo'` dan semua `billing_webhook_receipts` dengan `provider <> 'dodo'`, tanpa syarat. Di produksi yang masih di 0001, itu berarti setiap langganan dan setiap receipt yang ada.
- 0016 sudah diterapkan di staging. File migrasi itu tidak boleh diubah. Penjaganya ada di preflight (bagian 3), bukan di SQL migrasi.

## 2. Kompatibilitas Worker dan skema

| Kombinasi                           | Hasil                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------ |
| Worker lama (era 0001) + skema 0001 | keadaan produksi sekarang                                                |
| Worker lama + skema 0016            | rusak: kolom `lemon_squeezy_*` sudah diganti nama atau dihapus           |
| Worker `master` + skema 0001        | rusak: Worker membaca `dodo_*`, `project_markets`, `geo_*`, `mcp_tokens` |
| Worker `master` + skema 0016        | target                                                                   |

Karena tidak ada kombinasi campuran yang aman, migrasi dan deploy Worker dilakukan berurutan dalam satu jendela pendek: migrasi dulu, lalu langsung `npm run deploy`. Cron produksi jalan tiap 5 menit (`*/5 * * * *`); mulai tepat setelah satu tick cron supaya jendela tidak terpotong. Selama jendela itu, request ke Worker lama bisa gagal. Umumkan jendela perawatan bila sudah ada pengguna.

## 3. Pemeriksaan awal (titik berhenti 1)

Semua query di bagian ini hanya membaca. Menjalankannya pada produksi tetap butuh izin owner, karena itu akses ke database remote.

1. Pastikan versi migrasi produksi sama dengan audit:

   ```sh
   npx wrangler d1 migrations list DB --config wrangler.production.jsonc --remote
   ```

   Lanjut hanya bila yang belum diterapkan tepat `0002` sampai `0016`. Kalau berbeda, berhenti dan perbarui dokumen ini.

2. Hitung baris yang akan dihapus 0016. Pada skema 0001 belum ada `billing_provider`, jadi semua baris dihitung:

   ```sh
   npx wrangler d1 execute DB --config wrangler.production.jsonc --remote --json \
     --command "SELECT test_mode, status, count(*) AS n FROM subscriptions GROUP BY test_mode, status"
   npx wrangler d1 execute DB --config wrangler.production.jsonc --remote --json \
     --command "SELECT provider, count(*) AS n FROM billing_webhook_receipts GROUP BY provider"
   ```

   Bila produksi ternyata sudah di 0014 atau 0015, tambahkan `WHERE billing_provider <> 'dodo'` pada query pertama.

3. **Berhenti** bila ada baris dengan `test_mode = 0`. Itu langganan live lama yang akan hilang tanpa jejak di database. Owner memutuskan dulu: pelanggan dipindah ke Dodo, dikembalikan dananya, atau datanya disimpan di luar D1. Baris `test_mode = 1` boleh hilang; tetap tercatat di backup.

4. Cara yang sama dijalankan otomatis oleh skrip rehearsal pada salinan lokal (bagian 4). Skrip keluar dengan kode `2` dan pesan `STOP: ...` bila ada langganan live non-Dodo, sebelum satu migrasi pun dijalankan.

## 4. Backup dan uji pemulihan di salinan (titik berhenti 2)

1. Catat bookmark Time Travel D1 tepat sebelum migrasi (untuk rollback cepat):

   ```sh
   npx wrangler d1 time-travel info promptwatch --config wrangler.production.jsonc
   ```

   Simpan `bookmark` dan waktunya di catatan rilis.

2. Ekspor database produksi ke file lokal. File ini berisi data pengguna: simpan di luar repo, jangan di-commit, hapus setelah masa simpan yang disepakati.

   ```sh
   npx wrangler d1 export promptwatch --config wrangler.production.jsonc --remote --output ../cs-backups/prod-<tanggal>.sql
   ```

3. Uji di salinan lokal. Skrip hanya membaca file ekspor, memuatnya ke SQLite sementara, menjalankan preflight, menerapkan migrasi yang tertunda satu per satu, memeriksa integritas, lalu memulihkan dari salinan sebelum upgrade dan mengulang upgrade:

   ```sh
   npm run check:migrations -- --export ../cs-backups/prod-<tanggal>.sql
   ```

   Lanjut hanya bila keluarannya berakhir dengan `restore from copy and retry verified`. Bandingkan tabel `before`/`after` yang dicetak dengan hitungan di langkah 3.2.

4. Opsional, uji impor ekspor ke D1 lokal yang terpisah dari `.wrangler` checkout:

   ```sh
   npx wrangler d1 execute DB --local --persist-to <dir-sementara> --file ../cs-backups/prod-<tanggal>.sql
   ```

## 5. Migrasi dan deploy (titik berhenti 3)

1. Pastikan `master` yang akan dideploy hijau di CI dan berisi migrasi yang sama dengan rehearsal.
2. Jalankan migrasi produksi:

   ```sh
   npx wrangler d1 migrations apply DB --config wrangler.production.jsonc --remote
   ```

   Wrangler menjalankan tiap file sebagai satu unit. Bila satu file gagal, berhenti: jangan deploy Worker, lanjut ke rollback (bagian 7).

3. Langsung deploy Worker: `npm run deploy`.

## 6. Verifikasi sesudah migrasi

```sh
npx wrangler d1 migrations list DB --config wrangler.production.jsonc --remote
npx wrangler d1 execute DB --config wrangler.production.jsonc --remote --json \
  --command "PRAGMA foreign_key_check"
npx wrangler d1 execute DB --config wrangler.production.jsonc --remote --json \
  --command "SELECT (SELECT count(*) FROM users) users, (SELECT count(*) FROM projects) projects, (SELECT count(*) FROM prompts) prompts, (SELECT count(*) FROM scan_results) scan_results, (SELECT count(*) FROM subscriptions) subscriptions, (SELECT count(*) FROM project_markets) markets"
```

Yang diharapkan:

- Tidak ada migrasi tertunda; `d1_migrations` berisi 17 baris.
- `foreign_key_check` kosong.
- `users`, `accounts`, `sessions`, `projects`, `competitors`, `prompts`, `scan_runs`, `scan_results`, `provider_call_reservations` sama dengan hitungan sebelum migrasi.
- `subscriptions` = hitungan sebelum dikurangi baris non-Dodo (di 0001: semuanya, jadi 0). `billing_webhook_receipts` hanya berisi baris Dodo.
- `project_markets` = jumlah `projects` (0013 mengisi satu pasar per proyek).
- Login, dashboard, dan `/api/billing/status` menjawab tanpa error 5xx di log Worker.

## 7. Rollback

Urutan bila migrasi atau verifikasi gagal:

1. Kembalikan Worker ke versi sebelumnya: `npx wrangler rollback --config wrangler.production.jsonc` (pilih versi sebelum deploy ini).
2. Kembalikan database ke bookmark dari langkah 4.1:

   ```sh
   npx wrangler d1 time-travel restore promptwatch --config wrangler.production.jsonc --bookmark=<bookmark>
   ```

   Ini membuang semua tulisan sesudah bookmark. Bila Time Travel tidak tersedia, buat database baru dan impor file ekspor langkah 4.2, lalu arahkan binding ke database itu (perubahan konfigurasi, butuh keputusan owner).

3. Jalankan ulang langkah 3.1 dan 6 untuk memastikan produksi kembali ke 0001 dengan hitungan semula.

Rehearsal lokal membuktikan pola ini pada salinan: database yang dipulihkan dari salinan sebelum upgrade punya skema dan hitungan baris yang sama dengan sebelum upgrade, dan upgrade ulang di atasnya memberi hasil yang sama.

## 8. Bukti simulasi (lokal, data sintetis)

| Uji                                    | Cara                                                                                                          | Hasil                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Upgrade berurutan 0000 -> 0016, SQLite | `npm run check:migrations` (juga di CI)                                                                       | 15 migrasi diterapkan dari keadaan 0001, FK bersih tiap langkah, `integrity_check = ok`                           |
| Hitungan sebelum/sesudah               | tabel yang dicetak skrip                                                                                      | tabel inti tetap; `subscriptions` 1 -> 0, `billing_webhook_receipts` 2 -> 0, `project_markets` 0 -> 2             |
| Pemulihan dari salinan                 | backup SQLite sebelum upgrade, dibuka ulang                                                                   | skema dan hitungan sama dengan sebelum upgrade; upgrade ulang memberi hitungan yang sama                          |
| Langganan live lama                    | baris `test_mode = 0, status = active`                                                                        | preflight `STOP`, keluar kode 2, tidak ada migrasi atau baris yang berubah                                        |
| D1 lokal (workerd)                     | `wrangler d1 migrations apply --local --persist-to .rehearsal/state` dengan konfigurasi sementara berid palsu | 0000-0001, isi data sintetis, lalu 0002-0016: 17 migrasi, hitungan sama dengan SQLite, `foreign_key_check` kosong |
| Format ekspor wrangler                 | `wrangler d1 export --local` dari D1 lokal di atas, lalu `--export`                                           | dibaca benar (`d1_migrations` dikenali), preflight berhenti untuk baris live, lolos untuk ekspor 0016             |

Belum dibuktikan: data produksi asli, ukuran dan waktu migrasi pada data nyata, Time Travel restore, `wrangler rollback`, serta perilaku Worker lama selama jendela migrasi.

## 9. Billing Dodo: yang sudah dan belum dibuktikan

Sudah diuji dengan webhook tiruan dan respons Dodo tiruan (`tests/integration/dodo-billing.test.ts`, 12 tes, tanpa jaringan):

- aktivasi, perpanjangan (tanggal tagihan berikut maju, jatah paket sesuai `publicPlans`), pembayaran perpanjangan tercatat sekali;
- batal di akhir periode (`cancel_at_next_billing_date`): akses tetap sampai `next_billing_date`, habis tepat di tanggal itu;
- kedaluwarsa: akses berhenti, checkout dibuka lagi, MCP menolak; event lama yang datang terlambat tidak menghidupkan lagi;
- refund ditandai pada catatan pembayaran;
- pengiriman ganda dengan `webhook-id` sama: satu receipt, satu catatan pembayaran;
- urutan terbalik: state provider yang lebih baru menang;
- tanda tangan tidak valid (kunci lain, timestamp lewat 5 menit ke depan atau belakang, skema bukan `v1`, id pesan lain, tanpa header): 401 sebelum ada panggilan ke Dodo atau tulisan ke database;
- langganan mode uji tidak memberi akses pada deployment live (status, kuota scan, MCP), dan produk mode uji yang dikirim ke webhook live ditolak 422.

Langkah sandbox Dodo yang belum dibuktikan (butuh akun Dodo test mode dan izin owner):

1. Checkout nyata di test mode untuk tiap paket dan interval di `DODO_PAYMENTS_PRODUCTS.test`, termasuk harga dan interval produk yang dicek `verifyDodoCheckoutProduct`.
2. Webhook nyata dari Dodo ke staging: header `webhook-id`/`webhook-timestamp`/`webhook-signature` dan format `whsec_` cocok dengan `verifyDodoWebhook`.
3. Nama dan bentuk payload event nyata (`subscription.renewed`, `subscription.updated` dengan `cancel_at_next_billing_date`, `subscription.expired`, `refund.succeeded`) sama dengan yang dipakai tes.
4. Retry Dodo setelah respons 503 dari Worker benar-benar dikirim ulang dengan `webhook-id` yang sama.
5. Portal pelanggan: pembatalan dari portal menghasilkan `cancel_at_next_billing_date = true`, bukan pembatalan langsung.
6. Setelah semua lolos di test mode: konfigurasi live (`DODO_PAYMENTS_TEST_MODE=false`, kunci `dodo_live_`, produk `live`) di produksi, dengan satu pembelian nyata yang langsung direfund.
