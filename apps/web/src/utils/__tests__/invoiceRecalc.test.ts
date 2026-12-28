import { describe, expect, it } from "vitest";
import { invoiceRecalc } from "../sb";

/* Angka sintetis, sama dengan services/api/src/__tests__/invoiceMath.test.ts. */
describe("invoiceRecalc: edit nominal invoice yang sudah ada", () => {
  it("rumus sama dengan server", () => {
    const m = invoiceRecalc({ ppnRate: 12, pphRate: 2 }, 1_250_000_123, 840_000_077);
    expect(m.total).toBe(2_090_000_200);
    expect(m.dpp).toBe(1_915_833_517);
    expect(m.ppn).toBe(229_900_022);
    expect(m.pph).toBe(25_000_002);
    expect(m.grand).toBe(2_294_900_220);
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
