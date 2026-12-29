import { describe, expect, it } from "vitest";
import { guessLineKategori, mismatchedKategoriLines, sbInvoiceMath } from "../sb";

describe("guessLineKategori: kategori baris invoice dari uraian (revisi CTO 29 Des)", () => {
  it("uraian material/bahan = Material", () => {
    expect(guessLineKategori("Rincian Biaya Material Docking & Repair BG CONTOH 01")).toBe("Material");
    expect(guessLineKategori("Bahan plat 12mm")).toBe("Material");
  });
  it("kata jasa menang", () => {
    expect(guessLineKategori("Rincian Biaya Jasa Docking & Repair")).toBe("Jasa");
    expect(guessLineKategori("Jasa pasang material")).toBe("Jasa");
  });
  it("tanpa kata kunci: null (pilihan pengguna dipakai)", () => {
    expect(guessLineKategori("Docking & Repair")).toBeNull();
    expect(guessLineKategori("Materialistis")).toBeNull();
  });
  it("menandai baris material yang tersimpan sebagai Jasa", () => {
    const lines = [
      { desc: "Rincian Biaya Jasa Docking", kategori: "Jasa" },
      { desc: "Rincian Biaya Material Docking", kategori: "Jasa" },
      { desc: "Rincian Biaya Material Docking", kategori: "Material" },
      { desc: "Docking", kategori: "" },
    ];
    expect(mismatchedKategoriLines(lines)).toEqual([lines[1]]);
  });
});

describe("invoice jasa + material setelah kategori benar (angka sintetis)", () => {
  it("PPh 23 = 2% x nilai jasa, PPN tetap dari TOTAL", () => {
    const m = sbInvoiceMath({ jasa: 100_000_123, material: 80_000_077, ppnRate: 12, pphRate: 2 });
    expect(m.total).toBe(180_000_200);
    expect(m.dpp).toBe(165_000_183);
    expect(m.ppn).toBe(19_800_022);
    expect(m.pph).toBe(2_000_002);
    expect(m.grand).toBe(197_800_220);
  });
});
