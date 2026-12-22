/* Barang keluar eceran & potongan (F3-G-03, INV-08).
 *
 * Model stok:
 *   stock     = jumlah kemasan/lembar UTUH (satuan beli) — dipakai modul lain apa adanya
 *   openBase  = sisa kemasan yang sudah dibuka, dalam satuan dasar (liter/kg/meter)
 * Barang keluar dalam satuan dasar memakai sisa kemasan terbuka dulu, lalu
 * membuka kemasan utuh seperlunya. Plat: potongan p × l (mm) → kg terpakai
 * dihitung proporsional dari luas & berat per lembar.
 * Logika yang sama ada di server (services/api/src/inventoryIssue.ts). */
import type { UnitConversion } from "./unitConversion";

export interface StockState { stock: number; openBase: number }

const round3 = (n: number): number => Math.round(n * 1000) / 1000;

export function totalBase(s: StockState, perUnit: number): number {
  return round3(Math.max(0, s.stock) * perUnit + Math.max(0, s.openBase));
}

export type IssueResult = { ok: true; next: StockState; opened: number } | { ok: false; error: string };

/** Keluarkan `qty` satuan dasar. */
export function issueBase(s: StockState, perUnit: number, qty: number): IssueResult {
  if (!(perUnit > 0)) return { ok: false, error: "Konversi satuan belum diatur" };
  if (!(qty > 0)) return { ok: false, error: "Jumlah harus lebih dari 0" };
  const available = totalBase(s, perUnit);
  if (qty > available + 1e-9) return { ok: false, error: `Stok tidak cukup (tersedia ${available})` };
  const open = Math.max(0, s.openBase);
  if (qty <= open + 1e-9) return { ok: true, next: { stock: s.stock, openBase: round3(open - qty) }, opened: 0 };
  const need = qty - open;
  // Ceiling pada rasio eksak (epsilon), bukan setelah dibulatkan.
  const opened = Math.ceil(need / perUnit - 1e-9);
  return { ok: true, next: { stock: s.stock - opened, openBase: round3(opened * perUnit - need) }, opened };
}

/** Berat (kg) potongan plat p × l mm dari lembar berdimensi & berat tertentu. */
export function plateCutKg(conv: UnitConversion, lengthMm: number, widthMm: number): number | null {
  const L = Number(conv.dims?.lengthMm ?? 0);
  const W = Number(conv.dims?.widthMm ?? 0);
  const kg = Number(conv.dims?.weightKg ?? conv.perUnit ?? 0);
  if (!(L > 0 && W > 0 && kg > 0 && lengthMm > 0 && widthMm > 0)) return null;
  if (lengthMm > L || widthMm > W) return null;
  return round3(((lengthMm * widthMm) / (L * W)) * kg);
}

export interface CutPiece { lengthMm: number; widthMm?: number; pcs: number }
/** Ukuran lembar/batang utuh, dipakai bila barang belum punya konversi. */
export interface SheetSize { lengthMm: number; widthMm?: number; thicknessMm?: number; weightKg?: number }
export interface CutTotals { baseQty: number; pcs: number; areaM2: number; lengthM: number; weightKg: number }

/** Total potongan: jumlah, dimensi (m² untuk plat, m untuk batang), dan berat.
 *  Setiap potongan harus muat di satu lembar/batang; null = ukuran tidak valid. */
export function cutTotals(conv: UnitConversion, cuts: CutPiece[]): CutTotals | null {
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
export function conversionFromSheet(s: SheetSize): UnitConversion | null {
  if (!(s.lengthMm > 0)) return null;
  if (Number(s.widthMm) > 0) {
    const w = Number(s.widthMm);
    const kg = Number(s.weightKg) > 0 ? Number(s.weightKg) : Math.round(s.lengthMm * w * Number(s.thicknessMm ?? 0) * 7.85e-6 * 100) / 100;
    if (!(kg > 0)) return null;
    return { baseUnit: "kg", perUnit: kg, dims: { lengthMm: s.lengthMm, widthMm: w, ...(Number(s.thicknessMm) > 0 ? { thicknessMm: Number(s.thicknessMm) } : {}), weightKg: kg } };
  }
  return { baseUnit: "meter", perUnit: s.lengthMm / 1000, dims: { lengthMm: s.lengthMm, ...(Number(s.weightKg) > 0 ? { weightKg: Number(s.weightKg) } : {}) } };
}

/** Tebak ukuran lembar dari nama katalog: "Plat 8mmx5'x20'" = 8 mm, 5 x 20 kaki.
 *  Hanya isian awal; gudang tetap bisa mengubahnya sebelum menyimpan. */
export function sheetFromName(name: unknown): SheetSize | null {
  const m = /(\d+(?:[.,]\d+)?)\s*mm\s*x\s*(\d+(?:[.,]\d+)?)\s*'?\s*x\s*(\d+(?:[.,]\d+)?)/i.exec(String(name ?? ""));
  if (!m || !/pl?at|pelat|plate/i.test(String(name ?? ""))) return null;
  const [t, a, b] = m.slice(1, 4).map((x) => Number(x.replace(",", ".")));
  // Angka kecil = kaki (5' x 20'); angka besar sudah milimeter.
  const mm = (n: number) => (n < 100 ? Math.round(n * 304.8) : n);
  return { thicknessMm: t, widthMm: Math.min(mm(a), mm(b)), lengthMm: Math.max(mm(a), mm(b)) };
}

/** "3 drum (550 L)": kemasan utuh + kemasan terbuka, total satuan dasar. */
export function formatStockWithBase(s: StockState, unit: string, conv: UnitConversion | null): string {
  const fmt = (n: number) => n.toLocaleString("id-ID", { maximumFractionDigits: 2 });
  if (!conv || !(conv.perUnit > 0)) return `${fmt(s.stock)} ${unit}`;
  const containers = s.stock + (s.openBase > 0 ? 1 : 0);
  const base = conv.baseUnit === "liter" ? "L" : conv.baseUnit;
  return `${fmt(containers)} ${unit} (${fmt(totalBase(s, conv.perUnit))} ${base})`;
}
