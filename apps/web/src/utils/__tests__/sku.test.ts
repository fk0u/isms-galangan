import { describe, expect, it } from "vitest";
import { nextSku, parseSku } from "../sku";

describe("nextSku: SKU material otomatis (revisi CTO 29 Des)", () => {
  it("lanjut dari nomor tertinggi pola terbanyak, lebar digit dipertahankan", () => {
    expect(nextSku(["MAT-0001", "MAT-0007", "MAT-0003", "AH36-15"])).toBe("MAT-0008");
  });
  it("data kosong mulai dari MAT-0001", () => {
    expect(nextSku([])).toBe("MAT-0001");
    expect(nextSku(["", "TANPA-ANGKA"])).toBe("MAT-0001");
  });
  it("lebar digit ikut nomor terpanjang (MAT-9999 -> MAT-10000)", () => {
    expect(nextSku(["MAT-9998", "MAT-9999"])).toBe("MAT-10000");
  });
  it("tidak pernah memberi kode yang sudah dipakai (beda huruf besar/kecil juga)", () => {
    expect(nextSku(["MAT-0001", "MAT-0002", "mat-0003x", "MAT-0003@Gudang B"])).toBe("MAT-0004");
  });
  it("sufiks lokasi lama @gudang diabaikan", () => {
    expect(parseSku("MAT-0012@Gudang Baja A")).toEqual({ prefix: "MAT-", num: 12, width: 4 });
  });
  it("seri sama banyak: pilih yang nomornya tertinggi", () => {
    expect(nextSku(["A-1", "A-2", "B-10", "B-11"])).toBe("B-12");
  });
});
