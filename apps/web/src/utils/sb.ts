// Helper turunan RawData PT Syukur Bersaudara (docs/RawData).
// Rumus invoice: TOTAL=Jasa+Material, DPP=TOTAL*11/12, PPN=12%*DPP (0 bila SKDT),
// PPh=2%*Jasa, Grand=TOTAL+PPN-PPh-DP-Retensi. Tonase plat: P*L*T*7850 (mm -> kg).

export const SB_KOP = {
  name: "PT. SYUKUR BERSAUDARA",
  line1: "PERUSAHAAN GALANGAN DAN INDUSTRI KAPAL",
  hq: "KANTOR PUSAT SAMARINDA - KALIMANTAN TIMUR",
  addr1: "Jl. Mulawarman No.23 Telp. (0541) 6246750, Admin 08115524456",
  addr2: "Shipyard: Jl. Olah Bebaya Kampung Tengah Pulau Atas (Samarinda Ilir)",
  hp: "0811 552 4456",
  web: "www.syukurbersaudara.com",
  email: "syukurbersaudara@gmail.com",
  // Sintetis; nama riil diisi di Pengaturan > Kop (setting COMPANY_KOP).
  director: "Direktur Contoh",
};

export const DPP_FACTOR = 11 / 12;
export const PPN_INVOICE_DEFAULT = 12;
export const PPH_JASA_DEFAULT = 2;
export const PPH_SUBKON_OPTIONS = [0.5, 2];

export interface SbInvoiceInput {
  jasa: number;
  material: number;
  ppnRate?: number; // default 12
  pphRate?: number; // default 2 (% dari jasa)
  skdt?: boolean; // tanpa PPN (contoh: INV PAKAI SKDT BG MHKL 35)
  dpApplied?: number; // amortisasi uang muka (contoh: V2 potong DP-1 1.098M)
  retentionPct?: number;
}

export interface SbInvoiceMath {
  jasa: number;
  material: number;
  total: number;
  dpp: number;
  ppn: number;
  pph: number;
  /** #277: porsi PPN atas jasa (DPP jasa × tarif), untuk rincian invoice. */
  ppnJasa: number;
  dpApplied: number;
  retentionAmt: number;
  grand: number;
}

export function sbInvoiceMath(i: SbInvoiceInput): SbInvoiceMath {
  const jasa = Math.max(0, Number(i.jasa) || 0);
  const material = Math.max(0, Number(i.material) || 0);
  const total = jasa + material;
  const dpp = Math.round(total * DPP_FACTOR);
  const ppnRate = i.skdt ? 0 : (i.ppnRate ?? PPN_INVOICE_DEFAULT);
  const ppn = Math.round((dpp * ppnRate) / 100);
  const pph = Math.round((jasa * (i.pphRate ?? PPH_JASA_DEFAULT)) / 100);
  const dpApplied = Math.max(0, Math.round(Number(i.dpApplied) || 0));
  const retentionAmt = Math.round((total * (Number(i.retentionPct) || 0)) / 100);
  const grand = total + ppn - pph - dpApplied - retentionAmt;
  const ppnJasa = Math.round((Math.round(jasa * DPP_FACTOR) * ppnRate) / 100);
  return { jasa, material, total, dpp, ppn, pph, ppnJasa, dpApplied, retentionAmt, grand };
}

