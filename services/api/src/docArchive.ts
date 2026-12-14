/* Register arsip dokumen terpusat (revisi 14 Des: "semua surat/dokumen
 * pastikan terarsip di modul arsip dokumen").
 *
 * Masalah sebelumnya: baris `documents` hanya dibuat oleh pemanggil yang
 * ingat membuatnya - Surat Jalan/Tanda Terima/DO (Inventori), surat BoQ
 * (boqDocs.ts), dan upload manual. Invoice (dibuat dari 4 halaman berbeda),
 * surat HR, surat cuti, BAST, SPK, PO, penawaran, garansi, dan kwitansi
 * tidak pernah ditulis ke `documents`, sehingga modul Arsip Dokumen bolong.
 *
 * Perbaikannya di server, satu jalur: setiap tulis CRUD ke koleksi sumber di
 * ARCHIVE_SOURCES memanggil `syncArchive()`, yang meng-upsert satu baris
 * cerminan `DOC-<id sumber>` di `documents`. Pola sama dengan sinkron BoQ,
 * tapi berbasis registry supaya jenis surat baru cukup ditambah satu entri,
 * bukan patch per halaman FE (yang bisa dilewati lewat API).
 *
 * Aturan:
 * - Baris cerminan membawa `sourceTable`/`sourceId`/`pdfKind` supaya modul
 *   Dokumen bisa mencetak ulang PDF resmi dari baris sumbernya.
 * - Field milik register (archived manual, distribusi, OCR, related, dst)
 *   tidak ditimpa; hanya field cerminan yang diperbarui.
 * - Sumber dihapus → baris arsip TIDAK ikut dihapus (ini arsip), melainkan
 *   ditandai `sourceDeleted` dan dipindah ke tab Arsip.
 * - Nominal uang sengaja tidak disalin: baris `documents` dibaca role yang
 *   lebih luas daripada koleksi sumbernya. Visibilitas baris cerminan juga
 *   mengikuti izin baca koleksi sumber (lihat `hiddenArchiveSources`). */
import { exec, q } from "./db.js";
import { can } from "./policy.js";
import { moduleAccessFor } from "./moduleAccess.js";

type Data = Record<string, unknown>;
interface Row { id: string; branch: string; data: string; updated_at: string }

/** Isi register yang diturunkan dari baris sumber. */
export interface ArchiveFields {
  title: string;
  /** Nomor surat resmi (bisa sama dengan id sumber). */
  number: string;
  subType?: string;
  project: string;
  vessel: string;
  owner: string;
  status: string;
  /** Tanggal dokumen (ISO yyyy-mm-dd) bila sumber menyimpannya. */
  date: string;
  fileUrl?: string;
  fileName?: string;
}

export interface ArchiveSource {
  /** Nilai `documents.type`. Wajib terdaftar di DOC_TYPE_MODULES (moduleAccess.ts). */
  type: string;
  /** `kind` resep PDF server (pdf/registry.ts) untuk cetak ulang dari sumber. */
  pdfKind: string;
  /** false = baris sumber belum menjadi dokumen (mis. cuti belum disetujui). */
  include?: (d: Data) => boolean;
  map: (id: string, d: Data) => ArchiveFields;
}

/** Ambil string pertama yang terisi dari beberapa nama field (data lama/impor
 *  memakai nama field berbeda untuk isi yang sama). */
export function pick(d: Data, ...keys: string[]): string {
  for (const k of keys) {
    const v = d[k];
    if (v === undefined || v === null) continue;
    const s = String(v).trim();
    if (s !== "" && s !== "-") return s;
  }
  return "";
}

/** Tanggal ISO bagian tanggal saja; nilai yang bukan tanggal diabaikan. */
function isoDate(v: string): string {
  return /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : "";
}

function joinTitle(head: string, tail: string): string {
  return tail !== "" ? `${head} - ${tail}` : head;
}

const APPROVED_LEAVE = new Set(["disetujui", "approved"]);

