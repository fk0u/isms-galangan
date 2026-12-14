# Architecture Decision Records

Format: konteks → opsi → keputusan → konsekuensi. ADR tidak diedit setelah Accepted; ganti dengan ADR baru yang `Supersedes`.

| ADR | Judul | Status |
|---|---|---|
| [0001](0001-fork-terpisah-dari-upstream-repo-publik-tanpa-data-riil.md) | Fork terpisah dari upstream, repo publik tanpa data riil | Accepted |
| [0002](0002-pertahankan-arsitektur-tidak-rewrite.md) | Pertahankan arsitektur; tidak rewrite | Accepted |
| [0003](0003-satu-cabang-aktif-samarinda-struktur-siap-multi-cabang.md) | Satu cabang aktif (Samarinda), struktur siap multi-cabang | Accepted |
| [0004](0004-enum-peran-matriks-izin-di-policy-ts.md) | Enum peran + matriks izin di `policy.ts` | Accepted |
| [0005](0005-token-jwt-dapat-dicabut-via-token-version.md) | Token JWT dapat dicabut via `token_version` | Accepted |
| [0006](0006-boq-per-nomor-surat-dengan-revisi-bertingkat.md) | BoQ per nomor surat dengan revisi bertingkat | Accepted |
| [0007](0007-alur-material-request-transaksional-di-server.md) | Alur material request transaksional di server | Accepted |
| [0008](0008-realtime-via-server-sent-events.md) | Realtime via Server-Sent Events | Accepted |
| [0009](0009-mesin-kuesioner-generik-untuk-qc-hse.md) | Mesin kuesioner generik untuk QC & HSE | Accepted |
| [0010](0010-deploy-pilot-vps-docker-compose-mysql-8.md) | Deploy pilot: VPS + Docker Compose + MySQL 8 | Accepted |
| [0011](0011-rumus-progres-proyek-berbobot.md) | Rumus progres proyek berbobot | Accepted |
| [0012](0012-pengembangan-dengan-ai-agent-berbasis-kartu-task.md) | Pengembangan dengan AI agent berbasis kartu task | Accepted |
| [0013](0013-design-system-swiss-industrial.md) | Design system "Swiss Industrial" (putih netral + aksen merah) | Superseded by 0014 |
| [0014](0014-design-system-minimal-modern.md) | Design system "Minimal Modern" (putih netral + aksen merah) | Accepted |
| [0015](0015-material-request-dan-persetujuan-service.md) | Koleksi `materialRequests` & persetujuan service lewat field `approval` | Accepted |
| [0016](0016-demo-lihat-sebagai-peran.md) | "Lihat sebagai peran" untuk demo RBAC | Accepted |
| [0021](0021-ruas-code-intelligence.md) | RUAS sebagai alat bantu penelusuran kode (npx dipin, MCP) | Accepted |
| [0022](0022-voucher-jurnal.md) | Nomor voucher jurnal diberikan server per transaksi | Accepted |
| [0023](0023-arsip-tutup-buku.md) | Arsip tutup buku sebagai snapshot immutable di tabel khusus | Accepted |
| [0024](0024-relasi-lunak-dijaga-server.md) | Relasi lunak (berbasis nama) dijaga di server: delete-guard & kaskade ganti nama | Accepted |
| [0025](0025-mesin-absensi-dikelola-website.md) | Mesin absensi dikelola dari website: ID mesin karyawan + antrean perintah | Accepted |
| [0026](0026-arsip-dokumen-otomatis-dari-modul-sumber.md) | Arsip dokumen otomatis dari modul sumber | Proposed |

Template ADR baru: salin [`template.md`](template.md).
