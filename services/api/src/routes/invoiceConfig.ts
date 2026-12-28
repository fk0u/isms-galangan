/* Rekening pembayaran & penanda tangan invoice untuk form invoice.
 *
 * Nilainya tersimpan di setting SET-INVOICE (Pengaturan), tetapi membaca
 * koleksi `settings` hanya untuk direktur/manager/pajak/developer. Akibatnya
 * role lain yang boleh membuat/mengubah invoice (finance, commercial, dst.)
 * melihat dropdown "Rekening pembayaran" kosong walau rekening sudah diisi
 * (laporan CTO 28 Des). Membuka seluruh `settings` ke role itu terlalu lebar
 * (ada SET-RBAC, tarif, ambang), jadi endpoint ini hanya mengirim isi
 * SET-INVOICE ke siapa pun yang boleh MENULIS invoice. Mengubah rekening tetap
 * lewat Pengaturan dengan izin tulis settings seperti sebelumnya. */
import type { FastifyInstance } from "fastify";
import { q } from "../db.js";
import { requireAuth } from "../auth.js";
import { ok } from "../envelope.js";
import { requirePermission } from "../policy.js";

export const INVOICE_CONFIG_ID = "SET-INVOICE";

export interface InvoiceConfigBank { bank: string; no: string; name: string }
export interface InvoiceConfigPayload { banks: InvoiceConfigBank[]; signerName: string; signerTitle: string; city: string }

const text = (o: Record<string, unknown>, k: string): string => String(o[k] ?? "").trim().slice(0, 120);
const asObj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {});

/** Urai baris settings.data SET-INVOICE. Baris rusak/kosong → config kosong (bukan error). */
export function parseInvoiceConfigRow(rawData: string | undefined): InvoiceConfigPayload {
  let value: unknown = null;
  try {
    value = asObj(rawData ? JSON.parse(rawData) : null).value;
    if (typeof value === "string") value = JSON.parse(value);
  } catch { value = null; }
  const o = asObj(value);
  const banks = (Array.isArray(o.banks) ? o.banks : [])
    .map((b) => { const r = asObj(b); return { bank: text(r, "bank"), no: text(r, "no"), name: text(r, "name") }; })
    .filter((b) => b.bank !== "" && b.no !== "");
  return { banks, signerName: text(o, "signerName"), signerTitle: text(o, "signerTitle"), city: text(o, "city") };
}

export function registerInvoiceConfigRoutes(app: FastifyInstance): void {
  app.get("/api/invoice-config", { preHandler: [requireAuth, requirePermission("invoices", "w")] }, async () => {
    const rows = await q<{ data: string }>("SELECT data FROM settings WHERE id = ?", [INVOICE_CONFIG_ID]);
    return ok({ config: parseInvoiceConfigRow(rows[0]?.data) });
  });
}
