/* Material keluar dari gudang untuk satu proyek atau satu kapal. Dibaca langsung
 * dari pergerakan stok Inventori (bukan catatan terpisah) supaya selalu sama. */
import { useMemo, useState } from "react";
import { PackageOpen } from "lucide-react";
import { Card, EmptyState } from "./ui";
import { useStore, type StoreItem } from "../data/store";
import { useModuleSync } from "../data/useModuleSync";
import { useT } from "../i18n/LanguageContext";
import { n_mat } from "../i18n/n_mat";
import { fmtJumlah, fmtRupiah, fmtTanggal } from "../utils/format";
import { movementProjectId, movementValue, normVessel, projectMaterial, vesselMaterial } from "../utils/materialUsage";
import type { CutPiece, CutTotals } from "../utils/stockIssue";

const PAGE = 10;

export function cutText(m: StoreItem): string {
  const cuts = Array.isArray(m.cuts) ? (m.cuts as CutPiece[]) : [];
  const t = m.cutTotals as CutTotals | undefined;
  if (cuts.length === 0) return "";
  const list = cuts.map((c) => `${fmtJumlah(c.lengthMm)}${c.widthMm ? ` × ${fmtJumlah(c.widthMm)}` : ""} mm × ${c.pcs}`).join("; ");
  const dim = t ? (t.areaM2 > 0 ? `${fmtJumlah(t.areaM2)} m²` : `${fmtJumlah(t.lengthM)} m`) : "";
  return dim ? `${list} = ${dim}${t && t.weightKg > 0 ? `, ${fmtJumlah(t.weightKg)} kg` : ""}` : list;
}

export default function MaterialOutCard({ projectId, vessel, className = "" }: { projectId?: string; vessel: string; className?: string }) {
  const { locale } = useT();
  const T = n_mat[locale];
  const { data } = useStore();
  useModuleSync(["movements", "inventory", "projects"]);
  const [limit, setLimit] = useState(PAGE);

  const { rows, vesselOnly } = useMemo(() => {
    const all = data.movements ?? [];
    const projects = data.projects ?? [];
    let linked: StoreItem[];
    let extra: StoreItem[] = [];
    if (projectId) {
      const u = projectMaterial(all, projectId, vessel, new Set(projects.map((p) => String(p.id))));
      linked = u.linked;
      extra = u.vesselOnly;
    } else {
      const v = normVessel(vessel);
      linked = vesselMaterial(all, vessel, new Set(projects.filter((p) => normVessel(p.vessel) === v).map((p) => String(p.id))));
    }
    return { rows: [...linked].sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? ""))), vesselOnly: extra };
  }, [data.movements, data.projects, projectId, vessel]);

  const itemById = useMemo(() => new Map((data.inventory ?? []).map((i) => [String(i.id), i])), [data.inventory]);
  const value = (m: StoreItem): number => movementValue(m, itemById.get(String(m.itemId)));
  const total = rows.reduce((s, m) => s + value(m), 0);
  const noCost = rows.filter((m) => !(Number(itemById.get(String(m.itemId))?.cost) > 0)).length;

  return (
    <Card className={`p-5 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-sm font-semibold text-navy-900"><PackageOpen className="h-4 w-4" /> {T.title}</h3>
          <p className="mt-0.5 text-xs text-steel-500">{T.sub}</p>
        </div>
        <div className="text-right">
          <p className="text-lg font-bold tabular-nums text-navy-900">{fmtRupiah(total)}</p>
          <p className="text-xs text-steel-500">{T.count.replace("{n}", fmtJumlah(rows.length))}</p>
        </div>
      </div>
      {rows.length === 0 ? <div className="mt-3"><EmptyState title={T.empty} subtitle={T.emptyDesc} /></div> : (
        <div className="mt-3 overflow-x-auto">
          <table className="w-full">
            <thead><tr>{[T.colDate, T.colItem, T.colQty, T.colBy, ...(projectId ? [] : [T.colProject]), T.colValue].map((h) => <th key={h} className="th">{h}</th>)}</tr></thead>
            <tbody className="divide-y divide-steel-100">
              {rows.slice(0, limit).map((m) => (
                <tr key={String(m.id)}>
                  <td className="td whitespace-nowrap text-xs">{fmtTanggal(String(m.date ?? ""))}</td>
                  <td className="td">
                    <p className="text-sm font-medium text-navy-900">{String(m.item ?? "-")}</p>
                    {cutText(m) && <p className="text-[11px] text-steel-500">{cutText(m)}</p>}
                  </td>
                  <td className="td whitespace-nowrap text-sm font-semibold tabular-nums">{fmtJumlah(Number(m.qty || 0))} {String(m.unit ?? "")}</td>
                  <td className="td text-xs text-steel-600">{String(m.recipient ?? m.pic ?? m.by ?? "-")}</td>
                  {!projectId && <td className="td font-mono text-xs text-steel-600">{(data.projects ?? []).some((p) => String(p.id) === movementProjectId(m)) ? movementProjectId(m) : "-"}</td>}
                  <td className="td whitespace-nowrap text-right text-sm tabular-nums">{fmtRupiah(value(m))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {rows.length > limit && <button type="button" className="btn-secondary mt-3 text-xs" onClick={() => setLimit(limit + 25)}>{T.more.replace("{n}", fmtJumlah(rows.length - limit))}</button>}
      {noCost > 0 && <p className="mt-2 text-xs text-amber-700">{T.noCost.replace("{n}", fmtJumlah(noCost))}</p>}
      {vesselOnly.length > 0 && <p className="mt-2 rounded-lg bg-surface px-3 py-2 text-xs text-steel-600">{T.vesselOnly.replace("{n}", fmtJumlah(vesselOnly.length)).replace("{v}", vessel)}</p>}
    </Card>
  );
}
