/* SKU otomatis material (revisi CTO 29 Des).
 *
 * SKU adalah kode material: kolom "Kode" di impor barang masuk/keluar dan
 * payload QR label dicocokkan ke field ini. Material baru mendapat SKU
 * lanjutan dari pola kode yang paling banyak dipakai (mis. MAT-0562 ->
 * MAT-0563), tetap bisa diganti manual.
 *
 * WAJIB sama dengan nextSku() di services/api/src/inventorySku.ts - server
 * mengalokasikan ulang nomor saat simpan supaya dua pengguna yang membuat
 * material bersamaan tidak mendapat kode yang sama. */

export const SKU_DEFAULT_PREFIX = "MAT-";
export const SKU_DEFAULT_WIDTH = 4;

interface SkuGroup { prefix: string; count: number; max: number; width: number }

/** Pecah SKU jadi awalan + angka penutup. Sufiks lokasi lama "@gudang" diabaikan. */
export function parseSku(raw: string): { prefix: string; num: number; width: number } | null {
  const sku = String(raw ?? "").split("@")[0]!.trim();
  const m = /^(.*?)(\d+)$/.exec(sku);
  if (!m) return null;
  const digits = m[2]!;
  if (digits.length > 9) return null;
  return { prefix: m[1]!, num: Number(digits), width: digits.length };
}

/** SKU berikutnya dari daftar SKU yang ada: kelompok awalan terbanyak
 *  (seri dengan nomor tertinggi bila sama banyak), nomor tertinggi + 1. */
export function nextSku(existing: Iterable<string>): string {
  const groups = new Map<string, SkuGroup>();
  const taken = new Set<string>();
  for (const raw of existing) {
    const s = String(raw ?? "").split("@")[0]!.trim();
    if (s === "") continue;
    taken.add(s.toLowerCase());
    const p = parseSku(s);
    if (!p) continue;
    const key = p.prefix.toLowerCase();
    const g = groups.get(key);
    if (g) {
      g.count += 1;
      if (p.num > g.max) g.max = p.num;
      if (p.width > g.width) g.width = p.width;
    } else {
      groups.set(key, { prefix: p.prefix, count: 1, max: p.num, width: p.width });
    }
  }
  let best: SkuGroup | null = null;
  for (const g of groups.values()) {
    if (!best || g.count > best.count || (g.count === best.count && g.max > best.max)) best = g;
  }
  const prefix = best?.prefix ?? SKU_DEFAULT_PREFIX;
  const width = best?.width ?? SKU_DEFAULT_WIDTH;
  let n = (best?.max ?? 0) + 1;
  let candidate = `${prefix}${String(n).padStart(width, "0")}`;
  while (taken.has(candidate.toLowerCase())) {
    n += 1;
    candidate = `${prefix}${String(n).padStart(width, "0")}`;
  }
  return candidate;
}
