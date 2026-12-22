// Rekening pembayaran & penanda tangan yang tercetak di invoice (revisi klien
// 22 Des). Baris pertama = rekening utama, dipakai bila invoice tidak memilih.
import { useEffect, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AsyncButton, Card, Field, FormGrid, toast } from "../../components/ui";
import { useStore } from "../../data/store";
import { useT } from "../../i18n/LanguageContext";
import { n_invoice } from "../../i18n/n_invoice";
import { INVOICE_CONFIG_ID, INVOICE_CONFIG_KEY, parseInvoiceConfig, type InvoiceBank, type InvoiceConfig } from "../../utils/invoiceConfig";

const EMPTY_BANK: InvoiceBank = { bank: "", no: "", name: "" };

export default function InvoiceConfigCard({ canWrite }: { canWrite: boolean }) {
  const { locale } = useT();
  const T = n_invoice[locale];
  const { data, update, add, log } = useStore();
  const row = (data.settings ?? []).find((s) => s.key === INVOICE_CONFIG_KEY);
  const saved = JSON.stringify(parseInvoiceConfig(row?.value));
  const [form, setForm] = useState<InvoiceConfig>(() => parseInvoiceConfig(row?.value));
  // Ikuti nilai server bila berubah dari perangkat lain (realtime).
  useEffect(() => { setForm(JSON.parse(saved) as InvoiceConfig); }, [saved]);

  const banks = form.banks.length > 0 ? form.banks : [EMPTY_BANK];
  const setBank = (i: number, patch: Partial<InvoiceBank>) =>
    setForm({ ...form, banks: banks.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  const save = async (): Promise<void> => {
    const isi = banks.filter((b) => b.bank.trim() || b.no.trim() || b.name.trim());
    if (isi.some((b) => !b.bank.trim() || !b.no.trim() || !b.name.trim())) { toast(T.cfgBankIncomplete, "info"); return; }
    const value = JSON.stringify(parseInvoiceConfig({ ...form, banks: isi }));
    try {
      if (row) await update("settings", String(row.id), { value });
      else await add("settings", { id: INVOICE_CONFIG_ID, key: INVOICE_CONFIG_KEY, value, label: T.cfgTitle, group: "Perusahaan" });
      log("mengubah rekening & penanda tangan invoice", `${isi.length} rekening`, "Pengaturan");
      toast(T.cfgSaved);
    } catch (e) { toast(e instanceof Error ? e.message : T.cfgFail, "info"); }
  };

  return (
    <Card className="mb-4 p-4">
      <h3 className="text-sm font-semibold text-navy-900">{T.cfgTitle}</h3>
      <p className="mb-3 text-xs text-steel-500">{T.cfgHint}</p>
      <div className="space-y-2">
        {banks.map((b, i) => (
          <div key={i} className="grid grid-cols-1 items-end gap-2 rounded-xl bg-surface p-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Field label={i === 0 ? T.cfgBankMain : T.cfgBank}><input className="input" maxLength={80} disabled={!canWrite} value={b.bank} placeholder={T.cfgBankPh} onChange={(e) => setBank(i, { bank: e.target.value })} /></Field>
            <Field label={T.cfgNo}><input className="input font-mono" maxLength={40} disabled={!canWrite} value={b.no} onChange={(e) => setBank(i, { no: e.target.value })} /></Field>
            <Field label={T.cfgName}><input className="input" maxLength={80} disabled={!canWrite} value={b.name} onChange={(e) => setBank(i, { name: e.target.value })} /></Field>
            {canWrite && (
              <button type="button" className="mb-2 rounded p-1 text-rose-600 hover:bg-rose-50" aria-label={T.cfgDel}
                onClick={() => setForm({ ...form, banks: banks.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
            )}
          </div>
        ))}
      </div>
      {canWrite && (
        <button type="button" className="btn-secondary mt-2 text-xs" onClick={() => setForm({ ...form, banks: [...banks, EMPTY_BANK] })}>
          <Plus className="h-3.5 w-3.5" /> {T.cfgAdd}
        </button>
      )}
      <div className="mt-4">
        <FormGrid>
          <Field label={T.cfgSigner} hint={T.cfgSignerHint}><input className="input" maxLength={80} disabled={!canWrite} value={form.signerName} onChange={(e) => setForm({ ...form, signerName: e.target.value })} /></Field>
          <Field label={T.cfgSignerTitle}><input className="input" maxLength={80} disabled={!canWrite} value={form.signerTitle} placeholder="Manajer Utama" onChange={(e) => setForm({ ...form, signerTitle: e.target.value })} /></Field>
          <Field label={T.cfgCity}><input className="input" maxLength={60} disabled={!canWrite} value={form.city} placeholder="Samarinda" onChange={(e) => setForm({ ...form, city: e.target.value })} /></Field>
        </FormGrid>
      </div>
      {canWrite && <div className="mt-3 flex justify-end"><AsyncButton className="btn-primary" onAction={save}>{T.cfgSave}</AsyncButton></div>}
    </Card>
  );
}
