---
title: CiteScout dashboard MVP audit and release plan
date: 2026-12-01
status: proposed
---

# Audit dan rencana dashboard MVP CiteScout

Prioritas rilis adalah membuat pengguna bisa menyiapkan monitoring, melihat jawaban AI yang tersimpan, memahami temuannya, lalu kembali ke tindakan yang sedang dikerjakan. Arah visualnya mengikuti Paper dengan Switzer, permukaan netral, satu aksi utama sesuai keadaan, dan warna yang membantu membaca data.

## Cakupan dan bukti audit

- Dibandingkan dengan 11 artboard aplikasi, termasuk Advanced filters. [CiteScout UI di Paper](https://app.paper.design/file/01M2W8GS07RH6P2HMVGQ98ZFHY/p-1-0)
- Chromium merender 17 tampilan dan keadaan pada 1440 × 900 dan 320 × 900. Cakupannya meliputi onboarding, Overview berisi data/kosong/tanpa plan, Prompts, Answers dan detail, Trends, Sources Pages/Domains, Competitors, Diagnoses, Playbook dan detail, Billing, serta Settings dan Monitoring. Seluruhnya muat tanpa overflow horizontal pada keadaan yang diuji.
- Audit visual memakai build lokal dan respons API fixture. Billing, tautan balik bukti, dan modal filter juga diperiksa lewat interaksi lokal. Pemeriksaan akun terautentikasi di staging, hasil provider langsung dan transaksi pembayaran perlu bukti terpisah.
- [Rangkuman screenshot desktop](../../playwright-report/mvp-audit/contact-1440.png), [rangkuman screenshot mobile](../../playwright-report/mvp-audit/contact-320.png), [catatan interaksi](../../playwright-report/mvp-audit/interaction-findings.json).

## Temuan menurut alur

| Layar | Yang ditemukan | Perbaikan yang direncanakan |
| --- | --- | --- |
| Onboarding | Setup manual dan bantuan pengisian tersedia. Langkah setelah onboarding tersebar antara konfigurasi, prompt, dan aksi monitoring. | Tampilkan satu langkah berikutnya sesuai konfigurasi yang tersimpan sampai jawaban pertama tersedia. |
| Overview | Placeholder chart, perbandingan, dan tabel prioritas sudah terhubung. Pada 320 px teks `yesterday` pecah menjadi dua baris di kartu metrik. | Padatkan label waktu, prioritaskan temuan merek, dan seragamkan keadaan tanpa jawaban, menunggu, atau gagal. |
| Prompts | Pencarian, grup, dan riwayat sudah tersedia. Pada mobile, Add prompt, Create group, dan Monitor Prompts muncul dalam blok aksi yang melebar ke beberapa baris. | Jadikan aksi sesuai kondisi sebagai tombol utama dan rapatkan toolbar supaya prompt pertama cepat terlihat. |
| Advanced filters | Dialog berfungsi di 320 px. Pilihan pengelompokan memakai label “None” yang bergantung pada konteks. | Labeli pengelompokan secara eksplisit dan satukan urutan Reset, Cancel, dan Apply antarhalaman. |
| Answers dan detail | Preview dan jawaban asli tersedia. Daftar Answers memakai filter periode, prompt dan engine, sedangkan Paper juga menampilkan pencarian. Jawaban, sumber dan detail teknis bersaing di layar yang sama. | Beri pencarian prompt yang cakupannya jelas. Dahulukan jawaban asli, sumber, dan kualitas tangkapan. Tampilkan rincian model, analisis, dan data mentah saat dibuka. |
| Trends | Memilih metrik, deret dan sampel harian sudah tersedia. Paper juga menunjukkan tren antar-engine dan topic movers. | Perjelas deret yang sedang dibaca, ringkas konteks metode, dan pakai panel engine saat data bisa dibandingkan. |
| Sources Pages dan Domains | Kedua tab dan bukti sumber tersedia. Pada 320 px baris Sources pertama mulai di sekitar 868 px setelah tiga kartu ringkasan serta toolbar. | Gunakan ringkasan ringkas dan tampilkan sumber pertama lebih awal. Seragamkan logo, domain, peran sumber dan akses ke bukti. |
| Competitors | Daftar, hitungan dan bukti tersedia. Pada 320 px baris perbandingan pertama mulai di sekitar 1284 px. | Naikkan perbandingan yang mendukung keputusan. Padatkan metrik dan pindahkan daftar konfigurasi ke panel sekunder. |
| Diagnoses | Status temuan serta jawaban pendukung tersedia. Alasan, tindakan, dan penjelasan ketidakpastian tersebar di setiap baris. | Tampilkan nama temuan, status, bukti, dan tindakan yang relevan dalam urutan yang sama. |
| Playbook dan Action brief | Alur kerja dan pengukuran tersedia. Dari Supporting answers, tautan kembali membawa pengguna ke daftar Answers. | Kembalikan pengguna ke Action brief yang sama. Letakkan keputusan atas pekerjaan sebelum rincian dan checklist panjang. |
| Billing & usage | Keadaan tanpa plan dapat berputar dari Overview ke Billing, lalu Settings, lalu Billing lagi. Aturan satu check juga muncul di lebih dari satu bagian Billing. | Tampilkan satu tujuan yang sesuai untuk memilih paket, memulihkan akses, atau mengelola langganan. Jadikan Billing rumah untuk penggunaan, pembayaran dan invoice melalui portal. |
| Settings dan header | Tab dan form Monitoring sudah tampil langsung. Ikon di kartu workspace menyiratkan pemilih workspace walaupun tujuannya Settings. Lonceng hanya memuat lima run terbaru saat dibuka. | Pakai ikon dan label yang menjelaskan tujuan kartu. Bentuk lonceng dari kejadian monitoring yang sudah tercatat, termasuk jadwal yang dilewati bila alasannya tersedia. |

## Urutan implementasi

### P0. Selesaikan jalur aktivasi dan pemulihan

- Buat satu pola aksi berdasarkan status tersimpan. Urutkan setup workspace, konfigurasi monitoring, prompt pertama, check pertama, lalu jawaban pertama. Setelah ada data, Overview mengutamakan hasil dan pekerjaan. Saat check menunggu, gagal, atau dibatasi, arahkan ke detail run, konfigurasi, Billing atau bantuan sesuai penyebab.
- Gunakan Billing sebagai tujuan utama untuk plan. Untuk pelanggan tanpa plan, arahkan ke pilihan yang tersedia pada halaman itu. Untuk pelanggan dengan akses portal, letakkan **Manage subscription** di Billing. Kenali kondisi checkout kembali, kuota tercapai, akses sementara, dan portal tidak tersedia dari respons server. Gunakan satu ringkasan kuota dengan rincian saat diminta.
- Tambahkan hasil jadwal yang dilewati ke aktivitas monitoring bila respons `GeoRunHistory` memilikinya. Tautkan ke run atau langkah pemulihan yang punya konteks. Pertahankan informasi kapan check benar-benar terjadi dan kapan status masih menunggu.
- Titik kode utama ada di `Overview`, `GeoMonitor`, `GeoBilling`, `V2Settings`, dan `WorkspaceNotifications`.

### P0. Sambungkan temuan, bukti, dan tindakan

- Pertahankan asal yang valid dari Sources, Competitors, Diagnoses, Trends, dan Playbook ke jawaban dan kembali ke halaman asal. Simpan filter, halaman, dan tugas terpilih jika tersedia. Perluas daftar tujuan internal yang diizinkan untuk detail jawaban. Selaraskan breadcrumb dengan label tombol kembali.
- Susun informasi memakai pola yang sama. Mulai dari hasil atau temuan, lalu tampilkan status data, jawaban atau sumber asli, dan satu tindakan yang bisa diambil. Pakai panel detail Paper pada layar lebar. Di mobile, buka detail yang mempertahankan konteks daftar.
- Jelaskan beda tangkapan lengkap, parsial, tanpa jawaban AI, analisis menunggu, dan data tidak cukup dengan satu label konsisten. Angka before/after tetap mengikuti cakupan dan jumlah sampel yang tersedia.
- Titik kode utama ada di `GeoObservations`, `GeoObservationDetail`, `GeoDiagnoses`, `GeoActionPage`, `WorkspaceBreadcrumb` dan `answer-navigation`.

### P1. Poles visual dan kepadatan layar

- Pakai satu gaya judul, toolbar, tabel, badge dan footer. Ikuti ukuran tombol, sudut, alignment, dan jarak Paper. Gunakan abu-abu muda untuk konteks seperti kutipan atau keadaan kosong, biru untuk aksi utama dan garis data terpilih, serta warna semantik untuk status yang perlu perhatian.
- Jadikan visibilitas dan temuan sebagai titik fokus Overview. Tampilkan metrik merek dari cakupan yang sebanding, beserta jumlah sampel. Simpan istilah pengukuran dan cakupan klasifikasi di posisi sekunder. Pertahankan sumbu ringkas dan pilih granularitas saat diperlukan.
- Gunakan versi ringkas untuk label waktu di 320 px dengan tanggal lengkap yang tetap bisa diakses. Di Sources dan Competitors, pindahkan metrik sekunder ke ringkasan pendek agar baris data pertama terlihat dalam satu layar 320 × 900 untuk keadaan normal. Di Prompts, rapatkan aksi dan filter sambil menjaga ukuran area sentuh.
- Seragamkan filter dengan komponen yang sudah ada. Beri label pilihan aktif, hasil, Reset dan Apply yang konsisten. Untuk Answers, mulai dari pencarian berdasarkan prompt dan tandai cakupannya. Gunakan tampilan Settings saat ini sebagai acuan form dan pemisahan bagian.

### P2. Tambahan setelah alur utama siap

- **Ekspor ringkasan.** Paper menampilkan Ekspor laporan. Tambahan MVP yang layak jika pengguna perlu membagikan hasil adalah satu CSV untuk scope terpilih yang menyertakan periode, engine, jumlah sampel dan tautan bukti. Pengunduhan JSON jawaban asli sudah tersedia untuk kebutuhan teknis.
- **Topic movers dan ranking kompetitor.** Jadwalkan jika ada definisi topik, pembanding antarperiode, dan ambang sampel yang disepakati. Tabel bukti kompetitor menjadi jalur review untuk MVP.
- **Anggota tim, notifikasi preferensi, dan integrasi.** Paper memberi arah untuk tahap berikutnya. Setiap fitur perlu kontrak, izin dan data yang sesuai. Invoice tetap melalui portal yang sudah didukung.

## Syarat review dan rilis

- **Review dashboard di staging.** Cek build, lint, dan Chromium mobile serta desktop dengan kasus data kosong, parsial, check menunggu/gagal, kuota terpakai, dan billing aktif/nonaktif. Lakukan jalur setup manual, konfigurasi, buka bukti dan kembali ke tugas, serta akses Billing dalam satu sesi. Periksa screenshot bahwa judul, aksi, label waktu, baris pertama, dan fokus keyboard mudah ditemukan. Gunakan fixture untuk kasus sintetis dan data workspace tersimpan untuk review akun.
- **Public paid MVP.** Cocokkan kandidat dengan bukti G1–G4, siklus billing pada mode rilis, biaya/margin, serta kesiapan produksi yang tercatat di rencana rilis. Audit ini memberi bukti UX lokal. Rilis publik memerlukan bukti yang relevan untuk kandidat yang sama. [Rencana kesiapan rilis publik](2026-10-22-public-mvp-readiness-plan.md) dan [checkpoint evidence dan economics](../validation/2026-10-31-mvp-gates-and-economics.md).