/** Tarif tersimpan di baris invoice: 0 itu sah (tagihan tanpa PPN), hanya kosong yang memakai default. */
function storedRate(v: unknown, fallback: number): number {
  if (v === undefined || v === null || String(v).trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
}

/**
 * Hitung ulang nominal invoice yang SUDAH ADA dengan jasa/material baru
 * (form "Ubah invoice", revisi CTO 28 Des). Tarif PPN/PPh, SKDT, potongan DP
 * dan retensi diambil dari baris invoice itu sendiri, bukan dari setting saat
 * ini, supaya invoice lama tidak berganti tarif diam-diam.
 *
 * WAJIB sama dengan invoiceMoneyPatch() di services/api/src/invoiceMath.ts -
 * server menghitung ulang dengan rumus yang sama dan angkanya yang disimpan.
 * Dua pengecualian dari sbInvoiceMath(): tagihan tanpa PPN dari awal
 * (ppnRate 0 tanpa SKDT, mis. sewa dock) memakai DPP = TOTAL, dan retensi
 * nominal invoice impor (tanpa persen) dipertahankan apa adanya.
 */
export function invoiceRecalc(inv: Record<string, unknown>, jasaIn: number, materialIn: number): SbInvoiceMath {
  const skdt = inv.skdt === true;
  const ppnRateRaw = storedRate(inv.ppnRate, PPN_INVOICE_DEFAULT);
  const pphRate = storedRate(inv.pphRate, PPH_JASA_DEFAULT);
  const jasa = Math.max(0, Number(jasaIn) || 0);
  const material = Math.max(0, Number(materialIn) || 0);
  const total = jasa + material;
  const noPpn = !skdt && ppnRateRaw === 0;
  const dpp = noPpn ? total : Math.round(total * DPP_FACTOR);
  const ppnRate = skdt ? 0 : ppnRateRaw;
  const ppn = Math.round((dpp * ppnRate) / 100);
  const pph = Math.round((jasa * pphRate) / 100);
  const dpApplied = Math.max(0, Math.round(Number(inv.dpApplied) || 0));
  const pctBlank = inv.retentionPct === undefined || inv.retentionPct === null || String(inv.retentionPct).trim() === "";
  const retentionAmt = pctBlank && Number(inv.retentionAmt) > 0
    ? Math.round(Number(inv.retentionAmt))
    : Math.round((total * storedRate(inv.retentionPct, 0)) / 100);
  const grand = total + ppn - pph - dpApplied - retentionAmt;
  const ppnJasa = Math.round(((noPpn ? jasa : Math.round(jasa * DPP_FACTOR)) * ppnRate) / 100);
  return { jasa, material, total, dpp, ppn, pph, ppnJasa, dpApplied, retentionAmt, grand };
}

/** Max sekuens dari daftar nomor dokumen: parse grup digit re, kembalikan max atau 0. */
export function maxSeq(docNos: string[], re: RegExp): number {
  let max = 0;
  for (const s of docNos) {
    re.lastIndex = 0;
    const m = re.exec(String(s ?? ""));
    if (m) {
      const n = parseInt(m[1] ?? m[0], 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  }
  return max;
}

/** Parse sekuens Surat Jalan format dash SJ-SMD-YYYY-nnn: ambil digit trailing. */
export function parseSjSeq(ref: unknown): number {
  const m = /(\d+)$/.exec(String(ref ?? ""));
  return m ? Number(m[1]) || 0 : 0;
}

/** No. PO format RawData: nn/PO-SB/SMD/m/yyyy (cth 06/PO-SB/SMD/I/2024). */
export function sbPoNumber(seq: number, date = new Date()): string {
  const romawi = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"];
  return `${String(seq).padStart(2, "0")}/PO-SB/SMD/${romawi[date.getMonth()]}/${date.getFullYear()}`;
}

const ROMAWI = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"];

/** No. invoice resmi: nnn/INV-SB/SMD/m/yyyy (cth 153/INV-SB/SMD/XII/2025). */
export function sbInvoiceNumber(seq: number, dateISO: string): string {
  const [y, m] = dateISO.split("-").map(Number);
  return `${String(seq).padStart(3, "0")}/INV-SB/SMD/${ROMAWI[(m || 1) - 1]}/${y}`;
}

/** Nomor berikutnya: urut per tahun, melanjutkan nomor tertinggi di tahun itu
 *  (termasuk pecahan seperti 069-1). Bulan romawi mengikuti tanggal invoice. */
export function nextInvoiceNumber(invoices: readonly object[], dateISO: string): string {
  const year = dateISO.slice(0, 4);
  const max = maxSeq(invoices.map((i) => String((i as { noInv?: unknown }).noInv ?? "")), new RegExp(`^\\s*(\\d+)(?:-\\d+)?/INV-SB/SMD/[IVX]+/${year}\\s*$`, "i"));
  return sbInvoiceNumber(max + 1, dateISO);
}

/** No. Dock Space: nnn/DS-SB/SMD/m/yyyy. No. Surat Jalan: SJ-SMD-yyyy-nnn. */
export function sbDsNumber(seq: number, date = new Date()): string {
  const romawi = ["I","II","III","IV","V","VI","VII","VIII","IX","X","XI","XII"];
  return `${String(seq).padStart(3, "0")}/DS-SB/SMD/${romawi[date.getMonth()]}/${date.getFullYear()}`;
}

export function sbSjNumber(seq: number, year = new Date().getFullYear()): string {
  return `SJ-SMD-${year}-${String(seq).padStart(3, "0")}`;
}

/** No. Tanda Terima: TT-SMD-yyyy-nnn (segmen beda dari SJ agar unik). */
export function sbTtNumber(seq: number, year = new Date().getFullYear()): string {
  return `TT-SMD-${year}-${String(seq).padStart(3, "0")}`;
}

/** Berat plat (kg) dari P x L (mm) x T (mm) x pcs. Baja 7850 kg/m3. */
export function sbTonasePlat(pMm: number, lMm: number, tMm: number, pcs = 1): number {
  if (pMm <= 0 || lMm <= 0 || tMm <= 0 || pcs <= 0) return 0;
  return Math.round(pMm * lMm * tMm * pcs * 7.85e-6 * 1000) / 1000;
}

/** PO include-PPN (RawData: "Harga Include PPN"): pecah DPP vs PPN. Default = PPN_RATE (12%). */
export function sbSplitIncludePpn(totalIncl: number, ppnRate = 12): { dpp: number; ppn: number } {
  const t = Math.max(0, Number(totalIncl) || 0);
  const dpp = Math.round((t * 100) / (100 + ppnRate));
  return { dpp, ppn: t - dpp };
}

/* Kategori baris invoice dari uraiannya (revisi CTO 29 Des).
 *
 * PPh 23 dihitung dari baris berkategori Jasa saja. Form memberi kategori
 * default Jasa, dan kategori tidak tampil di PDF maupun detail invoice, jadi
 * baris "Rincian Biaya Material ..." yang lupa diganti ikut terhitung jasa dan
 * PPh-nya membengkak (laporan CTO 29 Des: PPh tercetak 2% x TOTAL).
 *
 * Tebakan dari kata di uraian: "jasa" menang (mis. "Jasa pasang material"
 * tetap Jasa), lalu "material"/"bahan" = Material. Tanpa kata kunci: null,
 * kategori dibiarkan seperti pilihan pengguna. */
export type InvoiceLineKategori = "Jasa" | "Material";

export function guessLineKategori(desc: string): InvoiceLineKategori | null {
  const d = desc.toLowerCase();
  if (/\bjasa\b/.test(d)) return "Jasa";
  if (/\b(material|bahan)\b/.test(d)) return "Material";
  return null;
}

/** Baris yang uraiannya menyebut material tapi kategorinya Jasa (atau
 *  sebaliknya). Dipakai untuk konfirmasi sebelum invoice disimpan. */
export function mismatchedKategoriLines<T extends { desc: string; kategori?: string }>(lines: T[]): T[] {
  return lines.filter((l) => {
    const g = guessLineKategori(l.desc);
    return g !== null && g !== ((l.kategori || "Jasa") === "Material" ? "Material" : "Jasa");
  });
}
