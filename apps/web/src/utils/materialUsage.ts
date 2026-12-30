/* Material keluar per proyek/kapal. Satu sumber: pergerakan stok Inventori,
 * jadi angka di halaman proyek tidak mungkin berbeda dari gudang. */
import type { StoreItem } from "../data/store";
import { unitConversionOf } from "./unitConversion";

const num = (v: unknown): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
export const normVessel = (s: unknown): string => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

export const isStockOut = (m: StoreItem): boolean => m.type === "Pengeluaran" || m.type === "Barang Keluar";

/** Proyek sebuah pergerakan. Data lama menaruh ID proyek di kolom `by`. */
export function movementProjectId(m: StoreItem): string {
  const ref = m.ref as { projectId?: unknown } | undefined;
  return String((ref && typeof ref === "object" ? ref.projectId : undefined) ?? m.by ?? "").trim();
}

/** Kapal sebuah pergerakan; impor laporan gudang memakai kolom `purpose`. */
export const movementVessel = (m: StoreItem): string => String(m.vessel ?? m.purpose ?? "").trim();

/** Revisi CTO 30 Des: kapal master untuk satu barang keluar, supaya Purpose di
 *  tab Pergerakan bisa langsung membuka halaman kapal (yang menampilkan modal
 *  material). `vesselId` tersimpan dipakai dulu, lalu nama kapal/purpose yang
 *  cocok dengan master (huruf besar-kecil & tanda baca diabaikan). */
export function vesselOfMovement(m: StoreItem, vessels: StoreItem[]): StoreItem | undefined {
  const id = String(m.vesselId ?? "").trim();
  if (id) {
    const byId = vessels.find((v) => String(v.id) === id);
    if (byId) return byId;
  }
  return vesselByName(movementVessel(m), vessels);
}

/** Kapal master dengan nama yang sama (dinormalisasi), atau undefined. */
export function vesselByName(name: unknown, vessels: StoreItem[]): StoreItem | undefined {
  const n = normVessel(name);
  return n === "" ? undefined : vessels.find((v) => normVessel(v.name) === n);
}

/** Nilai = qty x harga pokok. Qty eceran/potongan dalam satuan dasar (kg/m/L),
 *  sedangkan harga pokok per lembar/drum, jadi harganya dibagi isi kemasan. */
export function movementValue(m: StoreItem, item: StoreItem | undefined): number {
  if (!item) return 0;
  const conv = unitConversionOf(item);
  const unit = String(m.unit ?? "").toLowerCase();
  const dasar = conv !== null && unit === conv.baseUnit.toLowerCase() && unit !== String(item.unit ?? "").toLowerCase();
  return num(m.qty) * (dasar ? num(item.cost) / conv.perUnit : num(item.cost));
}

export interface MaterialUsage { linked: StoreItem[]; vesselOnly: StoreItem[] }

/** `linked` = tercatat untuk proyek ini. `vesselOnly` = kapal sama tetapi tanpa
 *  proyek: ditampilkan terpisah dan tidak dijumlahkan, karena satu kapal bisa
 *  naik dok beberapa kali untuk proyek yang berbeda. */
export function projectMaterial(movements: StoreItem[], projectId: string, vessel: unknown, projectIds: ReadonlySet<string>): MaterialUsage {
  const v = normVessel(vessel);
  const linked: StoreItem[] = [];
  const vesselOnly: StoreItem[] = [];
  for (const m of movements) {
    if (!isStockOut(m)) continue;
    const pid = movementProjectId(m);
    if (pid === projectId) linked.push(m);
    else if (v !== "" && !projectIds.has(pid) && normVessel(movementVessel(m)) === v) vesselOnly.push(m);
  }
  return { linked, vesselOnly };
}

/** Semua barang keluar untuk satu kapal, lewat nama atau lewat proyeknya. */
export function vesselMaterial(movements: StoreItem[], vessel: unknown, vesselProjects: ReadonlySet<string>): StoreItem[] {
  const v = normVessel(vessel);
  return movements.filter((m) => isStockOut(m) && ((v !== "" && normVessel(movementVessel(m)) === v) || vesselProjects.has(movementProjectId(m))));
}

export interface BillingProgress { contract: number; billed: number; paid: number; billedPct: number; paidPct: number; remaining: number }

/** Progres tagihan: dibandingkan sebelum pajak (nilai kontrak vs `amount`).
 *  "Dibayar" = porsi invoice yang sudah masuk, juga sebelum pajak. */
export function billingProgress(contract: number, invoices: StoreItem[]): BillingProgress {
  let billed = 0;
  let paid = 0;
  for (const i of invoices) {
    const st = String(i.status ?? "");
    if (st === "Draft" || st === "Ditolak" || st === "Dihapusbukukan" || st === "Void") continue;
    const amount = num(i.amount);
    billed += amount;
    const neto = num(i.grandTotal) > 0 ? num(i.grandTotal) : Math.max(0, amount - num(i.retentionAmt));
    paid += st === "Lunas" ? amount : neto > 0 ? amount * Math.min(1, num(i.paidTotal) / neto) : 0;
  }
  const pct = (n: number): number => (contract > 0 ? (n / contract) * 100 : 0);
  return { contract, billed, paid, billedPct: pct(billed), paidPct: pct(paid), remaining: Math.max(0, contract - billed) };
}
