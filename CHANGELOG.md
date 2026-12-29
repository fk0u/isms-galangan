# Changelog

Format mengikuti [Keep a Changelog](https://keepachangelog.com/id/1.1.0/). Versi mengikuti `package.json` api/web.

## [Unreleased]

### Added
- **Revisi CTO 29 Des:**
  - Invoice: kategori baris (Jasa/Material) mengikuti uraian sampai dipilih manual, konfirmasi bila kategori bertentangan dengan uraian, dan detail invoice menampilkan kategori + total material. Baris material yang tersimpan sebagai Jasa sebelumnya membuat PPh 23 dihitung dari TOTAL. Laporan baca-saja `npm run audit:invoice-kategori` (services/api).
  - Inventori: tombol "Sesuaikan stok" per material membuka Stok Opname yang sudah terisi; opname punya kolom alasan yang tercatat di keterangan movement.
  - SKU (kode material) otomatis lanjut dari kode terakhir pada pola terbanyak (mis. MAT-0562 → MAT-0563), tetap bisa diganti. Server mengalokasikan nomor final saat simpan (`skuAuto`, `services/api/src/inventorySku.ts`) supaya dua pengguna tidak mendapat kode yang sama. Item katalog yang dibuat otomatis saat penerimaan PO Kecil juga mendapat kode.
  - Dropdown aplikasi membungkus opsi panjang (tidak lagi dipotong), field Proyek di PO Kecil selebar form.
- **Invoice: format PDF baru dan edit nominal (revisi CTO 28 Des):**
  - PDF invoice mengikuti contoh klien: blok keterangan (Tanggal, Kepada, Proyek, Kapal, Termin, Jenis, Jatuh Tempo), tabel Uraian/Jumlah, TOTAL, DPP Nilai Lain (11/12 × TOTAL), PPN, PPh 23 (2% x Nilai Jasa) dalam kurung, GRAND TOTAL, terbilang dalam tanda kutip. Surat pengantar "Kepada Yth / Dengan Hormat" dihapus.
  - Form "Ubah invoice" bisa mengubah nominal (baris rincian, atau nilai jasa/material untuk invoice impor) selama belum Lunas/Dihapusbukukan. Server menghitung ulang DPP, PPN, PPh, retensi, dan grand total (`services/api/src/invoiceMath.ts`) dan menolak perubahan nominal pada invoice terkunci.
- **Procurement & Pengadaan:**
  - Form Minta Barang (PR) terhubung langsung ke katalog Inventori dengan pencarian real-time dan kartu detail stok barang (#113).
  - Deep-link penambahan material baru (`/inventori?tab=Katalog&action=tambah&name=...`) saat barang belum terdaftar di inventori (#113).
  - Fitur unggah dan pratinjau lampiran bukti transaksi (struk/nota/kuitansi/faktur) untuk PO Kecil / Workshop (#107).
  - Form PO Besar diperbarui dengan alur penerimaan barang per-item (partial receive) dan alokasi gudang (#106).
  - Filter lazy-sync data pada Procurement dan Finance untuk meningkatkan efisiensi pemuatan jaringan (#105).
- **Proyek & BoQ:**
  - Tampilan dokumen BoQ mencakup semua status dokumen (Draft, Diajukan, Disetujui, Ditolak) beserta identitas assigner (#76).
  - Mode tampilan WBS baru, pemicu approval dokumen otomatis, dan penegasan foto wajib saat pembaruan progres WBS (#78, #114).
  - Pilihan Project Manager (PM), kondisi Trial, dan subtotal BoQ (#114).
- **Drydock:**
  - Aturan batas dimensi dock (panjang, lebar, draft) di backend server dan modal konfirmasi saat menghapus limitasi (#91).
- **SDM & Cuti:**
  - Pengajuan cuti mandiri karyawan tanpa verifikasi PIN (ADR-0019) (#117).
  - Pelacakan riwayat kontrak kerja karyawan dan peningkatan kompatibilitas upload sertifikat PDF hasil scan (#117).
- **Monitoring & Aktivitas:**
  - Feed pemantauan real-time pekerjaan dengan foto dan peran updater (#118).
  - Komponen aktivitas terkini dan stabilitas posisi urutan daftar berdasarkan waktu pembuatan (#118).

### Fixed & Changed
- **Rekening pembayaran di form invoice:** role yang boleh membuat/mengubah invoice tapi tidak boleh membaca `settings` (finance, commercial, dst.) kini melihat daftar rekening & penanda tangan lewat `GET /api/invoice-config` (baca saja, isi SET-INVOICE saja). Pengaturan rekening tetap hanya untuk role dengan izin tulis settings.
- **Persetujuan Gudang di Server (ADR-0018):** Validasi izin gudang dan otorisasi mutasi stok ditegakkan di sisi API (#116).
- **Guard Validasi Server:** Pengetatan validasi server untuk WBS, peran PM, dan transfer material (#117).
- **Hardening Keamanan & Data:** Perbaikan temuan review audit data pada modul pengadaan & keuangan (#115).
- **UI & UX:**
  - Tombol aksi dibatasi sesuai izin tulis (RBAC) pada katalog inventori dan procurement (#113).
  - Penyesuaian modal HR yang lebih lebar dan responsif (#78).
  - Penyempurnaan label "Perhatian Khusus", tarif BPJS, dan feedback kepuasan klien (#114).

### Security
- `services/api/seed-data/` dan laporan audit tidak di-track (ADR-0001).
- Akses mutasi stok dan endpoint gudang divalidasi ketat di sisi server (ADR-0018).
- Otentikasi dan hak akses RBAC granular diterapkan di seluruh endpoint transaksi baru.
