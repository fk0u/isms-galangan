/* Invoice/tagihan galangan.
 *
 * Dokumen ini SAH karena uangnya dan harus cocok dengan pembukuan, jadi
 * dirakit server dari baris `invoices` - bukan dari state klien. Kalau PDF
 * dirakit di browser, angka yang terlihat di layar dan angka yang ditandatangani
 * bisa berbeda, dan tidak ada satu pun gerbang yang bisa menangkapnya.
 *
 * Dua bentuk sumber data, dan keduanya harus menghasilkan dokumen yang sama
 * bentuknya:
 *
 *   1. Invoice yang dibuat di aplikasiFinance -> punya `lines` (baris per
 *      pekerjaan: desc/qty/unit/price/rate/hours).
 *   2. Invoice hasil impor dari data Excel lama -> TIDAK punya `lines`, hanya
 *      agregat (jasaTotal/matTotal/amount). Invoice dengan baris kosong akan
 *      tercetak sebagai dokumen tanpa rincian, jadi di sini agregat itu
 *      dijadikan dua baris supaya tetap bisa diperiksa.
 *
 * Neto mengikuti aturan yang sama dengan `invNeto()` di Finance.tsx:
 * `grandTotal` bila ada, kalau tidak `amount` dikurangi retensi yang ditahan.
 * Kalau angka neto di PDF berbeda dari kartu di tabel, pembukuan jadi tidak
 * bisa diaudit.
 */
import { Document, type DocOptions } from "../document.js";
import { paragraph, table, callout, spacer, divider, keyValue, drawText, drawLine, drawRect, textWidth, type Block } from "../blocks.js";
import { wrap } from "../measure.js";
import { COLOR, STROKE, TYPE } from "../theme.js";
import { companyKop, docTitle, longDate, rupiah, KOP, L, type Locale } from "./shared.js";
import { terbilangAngka } from "./kwitansi.js";

export interface InvoiceLine {
  desc: string;
  qty: string;
  unit: string;
  /** Nilai baris (rupiah). QTY/satuan tidak dicetak (revisi klien 22 Des). */
  amount: number;
  /** Jam kerja - hanya untuk baris jasa. */
  hours: string;
  kategori: string;
}

export interface InvoiceInput {
  no: string;
  tanggal: string;
  client: string;
  project: string;
  vessel?: string;
  /** Termin pembayaran, mis. "NET 30". */
  paymentTerm?: string;
  billingType?: string;
  milestoneRef?: string;
  due: string;
  status: string;
  lines: InvoiceLine[];
  /** Fallback kalau `lines` kosong: dua baris agregat dari impor Excel. */
  jasaTotal: number;
  matTotal: number;
  amount: number;
  dpp: number;
  ppnAmt: number;
  pphAmt: number;
  ppnRate: number;
  pphRate: number;
  dpApplied: number;
  dpRef?: string;
  retentionAmt: number;
  grandTotal: number;
  /** Neto final - sudah termasuk potong DP dan retensi. */
  neto: number;
  skdt: boolean;
  paidAt?: string;
  paidRef?: string;
  signer: string;
  /** Jabatan penanda tangan, mis. "Manajer Utama". */
  signerTitle?: string;
  /** Kota di baris "Samarinda, 22 Desember 2026". */
  city?: string;
  /** Tanggal tanda tangan; kosong = tanggal invoice (revisi CTO 28 Des). */
  signDate?: string;
  /** Untuk perhatian (ATTN) di alamat tujuan. */
  attn?: string;
  /** Rekening tujuan pembayaran yang dipilih pada invoice. */
  bank?: InvoiceBank;
  locale?: Locale;
}

export interface InvoiceBank {
  bank: string;
  no: string;
  name: string;
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || String(v).trim() === "" || String(v).trim() === "-";
}

/** Blok penutup dua kolom: rekening pembayaran di kiri, tanda tangan di kanan.
 *  Satu segmen utuh supaya tanda tangan tidak pernah terpisah dari rekeningnya. */
