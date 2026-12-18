# Koppybara: setup backend Google Sheet + deploy Netlify

Isi folder:

- `site/`: frontend yang di-deploy ke Netlify (index.html, app.js, ikon, manifest, netlify.toml)
- `apps-script/Code.gs`: backend Apps Script, ditempel di Google Sheet
- `apps-script/appsscript.json`: manifest Apps Script (opsional, untuk timezone Asia/Jakarta)

Google Sheet "Koppybara - Database Penjualan" sudah dibuat di Drive kamu dengan 4 tab:

| Tab | Isi |
|---|---|
| Harian | 1 baris per tanggal: stok dibawa, terjual, harga per varian. Kolom Sisa, Omzet, Estimasi laba, Bulan, Awal minggu dihitung otomatis pakai formula. |
| Transaksi | Log setiap tap + / − dari aplikasi (waktu, tanggal, jam, varian, qty). |
| Rekap | Rekap bulanan, rekap mingguan (Senin–Minggu), dan penjualan per jam. Otomatis. |
| Pengaturan | Harga jual default dan HPP per varian (sel kuning). |

Jangan ubah urutan kolom A–H di tab Harian dan A–E di tab Transaksi, karena dipakai script.

## 1. Pasang Apps Script

1. Buka Sheet-nya, lalu klik **Extensions > Apps Script**.
2. Hapus isi `Code.gs` bawaan, lalu tempel isi file `apps-script/Code.gs`. Klik Save.
3. (Opsional) Klik ikon gear **Project Settings**, centang **Show "appsscript.json" manifest file in editor**, lalu ganti isinya dengan `apps-script/appsscript.json`.
4. Bikin token. Ada dua cara, pilih salah satu:
   - Di editor, pilih fungsi `buatToken` di dropdown atas, lalu klik **Run**. Izinkan akses saat diminta. Token muncul di **Execution log**.
   - Atau buat sendiri: **Project Settings > Script Properties > Add script property**, isi Property `TOKEN` dan Value bebas (minimal 12 karakter acak).
5. Klik **Deploy > New deployment**, lalu klik gear dan pilih **Web app**.
   - Execute as: **Me**
   - Who has access: **Anyone**
   - Klik **Deploy**, izinkan akses, lalu salin **Web app URL** (yang berakhiran `/exec`).

Kalau nanti `Code.gs` diubah, pakai **Deploy > Manage deployments > Edit (ikon pensil) > Version: New version > Deploy** supaya URL-nya tetap sama.

## 2. Deploy ke Netlify

Cara paling cepat (drag & drop):

1. Login ke app.netlify.com, buka **Sites > Add new site > Deploy manually**.
2. Drag folder `site/` ke area upload.
3. Selesai, Netlify kasih URL `https://nama-acak.netlify.app`. Nama bisa diganti di **Site configuration > Change site name**, misalnya `koppybara`.

Kalau mau lewat GitHub: push folder `site/` ke repo, lalu **Add new site > Import an existing project**, dengan publish directory `site` (atau root repo kalau isinya langsung file-file di `site/`). Tidak perlu build command.

(Opsional) Supaya URL API tidak perlu diketik di tiap HP, isi `const API_DEFAULT = '...'` di baris atas `app.js` dengan Web app URL. Token jangan ditaruh di file, karena file di Netlify bisa dibaca siapa saja.

## 3. Hubungkan aplikasi ke Sheet

1. Buka URL Netlify di HP, scroll ke **Pengaturan > Koneksi Google Sheet**.
2. Tempel Web app URL dan token, lalu klik **Simpan & tes koneksi**.
3. Status di pojok atas berubah jadi **Tersimpan di Google Sheet**.
4. Isi harga jual (dan HPP kalau mau lihat laba) di Pengaturan. Nilainya ikut tersimpan ke tab Pengaturan di Sheet.
5. Biar terasa seperti aplikasi: di Chrome Android pilih menu ⋮ > **Add to Home screen**, di iPhone Safari pilih Share > **Add to Home Screen**.

## Cara kerja sinkron

- Setiap perubahan langsung tersimpan di HP, lalu dikirim ke Sheet sekitar 1 detik kemudian.
- Kalau sinyal putus, perubahan antre dan dikirim otomatis begitu online lagi. Jumlah antrean kelihatan di status atas.
- Transaksi yang terkirim ulang karena sinyal putus tidak tercatat dobel di tab Transaksi.
- Saat aplikasi dibuka lagi, data terbaru ditarik dari Sheet, jadi HP dan laptop selalu sama.
- Kalau mengedit angka langsung di tab Harian, perubahannya muncul di aplikasi saat dibuka ulang atau setelah klik **Sinkron sekarang**.

## Kalau ada masalah

| Pesan | Penyebab | Solusi |
|---|---|---|
| Token salah | Token di aplikasi beda dengan Script Properties | Samakan, lalu Simpan & tes koneksi lagi |
| TOKEN belum di-set | Script Property `TOKEN` belum dibuat | Ulangi langkah 1.4 |
| Respons bukan JSON, cek akses Web App | Who has access bukan "Anyone", atau URL bukan yang `/exec` | Deploy ulang dengan akses Anyone, pakai URL `/exec` |
| Tidak bisa menghubungi Sheet | Offline atau URL salah | Cek sinyal dan URL |
