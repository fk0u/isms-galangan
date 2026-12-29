/* SKU otomatis material di server (revisi CTO 29 Des).
 *
 * Form Material Baru mengisi SKU lanjutan (apps/web/src/utils/sku.ts) dan
 * mengirim `skuAuto: true` bila pengguna tidak mengubahnya. Server lalu
 * mengalokasikan ulang nomor itu tepat sebelum INSERT, di dalam antrean
 * satu-per-satu, sehingga dua pengguna yang menyimpan bersamaan tidak
 * mendapat kode yang sama walau pratinjau di browser mereka sama.
 *
 * Antrean ini per proses: API berjalan sebagai satu proses (docker-compose
 * satu container api). Bila suatu saat diskalakan ke beberapa proses,
 * keunikan perlu dijaga di database (kolom/indeks sku).
 *
 * nextSku() WAJIB sama dengan apps/web/src/utils/sku.ts. */
import { q } from "./db.js";

export const SKU_DEFAULT_PREFIX = "MAT-";
export const SKU_DEFAULT_WIDTH = 4;

interface SkuGroup { prefix: string; count: number; max: number; width: number }

export function parseSku(raw: string): { prefix: string; num: number; width: number } | null {
  const sku = String(raw ?? "").split("@")[0]!.trim();
  const m = /^(.*?)(\d+)$/.exec(sku);
  if (!m) return null;
  const digits = m[2]!;
  if (digits.length > 9) return null;
  return { prefix: m[1]!, num: Number(digits), width: digits.length };
}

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

/** SKU berikutnya dari seluruh baris inventory (lintas cabang: kode material global). */
export async function allocateInventorySku(): Promise<string> {
  const rows = await q<{ data: string }>("SELECT data FROM inventory", []);
  const skus: string[] = [];
  for (const r of rows) {
    try {
      skus.push(String((JSON.parse(r.data) as Record<string, unknown>).sku ?? ""));
    } catch {
      // Baris korup dilewati; tidak boleh menggagalkan pembuatan material.
    }
  }
  return nextSku(skus);
}

let queue: Promise<unknown> = Promise.resolve();

/** Jalankan `fn` satu per satu (alokasi nomor + INSERT tidak saling menyalip). */
export function withSkuLock<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch(() => undefined);
  return run;
}
