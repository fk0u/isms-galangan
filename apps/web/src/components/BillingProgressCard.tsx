/* Progres tagihan proyek: kontrak -> ditagih -> dibayar, dari invoice Keuangan. */
import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { ReceiptText } from "lucide-react";
import { Card, ProgressBar, StatusBadge } from "./ui";
import { useStore } from "../data/store";
import { useModuleSync } from "../data/useModuleSync";
import { useT } from "../i18n/LanguageContext";
import { n_mat } from "../i18n/n_mat";
import { fmtPersen, fmtRupiah } from "../utils/format";
import { billingProgress } from "../utils/materialUsage";

export default function BillingProgressCard({ projectId, contract, progress, className = "" }: { projectId: string; contract: number; progress: number; className?: string }) {
  const { locale } = useT();
  const T = n_mat[locale];
  const navigate = useNavigate();
  const { data } = useStore();
  useModuleSync(["invoices"]);
  const invoices = useMemo(() => (data.invoices ?? []).filter((i) => String(i.project ?? "") === projectId), [data.invoices, projectId]);
  const b = useMemo(() => billingProgress(contract, invoices), [contract, invoices]);
  const draft = invoices.filter((i) => String(i.status) === "Draft").length;
  // Selisih 5% ke bawah dianggap pembulatan termin, bukan keterlambatan menagih.
  const behind = contract > 0 && progress - b.billedPct > 5;

  return (
    <Card className={`p-5 ${className}`}>
      <h3 className="flex items-center gap-2 text-sm font-semibold text-navy-900"><ReceiptText className="h-4 w-4" /> {T.billTitle}</h3>
      <p className="mt-0.5 text-xs text-steel-500">{T.billSub}</p>
      <dl className="mt-3 grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
        {([[T.billContract, b.contract], [T.billBilled, b.billed], [T.billPaid, b.paid], [T.billRemain, b.remaining]] as const).map(([label, v]) => (
          <div key={label} className="rounded-xl bg-surface px-3 py-2">
            <dt className="text-xs text-steel-500">{label}</dt>
            <dd className="font-bold tabular-nums text-navy-900">{fmtRupiah(v)}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 space-y-2 text-xs text-steel-600">
        {([[T.billWork, progress, "ocean"], [T.billBilled, b.billedPct, "amber"], [T.billPaid, b.paidPct, "green"]] as const).map(([label, v, tone]) => (
          <div key={label}>
            <div className="mb-1 flex justify-between"><span>{label}</span><span className="font-semibold text-navy-900">{fmtPersen(v)}</span></div>
            <ProgressBar value={Math.min(100, v)} tone={tone} />
          </div>
        ))}
      </div>
      {behind && <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800">{T.billBehind}</p>}
      <div className="mt-3 space-y-1">
        {invoices.map((i) => (
          <button key={String(i.id)} type="button" onClick={() => navigate("/keuangan")}
            className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-surface">
            <span className="font-mono text-xs font-medium text-navy-900">{String(i.noInv || i.id)}</span>
            <span className="tabular-nums text-steel-600">{fmtRupiah(Number(i.amount || 0))}</span>
            <StatusBadge status={String(i.status ?? "")} />
          </button>
        ))}
        {invoices.length === 0 && <p className="text-xs text-steel-400">{T.billNone}</p>}
      </div>
      {draft > 0 && <p className="mt-2 text-xs text-steel-500">{T.billDraft.replace("{n}", String(draft))}</p>}
    </Card>
  );
}
