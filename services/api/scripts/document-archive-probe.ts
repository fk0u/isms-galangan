/* document-archive-probe.ts — arsip dokumen otomatis (catatan CTO 14 Des):
 * invoice, surat HR, cuti disetujui dll. tercermin di register Dokumen lewat
 * satu jalur server (docArchive.ts), hak baca mengikuti koleksi sumber,
 * penanda arsip tidak bisa dipalsukan klien, dan backfill idempoten. */
import { buildApp } from "../src/app.js";
import { signToken } from "../src/auth.js";
import { closeDb, exec, q } from "../src/db.js";
import { ARCHIVE_SOURCES, archiveDocId, syncAllArchives } from "../src/docArchive.js";
import { DOC_TYPE_MODULES } from "../src/moduleAccess.js";

async function main(): Promise<void> {
  console.log("=== ISMS Document Archive Probe ===");
  let passed = 0;
  let total = 0;
  const assert = (name: string, cond: boolean, detail = ""): void => {
    total += 1;
    if (cond) { passed += 1; console.log(`[PASS] ${name}`); } else { console.error(`[FAIL] ${name} ${detail}`); process.exitCode = 1; }
  };

  for (const [table, src] of Object.entries(ARCHIVE_SOURCES)) {
    assert(`tipe arsip ${table} → "${src.type}" terdaftar di DOC_TYPE_MODULES`, Object.hasOwn(DOC_TYPE_MODULES, src.type));
  }

  const app = await buildApp();
  const tok = async (role: string): Promise<Record<string, string> | null> => {
    const u = (await q<{ id: string; username: string; role: string; token_version: number }>("SELECT id, username, role, token_version FROM users WHERE role = ? LIMIT 1", [role]))[0];
    return u ? { authorization: `Bearer ${signToken({ id: u.id, username: u.username, role: u.role, branch: "SEMUA", v: u.token_version ?? 0 })}` } : null;
  };
  const dir = await tok("direktur");
  if (!dir) throw new Error("Butuh akun direktur hasil seed (npm run seed)");
  const call = (method: "GET" | "POST" | "PATCH" | "DELETE", url: string, payload?: unknown, headers = dir) =>
    app.inject({ method, url, headers, payload: payload as Record<string, unknown> | undefined });
  const docRow = async (sourceId: string): Promise<Record<string, unknown> | null> => {
    const r = (await q<{ data: string }>("SELECT data FROM documents WHERE id = ?", [archiveDocId(sourceId)]))[0];
    return r ? (JSON.parse(r.data) as Record<string, unknown>) : null;
  };
  const stamp = Date.now();

  /* Invoice */
  const inv = await call("POST", "/api/invoices", { data: { client: "Klien Contoh", project: "", due: "2026-12-31", status: "Draft", docNo: `PROBE/INV/${stamp}` } });
  const invId = (inv.json().data as { id: string }).id;
  const invDoc = await docRow(invId);
  assert("invoice baru → langsung ada di register Dokumen", inv.statusCode === 201 && invDoc?.type === "Invoice" && invDoc.sourceTable === "invoices" && invDoc.pdfKind === "invoice", `${inv.statusCode} ${JSON.stringify(invDoc)}`);
  assert("register tidak menyalin nominal invoice", invDoc !== null && !("amount" in invDoc) && !("total" in invDoc));
  await call("PATCH", `/api/invoices/${invId}`, { data: { status: "Lunas" } });
  assert("status invoice berubah → register ikut", (await docRow(invId))?.status === "Lunas", JSON.stringify(await docRow(invId)));

  /* Surat HR */
  const emp = (await q<{ id: string }>("SELECT id FROM employees LIMIT 1"))[0];
  const let1 = await call("POST", "/api/letters", { data: { employeeId: emp?.id ?? "", nama: "Karyawan Contoh", jenis: "SP 1", tanggal: "2026-12-14", isi: "Keterlambatan", docNo: `PROBE/SP/${stamp}`, approvedBy: "Penyetuju Contoh" } });
  const letId = (let1.json().data as { id: string }).id;
  const letDoc = await docRow(letId);
  assert("surat HR baru → ada di register sebagai Surat HR", let1.statusCode === 201 && letDoc?.type === "Surat HR" && letDoc.docDate === "2026-12-14", `${let1.statusCode} ${JSON.stringify(letDoc)}`);

  /* Cuti: hanya yang disetujui yang menjadi dokumen. */
  const leave = await call("POST", "/api/leaves", { data: { employeeId: emp?.id ?? "", type: "Tahunan", from: "2026-12-20", to: "2026-12-21", status: "Diajukan" } });
  const leaveId = (leave.json().data as { id: string }).id;
  assert("cuti diajukan → belum masuk register", leave.statusCode === 201 && (await docRow(leaveId)) === null, leave.body);
  await call("PATCH", `/api/leaves/${leaveId}`, { data: { status: "Disetujui", approvedBy: "Penyetuju Contoh" } });
  assert("cuti disetujui → surat cuti masuk register", (await docRow(leaveId))?.type === "Surat Cuti", JSON.stringify(await docRow(leaveId)));

  /* Penanda arsip dikunci. */
  const forged = await call("POST", "/api/documents", { data: { title: "Dokumen palsu", type: "Lainnya", sourceTable: "letters", sourceId: "X" } });
  assert("klien membuat dokumen berpenanda arsip → 422", forged.statusCode === 422, forged.body);
  const tamper = await call("PATCH", `/api/documents/${archiveDocId(invId)}`, { data: { sourceId: "LAIN" } });
  assert("klien mengubah penanda arsip → 422", tamper.statusCode === 422, tamper.body);
  const note = await call("PATCH", `/api/documents/${archiveDocId(invId)}`, { data: { location: "Lemari A" } });
  assert("field register biasa tetap bisa diubah", note.statusCode === 200, note.body);
  await call("PATCH", `/api/invoices/${invId}`, { data: { status: "Jatuh Tempo" } });
  assert("sinkron ulang tidak menimpa field milik register", (await docRow(invId))?.location === "Lemari A", JSON.stringify(await docRow(invId)));
  const delMirror = await call("DELETE", `/api/documents/${archiveDocId(invId)}`);
  assert("hapus baris arsip yang sumbernya masih ada → 409", delMirror.statusCode === 409, delMirror.body);

  /* Sumber dihapus → arsip tetap, ditandai. */
  await call("DELETE", `/api/letters/${letId}`);
  const gone = await docRow(letId);
  assert("surat HR dihapus → baris arsip tetap, ditandai sourceDeleted", gone?.sourceDeleted === true && gone.archived === true, JSON.stringify(gone));

  /* Hak baca mengikuti koleksi sumber. */
  const docsFor = async (h: Record<string, string>): Promise<string[]> => {
    const r = await call("GET", "/api/documents?limit=5000", undefined, h);
    const d = (r.json() as { data?: unknown }).data;
    const rows = (Array.isArray(d) ? d : ((d as { rows?: unknown[] } | undefined)?.rows ?? [])) as Array<{ id: string }>;
    return rows.map((x) => x.id);
  };
  const viewer = await tok("viewer");
  if (viewer) {
    const ids = await docsFor(viewer);
    assert("viewer tidak melihat surat HR/cuti lewat register", !ids.includes(archiveDocId(leaveId)), ids.slice(0, 5).join(","));
  }
  const hr = await tok("hr");
  if (hr) {
    const ids = await docsFor(hr);
    assert("HR melihat surat cuti di register", ids.includes(archiveDocId(leaveId)));
  }

  /* Backfill: dry-run tidak menulis, apply idempoten. */
  await exec("DELETE FROM documents WHERE id = ?", [archiveDocId(invId)]);
  const dry = await syncAllArchives({ dryRun: true, tables: ["invoices"] });
  assert("dry-run menghitung invoice yang hilang tanpa menulis", (dry[0]?.outcomes.inserted ?? 0) >= 1 && (await docRow(invId)) === null, JSON.stringify(dry));
  await syncAllArchives({ dryRun: false, tables: ["invoices"] });
  assert("apply mengisi kembali register", (await docRow(invId))?.type === "Invoice");
  const again = await syncAllArchives({ dryRun: false, tables: ["invoices"] });
  assert("apply kedua tidak menambah apa pun", (again[0]?.outcomes.inserted ?? 1) === 0 && (again[0]?.outcomes.updated ?? 1) === 0, JSON.stringify(again));

  /* Bersihkan data probe. */
  await call("DELETE", `/api/invoices/${invId}`);
  await call("DELETE", `/api/leaves/${leaveId}`);
  for (const id of [invId, letId, leaveId]) await exec("DELETE FROM documents WHERE id = ?", [archiveDocId(id)]);

  console.log(`\n${passed}/${total} pemeriksaan arsip dokumen lolos.`);
  await app.close();
  await closeDb();
}

main().catch(async (err) => { console.error(err); process.exitCode = 1; await closeDb(); });
