/* Hitung ulang nominal invoice di server saat nominalnya diubah.
 *
 * Form "Ubah invoice" sekarang boleh mengubah nilai jasa/material (revisi CTO
 * 28 Des). Nominal itu uang yang ditagihkan dan dicetak di PDF resmi, jadi
 * server tidak boleh percaya angka pajak kiriman browser: DPP, PPN, PPh,
 * retensi dan grand total dihitung ulang di sini dari jasa + material dan
 * tarif yang TERSIMPAN di baris invoice, lalu menimpa kiriman klien.
 *
 * Rumus WAJIB sama dengan sbInvoiceMath() di apps/web/src/utils/sb.ts
 * (RawData CONTOH INVOICE): TOTAL = Jasa + Material, DPP = TOTAL x 11/12,
 * PPN = tarif x DPP (0 bila SKDT), PPh = tarif x Jasa,
 * Grand = TOTAL + PPN - PPh - DP - Retensi. Satu pengecualian yang juga ada di
 * FE (invoiceRecalc): invoice tanpa PPN dari awal (ppnRate 0, mis. tagihan
 * sewa dock dari modul Drydock) memakai DPP = TOTAL, seperti saat dibuat.
 */

type Data = Record<string, unknown>;

export const INVOICE_DPP_FACTOR = 11 / 12;
const PPN_DEFAULT = 12;
const PPH_DEFAULT = 2;
const MAX_LINES = 200;

/** Status yang nominalnya sudah terkunci: uangnya sudah diterima/dihapus. */
export const INVOICE_LOCKED_STATUS = new Set(["Lunas", "Dihapusbukukan"]);

/** Field yang, bila ada di payload PATCH, berarti nominal invoice diubah. */
const MONEY_KEYS = [
  "lines", "jasaTotal", "matTotal", "amount", "dpp", "ppnAmt", "pphAmt", "grandTotal",
  "retentionAmt", "retentionPct", "dpApplied", "ppnRate", "pphRate", "skdt",
] as const;

export interface InvoiceMath {
  jasa: number;
  material: number;
  total: number;
  dpp: number;
  ppn: number;
  pph: number;
  dpApplied: number;
  retentionAmt: number;
  grand: number;
}