function closingBlock(input: InvoiceInput, locale: Locale): Block {
  const lh = 5;
  const signGap = 24; // ruang tanda tangan basah + stempel
  return {
    spaceBefore: 6,
    plan: (ctx, width) => {
      const leftW = width * 0.52;
      const rightX = width * 0.58;
      const rightW = width - rightX;
      const bank = input.bank;
      const rows: Array<[string, string]> = bank
        ? [["BANK", bank.bank], ["AC.", bank.no], ["A/N.", bank.name]]
        : [];
      const wrapW = leftW - 18;
      const laid = rows.map(([k, v]) => ({ k, lines: wrap(ctx.pdf, v, wrapW, { font: "bold", size: TYPE.base, embedded: ctx.embedded }) }));
      const leftH = bank ? lh * (1 + laid.reduce((n, r) => n + r.lines.length, 0)) : 0;
      const rightH = lh * 2 + signGap + lh * 2 + 2;
      return {
        splittable: false,
        segments: [{
          height: Math.max(leftH, rightH),
          draw: (c, rec, x, y) => {
            const base = lh * 0.75;
            if (bank) {
              drawText(c, rec, L(locale, "Pembayaran ditransfer ke :", "Please transfer payment to:"), x, y + base, leftW, { font: "bold", size: TYPE.base });
              let cy = y + lh;
              for (const r of laid) {
                drawText(c, rec, r.k, x, cy + base, 14, { size: TYPE.base });
                r.lines.forEach((t, i) => {
                  drawText(c, rec, i === 0 ? `: ${t}` : `  ${t}`, x + 14, cy + base, leftW - 14, { font: "bold", size: TYPE.base });
                  cy += lh;
                });
              }
            }
            const rx = x + rightX;
            const mid = (t: string, yy: number, font: "regular" | "bold"): void =>
              drawText(c, rec, t, rx, yy, rightW, { font, size: TYPE.base, align: "center" });
            const signDate = isBlank(input.signDate) ? input.tanggal : String(input.signDate);
            mid(`${input.city || "Samarinda"}, ${longDate(signDate)}`, y + base, "regular");
            mid(KOP.name, y + lh + base, "bold");
            const nameY = y + lh * 2 + signGap + base;
            mid(input.signer, nameY, "bold");
            const half = Math.min(rightW / 2, Math.max(18, textWidth(c, input.signer, { font: "bold", size: TYPE.base }) / 2));
            drawLine(c, rec, rx + rightW / 2 - half, nameY + 1, rx + rightW / 2 + half, nameY + 1, COLOR.navy, STROKE.thin);
            mid(input.signerTitle || "Manajer Utama", nameY + lh, "regular");
          },
        }],
      };
    },
  };
}

/** "Satu Juta Dua Ratus Ribu Rupiah" untuk baris terbilang. */
export function terbilangInvoice(n: number): string {
  const v = Math.round(Math.abs(n));
  const kata = v === 0 ? "nol" : terbilangAngka(v);
  return `${kata} rupiah`.replace(/(^|\s)\S/g, (c) => c.toUpperCase());
}

/** Snapshot cetak lama (sebelum 22 Des) hanya menyimpan `price` teks "Rp 1.000"
 *  dan qty; cetak ulangnya tetap harus menampilkan angka yang benar. */
function lineAmount(l: InvoiceLine): number {
  if (Number.isFinite(l.amount)) return l.amount;
  const price = Number(String((l as { price?: unknown }).price ?? "").replace(/[^\d]/g, "")) || 0;
  return price * (Number(l.qty) || 1);
}

/** Satu baris ringkasan di bawah rincian (TOTAL, DPP, pajak, GRAND TOTAL). */
interface SummaryRow {
  label: string;
  value: string;
  /** TOTAL: tebal dengan latar abu, sama seperti kepala tabel. */
  shaded?: boolean;
  bold?: boolean;
  /** Garis tebal di atas baris (GRAND TOTAL). */
  ruleAbove?: boolean;
}

/** Blok ringkasan dua kolom selebar tabel rincian. Satu segmen utuh supaya
 *  TOTAL sampai GRAND TOTAL tidak pernah terpotong ke halaman lain: pembaca
 *  harus bisa mencocokkan pajak dan totalnya dalam satu pandangan. */
