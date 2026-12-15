---
title: CiteScout Overview and Settings refresh
date: 2026-11-30
status: proposed
---

# CiteScout Overview and Settings refresh

Kerjakan Overview dan Settings dalam satu tahap. Gunakan artboard Overview dan Settings sebagai acuan untuk hierarki, spacing, kontrol dan urutan informasi. [CiteScout UI di Paper](https://app.paper.design/file/01M2W8GS07RH6P2HMVGQ98ZFHY/p-1-0)

## 1. Sidebar dan identitas

- Kembalikan ikon produk di pojok kiri atas ke aset CiteScout biru dalam kotak yang sudah dipakai sebelumnya.
- Di kartu workspace, tampilkan logo bisnis berdasarkan identitas yang tersimpan. Gunakan tile putih dengan border abu-abu tipis. Pakai inisial sebagai fallback saat logo bisnis belum tersedia. Gunakan ukuran dan alignment yang konsisten dengan tile engine.
- Terapkan di sidebar desktop dan navigasi mobile melalui komponen yang sama. Titik perubahan ada di `V2Shell` dan `BrandLogo`.

## 2. Overview dan placeholder chart

- Taruh pesan ketika belum ada sampel langsung di dalam area plot. Gunakan permukaan abu-abu muda, padding ringkas dan satu pesan yang menjelaskan keadaan. Satukan judul, filter, area plot dan footer sebagai satu kartu dengan ritme vertikal yang konsisten.
- Gunakan penyebab yang diketahui untuk menentukan pesan. Bila belum ada jawaban tersimpan, arahkan ke aksi monitoring yang tersedia. Bila scope saat ini terlalu sempit, arahkan ke filter atau metrik. Tampilkan satu langkah berikutnya yang relevan dengan status monitoring akun.
- Saat satu sampel tersedia, tampilkan titik aslinya dengan catatan singkat di footer. Saat sampel bertambah, gunakan area tersebut untuk grafik detail dengan sumbu tanggal dan Action pins yang sudah ada. Tempatkan jumlah sampel dan akses ke jawaban harian di footer.
- Pertahankan alur baca ringkasan, grafik dan performa engine, Priority work, lalu bukti. Pakai permukaan netral pada konteks bukti seperlunya agar bagian bawah punya pemisah yang jelas. Selaraskan kartu pada desktop dan biarkan tiap kartu mengikuti kontennya saat ditumpuk di mobile.
- Perubahan utama ada di `TrendChart`, `GeoOverview` dan komponen serta gaya layout bersama.

## 3. Settings yang lebih ringan

- Gunakan susunan Paper dengan tab yang terlihat, bidang identitas ringkas dan ringkasan jadwal serta engine. Pada desktop, identitas workspace menjadi kolom utama. Jadwal dan engine berada di sebelah kanan.
- Gunakan **Workspace & brand**, **Monitoring**, **Billing & usage** dan **Account** untuk alur yang tersedia. Susun panel berdasarkan tab aktif. Pertahankan akses dari tautan Settings lama, termasuk tautan ke konfigurasi monitoring.
- Tampilkan jadwal dan pilihan engine di halaman Monitoring. Gunakan checkbox untuk engine, pilihan langsung untuk opsi pendek dan daftar di halaman untuk opsi lebih panjang. Pakai aksi **Save** yang jelas. Pertahankan validasi server untuk engine, market, bahasa dan jadwal serta kondisi gagal simpan.
- Letakkan ringkasan langganan dengan tautan ke Billing & usage. Tempatkan tindakan akun di bagian Account dengan konfirmasi yang berlaku.
- Cocokkan fitur tambahan dalam Paper dengan alur yang benar-benar tersedia. Catat Anggota tim, pengaturan notifikasi, integrasi, alias brand dan zona waktu sebagai selisih jika belum ada dukungan produk. Siapkan pekerjaan tersendiri untuk fitur yang membutuhkan data atau izin baru. Tampilan memakai identitas dan pengaturan yang tersimpan.
- Perubahan utama ada di `V2Settings` dan `GeoSettingsPanel`. Gunakan kembali komponen tombol, tab, input dan ikon yang sudah dipakai di dashboard.

## Verifikasi sebelum review staging

- Bandingkan desktop dan mobile dengan Paper. Cek logo produk dan logo bisnis, tinggi kartu, ruang sebelum Priority work, posisi footer chart dan overflow.
- Cek chart saat memuat, gagal, tanpa jawaban, tanpa sampel yang cocok, dengan satu sampel, dan dengan beberapa sampel. Cek tanggal, filter, Action pins dan tautan bukti.
- Cek alur membuka tab Settings dan tautan langsung, mengubah engine dan jadwal, menyimpan, membatalkan, memuat ulang pengaturan serta pulih dari kegagalan simpan. Cek akses ke Billing & usage dan konfirmasi aksi akun.
- Jalankan build, lint dan cek Chromium. Gunakan data fixture untuk pengujian lokal. Review staging dengan data workspace yang tersimpan.