/** Tarif tersimpan; 0 itu sah (tagihan tanpa PPN), hanya kosong yang memakai default. */
function rate(v: unknown, fallback: number): number {
  if (v === undefined || v === null || String(v).trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
}

function money(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}

export function invoiceMath(i: {
  jasa: number;
  material: number;
  ppnRate: number;
  pphRate: number;
  skdt: boolean;
  dpApplied: number;
  retentionPct: number;
  /** Retensi nominal tetap (invoice impor yang tidak menyimpan persen). */
  retentionFixed?: number;
}): InvoiceMath {
  const jasa = Math.max(0, i.jasa);
  const material = Math.max(0, i.material);
  const total = jasa + material;
  const noPpn = !i.skdt && i.ppnRate === 0;
  const dpp = noPpn ? total : Math.round(total * INVOICE_DPP_FACTOR);
  const ppnRate = i.skdt ? 0 : i.ppnRate;
  const ppn = Math.round((dpp * ppnRate) / 100);
  const pph = Math.round((jasa * i.pphRate) / 100);
  const dpApplied = Math.max(0, Math.round(i.dpApplied));
  const retentionAmt = i.retentionFixed !== undefined
    ? Math.max(0, Math.round(i.retentionFixed))
    : Math.round((total * i.retentionPct) / 100);
  const grand = total + ppn - pph - dpApplied - retentionAmt;
  return { jasa, material, total, dpp, ppn, pph, dpApplied, retentionAmt, grand };
}

/** Tebak kategori baris dari uraiannya (revisi CTO 29 Des). WAJIB sama dengan
 *  guessLineKategori() di apps/web/src/utils/sb.ts: kata "jasa" menang, lalu
 *  "material"/"bahan" = Material, selain itu null (pilihan pengguna dipakai).
 *  Server tidak memakainya untuk menghitung - hanya untuk laporan baris yang
 *  kategorinya bertentangan dengan uraian (scripts/audit-invoice-kategori.ts). */
export function guessLineKategori(desc: string): "Jasa" | "Material" | null {
  const d = desc.toLowerCase();
  if (/\bjasa\b/.test(d)) return "Jasa";
  if (/\b(material|bahan)\b/.test(d)) return "Material";
  return null;
}

/** Baris punya dasar hitung: rincian, atau nilai jasa/material. */
function hasBase(d: Data): boolean {
  if (Array.isArray(d.lines) && d.lines.length > 0) return true;
  return (Number(d.jasaTotal) || 0) > 0 || (Number(d.matTotal) || 0) > 0;
}

/** true bila payload PATCH benar-benar MENGUBAH nominal invoice.
 *  Dibandingkan nilainya, bukan sekadar ada kuncinya: sinkron offline di FE
 *  mem-PATCH baris utuh, jadi kunci nominal selalu ikut terkirim walau tidak
 *  berubah. Tanpa perbandingan ini setiap sinkron invoice Lunas akan ditolak
 *  dan invoice impor lama ditulis ulang angkanya. */
export function changesInvoiceMoney(before: Data, patch: Data | undefined): boolean {
  if (!patch) return false;
  return MONEY_KEYS.some((k) => Object.hasOwn(patch, k) && JSON.stringify(patch[k] ?? null) !== JSON.stringify(before[k] ?? null));
}

/**
 * Validasi + hitung ulang nominal invoice untuk PATCH.
 *
 * Mengembalikan `{ error }` (dengan kode HTTP) bila ditolak, atau `{ data }`
 * berisi baris gabungan dengan nominal yang sudah dihitung server. Dipanggil
 * hanya bila payload menyentuh nominal, supaya PATCH status/metadata pada
 * invoice impor lama (yang angkanya bisa beda pembulatan) tidak ikut ditulis ulang.
 */
/** Status setelah invoice disetujui; dipakai aturan persetujuan ulang. */
export const INVOICE_APPROVED_STATUS = new Set(["Disetujui", "Belum Dibayar", "Terlambat"]);

/** Neto yang tampil di kartu dan PDF: grandTotal bila ada, kalau tidak amount - retensi. */
export function invoiceNeto(d: Data): number {
  const grand = Number(d.grandTotal) || 0;
  return grand > 0 ? grand : Math.max(0, (Number(d.amount) || 0) - (Number(d.retentionAmt) || 0));
}

export interface InvoiceMoneyOptions {
  /** Setting REAPPROVE_INVOICE_INCREASE: grand total yang naik setelah
   *  invoice disetujui mengembalikannya ke Diajukan untuk disetujui ulang. */
  reapproveOnIncrease?: boolean;
  /** Waktu ISO untuk jejak persetujuan ulang. */
  now?: string;
}

export function invoiceMoneyPatch(
  before: Data,
  merged: Data,
  opts: InvoiceMoneyOptions = {},
): { error: string; status: 409 | 422 } | { data: Data } {
  const status = String(before.status ?? "");
  if (INVOICE_LOCKED_STATUS.has(status)) {
    return { status: 409, error: `Nominal invoice ${status} tidak bisa diubah` };
  }

  /* Tagihan tanpa dasar jasa/material - sebelum maupun sesudah - (tagihan
     retensi hasil rilis, baris impor yang hanya punya `amount`) tidak punya
     rumus pajak untuk dihitung ulang; nominalnya dibiarkan seperti dulu.
     Form Ubah invoice memang tidak menawarkan edit nominal untuk baris ini. */
  if (!hasBase(before) && !hasBase(merged)) return { data: merged };

  let jasa: number;
  let material: number;
  let lines: Data[] | undefined;
  if (Array.isArray(merged.lines) && merged.lines.length > 0) {
    if (merged.lines.length > MAX_LINES) return { status: 422, error: `Rincian invoice maksimal ${MAX_LINES} baris` };
    lines = [];
    jasa = 0;
    material = 0;
    for (const raw of merged.lines as unknown[]) {
      if (typeof raw !== "object" || raw === null) return { status: 422, error: "Baris rincian invoice tidak valid" };
      const l = raw as Data;
      const desc = String(l.desc ?? "").trim();
      if (desc === "") return { status: 422, error: "Uraian rincian invoice wajib diisi" };
      const kategori = String(l.kategori ?? "Jasa");
      if (kategori !== "Jasa" && kategori !== "Material") return { status: 422, error: "Kategori rincian harus Jasa atau Material" };
      const amount = money(l.amount);
      if (!Number.isFinite(amount) || amount < 0) return { status: 422, error: `Nilai rincian "${desc.slice(0, 40)}" tidak valid` };
      if (kategori === "Jasa") jasa += amount; else material += amount;
      lines.push({ ...l, desc: desc.slice(0, 300), kategori, amount });
    }
  } else {
    jasa = money(merged.jasaTotal);
    material = money(merged.matTotal);
    if (!Number.isFinite(jasa) || jasa < 0 || !Number.isFinite(material) || material < 0) {
      return { status: 422, error: "Nilai jasa dan material harus angka 0 atau lebih" };
    }
  }

  const dpApplied = Number(merged.dpApplied) || 0;
  /* Invoice impor lama bisa menyimpan retensi sebagai nominal tanpa persen;
     menghitung ulang dari persen kosong (0) akan menghapus retensinya diam-diam. */
  const pctBlank = merged.retentionPct === undefined || merged.retentionPct === null || String(merged.retentionPct).trim() === "";
  const retentionFixed = pctBlank && Number(merged.retentionAmt) > 0 ? Number(merged.retentionAmt) : undefined;
  if (dpApplied < 0) return { status: 422, error: "Potongan uang muka tidak boleh negatif" };
  const m = invoiceMath({
    jasa,
    material,
    ppnRate: rate(merged.ppnRate, PPN_DEFAULT),
    pphRate: rate(merged.pphRate, PPH_DEFAULT),
    skdt: merged.skdt === true,
    dpApplied,
    retentionPct: rate(merged.retentionPct, 0),
    ...(retentionFixed !== undefined ? { retentionFixed } : {}),
  });
  if (!(m.total > 0)) return { status: 422, error: "Total invoice harus lebih dari 0" };
  if (!(m.grand > 0)) return { status: 422, error: "Grand total invoice harus lebih dari 0 setelah pajak dan potongan" };

  /* Persetujuan ulang (opsional, default mati): nominal yang NAIK setelah
     invoice disetujui membatalkan persetujuannya, termasuk persetujuan
     direktur. Turun tidak, karena tagihan yang lebih kecil tidak menambah
     risiko yang disetujui. */
  const oldNeto = invoiceNeto(before);
  const reapprove = opts.reapproveOnIncrease === true
    && INVOICE_APPROVED_STATUS.has(status)
    && m.grand > oldNeto;

  return {
    data: {
      ...merged,
      ...(reapprove
        ? {
            status: "Diajukan",
            directorApproved: false,
            directorName: "",
            directorAt: "",
            reapprovalAt: opts.now ?? new Date().toISOString(),
            reapprovalFrom: { status, grandTotal: oldNeto },
          }
        : {}),
      ...(lines ? { lines } : {}),
      jasaTotal: m.jasa,
      matTotal: m.material,
      amount: m.total,
      dpp: m.dpp,
      ppnAmt: m.ppn,
      pphAmt: m.pph,
      dpApplied: m.dpApplied,
      retentionAmt: m.retentionAmt,
      grandTotal: m.grand,
    },
  };
}
