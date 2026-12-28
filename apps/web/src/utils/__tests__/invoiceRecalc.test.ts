import { describe, expect, it } from "vitest";
import { invoiceRecalc } from "../sb";

/* Angka dari contoh format invoice klien (revisi CTO 28 Des). Harus sama
   dengan services/api/src/__tests__/invoiceMath.test.ts. */
describe("invoiceRecalc: edit nominal invoice yang sudah ada", () => {
  it("cocok dengan contoh invoice klien", () => {
    const m = invoiceRecalc({ ppnRate: 12, pphRate: 2 }, 1_530_158_128, 1_535_089_224);
    expect(m.total).toBe(3_065_247_352);
    expect(m.dpp).toBe(2_809_810_073);
    expect(m.ppn).toBe(337_177_209);
    expect(m.pph).toBe(30_603_163);
    expect(m.grand).toBe(3_371_821_398);
  });
  it("memakai tarif dan potongan yang tersimpan di invoice", () => {
    const m = invoiceRecalc({ ppnRate: 12, pphRate: 2, skdt: true, dpApplied: 100, retentionPct: 5 }, 10_000, 0);
    expect(m.ppn).toBe(0);
    expect(m.retentionAmt).toBe(500);
    expect(m.grand).toBe(10_000 - 200 - 100 - 500);
  });
  it("tagihan tanpa PPN (ppnRate 0) tetap DPP = TOTAL", () => {
    const m = invoiceRecalc({ ppnRate: 0, pphRate: 0 }, 1000, 200);
    expect(m.dpp).toBe(1200);
    expect(m.grand).toBe(1200);
  });
  it("retensi nominal invoice impor dipertahankan", () => {
    expect(invoiceRecalc({ retentionAmt: 50_000 }, 1_000_000, 0).retentionAmt).toBe(50_000);
  });
});
