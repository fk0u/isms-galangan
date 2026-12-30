// Revisi CTO 30 Des: kolom Nama Kapal di tab Pergerakan (data sintetis).
import { describe, expect, it } from "vitest";
import { movementVessel } from "../warehouse";

const look = {
  vessels: [{ id: "V-T1", name: "TB Uji Satu" }],
  projects: [{ id: "PRJ-T1", vessel: "TB Uji Dua" }],
  purchaseOrders: [{ id: "PO-T1", vessel: "BG Uji Tiga" }, { id: "PO-T2", vessel: "" }],
};

describe("movementVessel", () => {
  it("mengutamakan kapal yang tercatat di baris mutasi", () => {
    expect(movementVessel({ id: "M-1", vessel: "TB Langsung", vesselId: "V-T1" }, look)).toBe("TB Langsung");
  });
  it("mencari lewat id kapal, proyek, lalu PO", () => {
    expect(movementVessel({ id: "M-2", vesselId: "V-T1" }, look)).toBe("TB Uji Satu");
    expect(movementVessel({ id: "M-3", ref: { projectId: "PRJ-T1" } }, look)).toBe("TB Uji Dua");
    expect(movementVessel({ id: "M-4", ref: { poId: "PO-T1" } }, look)).toBe("BG Uji Tiga");
    expect(movementVessel({ id: "M-5", po: "PO-T1 / 01/PO-UJI/2026" }, look)).toBe("BG Uji Tiga");
  });
  it("kosong bila mutasi bukan untuk kapal", () => {
    expect(movementVessel({ id: "M-6", type: "Transfer", fromWh: "Gudang A", toWh: "Gudang B" }, look)).toBe("");
    expect(movementVessel({ id: "M-7", ref: { poId: "PO-T2" } }, look)).toBe("");
  });
});
