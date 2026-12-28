-- Revisi CTO 28 Des: setting opsional nominal invoice yang naik setelah
-- disetujui wajib disetujui ulang. Default 0 (mati) supaya perilaku lama
-- tidak berubah sampai diaktifkan di Pengaturan > Approval.
-- Hanya ditambah bila belum ada. Tabel schema_migrations dipakai sebagai sumber
-- satu baris yang sah di SQLite maupun MySQL (tabel itu sudah terisi saat
-- berkas ini berjalan). Komentar di berkas ini sengaja tanpa titik koma dan
-- tanda kutip karena pemecah statement di migrate.ts tidak melewati komentar.
INSERT INTO settings (id, branch, data, updated_at)
SELECT 'SET-REAPPINV', 'Samarinda', '{"key":"REAPPROVE_INVOICE_INCREASE","value":0,"label":"Invoice naik setelah disetujui wajib disetujui ulang (1 = ya, 0 = tidak)","group":"Approval"}', '2026-12-28T00:00:00.000Z'
FROM schema_migrations
WHERE NOT EXISTS (SELECT 1 FROM settings WHERE id = 'SET-REAPPINV')
LIMIT 1;
