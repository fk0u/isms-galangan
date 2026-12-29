import { describe, expect, it } from "vitest";
import { nextSku, withSkuLock } from "../inventorySku.js";

describe("inventorySku: SKU material otomatis (revisi CTO 29 Des)", () => {
  it("lanjut dari pola terbanyak", () => {
    expect(nextSku(["MAT-0001", "MAT-0562", "AH36-15"])).toBe("MAT-0563");
    expect(nextSku([])).toBe("MAT-0001");
  });
  it("alokasi bersamaan dijalankan berurutan sehingga nomor tidak bentrok", async () => {
    const store: string[] = ["MAT-0001"];
    const tick = () => new Promise((r) => setTimeout(r, 5));
    const create = () => withSkuLock(async () => {
      const sku = nextSku(store);
      await tick(); // jeda antara baca dan tulis, seperti INSERT ke DB
      store.push(sku);
      return sku;
    });
    const got = await Promise.all([create(), create(), create()]);
    expect(new Set(got).size).toBe(3);
    expect(got.sort()).toEqual(["MAT-0002", "MAT-0003", "MAT-0004"]);
  });
  it("kegagalan satu alokasi tidak menghentikan antrean", async () => {
    await expect(withSkuLock(async () => { throw new Error("x"); })).rejects.toThrow("x");
    await expect(withSkuLock(async () => "ok")).resolves.toBe("ok");
  });
});
