/* rbac-modules-probe.ts — notulen 23 Okt (#287 #288 #289): akses modul per role,
 * pengaturan oleh developer, setting pajak untuk role Pajak, laporan/analitik
 * hanya pimpinan, dan dokumen hanya untuk role terkait. */
import { randomUUID } from "node:crypto";
import { buildApp } from "../src/app.js";
import { signToken } from "../src/auth.js";
import { isProjectManagerTitle } from "../src/domainGuards.js";
import { closeDb, exec, q } from "../src/db.js";
import { DEFAULT_ACCESS } from "../src/moduleAccess.js";

let passed = 0, total = 0;
const ok = (name: string, cond: boolean, detail = ""): void => {
  total++;
  if (cond) { passed++; console.log(`[PASS] ${name}`); } else { process.exitCode = 1; console.error(`[FAIL] ${name} ${detail}`); }
};

const app = await buildApp();
const made: string[] = [];
const tok = async (role: string): Promise<Record<string, string>> => {
  let u = (await q<{ id: string; username: string; token_version: number }>("SELECT id, username, token_version FROM users WHERE role = ? AND is_active = 1 LIMIT 1", [role]))[0];
  if (!u) {
    const id = `probe-rbac-${role}-${randomUUID().slice(0, 6)}`;
    await exec("INSERT INTO users (id, username, pass_hash, name, role, email, is_active, token_version) VALUES (?, ?, 'x', ?, ?, ?, 1, 0)", [id, `${id}@probe.local`, `Probe ${role}`, role, `${id}@probe.local`]);
    made.push(id);
    u = { id, username: `${id}@probe.local`, token_version: 0 };
  }
  return { authorization: `Bearer ${signToken({ id: u.id, username: u.username, role, branch: "SEMUA", v: u.token_version ?? 0 })}` };
};
const me = async (role: string) => (await app.inject({ method: "GET", url: "/api/auth/me", headers: await tok(role) })).json().data as { modules: { deny: string[]; finTabs: string[] | null } };

