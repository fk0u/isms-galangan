# ADR-0026: Arsip dokumen otomatis dari modul sumber

- **Status:** Proposed
- **Tanggal:** 2026-12-14
- **Pemutus:** CTO (catatan 14 Des: "semua surat/dokumen pastikan terarsip di modul arsip dokumen")

## Konteks
Register Dokumen (`documents`) hanya terisi bila halaman pemanggil ingat
menulisnya: Inventori (Surat Jalan, Tanda Terima, DO), surat BoQ (cermin server
`boqDocs.ts`), unggahan manual, dan dokumen karyawan. Invoice, surat HR, surat
cuti, BAST, SPK, PO, penawaran, garansi, dan kwitansi termin tidak pernah masuk,
sehingga invoice dan dokumen HR tidak terlihat di modul arsip.

## Opsi
1. Tidak melakukan apa-apa: arsip tetap bolong.
2. Tambah `add("documents")` di setiap halaman pembuat dokumen: mudah lupa lagi,
   tidak menangkap impor/skrip, dan klien bisa gagal di tengah jalan.
3. Satu jalur di server: registry sumber arsip yang dicerminkan setelah setiap
   tulis CRUD, plus skrip backfill idempoten.

## Keputusan
Opsi 3. `services/api/src/docArchive.ts` memuat `ARCHIVE_SOURCES` (koleksi →
jenis dokumen, resep PDF, pemetaan field). `routes/crud.ts` memanggil
`archiveAfterWrite()` setelah create/patch/delete. Baris register berid
`DOC-<id sumber>`, bertanda `sourceTable`/`sourceId`/`pdfKind`/`autoArchived`.

- Hak baca mengikuti koleksi sumber: baris cerminan disembunyikan dari peran
  yang tidak boleh membaca sumbernya (`hiddenArchiveSources`), jadi register
  tidak menjadi pintu samping ke data HR/keuangan.
- Nominal tidak disalin; PDF dirakit server dari baris sumber (`pdfKind`).
- Penanda arsip hanya ditulis server (klien → 422). Baris cerminan tidak bisa
  dihapus selama sumbernya ada (409); bila sumber dihapus, baris arsip tetap
  dan ditandai `sourceDeleted`.
- Kegagalan sinkron arsip hanya di-log, tidak membatalkan tulis utama;
  backfill `npm run sync:document-archive` (dry-run bawaan, `--apply` untuk
  menulis) menutup selisih.
- Tidak dicerminkan: jurnal/voucher, slip gaji, SPT, laporan proyek (volume
  tinggi atau dokumen internal keuangan).

## Konsekuensi
Jenis dokumen baru cukup ditambah satu entri di `ARCHIVE_SOURCES` dan
`DOC_TYPE_MODULES`. Tulis di luar CRUD generik (mis. `poFulfillment.ts`) belum
memanggil hook; selisihnya ditutup backfill. Membalik keputusan: hapus panggilan
`archiveAfterWrite()` di `crud.ts`; baris `autoArchived` bisa dihapus per
`sourceTable`.