export const ARCHIVE_SOURCES: Record<string, ArchiveSource> = {
  invoices: {
    type: "Invoice",
    pdfKind: "invoice",
    map: (id, d) => ({
      title: joinTitle(`Invoice ${pick(d, "docNo", "number") || id}`, pick(d, "client", "clientName")),
      number: pick(d, "docNo", "number") || id,
      subType: pick(d, "billingType"),
      project: pick(d, "project", "projectId"),
      vessel: pick(d, "vessel"),
      owner: pick(d, "createdBy", "owner"),
      status: pick(d, "status") || "Draft",
      date: isoDate(pick(d, "date", "issueDate", "invoiceDate", "createdAt")),
    }),
  },
  letters: {
    type: "Surat HR",
    pdfKind: "suratHr",
    map: (id, d) => ({
      title: joinTitle(pick(d, "jenis") || "Surat HR", pick(d, "nama", "employeeName")),
      number: pick(d, "docNo") || id,
      subType: pick(d, "jenis"),
      project: "",
      vessel: "",
      owner: pick(d, "approvedBy", "createdBy"),
      // Surat HR tidak punya alur status sendiri: bernama penyetuju = sah.
      status: pick(d, "status") || (pick(d, "approvedBy") !== "" ? "Berlaku" : "Draft"),
      date: isoDate(pick(d, "tanggal", "createdAt")),
      fileUrl: pick(d, "fileUrl"),
      fileName: pick(d, "fileName"),
    }),
  },
  leaves: {
    type: "Surat Cuti",
    pdfKind: "suratCuti",
    // Surat persetujuan cuti baru ada setelah pengajuan disetujui.
    include: (d) => APPROVED_LEAVE.has(pick(d, "status").toLowerCase()),
    map: (id, d) => ({
      title: joinTitle(`Surat ${pick(d, "type") || "Cuti/Izin"}`, pick(d, "employeeName", "nama", "employeeId")),
      number: `SPC/${id}`,
      subType: pick(d, "type"),
      project: "",
      vessel: "",
      owner: pick(d, "approvedBy"),
      status: pick(d, "status"),
      date: isoDate(pick(d, "approvedAt", "from", "startDate")),
    }),
  },
  bast: {
    type: "BAST",
    pdfKind: "bast",
    map: (id, d) => ({
      title: joinTitle(`BAST ${pick(d, "docNo", "number") || id}`, pick(d, "milestone", "title")),
      number: pick(d, "docNo", "number") || id,
      project: pick(d, "projectId", "project"),
      vessel: pick(d, "vessel"),
      owner: pick(d, "penandatangan", "createdBy"),
      status: pick(d, "status") || "Draft",
      date: isoDate(pick(d, "date", "tanggal", "createdAt")),
    }),
  },
  workOrders: {
    type: "SPK",
    pdfKind: "spk",
    map: (id, d) => ({
      title: joinTitle(`SPK ${pick(d, "spkNo", "docNo") || id}`, pick(d, "sub", "subName")),
      number: pick(d, "spkNo", "docNo") || id,
      project: pick(d, "project", "projectId"),
      vessel: pick(d, "vessel"),
      owner: pick(d, "createdBy", "issuedBy"),
      status: pick(d, "status") || "Draft",
      date: isoDate(pick(d, "date", "startDate", "createdAt")),
    }),
  },
  purchaseOrders: {
    type: "PO",
    pdfKind: "po",
    map: (id, d) => ({
      title: joinTitle(`PO ${pick(d, "poNo", "docNo") || id}`, pick(d, "vendor")),
      number: pick(d, "poNo", "docNo") || id,
      project: pick(d, "project", "projectId"),
      vessel: pick(d, "vessel"),
      owner: pick(d, "requester", "createdBy"),
      status: pick(d, "status") || "Draft",
      date: isoDate(pick(d, "date", "createdAt")),
    }),
  },
  quotations: {
    type: "Penawaran",
    pdfKind: "kopPenawaran",
    map: (id, d) => ({
      title: joinTitle(`Penawaran ${pick(d, "docNo", "number") || id}`, pick(d, "client", "clientName", "projectName")),
      number: pick(d, "docNo", "number") || id,
      project: pick(d, "projectId", "project"),
      vessel: pick(d, "vessel"),
      owner: pick(d, "owner", "createdBy", "sales"),
      // Penawaran CRM memakai `stage` (Penawaran/Negosiasi/Menang) sebagai status.
      status: pick(d, "status", "stage") || "Draft",
      date: isoDate(pick(d, "date", "createdAt")),
    }),
  },
  warranties: {
    type: "Garansi",
    pdfKind: "garansi",
    map: (id, d) => ({
      title: joinTitle(`Garansi ${id}`, pick(d, "wbsTask", "scope")),
      number: id,
      project: pick(d, "projectId", "project"),
      vessel: pick(d, "vessel"),
      owner: pick(d, "createdBy"),
      status: pick(d, "status") || "Aktif",
      date: isoDate(pick(d, "start", "date", "createdAt")),
    }),
  },
  termins: {
    type: "Kwitansi",
    pdfKind: "kwitansi",
    map: (id, d) => ({
      title: joinTitle(`Kwitansi ${pick(d, "kwNo", "docNo") || id}`, [pick(d, "sub", "client"), pick(d, "milestone")].filter((x) => x !== "").join(" · ")),
      number: pick(d, "kwNo", "docNo") || id,
      project: pick(d, "project", "projectId"),
      vessel: pick(d, "vessel"),
      owner: pick(d, "createdBy"),
      status: pick(d, "status") || "Draft",
      date: isoDate(pick(d, "paidAt", "date", "due", "createdAt")),
    }),
  },
};

