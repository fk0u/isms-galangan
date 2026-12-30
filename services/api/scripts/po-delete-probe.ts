/* po-delete-probe.ts — revisi CTO 30 Des: hapus PO (Kecil) aman untuk stok & hutang.
 * - PO Diajukan bisa dihapus.
 * - PO Disetujui bisa dihapus; invoice PO yang masih Menunggu ikut terhapus.
 * - Invoice sudah disetujui Keuangan / barang sudah masuk / ada mutasi stok → 409
 *   dan tidak ada yang terhapus (transaksi di-rollback).
 * - Viewer tidak bisa menghapus. Data sintetis, dibersihkan di akhir. */
import { buildApp } from "../src/app.js";
import { signToken } from "../src/auth.js";
import { q, exec, closeDb } from "../src/db.js";
import { poDeleteBlocker } from "../src/domainGuards.js";

async function main(): Promise<void> {
  console.log("=== ISMS PO Delete Probe (R30D) ===");
  const app = await buildApp();
  let passed = 0;
  let total = 0;
  const assert = (name: string, cond: boolean, detail = ""): void => {
    total += 1;
    if (cond) { passed += 1; console.log(`[PASS] ${name}`); } else { console.error(`[FAIL] ${name} ${detail}`); process.exitCode = 1; }
  };
  const tokenFor = async (role: string): Promise<string> => {
    const u = (await q<{ id: string; username: string; role: string; token_version: number }>(
      "SELECT id, username, role, token_version FROM users WHERE role = ? LIMIT 1", [role],
    ))[0];
    if (!u) throw new Error(`Butuh akun ${role} hasil seed (npm run seed)`);
    return signToken({ id: u.id, username: u.username, role: u.role, branch: "SEMUA", v: u.token_version ?? 0 });
  };
  const dir = await tokenFor("direktur");
  const viewer = await tokenFor("viewer");
  const auth = (t: string) => ({ authorization: `Bearer ${t}` });

  const tag = Date.now().toString(36).toUpperCase();
  const itemId = `STK-PDEL${tag}`;
  const poIds: string[] = [];
  const movementId = `M-PDEL${tag}`;
  await exec("INSERT INTO inventory (id, branch, data, updated_at) VALUES (?, ?, ?, ?)", [
    itemId, "Samarinda", JSON.stringify({ name: `Probe Baut ${tag}`, unit: "pcs", stock: 0, cost: 1000 }), new Date().toISOString(),
  ]);

  const createSmall = async (extra: Record<string, unknown> = {}): Promise<string> => {
    const res = await app.inject({ method: "POST", url: "/api/purchaseOrders", headers: auth(dir), payload: { data: {
      poType: "Kecil", item: `Probe Baut ${tag}`, itemId, requester: "Probe Workshop", vendor: "Workshop Internal",
      req: "-", amount: 0, qty: 2, unit: "pcs", receivedQty: 0, returnedQty: 0, status: "Diajukan",
      date: "2026-12-01", eta: "2026-12-05", tujuan: "stok", project: "-", vessel: "", warehouse: "Gudang Probe",
      nota: "", notaUrl: "", buktiUrl: "", docNo: `99/PO-PRB/${tag}`,
      lines: [{ name: `Probe Baut ${tag}`, itemId, qty: 2, unit: "pcs", price: 0 }], ...extra,
    } } });
    const id = (res.json().data as { id?: string } | undefined)?.id ?? "";
    if (!id) throw new Error(`Gagal membuat PO probe: ${res.body}`);
    poIds.push(id);
    return id;
  };
  const approve = (id: string) => app.inject({ method: "PATCH", url: `/api/purchaseOrders/${id}`, headers: auth(dir), payload: { data: { status: "Disetujui" } } });
  const del = (id: string, t = dir) => app.inject({ method: "DELETE", url: `/api/purchaseOrders/${id}`, headers: auth(t) });
  const poExists = async (id: string) => (await q<{ id: string }>("SELECT id FROM purchaseOrders WHERE id = ?", [id])).length === 1;
  const apOf = async (poId: string) => (await q<{ id: string; data: string }>("SELECT id, data FROM payables WHERE json_extract(data, '$.poId') = ?", [poId]))
    .map((r) => ({ id: r.id, data: JSON.parse(r.data) as Record<string, unknown> }));

  try {
    // Aturan murni.
    const none = { movementCount: 0, payables: [], journalCount: 0 };
    assert("aturan: Diajukan tanpa barang → boleh", poDeleteBlocker("PO-X", { status: "Diajukan" }, none) === null);
    assert("aturan: Dikirim → ditolak", poDeleteBlocker("PO-X", { status: "Dikirim" }, none) !== null);
    assert("aturan: receivedQty > 0 → ditolak", poDeleteBlocker("PO-X", { status: "Disetujui", receivedQty: 1 }, none) !== null);
    assert("aturan: invoice Menunggu belum dibayar → boleh",
      poDeleteBlocker("PO-X", { status: "Disetujui" }, { ...none, payables: [{ id: "AP-1", persetujuan: "Menunggu", pay1: 0, pay2: 0, st: "Belum Dibayar" }] }) === null);
    assert("aturan: invoice disetujui → ditolak",
      poDeleteBlocker("PO-X", { status: "Disetujui" }, { ...none, payables: [{ id: "AP-1", persetujuan: "Disetujui" }] }) !== null);
    assert("aturan: ada jurnal → ditolak", poDeleteBlocker("PO-X", { status: "Disetujui" }, { ...none, journalCount: 1 }) !== null);

    // 1. PO Kecil Diajukan → terhapus.
    const p1 = await createSmall();
    const denied = await del(p1, viewer);
    assert("viewer hapus PO → 403", denied.statusCode === 403, denied.body);
    const r1 = await del(p1);
    assert("hapus PO Kecil Diajukan → 200 dan hilang", r1.statusCode === 200 && !(await poExists(p1)), r1.body);

    // 2. PO Kecil Disetujui (invoice 0 Menunggu) → PO & invoice terhapus.
    const p2 = await createSmall();
    await approve(p2);
    const ap2 = await apOf(p2);
    assert("PO Kecil Disetujui punya invoice Menunggu", ap2.length === 1 && ap2[0]?.data.persetujuan === "Menunggu", JSON.stringify(ap2));
    const r2 = await del(p2);
    assert("hapus PO Kecil Disetujui → 200", r2.statusCode === 200 && !(await poExists(p2)), r2.body);
    assert("invoice PO yang masih Menunggu ikut terhapus", (await apOf(p2)).length === 0);
    const apAudit = ap2[0] ? await q<{ id: string }>("SELECT id FROM audit_log WHERE table_name = 'payables' AND row_id = ? AND action = 'delete'", [ap2[0].id]) : [];
    assert("hapus invoice tercatat di audit log", apAudit.length === 1);

    // 3. Invoice sudah disetujui Keuangan → 409, PO & invoice tetap.
    const p3 = await createSmall();
    await approve(p3);
    const ap3 = (await apOf(p3))[0];
    if (ap3) {
      await exec("UPDATE payables SET data = ? WHERE id = ?", [JSON.stringify({ ...ap3.data, persetujuan: "Disetujui", amt: 5000 }), ap3.id]);
    }
    const r3 = await del(p3);
    assert("invoice disetujui → hapus PO 409", r3.statusCode === 409 && (await poExists(p3)) && (await apOf(p3)).length === 1, r3.body);

    // 4. Barang sudah diterima → 409.
    const p4 = await createSmall({ status: "Diterima", receivedQty: 2 });
    const r4 = await del(p4);
    assert("PO sudah terima barang → 409", r4.statusCode === 409 && (await poExists(p4)), r4.body);

    // 5. Ada mutasi stok yang merujuk PO (status masih Disetujui) → 409, rollback utuh.
    const p5 = await createSmall();
    await approve(p5);
    await exec("INSERT INTO movements (id, branch, data, updated_at) VALUES (?, ?, ?, ?)", [
      movementId, "Samarinda", JSON.stringify({ item: `Probe Baut ${tag}`, itemId, type: "Penerimaan", qty: 1, by: p5, tone: "in", ref: { poId: p5 } }), new Date().toISOString(),
    ]);
    const r5 = await del(p5);
    assert("PO dengan mutasi stok → 409, PO & invoice tidak terhapus", r5.statusCode === 409 && (await poExists(p5)) && (await apOf(p5)).length === 1, r5.body);
  } finally {
    for (const id of poIds) {
      for (const ap of await apOf(id)) {
        await exec("DELETE FROM payables WHERE id = ?", [ap.id]);
        await exec("DELETE FROM audit_log WHERE row_id = ?", [ap.id]);
      }
      await exec("DELETE FROM purchaseOrders WHERE id = ?", [id]);
      await exec("DELETE FROM audit_log WHERE row_id = ?", [id]);
      await exec("DELETE FROM documents WHERE id = ?", [`DOC-${id}`]);
    }
    await exec("DELETE FROM movements WHERE id = ?", [movementId]);
    await exec("DELETE FROM inventory WHERE id = ?", [itemId]);
    await app.close();
    await closeDb();
  }
  console.log(`\n${passed}/${total} lulus`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
