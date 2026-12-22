/* Setting INVOICE_CONFIG: rekening pembayaran dan penanda tangan invoice.
 * Nilainya hanya hidup di database (repo ini publik), dan dibaca server saat
 * merakit PDF dari baris id SET-INVOICE. */
export interface InvoiceBank { bank: string; no: string; name: string }
export interface InvoiceConfig { banks: InvoiceBank[]; signerName: string; signerTitle: string; city: string }

export const INVOICE_CONFIG_ID = "SET-INVOICE";
export const INVOICE_CONFIG_KEY = "INVOICE_CONFIG";

const text = (o: Record<string, unknown>, k: string): string => String(o[k] ?? "").trim();

export function parseInvoiceConfig(raw: unknown): InvoiceConfig {
  let v: unknown = raw;
  if (typeof raw === "string") { try { v = JSON.parse(raw); } catch { v = null; } }
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const banks = Array.isArray(o.banks) ? o.banks : [];
  return {
    banks: banks.map((b) => {
      const r = (b && typeof b === "object" ? b : {}) as Record<string, unknown>;
      return { bank: text(r, "bank"), no: text(r, "no"), name: text(r, "name") };
    }).filter((b) => b.bank !== "" && b.no !== ""),
    signerName: text(o, "signerName"), signerTitle: text(o, "signerTitle"), city: text(o, "city"),
  };
}

export function invoiceConfigOf(settings: readonly object[] | undefined): InvoiceConfig {
  return parseInvoiceConfig(((settings ?? []) as readonly { key?: unknown; value?: unknown }[]).find((s) => s.key === INVOICE_CONFIG_KEY)?.value);
}

export const bankLabel = (b: InvoiceBank): string => `${b.bank} · ${b.no}${b.name ? ` · a/n ${b.name}` : ""}`;
