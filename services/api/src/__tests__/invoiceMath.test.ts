import { describe, expect, it } from "vitest";
import { changesInvoiceMoney, guessLineKategori, invoiceMath, invoiceMoneyPatch } from "../invoiceMath.js";

/* Angka sintetis dengan pecahan di setiap langkah pembulatan (DPP, PPN, PPh),
   supaya rumus yang bergeser satu rupiah pun membuat test ini jatuh. */
const CONTOH = { jasa: 1_250_000_123, material: 840_000_077 };

describe("invoiceMath: rumus RawData (TOTAL, DPP 11/12, PPN, PPh 23)", () => {
  it("TOTAL, DPP 11/12, PPN 12%, PPh 23 2% jasa, GRAND TOTAL", () => {
    const m = invoiceMath({ ...CONTOH, ppnRate: 12, pphRate: 2, skdt: false, dpApplied: 0, retentionPct: 0 });
    expect(m.total).toBe(2_090_000_200);
    expect(m.dpp).toBe(1_915_833_517);
    expect(m.ppn).toBe(229_900_022);
    expect(m.pph).toBe(25_000_002);
    expect(m.grand).toBe(2_294_900_220);
  });
  it("SKDT: PPN 0, DPP tetap 11/12", () => {
    const m = invoiceMath({ ...CONTOH, ppnRate: 12, pphRate: 2, skdt: true, dpApplied: 0, retentionPct: 0 });
    expect(m.ppn).toBe(0);
    expect(m.dpp).toBe(1_915_833_517);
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
    expect(r.data.ppnAmt).toBe(229_900_022);
    expect(r.data.grandTotal).toBe(2_294_900_220);
  });

  it("tanpa baris: memakai jasaTotal/matTotal", () => {
    const r = invoiceMoneyPatch(base, { ...base, jasaTotal: CONTOH.jasa, matTotal: CONTOH.material });
    if ("error" in r) throw new Error(r.error);
    expect(r.data.amount).toBe(2_090_000_200);
  });

  it("menolak invoice Lunas dan Dihapusbukukan", () => {
    for (const status of ["Lunas", "Dihapusbukukan"]) {
      const r = invoiceMoneyPatch({ ...base, status }, { ...base, status, jasaTotal: 5 });
      expect("error" in r && r.status).toBe(409);
    }
  });

  it("tagihan tanpa dasar jasa/material dibiarkan apa adanya", () => {
    const legacy = { amount: 100 };
    const r = invoiceMoneyPatch(legacy, { amount: 200 });
    expect("data" in r && r.data.amount).toBe(200);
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

describe("persetujuan ulang (setting REAPPROVE_INVOICE_INCREASE)", () => {
  const approved = { status: "Disetujui", ppnRate: 12, pphRate: 2, skdt: false, dpApplied: 0, retentionPct: 0, jasaTotal: 1_000_000, matTotal: 0, grandTotal: 1_100_000, directorApproved: true, directorName: "Direktur Contoh" };

  it("mati (default): status tidak berubah walau nominal naik", () => {
    const r = invoiceMoneyPatch(approved, { ...approved, jasaTotal: 2_000_000 });
    if ("error" in r) throw new Error(r.error);
    expect(r.data.status).toBe("Disetujui");
    expect(r.data.directorApproved).toBe(true);
  });

  it("nyala: nominal naik mengembalikan ke Diajukan dan menghapus persetujuan direktur", () => {
    const r = invoiceMoneyPatch(approved, { ...approved, jasaTotal: 2_000_000 }, { reapproveOnIncrease: true, now: "2026-12-28T00:00:00.000Z" });
    if ("error" in r) throw new Error(r.error);
    expect(r.data.status).toBe("Diajukan");
    expect(r.data.directorApproved).toBe(false);
    expect(r.data.reapprovalFrom).toEqual({ status: "Disetujui", grandTotal: 1_100_000 });
  });

  it("nyala: nominal turun atau invoice masih Draft tidak perlu persetujuan ulang", () => {
    const turun = invoiceMoneyPatch(approved, { ...approved, jasaTotal: 500_000 }, { reapproveOnIncrease: true });
    expect("data" in turun && turun.data.status).toBe("Disetujui");
    const draft = { ...approved, status: "Draft" };
    const naik = invoiceMoneyPatch(draft, { ...draft, jasaTotal: 2_000_000 }, { reapproveOnIncrease: true });
    expect("data" in naik && naik.data.status).toBe("Draft");
  });
});

describe("revisi CTO 29 Des: PPh 23 hanya dari baris Jasa", () => {
  const baseDraft = { status: "Draft", ppnRate: 12, pphRate: 2, skdt: false, dpApplied: 0, retentionPct: 0, jasaTotal: 1, matTotal: 0, grandTotal: 1 };
  it("baris material berkategori Material: PPh dari jasa saja (angka sintetis)", () => {
    const lines = [
      { desc: "Rincian Biaya Jasa Docking & Repair BG CONTOH 01", kategori: "Jasa", amount: 100_000_123 },
      { desc: "Rincian Biaya Material Docking & Repair BG CONTOH 01", kategori: "Material", amount: 80_000_077 },
    ];
    const r = invoiceMoneyPatch(baseDraft, { ...baseDraft, lines });
    if ("error" in r) throw new Error(r.error);
    expect(r.data.jasaTotal).toBe(100_000_123);
    expect(r.data.matTotal).toBe(80_000_077);
    expect(r.data.dpp).toBe(165_000_183);
    expect(r.data.ppnAmt).toBe(19_800_022);
    expect(r.data.pphAmt).toBe(2_000_002);
    expect(r.data.grandTotal).toBe(197_800_220);
    // Bug yang dilaporkan: baris material tersimpan Jasa -> PPh 2% x TOTAL.
    const salah = invoiceMoneyPatch(baseDraft, { ...baseDraft, lines: lines.map((l) => ({ ...l, kategori: "Jasa" })) });
    if ("error" in salah) throw new Error(salah.error);
    expect(salah.data.pphAmt).toBe(3_600_004);
  });
  it("guessLineKategori: jasa menang, material/bahan = Material, lainnya null", () => {
    expect(guessLineKategori("Rincian Biaya Material Docking")).toBe("Material");
    expect(guessLineKategori("Jasa pasang material")).toBe("Jasa");
    expect(guessLineKategori("Docking & Repair")).toBeNull();
  });
});
