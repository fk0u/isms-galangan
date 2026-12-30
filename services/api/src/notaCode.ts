/* Kode nota internal PO Kecil (revisi CTO 30 Des).
 *
 * Tidak semua nota belanja workshop punya nomor. No. nota kini opsional; bila
 * kosong saat barang diterima, server memberi kode internal NTI-YYYY-NNNN
 * (urut per tahun) supaya setiap PO Kecil tetap punya nomor bukti yang bisa
 * dicari, dan jelas BUKAN nomor nota dari toko. Awalan NTI- hanya boleh dari
 * server (lihat domainGuards.internalNotaError). */
import { q } from "./db.js";

type Data = Record<string, unknown>;

export const NOTA_INTERNAL_PREFIX = "NTI-";

export function isInternalNota(nota: unknown): boolean {
  return String(nota ?? "").trim().toUpperCase().startsWith(NOTA_INTERNAL_PREFIX);
}

/** Nomor berikutnya dari daftar nota yang sudah ada. Murni, untuk test. */
export function nextNotaInternalFrom(year: string, existing: Iterable<string>): string {
  const prefix = `${NOTA_INTERNAL_PREFIX}${year}-`;
  let max = 0;
  for (const raw of existing) {
    const no = String(raw ?? "").trim().toUpperCase();
    if (!no.startsWith(prefix)) continue;
    const n = Number(no.slice(prefix.length));
    if (Number.isInteger(n) && n > max) max = n;
  }
  return `${prefix}${String(max + 1).padStart(4, "0")}`;
}

/** Alokasikan kode untuk tahun `date` (ponytail: pindai nota PO; cukup selama
 *  PO ribuan per tahun). Panggil di dalam withNotaLock + transaksi terima. */
export async function nextNotaInternal(date: string): Promise<string> {
  const year = /^\d{4}/.test(date) ? date.slice(0, 4) : new Date().toISOString().slice(0, 4);
  const rows = await q<{ data: string }>("SELECT data FROM purchaseOrders", []);
  const notas = rows.map((r) => {
    try {
      return String((JSON.parse(r.data) as Data).nota ?? "");
    } catch {
      return "";
    }
  });
  return nextNotaInternalFrom(year, notas);
}

let queue: Promise<unknown> = Promise.resolve();

/** Antrean in-process: dua penerimaan bersamaan tidak mendapat kode yang sama
 *  (SQLite sudah serial lewat withTx; ini menjaga MySQL). ponytail: satu
 *  instans API, sama seperti alokasi SKU. */
export function withNotaLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}
