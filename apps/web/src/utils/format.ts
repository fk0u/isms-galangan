// Sistem format tunggal - semua tampilan tanggal/angka/uah lewat sini.
// Data mentah tetap ISO (YYYY-MM-DD / YYYY-MM / "-"), UI selalu lokal id-ID.

import { ID_MON } from "./monthAxis";

const BULAN = ID_MON;

function parseISO(v: string | null | undefined): { y: string; m: string; d: string } | null {
  if (!v || v === "-") return null;
  const m = String(v).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  if (!m) return null;
  return { y: m[1], m: m[2], d: m[3] ?? "" };
}

/** "2026-08-01" → "1 Agu 2026" · "2026-08" → "Agu 2026" · "-" → "-" */
export function fmtTanggal(v: string | null | undefined): string {
  const p = parseISO(v);
  if (!p) return "-";
  const mi = Number(p.m) - 1;
  const bulan = BULAN[mi] ?? p.m;
  if (!p.d) return `${bulan} ${p.y}`;
  return `${Number(p.d)} ${bulan} ${p.y}`;
}

/** Waktu lengkap dalam WITA: "2026-10-15T00:28:14Z" → "15 Okt 2026, 08.28.14 WITA".
 *  String tanggal saja tetap tampil sebagai tanggal; selain itu "-". */
export function fmtTanggalJam(v: string | null | undefined): string {
  const s = String(v ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return fmtTanggal(s);
  const t = Date.parse(s);
  if (!s || Number.isNaN(t)) return "-";
  const parts = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Makassar", day: "numeric", month: "numeric", year: "numeric",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false,
  }).formatToParts(new Date(t));
  const g = (k: string): string => parts.find((p) => p.type === k)?.value ?? "";
  const bulan = BULAN[Number(g("month")) - 1] ?? g("month");
  return `${g("day")} ${bulan} ${g("year")}, ${g("hour")}.${g("minute")}.${g("second")} WITA`;
}

/** "2026-08-01" → "Agu 2026" */
export function fmtBulan(v: string | null | undefined): string {
  const p = parseISO(v);
  if (!p) return "-";
  return `${BULAN[Number(p.m) - 1] ?? p.m} ${p.y}`;
}

/** "2026-08-01" → "2026-08-31" jadi "1 → 31 Agu 2026", beda bulan/tahun ditulis penuh */
export function fmtRentang(a: string | null | undefined, b: string | null | undefined): string {
  const pa = parseISO(a);
  const pb = parseISO(b);
  if (!pa && !pb) return "-";
  if (!pa) return fmtTanggal(b);
  if (!pb) return `${fmtTanggal(a)} → …`;
  if (pa.y === pb.y && pa.m === pb.m && pa.d && pb.d) {
    return `${Number(pa.d)} → ${Number(pb.d)} ${BULAN[Number(pa.m) - 1]} ${pa.y}`;
  }
  return `${fmtTanggal(a)} → ${fmtTanggal(b)}`;
}

/* Spasi tak terputus (U+00A0) antara "Rp" dan angka: di kolom tabel yang
   sempit "Rp" tidak lagi terpisah ke baris sendiri. */
/** Rupiah lengkap; sen (,dd) ikut tampil hanya bila memang ada (revisi klien 22 Des). */
export function fmtRupiah(n: number): string {
  if (!Number.isFinite(n)) return "Rp\u00a00";
  const sen = Math.abs(n - Math.round(n)) >= 0.005 ? 2 : 0;
  return "Rp\u00a0" + (Object.is(n, -0) ? 0 : n).toLocaleString("id-ID", { minimumFractionDigits: sen, maximumFractionDigits: sen });
}

/** Rupiah ringkas untuk kartu/sel sempit: Rb, Jt, M (miliar), T (triliun).
 *  Pasangkan dengan title berisi fmtRupiah supaya angka persis tetap terbaca. */
export function fmtRupiahShort(n: number): string {
  if (!Number.isFinite(n)) return "Rp\u00a00";
  const abs = Math.abs(n);
  const units: Array<[number, string]> = [[1e12, "T"], [1e9, "M"], [1e6, "Jt"], [1e3, "Rb"]];
  for (const [v, u] of units) {
    if (abs >= v) {
      return "Rp\u00a0" + (n / v).toLocaleString("id-ID", { maximumFractionDigits: abs >= v * 100 ? 0 : abs >= v * 10 ? 1 : 2 }) + "\u00a0" + u;
    }
  }
  return fmtRupiah(n);
}

/** Parser pembalik fmtRupiah: "1.000.000" → 1000000. */
export function parseRupiah(input: string): number {
  // Buang sen (",50") dulu; tanpa ini "1.500,50" terbaca 150.050.
  const cleaned = String(input ?? "").trim().replace(/,\d{1,2}$/, "").replace(/[^\d]/g, "");
  if (cleaned === "") return 0;
  return Number(cleaned);
}

/** Dulu menyingkat ke miliar ("Rp 1,2 M"). Klien meminta angka tidak dipersingkat
 *  di mana pun, jadi semua pemanggil lama kini menampilkan angka lengkap. */
export const fmtMiliar = fmtRupiah;

export function fmtJumlah(n: number): string {
  if (!Number.isFinite(n)) return "0";
  return n.toLocaleString("id-ID");
}

export function fmtPersen(n: number): string {
  if (!Number.isFinite(n)) return "0%";
  return n.toLocaleString("id-ID", { maximumFractionDigits: 1 }) + "%";
}

export function todayISO(): string {
  /* Tanggal LOKAL perangkat. toISOString() memakai UTC, sehingga di WITA
     (UTC+8) form yang dibuka sebelum 08.00 terisi tanggal kemarin. */
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}

/**
 * Timestamp penuh ISO-8601 dengan milidetik. Dipakai untuk `createdAt`/
 * `updatedAt`: urutan leksikografis sama dengan urutan waktu, jadi `sortRows`
 * bisa mengurutkannya tanpa parsing. `todayISO()` hanya tanggal, tidak bisa
 * membedakan dua edit di hari yang sama.
 */
export function nowIso(): string {
  return new Date().toISOString();
}

export function monthISO(): string {
  return new Date().toISOString().slice(0, 7);
}

/** Kamus satuan baku seluruh aplikasi */
export const SATUAN = ["pcs", "unit", "set", "ton", "kg", "m", "m²", "m³", "liter", "meter", "batang", "roll", "package", "jam", "service"] as const;

/** Label Indonesia untuk status yang disimpan dalam EN di data */
export const STATUS_BOQ_ID: Record<string, string> = {
  Draft: "Draf",
  Pending: "Menunggu",
  Approved: "Disetujui",
  Completed: "Selesai",
  Rejected: "Ditolak",
};

export const STATUS_SVC_ID: Record<string, string> = {
  Scheduled: "Dijadwalkan",
  "In Progress": "Sedang",
  Done: "Selesai",
};