try {
  // #289 default notulen
  const com = await me("commercial");
  ok("commercial: tanpa SDM/QC/Procurement/Inventori/Equipment, Keuangan hanya Invoice", ["sdm", "qc", "procurement", "inventori", "equipment"].every((m) => com.modules.deny.includes(m)) && JSON.stringify(com.modules.finTabs) === '["Invoice"]', JSON.stringify(com.modules));
  ok("procurement & gudang: tanpa Proyek/Monitoring", (await me("procurement")).modules.deny.includes("monitoring") && (await me("gudang")).modules.deny.includes("proyek"));
  ok("finance & pajak: tanpa Monitoring", (await me("finance")).modules.deny.includes("monitoring") && (await me("pajak")).modules.deny.includes("monitoring"));
  ok("analisis & laporan hanya direktur", (await me("manager")).modules.deny.includes("laporan") && !(await me("direktur")).modules.deny.includes("laporan"));

  // Laporan PDF hanya pimpinan
  const lapFin = await app.inject({ method: "POST", url: "/api/pdf/render", headers: await tok("finance"), payload: { kind: "laporan", branch: "Samarinda", filters: { mode: "Mingguan" } } });
  ok("PDF laporan oleh finance → 403", lapFin.statusCode === 403, String(lapFin.statusCode));
  const lapDir = await app.inject({ method: "POST", url: "/api/pdf/render", headers: await tok("direktur"), payload: { kind: "laporan", branch: "Samarinda", filters: { mode: "Mingguan" } } });
  ok("PDF laporan oleh direktur → 200", lapDir.statusCode === 200, `${lapDir.statusCode} ${lapDir.body.slice(0, 160)}`);

  // Pajak: hanya setting grup Pajak
  const ppn = (await q<{ id: string }>("SELECT id FROM settings WHERE id = 'SET-PPN'"))[0];
  if (ppn) {
    const r = await app.inject({ method: "PATCH", url: "/api/settings/SET-PPN", headers: await tok("pajak"), payload: { data: { value: 12 } } });
    ok("pajak ubah tarif PPN → 200", r.statusCode === 200, r.body.slice(0, 120));
  }
  const kop = (await q<{ id: string }>("SELECT id FROM settings WHERE id = 'SET-KOP'"))[0];
  if (kop) {
    const r = await app.inject({ method: "PATCH", url: "/api/settings/SET-KOP", headers: await tok("pajak"), payload: { data: { label: "x" } } });
    ok("pajak ubah setting non-pajak → 403", r.statusCode === 403, String(r.statusCode));
  }
  const fin = await app.inject({ method: "PATCH", url: "/api/settings/SET-PPN", headers: await tok("finance"), payload: { data: { value: 12 } } });
  ok("finance ubah setting → 403 (tetap seperti sebelumnya)", fin.statusCode === 403, String(fin.statusCode));

  // #287 developer mengatur akses
  ok("GET /api/rbac oleh direktur → 403", (await app.inject({ method: "GET", url: "/api/rbac", headers: await tok("direktur") })).statusCode === 403);
  const dev = await tok("developer");
  const g = await app.inject({ method: "GET", url: "/api/rbac", headers: dev });
  ok("GET /api/rbac oleh developer → 200", g.statusCode === 200, g.body.slice(0, 120));
  const put = await app.inject({ method: "PUT", url: "/api/rbac", headers: dev, payload: { override: { procurement: { deny: ["proyek", "monitoring", "crm"], finTabs: null } } } });
  ok("PUT /api/rbac → 200", put.statusCode === 200, put.body.slice(0, 120));
  ok("override berlaku: procurement kini tanpa CRM", (await me("procurement")).modules.deny.includes("crm"));
  await app.inject({ method: "PUT", url: "/api/rbac", headers: dev, payload: { override: {} } });
  ok("reset override → kembali ke default", JSON.stringify((await me("procurement")).modules.deny) === JSON.stringify(DEFAULT_ACCESS.procurement.deny));

  // #288 dokumen per role
  const ids = { inv: `DOC-PRB-INV-${Date.now()}`, sj: `DOC-PRB-SJ-${Date.now()}`, none: `DOC-PRB-NT-${Date.now()}` };
  const now = new Date().toISOString();
  await exec("INSERT INTO documents (id, branch, data, updated_at) VALUES (?, 'Samarinda', ?, ?)", [ids.inv, JSON.stringify({ title: "Probe invoice", type: "Invoice" }), now]);
  await exec("INSERT INTO documents (id, branch, data, updated_at) VALUES (?, 'Samarinda', ?, ?)", [ids.sj, JSON.stringify({ title: "Probe SJ", type: "Surat Jalan" }), now]);
  await exec("INSERT INTO documents (id, branch, data, updated_at) VALUES (?, 'Samarinda', ?, ?)", [ids.none, JSON.stringify({ title: "Probe tanpa jenis" }), now]);
  const list = async (role: string): Promise<string[]> => {
    const d = (await app.inject({ method: "GET", url: "/api/documents?limit=5000", headers: await tok(role) })).json().data as unknown;
    const rows = (Array.isArray(d) ? d : ((d as { rows?: unknown[]; items?: unknown[] }).rows ?? (d as { items?: unknown[] }).items ?? [])) as { id: string }[];
    return rows.map((x) => x.id);
  };
  const com2 = await list("commercial");
  ok("commercial: tidak melihat Surat Jalan, melihat Invoice & tanpa jenis", !com2.includes(ids.sj) && com2.includes(ids.inv) && com2.includes(ids.none));
  ok("commercial GET Surat Jalan langsung → 404", (await app.inject({ method: "GET", url: `/api/documents/${ids.sj}`, headers: await tok("commercial") })).statusCode === 404);
  const finDocs = await list("finance");
  ok("finance: melihat dokumen Invoice", finDocs.includes(ids.inv));
  ok("direktur: melihat semua", (await list("direktur")).filter((x) => Object.values(ids).includes(x)).length === 3);
  ok("pimpinan proyek: Project Manager, Pimpinan Proyek, Pimpro, Engineer Supervisor diterima; Welder/Supervisor biasa tidak",
    ["Project Manager", "Pimpinan Proyek", "Pimpro Docking", "Engineer Supervisor", "PM"].every(isProjectManagerTitle) && !["Welder", "Supervisor", "Engineer", "Helper"].some(isProjectManagerTitle));
  /* Sinkron tabel RBAC ↔ izin data (laporan 18 Nov: Commercial tidak bisa memilih PM). */
  const pmRes = await app.inject({ method: "GET", url: "/api/project-managers", headers: await tok("commercial") });
  const pms = pmRes.statusCode === 200 ? (pmRes.json() as { data: { managers: Array<Record<string, unknown>> } }).data.managers : [];
  ok("commercial: daftar kandidat PM terbaca (nama & jabatan saja, tanpa gaji)", pmRes.statusCode === 200 && pms.length > 0 && pms.every((m) => Object.keys(m).sort().join() === "dept,id,name,role"), `${pmRes.statusCode} ${JSON.stringify(pms[0])}`);
  ok("commercial: data SDM lengkap tetap tertutup (403)", (await app.inject({ method: "GET", url: "/api/employees", headers: await tok("commercial") })).statusCode === 403);
  ok("gudang (tidak boleh buat proyek): kandidat PM → 403", (await app.inject({ method: "GET", url: "/api/project-managers", headers: await tok("gudang") })).statusCode === 403);
  const effRes = await app.inject({ method: "GET", url: "/api/rbac/effective", headers: await tok("direktur") });
  const eff = (effRes.json() as { data: { roles: Record<string, { levels: Record<string, string>; modules: Record<string, { r: boolean; w: boolean } | null> }> } }).data.roles;
  ok("izin efektif: commercial SDM tanpa baca, CRM bisa tulis; level SDM = none", effRes.statusCode === 200 && eff.commercial?.modules.sdm?.r === false && eff.commercial.modules.crm?.w === true && eff.commercial.levels.sdm === "none", JSON.stringify(eff.commercial?.modules.sdm));
  ok("izin efektif: gudang tidak boleh membuka (403)", (await app.inject({ method: "GET", url: "/api/rbac/effective", headers: await tok("gudang") })).statusCode === 403);
  const rb = (await app.inject({ method: "GET", url: "/api/rbac", headers: await tok("developer") })).json() as { data: { baseMax: Record<string, Record<string, string>> } };
  ok("batas tabel modul: commercial SDM maks none, Proyek maks crud, viewer Proyek maks view", rb.data.baseMax.commercial?.sdm === "none" && rb.data.baseMax.commercial?.proyek === "crud" && rb.data.baseMax.viewer?.proyek === "view", JSON.stringify(rb.data.baseMax.commercial));
  for (const id of Object.values(ids)) await exec("DELETE FROM documents WHERE id = ?", [id]);

  /* Laporan CTO 28 Des: rekening pembayaran kosong di form invoice untuk role
     yang boleh menulis invoice tetapi tidak boleh membaca `settings`. Data
     sintetis; baris asli (bila ada) dipulihkan setelahnya. */
  const prevInv = (await q<{ data: string; updated_at: string }>("SELECT data, updated_at FROM settings WHERE id = 'SET-INVOICE'"))[0];
  const probeCfg = { banks: [{ bank: "BANK PROBE", no: "000-PROBE-1", name: "PT Probe" }], signerName: "Probe Signer", signerTitle: "Direktur", city: "Samarinda" };
  const probeData = JSON.stringify({ key: "INVOICE_CONFIG", value: JSON.stringify(probeCfg), label: "Probe", group: "Perusahaan" });
  const stamp = new Date().toISOString();
  if (prevInv) await exec("UPDATE settings SET data = ?, updated_at = ? WHERE id = 'SET-INVOICE'", [probeData, stamp]);
  else await exec("INSERT INTO settings (id, branch, data, updated_at) VALUES ('SET-INVOICE', 'Samarinda', ?, ?)", [probeData, stamp]);
  try {
    /* Manager ikut: akses modul Keuangan default "crud" menaikkan invoices
       manager jadi boleh tulis (permissionsFor), jadi endpoint terbuka juga. */
    for (const role of ["finance", "commercial", "pajak", "direktur", "manager"]) {
      const r = await app.inject({ method: "GET", url: "/api/invoice-config", headers: await tok(role) });
      const cfg = r.statusCode === 200 ? (r.json() as { data: { config: typeof probeCfg } }).data.config : null;
      ok(`${role}: rekening invoice terbaca dari /api/invoice-config`, cfg?.banks[0]?.no === "000-PROBE-1" && cfg.signerName === "Probe Signer", `${r.statusCode} ${r.body.slice(0, 160)}`);
    }
    for (const role of ["procurement", "gudang", "viewer"]) {
      const r = await app.inject({ method: "GET", url: "/api/invoice-config", headers: await tok(role) });
      ok(`${role} (tidak menulis invoice): /api/invoice-config → 403`, r.statusCode === 403, String(r.statusCode));
    }
    ok("finance: koleksi settings tetap tertutup (403)", (await app.inject({ method: "GET", url: "/api/settings", headers: await tok("finance") })).statusCode === 403);
  } finally {
    if (prevInv) await exec("UPDATE settings SET data = ?, updated_at = ? WHERE id = 'SET-INVOICE'", [prevInv.data, prevInv.updated_at]);
    else await exec("DELETE FROM settings WHERE id = 'SET-INVOICE'");
  }
} finally {
  for (const id of made) await exec("DELETE FROM users WHERE id = ?", [id]);
  await app.close();
  await closeDb();
}
console.log(`\n${passed}/${total} pemeriksaan RBAC modul lolos.`);