export const ARCHIVE_TABLES: readonly string[] = Object.keys(ARCHIVE_SOURCES);

export function isArchiveSource(table: string): boolean {
  return Object.hasOwn(ARCHIVE_SOURCES, table);
}

/** Id baris register untuk satu baris sumber; sama dengan pola BoQ (`DOC-<id>`). */
export function archiveDocId(sourceId: string): string {
  return `DOC-${sourceId}`;
}

function parse(raw: string | undefined): Data {
  if (!raw) return {};
  try {
    const v: unknown = JSON.parse(raw);
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Data) : {};
  } catch {
    return {};
  }
}

/** Field yang dikelola cerminan; sisanya milik register dan dibiarkan. */
export function mirrorFields(table: string, sourceId: string, f: ArchiveFields): Data {
  const src = ARCHIVE_SOURCES[table];
  if (!src) throw new Error(`Bukan sumber arsip: ${table}`);
  return {
    title: f.title,
    type: src.type,
    ...(f.subType ? { subType: f.subType } : {}),
    sbRef: f.number,
    project: f.project || "-",
    vessel: f.vessel || "-",
    owner: f.owner || "Sistem",
    status: f.status,
    ...(f.date ? { docDate: f.date } : {}),
    ...(f.fileUrl ? { fileUrl: f.fileUrl } : {}),
    ...(f.fileName ? { fileName: f.fileName } : {}),
    sourceTable: table,
    sourceId,
    pdfKind: src.pdfKind,
    autoArchived: true,
  };
}

export type SyncOutcome = "inserted" | "updated" | "unchanged" | "marked-deleted" | "skipped" | "conflict";

/** Baris cerminan milik sumber ini? Baris lain dengan id yang sama (dokumen
 *  manual lama) tidak boleh ditimpa. */
function ownedBy(prev: Data, table: string, sourceId: string): boolean {
  return prev.sourceTable === table && String(prev.sourceId ?? "") === sourceId;
}

async function vesselOfProject(projectId: string): Promise<string> {
  if (projectId === "") return "";
  const rows = await q<{ data: string }>("SELECT data FROM projects WHERE id = ?", [projectId]);
  return pick(parse(rows[0]?.data), "vessel");
}

async function employeeName(employeeId: string): Promise<string> {
  if (employeeId === "") return "";
  const rows = await q<{ data: string }>("SELECT data FROM employees WHERE id = ?", [employeeId]);
  return pick(parse(rows[0]?.data), "name");
}

