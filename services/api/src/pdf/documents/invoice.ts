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
import { paragraph, table, callout, spacer, drawText, drawLine, textWidth, type Block } from "../blocks.js";
import { wrap } from "../measure.js";
import { COLOR, STROKE, TYPE } from "../theme.js";
import { companyKop, docTitle, longDate, money, KOP, L, type Locale } from "./shared.js";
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
            mid(`${input.city || "Samarinda"}, ${longDate(input.tanggal)}`, y + base, "regular");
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

export function invoiceDoc(input: InvoiceInput, opts: DocOptions = {}): Document {
  const locale = input.locale ?? "id";
  const d = new Document({
    title: `Invoice ${input.no}`,
    subject: `Invoice - ${input.no}`,
    ...opts,
  });

  d.add(companyKop());
  d.add(docTitle({ title: "INVOICE", ref: `${L(locale, "Nomor", "Number")} : ${input.no}` }));

  const line = (text: string, font: "regular" | "bold" | "italic" = "regular"): void => {
    d.add(paragraph({ text, font, size: 9.5 }));
  };
  line(L(locale, "Kepada Yth,", "To:"));
  line(input.client, "bold");
  if (!isBlank(input.attn)) line(`ATTN : ${String(input.attn)}`);
  line(L(locale, "di Tempat", ""));
  d.add(spacer(2));

  // Baris kapal selalu ada (K17-FIN-03): penanda jelas bila memang tidak ada kapal, bukan hilang.
  const kapal = isBlank(input.vessel) ? L(locale, "(tanpa kapal)", "(no vessel)") : String(input.vessel);
  line(L(locale, "Dengan Hormat,", "Dear Sir/Madam,"), "italic");
  /* Kalimatnya netral (tidak menyebut "telah selesai"): invoice yang sama juga
     dipakai untuk uang muka dan progres, saat pekerjaan memang belum selesai. */
  line(
    L(
      locale,
      `Sehubungan dengan kegiatan docking/undocking & repair ${kapal} di PT. Syukur Bersaudara, maka dengan ini kami memohon pembayaran tagihan perbaikan kapal berikut rinciannya:`,
      `In connection with the docking/undocking & repair of ${kapal} at PT. Syukur Bersaudara, we hereby request payment of the ship repair charges detailed below:`,
    ),
    "italic",
  );
  const refs = [
    isBlank(input.billingType) ? "" : `${L(locale, "Jenis tagihan", "Billing type")}: ${String(input.billingType)}`,
    isBlank(input.milestoneRef) ? "" : `${L(locale, "Referensi", "Reference")}: ${String(input.milestoneRef)}`,
    isBlank(input.due) ? "" : `${L(locale, "Jatuh tempo", "Due date")}: ${longDate(input.due)}`,
  ].filter((t) => t !== "");
  if (refs.length > 0) d.add(paragraph({ text: refs.join("  |  "), size: 8.5, color: COLOR.steel }));
  d.add(spacer(1));

  /* Baris rincian. Invoice impor tidak punya `lines`, jadi agregat
     jasa/material-nya diturunkan jadi dua baris supaya dokumen tetap
     bisa diperiksa tanpa melihat aplikasi. */
  const detail =
    input.lines.length > 0
      ? input.lines.map((l) => ({ desc: l.desc, amount: lineAmount(l) }))
      : [
          { desc: L(locale, `Rincian Biaya Jasa ${kapal}`, `Service charges ${kapal}`), amount: input.jasaTotal },
          { desc: L(locale, `Rincian Biaya Material ${kapal}`, `Material charges ${kapal}`), amount: input.matTotal },
        ].filter((l) => l.amount > 0);

  const total = input.jasaTotal + input.matTotal > 0 ? input.jasaTotal + input.matTotal : input.amount;
  if (detail.length === 0) {
    /* Tidak ada rincian DAN tidak ada agregat. Dicetak apa adanya - dokumen
       kosong lebih jujur daripada dokumen yang terlihat lengkap. */
    d.add(callout([L(locale, "Invoice ini tidak memiliki rincian: baik baris pekerjaan maupun nilai jasa/material.", "This invoice has no line items and no service/material totals.")]));
  }

  /* Satu tabel dua kolom: rincian lalu Total, pajak, Grand Total. Subtotal
     Jasa/Material sengaja tidak dicetak (revisi klien 22 Des). */
  const desimal = [total, input.dpp, input.ppnAmt, input.pphAmt, input.neto, ...detail.map((l) => l.amount)]
    .some((n) => Math.abs(n - Math.round(n)) >= 0.005) ? 2 : 0;
  const rp = (n: number): string => money(n, desimal);
  const rows: string[][] = detail.map((l) => [l.desc, rp(l.amount)]);
  rows.push([L(locale, "TOTAL", "TOTAL"), rp(total)]);
  /* SKDT berarti tanpa PPN - angka 0 tetap dicetak apa adanya supaya tidak
     disangka terlewat. DPP = 11/12 x total. */
  rows.push([L(locale, "DPP (11/12 x Total)", "Tax base (11/12 x Total)"), rp(input.dpp)]);
  if (input.ppnAmt > 0 || input.ppnRate > 0) rows.push([`PPN ${input.ppnRate}%${input.skdt ? " (SKDT)" : ""}`, rp(input.ppnAmt)]);
  if (input.pphAmt > 0) rows.push([`PPh ${input.pphRate}% ${L(locale, "(dari jasa)", "(on services)")}`, rp(-input.pphAmt)]);
  if (input.dpApplied > 0) {
    const ref = isBlank(input.dpRef) ? "" : ` (${String(input.dpRef)})`;
    rows.push([`${L(locale, "Potongan uang muka", "Down payment deducted")}${ref}`, rp(-input.dpApplied)]);
  }
  /* Retensi hanya baris pengurang bila memang ikut mengurangi neto (neto dari
     amount - retensi); bila ada grandTotal, retensinya sekadar keterangan. */
  const retensiMemotong = input.retentionAmt > 0 && !(input.grandTotal > 0);
  if (retensiMemotong) rows.push([L(locale, "Retensi ditahan", "Retention withheld"), rp(-input.retentionAmt)]);
  rows.push(["GRAND TOTAL", rp(input.neto)]);
  d.add(
    table({
      head: [L(locale, "Uraian", "Description"), L(locale, "Jumlah (Rp)", "Amount (Rp)")],
      widths: ["auto", 48],
      align: ["left", "right"],
      rows,
      totalRow: rows.length - 1,
      labelCol: 0,
      zebra: false,
      fontSize: 9.5,
    }),
  );
  d.add(spacer(2));
  d.add(paragraph({ text: `${L(locale, "Terbilang", "In words")} : # ${terbilangInvoice(input.neto)} #`, font: "italic", size: 9.5 }));

  if (input.retentionAmt > 0 && !retensiMemotong) {
    d.add(paragraph({ text: `${L(locale, "Retensi ditahan", "Retention withheld")}: Rp ${rp(input.retentionAmt)}`, size: 8.5, color: COLOR.steel }));
  }
  if (!isBlank(input.paidAt)) {
    d.add(spacer(1));
    d.add(callout([`${L(locale, "LUNAS", "PAID")} - ${longDate(String(input.paidAt))}${isBlank(input.paidRef) ? "" : ` / ${String(input.paidRef)}`}`]));
  }

  d.add(closingBlock(input, locale));
  return d;
}
