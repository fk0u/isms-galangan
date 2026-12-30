// Revisi CTO 30 Des: barang keluar tersambung ke kapal master (data sintetis).
import { describe, expect, it } from "vitest";
import { vesselByName, vesselOfMovement } from "../materialUsage";

const vessels = [{ id: "V-T1", name: "TB Uji Satu" }, { id: "V-T2", name: "BG Uji Dua" }];

describe("vesselOfMovement", () => {
  it("memakai vesselId tersimpan lebih dulu", () => {
    expect(vesselOfMovement({ id: "M-1", vesselId: "V-T2", purpose: "TB UJI SATU" }, vessels)?.id).toBe("V-T2");
  });
  it("mencocokkan nama kapal/purpose tanpa peduli huruf & tanda baca", () => {
    expect(vesselOfMovement({ id: "M-2", purpose: "tb. uji satu" }, vessels)?.id).toBe("V-T1");
    expect(vesselOfMovement({ id: "M-3", vessel: "BG UJI DUA" }, vessels)?.id).toBe("V-T2");
  });
  it("purpose bukan kapal tetap tanpa tautan", () => {
    expect(vesselOfMovement({ id: "M-4", purpose: "BUBUT" }, vessels)).toBeUndefined();
    expect(vesselByName("", vessels)).toBeUndefined();
  });
});