/**
 * Selaraskan satu baris sumber ke register Dokumen. Idempoten.
 * `dryRun` = hitung hasilnya tanpa menulis (dipakai skrip backfill).
 */
export async function syncArchive(table: string, sourceId: string, opts: { dryRun?: boolean } = {}): Promise<SyncOutcome> {
  const src = ARCHIVE_SOURCES[table];
  if (!src || sourceId === "") return "skipped";
  const docId = archiveDocId(sourceId);
  const now = new Date().toISOString();
  const [srcRows, docRows] = await Promise.all([
    q<Row>(`SELECT id, branch, data, updated_at FROM ${table} WHERE id = ?`, [sourceId]),
    q<Row>("SELECT id, branch, data, updated_at FROM documents WHERE id = ?", [docId]),
  ]);
  const existing = docRows[0];
  const prev = existing ? parse(existing.data) : null;
  if (existing && prev && !ownedBy(prev, table, sourceId)) return "conflict";

  const source = srcRows[0];
  const data = source ? parse(source.data) : null;
  const included = data !== null && (src.include ? src.include(data) : true);

  if (!included) {
    /* Sumber hilang / belum jadi dokumen: arsip yang sudah ada dipertahankan
       sebagai arsip, tidak dihapus. */
    if (!existing || !prev) return "skipped";
    if (prev.archived === true && (data !== null || prev.sourceDeleted === true)) return "unchanged";
    const next: Data = { ...prev, archived: true, ...(data === null ? { sourceDeleted: true } : {}), updated: now.slice(0, 10) };
    if (!opts.dryRun) await exec("UPDATE documents SET data = ?, updated_at = ? WHERE id = ?", [JSON.stringify(next), now, docId]);
    return "marked-deleted";
  }

  const fields = src.map(sourceId, data);
  if (fields.vessel === "") fields.vessel = await vesselOfProject(fields.project);
  if (table === "leaves" && pick(data, "employeeName", "nama") === "") {
    const name = await employeeName(pick(data, "employeeId"));
    if (name !== "") fields.title = joinTitle(`Surat ${pick(data, "type") || "Cuti/Izin"}`, name);
  }
  const mirror = mirrorFields(table, sourceId, fields);
  const branch = source?.branch ?? "";

  if (!existing || !prev) {
    const record: Data = {
      ...mirror,
      version: "v1.0",
      updated: fields.date || now.slice(0, 10),
      archived: false,
      docCopy: "Terkendali",
      related: [],
      revisions: [{ version: "v1.0", at: now.slice(0, 10), by: "Sistem", note: "Diarsipkan otomatis dari modul sumber" }],
    };
    if (!opts.dryRun) {
      await exec("INSERT INTO documents (id, branch, data, updated_at) VALUES (?, ?, ?, ?)", [docId, branch, JSON.stringify(record), now]);
    }
    return "inserted";
  }

  const next: Data = { ...prev, ...mirror };
  // Sumber muncul lagi (dipulihkan/diimpor ulang): lepas penanda hapus.
  if (prev.sourceDeleted === true) {
    delete next.sourceDeleted;
    next.archived = false;
  }
  const changed = Object.keys(next).some((k) => JSON.stringify(next[k]) !== JSON.stringify(prev[k]))
    || Object.keys(prev).some((k) => !(k in next))
    || existing.branch !== branch;
  if (!changed) return "unchanged";
  next.updated = now.slice(0, 10);
  if (!opts.dryRun) {
    await exec("UPDATE documents SET branch = ?, data = ?, updated_at = ? WHERE id = ?", [branch, JSON.stringify(next), now, docId]);
  }
  return "updated";
}

/** Dipanggil CRUD setelah tulis sumber sudah tersimpan. Kegagalan arsip tidak
 *  boleh menggagalkan tulis utama (datanya sudah commit); dicatat ke log dan
 *  bisa dipulihkan dengan `npm run sync:document-archive -- --apply`. */
