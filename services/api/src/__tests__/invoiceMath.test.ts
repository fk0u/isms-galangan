import { describe, expect, it } from "vitest";
import { changesInvoiceMoney, invoiceMath, invoiceMoneyPatch } from "../invoiceMath.js";

/* Angka dari contoh format invoice klien (revisi CTO 28 Des). Kalau rumus di
   server bergeser satu rupiah pun, test ini jatuh. */
const CONTOH = { jasa: 1_530_158_128, material: 1_535_089_224 };

describe("invoiceMath: rumus RawData sama dengan contoh invoice klien", () => {
  it("TOTAL, DPP 11/12, PPN 12%, PPh 23 2% jasa, GRAND TOTAL", () => {
    const m = invoiceMath({ ...CONTOH, ppnRate: 12, pphRate: 2, skdt: false, dpApplied: 0, retentionPct: 0 });
    expect(m.total).toBe(3_065_247_352);
    expect(m.dpp).toBe(2_809_810_073);
    expect(m.ppn).toBe(337_177_209);
    expect(m.pph).toBe(30_603_163);
    expect(m.grand).toBe(3_371_821_398);
  });
  it("SKDT: PPN 0, DPP tetap 11/12", () => {
    const m = invoiceMath({ ...CONTOH, ppnRate: 12, pphRate: 2, skdt: true, dpApplied: 0, retentionPct: 0 });
    expect(m.ppn).toBe(0);
    expect(m.dpp).toBe(2_809_810_073);
  });
  it("tagihan tanpa PPN dari awal (ppnRate 0): DPP = TOTAL", () => {
    const m = invoiceMath({ jasa: 1000, material: 200, ppnRate: 0, pphRate: 0, skdt: false, dpApplied: 0, retentionPct: 0 });
    expect(m.dpp).toBe(1200);
    expect(m.grand).toBe(1200);
  });
});

describe("invoiceMoneyPatch", () => {
  const base = { status: "Draft", ppnRate: 12, pphRate: 2, skdt: false, dpApplied: 0, retentionPct: 0, jasaTotal: 1, matTotal: 1, grandTotal: 1 };

  it("menghitung ulang dari baris rincian dan mengabaikan pajak kiriman klien", () => {
    const merged = {
      ...base,
      lines: [
        { desc: "Rincian Jasa", kategori: "Jasa", amount: CONTOH.jasa },
        { desc: "Rincian Material", kategori: "Material", amount: CONTOH.material },
      ],
      ppnAmt: 1, grandTotal: 999,
    };
    const r = invoiceMoneyPatch(base, merged);
    if ("error" in r) throw new Error(r.error);
    expect(r.data.jasaTotal).toBe(CONTOH.jasa);
    expect(r.data.matTotal).toBe(CONTOH.material);
    expect(r.data.ppnAmt).toBe(337_177_209);
    expect(r.data.grandTotal).toBe(3_371_821_398);
  });

  it("tanpa baris: memakai jasaTotal/matTotal", () => {
    const r = invoiceMoneyPatch(base, { ...base, jasaTotal: CONTOH.jasa, matTotal: CONTOH.material });
    if ("error" in r) throw new Error(r.error);
    expect(r.data.amount).toBe(3_065_247_352);
  });

  it("menolak invoice Lunas dan Dihapusbukukan", () => {
    for (const status of ["Lunas", "Dihapusbukukan"]) {
      const r = invoiceMoneyPatch({ ...base, status }, { ...base, status, jasaTotal: 5 });
      expect("error" in r && r.status).toBe(409);
    }
  });

  it("menolak nilai negatif, uraian kosong, dan total 0", () => {
    expect("error" in invoiceMoneyPatch(base, { ...base, jasaTotal: -1, matTotal: 0 })).toBe(true);
    expect("error" in invoiceMoneyPatch(base, { ...base, lines: [{ desc: "", kategori: "Jasa", amount: 10 }] })).toBe(true);
    expect("error" in invoiceMoneyPatch(base, { ...base, jasaTotal: 0, matTotal: 0 })).toBe(true);
  });

  it("retensi nominal invoice impor (tanpa persen) tidak hilang", () => {
    const old = { ...base, retentionPct: undefined, retentionAmt: 50_000 };
    const r = invoiceMoneyPatch(old, { ...old, jasaTotal: 1_000_000, matTotal: 0 });
    if ("error" in r) throw new Error(r.error);
    expect(r.data.retentionAmt).toBe(50_000);
  });
});

describe("changesInvoiceMoney", () => {
  it("PATCH baris utuh tanpa perubahan nominal tidak dihitung ulang", () => {
    const row = { status: "Lunas", jasaTotal: 10, lines: [{ desc: "a", amount: 10 }] };
    expect(changesInvoiceMoney(row, { ...row, retentionStatus: "Released" })).toBe(false);
    expect(changesInvoiceMoney(row, { status: "Lunas" })).toBe(false);
    expect(changesInvoiceMoney(row, { jasaTotal: 11 })).toBe(true);
  });
});
