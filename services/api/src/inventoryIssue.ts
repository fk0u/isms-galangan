/* Barang keluar eceran & potongan (F3-G-03). Server memvalidasi stok dalam
 * satuan dasar dan menulis stok + movement OUT dalam satu transaksi.
 * Logika sama dengan apps/web/src/utils/stockIssue.ts (dijaga dua probe). */
import { randomUUID } from "node:crypto";
import { exec, q, withTx } from "./db.js";
import { DEFAULT_BRANCH } from "./routes/crud.js";

type Data = Record<string, unknown>;
interface Row { id: string; branch: string; data: string; updated_at: string }

export class IssueError extends Error {
  constructor(public status: 404 | 409 | 422, message: string, public code: string) { super(message); }
}

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export interface CutPiece { lengthMm: number; widthMm?: number; pcs: number }
/** Ukuran lembar/batang utuh, dipakai bila barang belum punya konversi. */
export interface SheetSize { lengthMm: number; widthMm?: number; thicknessMm?: number; weightKg?: number }
export interface CutTotals { baseQty: number; pcs: number; areaM2: number; lengthM: number; weightKg: number }
interface Conversion { baseUnit: string; perUnit: number; dims?: { lengthMm?: number; widthMm?: number; thicknessMm?: number; weightKg?: number } }

/** Total potongan: jumlah, dimensi (m² untuk plat, m untuk batang), dan berat.
 *  Setiap potongan harus muat di satu lembar/batang; null = ukuran tidak valid. */
export function cutTotals(conv: Conversion, cuts: CutPiece[]): CutTotals | null {
  const L = Number(conv.dims?.lengthMm ?? 0);
  const W = Number(conv.dims?.widthMm ?? 0);
  const plat = L > 0 && W > 0;
  const batang = !plat && conv.baseUnit === "meter" && conv.perUnit > 0;
  if (cuts.length === 0 || (!plat && !batang)) return null;
  const maxL = plat ? L : conv.perUnit * 1000;
  const kg = plat ? Number(conv.dims?.weightKg ?? conv.perUnit) : Number(conv.dims?.weightKg ?? 0);
  let pcs = 0;
  let mm = 0; // mm² untuk plat, mm untuk batang
  for (const c of cuts) {
    const w = Number(c.widthMm ?? 0);
    if (!(c.lengthMm > 0) || !(c.pcs > 0) || !Number.isInteger(c.pcs) || c.lengthMm > maxL) return null;
    if (plat && (!(w > 0) || w > W)) return null;
    pcs += c.pcs;
    mm += c.pcs * c.lengthMm * (plat ? w : 1);
  }
  const weightKg = kg > 0 ? round3((mm / (plat ? L * W : maxL)) * kg) : 0;
  const lengthM = plat ? 0 : round3(mm / 1000);
  return { baseQty: plat ? weightKg : lengthM, pcs, areaM2: plat ? round3(mm / 1e6) : 0, lengthM, weightKg };
}

/** Konversi dari ukuran lembar/batang yang diketik gudang. Berat plat boleh
 *  kosong bila tebalnya ada: dihitung dari massa jenis baja 7.850 kg/m³. */
export function conversionFromSheet(s: SheetSize): Conversion | null {
  if (!(s.lengthMm > 0)) return null;
  if (Number(s.widthMm) > 0) {
    const w = Number(s.widthMm);
    const kg = Number(s.weightKg) > 0 ? Number(s.weightKg) : Math.round(s.lengthMm * w * Number(s.thicknessMm ?? 0) * 7.85e-6 * 100) / 100;
    if (!(kg > 0)) return null;
    return { baseUnit: "kg", perUnit: kg, dims: { lengthMm: s.lengthMm, widthMm: w, ...(Number(s.thicknessMm) > 0 ? { thicknessMm: Number(s.thicknessMm) } : {}), weightKg: kg } };
  }
  return { baseUnit: "meter", perUnit: s.lengthMm / 1000, dims: { lengthMm: s.lengthMm, ...(Number(s.weightKg) > 0 ? { weightKg: Number(s.weightKg) } : {}) } };
}

export interface IssueInput {
  /** Jumlah satuan dasar (liter/kg/meter). */
  qty?: number;
  /** Potongan plat dalam mm (dikonversi ke kg). */
  cut?: { lengthMm: number; widthMm: number };
  /** Beberapa ukuran potongan sekaligus; plat (p x l) atau batang (p saja). */
  cuts?: CutPiece[];
  /** Ukuran lembar/batang utuh; hanya dipakai bila barang belum punya konversi. */
  sheet?: SheetSize;
  projectId?: string;
  vessel?: string;
  vesselId?: string;
  recipient?: string;
  note: string;
}

export interface IssueOutput { itemId: string; baseQty: number; baseUnit: string; stock: number; openBase: number; opened: number; movementId: string; totals?: CutTotals }

