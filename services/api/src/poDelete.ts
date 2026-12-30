/* Hapus Purchase Order (revisi CTO 30 Des: PO Kecil bisa dihapus).
 *
 * PO yang sudah menyentuh stok atau buku besar tidak boleh hilang diam-diam,
 * karena stok, harga rata-rata, dan hutang akan tertinggal tanpa dokumen asal.
 * Aturan (berlaku untuk semua PO, dicek server di DELETE /purchaseOrders/:id):
 *  - Status hanya Draft, Diajukan, Disetujui, atau Ditolak. Dikirim / Diterima
 *    (Sebagian) / Dibatalkan Sebagian sudah jadi acuan vendor & penerimaan.
 *  - Belum ada barang masuk/retur: receivedQty & returnedQty 0 dan tidak ada
 *    mutasi stok yang merujuk PO ini. Barang yang sudah masuk dikoreksi lewat
 *    Retur/Opname, bukan dengan menghapus PO.
 *  - Bukan PO hasil/asal pengalihan vendor (dua PO saling merujuk).
 *  - Invoice PO (hutang otomatis saat Disetujui) ikut dihapus HANYA bila masih
 *    Menunggu persetujuan Keuangan, belum dibayar, dan belum punya jurnal.
 *    Invoice yang sudah disetujui/dibayar tidak bisa dikembalikan ke Menunggu
 *    (payableApprovalError), jadi PO-nya ikut terkunci.
 * Penghapusan PO + invoice berjalan dalam satu transaksi beserta audit log. */
import { q, exec } from "./db.js";
import { jsonEq } from "./refs.js";
import { poKeyOf } from "./poPayable.js";
import { writeAudit, type AuditInput } from "./audit.js";
import { poDeleteBlocker, type PoDeleteFacts } from "./domainGuards.js";

type Data = Record<string, unknown>;
const str = (v: unknown): string => String(v ?? "").trim();

/** Penolakan hapus PO yang ditemukan di dalam transaksi (jadi 409, bukan 500). */
export class PoDeleteBlockedError extends Error {}

type Row = { id: string; data: string };
const parse = (r: Row): Data => {
  try {
    return { ...(JSON.parse(r.data) as Data), id: r.id };
  } catch {
    return { id: r.id };
  }
};

/** Kumpulkan fakta dari DB. Dipanggil di dalam transaksi hapus. */
export async function poDeleteFacts(id: string, po: Data): Promise<PoDeleteFacts> {
  const key = poKeyOf(id, po);
  const payables = (await q<Row>(
    `SELECT id, data FROM payables WHERE ${jsonEq("poId")} OR ${jsonEq("po")} OR ${jsonEq("po")}`,
    [id, key, id],
  )).map(parse);
  const movementCount = (await q<Row>(
    `SELECT id, data FROM movements WHERE ${jsonEq("ref.poId")} OR ${jsonEq("by")}`,
    [id, id],
  )).length;
  const docs = [id, str(po.docNo), ...payables.map((p) => str(p.id))].filter((d) => d !== "");
  let journalCount = 0;
  for (const doc of docs) {
    journalCount += (await q<Row>(`SELECT id, data FROM journals WHERE ${jsonEq("dokumen")}`, [doc])).length;
  }
  return { movementCount, payables, journalCount };
}

/** Cek ulang aturan lalu hapus invoice PO yang masih Menunggu. Wajib dipanggil
 *  di dalam transaksi yang sama dengan DELETE baris PO. */
export async function deletePoDependents(id: string, po: Data, audit: Omit<AuditInput, "table" | "rowId" | "diff" | "action">): Promise<string[]> {
  const facts = await poDeleteFacts(id, po);
  const blocker = poDeleteBlocker(id, po, facts);
  if (blocker) throw new PoDeleteBlockedError(blocker);
  const removed: string[] = [];
  for (const ap of facts.payables) {
    const apId = str(ap.id);
    const res = await exec("DELETE FROM payables WHERE id = ?", [apId]);
    if (res.changes !== 1) throw new PoDeleteBlockedError(`Invoice ${apId} berubah saat PO dihapus. Muat ulang lalu coba lagi.`);
    const { id: _ignored, ...data } = ap;
    await writeAudit({ ...audit, action: "delete", table: "payables", rowId: apId, diff: { data, sumber: `ikut terhapus bersama ${id}` } }, { required: true });
    removed.push(apId);
  }
  return removed;
}