export async function archiveAfterWrite(
  table: string,
  sourceId: string,
  log: { warn: (obj: object, msg: string) => void },
): Promise<void> {
  if (!isArchiveSource(table)) return;
  try {
    const outcome = await syncArchive(table, sourceId);
    if (outcome === "conflict") {
      log.warn({ table, sourceId }, "arsip dokumen: id register sudah dipakai dokumen lain, sinkron dilewati");
    }
  } catch (err) {
    log.warn({ table, sourceId, err }, "arsip dokumen: sinkron gagal");
  }
}

/** Koleksi sumber yang TIDAK boleh dibaca role ini; baris cerminannya disembunyikan
 *  dari register supaya modul Dokumen tidak menjadi pintu samping ke data HR/keuangan. */
export async function hiddenArchiveSources(role: unknown): Promise<string[]> {
  const access = await moduleAccessFor(role);
  return ARCHIVE_TABLES.filter((t) => !can(role, t, "r", access));
}

/** Penghapusan baris register yang masih punya sumber hidup ditolak: arsip
 *  harus lengkap selama dokumennya masih ada. */
export function archiveDeleteError(docData: Data): string | null {
  const table = String(docData.sourceTable ?? "");
  if (!isArchiveSource(table) || docData.sourceDeleted === true) return null;
  return `Dokumen ini diarsipkan otomatis dari ${ARCHIVE_SOURCES[table]?.type ?? table} ${String(docData.sourceId ?? "")}; hapus dari modul sumbernya`;
}

export interface BackfillReport {
  table: string;
  total: number;
  outcomes: Record<SyncOutcome, number>;
}

/** Selaraskan seluruh baris sumber (backfill). Default dry-run. */
export async function syncAllArchives(opts: { dryRun: boolean; tables?: readonly string[] }): Promise<BackfillReport[]> {
  const tables = opts.tables ?? ARCHIVE_TABLES;
  const reports: BackfillReport[] = [];
  for (const table of tables) {
    if (!isArchiveSource(table)) throw new Error(`Bukan sumber arsip: ${table}`);
    const ids = (await q<{ id: string }>(`SELECT id FROM ${table}`)).map((r) => String(r.id));
    const outcomes: Record<SyncOutcome, number> = { inserted: 0, updated: 0, unchanged: 0, "marked-deleted": 0, skipped: 0, conflict: 0 };
    for (const id of ids) outcomes[await syncArchive(table, id, { dryRun: opts.dryRun })] += 1;
    // Cerminan yang sumbernya sudah hilang sebelum fitur ini ada.
    const mirrors = await q<Row>("SELECT id, branch, data, updated_at FROM documents");
    const known = new Set(ids);
    for (const m of mirrors) {
      const d = parse(m.data);
      if (d.sourceTable !== table || known.has(String(d.sourceId ?? ""))) continue;
      outcomes[await syncArchive(table, String(d.sourceId ?? ""), { dryRun: opts.dryRun })] += 1;
    }
    reports.push({ table, total: ids.length, outcomes });
  }
  return reports;
}

/** Field penanda cerminan; hanya `syncArchive()` yang boleh menulisnya. */
export const ARCHIVE_MARKER_KEYS: readonly string[] = ["sourceTable", "sourceId", "pdfKind", "autoArchived", "sourceDeleted"];

/** Klien tidak boleh membuat/mengubah penanda arsip lewat CRUD `documents`:
 *  penanda palsu bisa membuat dokumen manual tak bisa dihapus atau
 *  menyembunyikannya dari role tertentu. */
export function archiveMarkerError(table: string, before: Data | null, sent: Data | undefined): string | null {
  if (table !== "documents" || !sent) return null;
  for (const key of ARCHIVE_MARKER_KEYS) {
    if (!Object.hasOwn(sent, key)) continue;
    if (JSON.stringify(sent[key]) !== JSON.stringify(before?.[key])) {
      return `Field ${key} dikelola sistem arsip dan tidak bisa diubah`;
    }
  }
  return null;
}