export async function issueInventory(id: string, input: IssueInput, actor: string): Promise<IssueOutput> {
  return withTx(async () => {
    const rows = await q<Row>("SELECT id, branch, data, updated_at FROM inventory WHERE id = ?", [id]);
    const row = rows[0];
    if (!row) throw new IssueError(404, `Item ${id} tidak ada`, "NOT_FOUND");
    const item = JSON.parse(row.data) as Data;
    let conv = (item.conversion ?? null) as Conversion | null;
    /* Hampir semua plat di katalog belum punya konversi. Ukuran yang diketik saat
       memotong disimpan ke barang, jadi potongan berikutnya tidak perlu diisi lagi.
       Konversi yang sudah ada tidak pernah ditimpa dari sini. */
    const isNewConv = !(Number(conv?.perUnit ?? 0) > 0) && input.sheet !== undefined;
    if (isNewConv && input.sheet) conv = conversionFromSheet(input.sheet);
    const perUnit = Number(conv?.perUnit ?? 0);
    if (!conv || !(perUnit > 0)) throw new IssueError(422, "Item belum punya konversi satuan", "NO_CONVERSION");

    let qty = Number(input.qty ?? 0);
    const cuts = input.cuts ?? (input.cut ? [{ ...input.cut, pcs: 1 }] : undefined);
    let totals: CutTotals | undefined;
    if (cuts) {
      totals = cutTotals(conv, cuts) ?? undefined;
      if (!totals) throw new IssueError(422, "Ukuran potongan tidak valid untuk lembar/batang ini", "BAD_CUT");
      qty = totals.baseQty;
    }
    if (!(qty > 0)) throw new IssueError(422, "Jumlah harus lebih dari 0", "UNPROCESSABLE");

    const rawStock = Number(item.stock ?? 0);
    const rawOpen = Number(item.openBase ?? 0);
    if (!Number.isFinite(rawStock) || !Number.isFinite(rawOpen)) throw new IssueError(422, "Saldo stok item tidak valid", "BAD_BALANCE");
    const stock = Math.max(0, rawStock);
    const open = Math.max(0, rawOpen);
    if (input.projectId) {
      const proj = await q<{ id: string }>("SELECT id FROM projects WHERE id = ?", [input.projectId]);
      if (proj.length === 0) throw new IssueError(422, `Proyek ${input.projectId} tidak ada`, "UNPROCESSABLE");
    }
    if (input.vesselId) {
      const ves = await q<{ id: string }>("SELECT id FROM vessels WHERE id = ?", [input.vesselId]);
      if (ves.length === 0) throw new IssueError(422, `Kapal ${input.vesselId} tidak ada`, "UNPROCESSABLE");
    }
    const available = round3(stock * perUnit + open);
    if (qty > available + 1e-9) throw new IssueError(409, `Stok tidak cukup (tersedia ${available} ${conv.baseUnit})`, "INSUFFICIENT");
    let nextStock = stock;
    let nextOpen = round3(open - qty);
    let opened = 0;
    if (qty > open + 1e-9) {
      const need = qty - open;
      // Ceiling pada rasio eksak (epsilon), bukan setelah dibulatkan: 200,01 L dari drum 200 L = 2 drum.
      opened = Math.ceil(need / perUnit - 1e-9);
      nextStock = stock - opened;
      nextOpen = round3(opened * perUnit - need);
    }
    const now = new Date().toISOString();
    const res = await exec("UPDATE inventory SET data = ?, updated_at = ? WHERE id = ? AND updated_at = ? AND data = ?", [
      JSON.stringify({ ...item, ...(isNewConv ? { conversion: conv } : {}), stock: nextStock, openBase: nextOpen }), now, row.id, row.updated_at, row.data,
    ]);
    if (res.changes !== 1) throw new IssueError(409, "Stok berubah oleh pengguna lain, silakan coba lagi", "STALE");
    const movementId = `M-${randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase()}`;
    await exec("INSERT INTO movements (id, branch, data, updated_at) VALUES (?, ?, ?, ?)", [
      movementId, DEFAULT_BRANCH, JSON.stringify({
        item: String(item.name ?? id), itemId: id, type: "Pengeluaran", qty, unit: String(conv.baseUnit ?? ""),
        by: actor, date: now.slice(0, 10), tone: "out", note: input.note, additional: true,
        ...(cuts && totals ? { cuts, cutTotals: totals } : {}),
        // purpose/pic = kolom kapal & penerima di laporan gudang bulanan.
        ...(input.vessel ? { vessel: input.vessel, purpose: input.vessel } : {}), ...(input.vesselId ? { vesselId: input.vesselId } : {}),
        ...(input.recipient ? { recipient: input.recipient, pic: input.recipient } : {}),
        ...(input.projectId ? { ref: { projectId: input.projectId } } : {}),
      }), now,
    ]);
    return { itemId: id, baseQty: qty, baseUnit: String(conv.baseUnit ?? ""), stock: nextStock, openBase: nextOpen, opened, movementId, ...(totals ? { totals } : {}) };
  });
}