function summaryBlock(rows: SummaryRow[], valueW: number): Block {
  const size = 9.5;
  const rowH = 6.2;
  const padX = 3;
  return {
    spaceBefore: 5,
    plan: (_ctx, width) => ({
      splittable: false,
      segments: [{
        height: rows.length * rowH + 0.5,
        draw: (c, rec, x, y) => {
          let cy = y;
          for (const r of rows) {
            if (r.shaded) drawRect(c, rec, x, cy, width, rowH, COLOR.headFill);
            if (r.ruleAbove) drawLine(c, rec, x, cy, x + width, cy, COLOR.steel, STROKE.thin);
            const font = r.bold || r.shaded ? "bold" : "regular";
            const base = cy + rowH * 0.66;
            drawText(c, rec, r.label, x + padX, base, width - valueW - padX * 2, { font, size });
            drawText(c, rec, r.value, x + width - valueW - padX, base, valueW, { font, size, align: "right" });
            cy += rowH;
            if (!r.shaded) drawLine(c, rec, x, cy, x + width, cy, COLOR.hair, STROKE.hair);
          }
        },
      }],
    }),
  };
}

export function invoiceDoc(input: InvoiceInput, opts: DocOptions = {}): Document {
  const locale = input.locale ?? "id";
  const d = new Document({
    title: `Invoice ${input.no}`,
    subject: `Invoice - ${input.no}`,
    ...opts,
  });

  /* Format mengikuti contoh invoice klien (revisi CTO 28 Des): kop, garis,
     judul + nomor, blok keterangan berlabel, tabel Uraian/Jumlah, ringkasan
     pajak, terbilang dalam tanda kutip, rekening + tanda tangan. Surat
     pengantar "Kepada Yth / Dengan Hormat" sengaja dihapus karena tidak ada
     di contoh. */
  d.add(companyKop());
  d.add(divider(COLOR.navy, STROKE.medium, 0));
  d.add(spacer(4));
  d.add(docTitle({ title: "INVOICE", ref: `${L(locale, "Nomor", "Number")} : ${input.no}` }));

  // Baris kapal selalu ada (K17-FIN-03): penanda jelas bila memang tidak ada kapal, bukan hilang.
  const kapal = isBlank(input.vessel) ? L(locale, "(tanpa kapal)", "(no vessel)") : String(input.vessel);
  const info: Array<{ label: string; value: string; bold?: boolean }> = [
    { label: L(locale, "Tanggal", "Date"), value: longDate(input.tanggal) },
    { label: L(locale, "Kepada", "To"), value: input.client },
  ];
  if (!isBlank(input.attn)) info.push({ label: "ATTN", value: String(input.attn) });
  info.push(
    { label: L(locale, "Proyek", "Project"), value: isBlank(input.project) ? "-" : input.project },
    { label: L(locale, "Kapal", "Vessel"), value: kapal },
    { label: L(locale, "Termin", "Term"), value: isBlank(input.paymentTerm) ? "-" : String(input.paymentTerm) },
    { label: L(locale, "Jenis", "Type"), value: isBlank(input.billingType) ? "-" : String(input.billingType) },
    { label: L(locale, "Jatuh Tempo", "Due Date"), value: longDate(input.due) },
  );
  d.add(keyValue({ pairs: info, labelW: 36, size: 9.5 }));
  d.add(spacer(3));

  /* Baris rincian. Invoice impor tidak punya `lines`, jadi agregat
     jasa/material-nya diturunkan jadi dua baris supaya dokumen tetap
     bisa diperiksa tanpa melihat aplikasi. */
  const detail =
    input.lines.length > 0
      ? input.lines.map((l) => ({ desc: l.desc, amount: lineAmount(l) }))
      : [
          { desc: L(locale, `Rincian Jasa ${kapal}`, `Services ${kapal}`), amount: input.jasaTotal },
          { desc: L(locale, `Rincian Material ${kapal}`, `Materials ${kapal}`), amount: input.matTotal },
        ].filter((l) => l.amount > 0);

  const total = input.jasaTotal + input.matTotal > 0 ? input.jasaTotal + input.matTotal : input.amount;
  if (detail.length === 0) {
    /* Tidak ada rincian DAN tidak ada agregat. Dicetak apa adanya - dokumen
       kosong lebih jujur daripada dokumen yang terlihat lengkap. */
    d.add(callout([L(locale, "Invoice ini tidak memiliki rincian: baik baris pekerjaan maupun nilai jasa/material.", "This invoice has no line items and no service/material totals.")]));
  }

  const desimal = [total, input.dpp, input.ppnAmt, input.pphAmt, input.neto, ...detail.map((l) => l.amount)]
    .some((n) => Math.abs(n - Math.round(n)) >= 0.005) ? 2 : 0;
  const rp = (n: number): string => rupiah(n, desimal);
  const valueW = 52;
  if (detail.length > 0) {
    d.add(
      table({
        head: [L(locale, "Uraian", "Description"), L(locale, "Jumlah", "Amount")],
        widths: ["auto", valueW],
        align: ["left", "right"],
        rows: detail.map((l) => [l.desc, rp(l.amount)]),
        zebra: false,
        fontSize: 9.5,
      }),
    );
  }

  /* Ringkasan: TOTAL, DPP Nilai Lain, PPN, PPh 23, lalu potongan DP/retensi
     bila ada, dan GRAND TOTAL. SKDT berarti tanpa PPN - angka 0 tetap dicetak
     supaya tidak disangka terlewat. Potongan ditulis dalam kurung. */
  const summary: SummaryRow[] = [
    { label: "TOTAL", value: rp(total), shaded: true },
    { label: L(locale, "DPP Nilai Lain (11/12 × TOTAL)", "Other tax base (11/12 × TOTAL)"), value: rp(input.dpp) },
  ];
  if (input.ppnAmt > 0 || input.ppnRate > 0) summary.push({ label: `PPN ${input.ppnRate}%${input.skdt ? " (SKDT)" : ""}`, value: rp(input.ppnAmt) });
  if (input.pphAmt > 0) summary.push({ label: L(locale, `PPh 23 (${input.pphRate}% x Nilai Jasa)`, `Income tax art. 23 (${input.pphRate}% x services)`), value: rp(-input.pphAmt) });
  if (input.dpApplied > 0) {
    const ref = isBlank(input.dpRef) ? "" : ` (${String(input.dpRef)})`;
    summary.push({ label: `${L(locale, "Potongan uang muka", "Down payment deducted")}${ref}`, value: rp(-input.dpApplied) });
  }
  /* Retensi hanya baris pengurang bila memang ikut mengurangi neto (neto dari
     amount - retensi); bila ada grandTotal, retensinya sekadar keterangan. */
  const retensiMemotong = input.retentionAmt > 0 && !(input.grandTotal > 0);
  if (retensiMemotong) summary.push({ label: L(locale, "Retensi ditahan", "Retention withheld"), value: rp(-input.retentionAmt) });
  summary.push({ label: "GRAND TOTAL", value: rp(input.neto), bold: true, ruleAbove: true });
  d.add(summaryBlock(summary, valueW));

  d.add(spacer(4));
  /* Revisi CTO 30 Des: baris terbilang rata tengah selebar halaman. */
  d.add(paragraph({ text: `"${terbilangInvoice(input.neto)}"`, font: "italic", size: 9.5, align: "center" }));

  if (input.retentionAmt > 0 && !retensiMemotong) {
    d.add(paragraph({ text: `${L(locale, "Retensi ditahan", "Retention withheld")}: ${rp(input.retentionAmt)}`, size: 8.5, color: COLOR.steel }));
  }
  if (!isBlank(input.paidAt)) {
    d.add(spacer(1));
    d.add(callout([`${L(locale, "LUNAS", "PAID")} - ${longDate(String(input.paidAt))}${isBlank(input.paidRef) ? "" : ` / ${String(input.paidRef)}`}`]));
  }

  d.add(spacer(4));
  d.add(closingBlock(input, locale));
  return d;
}
