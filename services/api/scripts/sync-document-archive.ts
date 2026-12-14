/* Backfill register Dokumen dari seluruh surat/dokumen sumber (docArchive.ts).
 *
 * Default DRY-RUN: hanya menghitung baris yang akan dibuat/diperbarui.
 * Menulis hanya dengan `--apply`. Idempoten - aman diulang.
 *
 *   npm run sync:document-archive                          # dry-run semua sumber
 *   npm run sync:document-archive -- --tables=invoices,letters
 *   npm run sync:document-archive -- --apply               # tulis
 *
 * JANGAN jalankan `--apply` ke database production tanpa backup terbaru
 * (`npm run backup`) dan persetujuan pemilik sistem. */
import { closeDb } from "../src/db.js";
import { ARCHIVE_TABLES, isArchiveSource, syncAllArchives } from "../src/docArchive.js";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const tablesArg = args.find((a) => a.startsWith("--tables="))?.slice("--tables=".length);
const tables = tablesArg ? tablesArg.split(",").map((t) => t.trim()).filter((t) => t !== "") : ARCHIVE_TABLES;

const unknown = tables.filter((t) => !isArchiveSource(t));
if (unknown.length > 0) {
  console.error(`Sumber arsip tidak dikenal: ${unknown.join(", ")}. Pilihan: ${ARCHIVE_TABLES.join(", ")}`);
  process.exit(1);
}

try {
  console.log(apply ? "MODE: APPLY (menulis ke database)" : "MODE: DRY-RUN (tidak ada yang ditulis; tambahkan --apply untuk menulis)");
  const reports = await syncAllArchives({ dryRun: !apply, tables });
  for (const r of reports) {
    const o = r.outcomes;
    console.log(`${r.table.padEnd(15)} sumber=${r.total} baru=${o.inserted} diperbarui=${o.updated} tetap=${o.unchanged} ditandai-hapus=${o["marked-deleted"]} dilewati=${o.skipped} bentrok-id=${o.conflict}`);
  }
  const conflicts = reports.reduce((n, r) => n + r.outcomes.conflict, 0);
  if (conflicts > 0) console.warn(`${conflicts} id register sudah dipakai dokumen lain (DOC-<id>) - periksa manual, tidak ditimpa.`);
} finally {
  await closeDb();
}
