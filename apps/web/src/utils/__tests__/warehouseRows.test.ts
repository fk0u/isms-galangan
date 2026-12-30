// Revisi CTO 30 Des: tab Pergerakan Barang Masuk/Keluar = kolom Excel Warehouse Report (data sintetis).
import { describe, expect, it } from "vitest";
import { inRowOf, isInRow, isOutRow, outRowOf, warehouseRowContext } from "../warehouseReport";

const ctx = warehouseRowContext(
  [{ id: "STK-T1", sku: "BRG-T01", name: "BAUT UJI", unit: "pcs" }],
  [{ id: "VND-T1", code: "S-T01", name: "CV Pemasok Uji" }],
);

describe("baris Warehouse Report", () => {
  it("Barang Masuk: kode barang, kode supplier dari master vendor, QTY = satuan, total", () => {
    const r = inRowOf({ id: "M-T1", type: "Penerimaan", itemId: "STK-T1", item: "BAUT UJI", date: "2026-02-01", qty: 10, supplier: "CV Pemasok Uji", priceExcl: 1000, tax: 1100 }, ctx);
    expect(r).toMatchObject({ kodeBarang: "BRG-T01", kodeSupplier: "S-T01", namaSupplier: "CV Pemasok Uji", jumlah: 10, satuan: "PCS", harga: 1000, pajak: 1100, total: 11100 });
  });
  it("Barang Keluar: purpose & PIC", () => {
    const r = outRowOf({ id: "M-T2", type: "Pengeluaran", itemId: "STK-T1", item: "BAUT UJI", date: "2026-02-02", qty: 3, purpose: "TB UJI 01", pic: "PIC UJI" }, ctx);
    expect(r).toMatchObject({ purpose: "TB UJI 01", kodeBarang: "BRG-T01", jumlah: 3, satuan: "PCS", pic: "PIC UJI" });
  });
  it("pemilahan tipe mutasi termasuk nama lama, opname/transfer tidak ikut", () => {
    expect(isInRow({ id: "a", type: "Barang Masuk" })).toBe(true);
    expect(isOutRow({ id: "b", type: "Barang Keluar" })).toBe(true);
    expect(isInRow({ id: "c", type: "Selisih Opname" }) || isOutRow({ id: "c", type: "Transfer" })).toBe(false);
  });
});
