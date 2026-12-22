/* Barang keluar eceran/potongan (F3-G-03). Tersambung server → endpoint
 * transaksional /api/inventory/:id/issue; mode lokal → util yang sama. */
import { useCallback } from "react";
import { useStore } from "./store";
import { apiFetch, getJwt, isBackendConfigured } from "../services/http";
import { todayISO } from "../utils/format";
import { unitConversionOf } from "../utils/unitConversion";
import { conversionFromSheet, cutTotals, issueBase, type CutPiece, type CutTotals, type SheetSize } from "../utils/stockIssue";

export interface StockIssueArgs {
  itemId: string;
  qty?: number;
  cuts?: CutPiece[];
  /** Ukuran lembar/batang utuh bila barang belum punya konversi. */
  sheet?: SheetSize;
  vessel?: string;
  vesselId?: string;
  recipient?: string;
  projectId?: string;
  note: string;
  actor?: string;
}

export interface StockIssueResult { baseQty: number; baseUnit: string; totals?: CutTotals }

export function useStockIssue(): (a: StockIssueArgs) => Promise<StockIssueResult> {
  const { data, add, update, resyncCollections } = useStore();
  return useCallback(async (a) => {
    const link = {
      ...(a.vessel ? { vessel: a.vessel } : {}), ...(a.vesselId ? { vesselId: a.vesselId } : {}), ...(a.recipient ? { recipient: a.recipient } : {}),
    };
    if (isBackendConfigured() && getJwt() !== null) {
      const res = await apiFetch<StockIssueResult>(`/api/inventory/${encodeURIComponent(a.itemId)}/issue`, {
        method: "POST",
        body: JSON.stringify({
          ...(a.cuts ? { cuts: a.cuts } : { qty: a.qty }), note: a.note, ...link,
          ...(a.sheet ? { sheet: a.sheet } : {}), ...(a.projectId ? { projectId: a.projectId } : {}),
        }),
      });
      await resyncCollections(["inventory", "movements", "activities"]);
      return res;
    }
    const item = (data.inventory ?? []).find((i) => String(i.id) === a.itemId);
    if (!item) throw new Error("Item tidak ditemukan");
    const stored = unitConversionOf(item);
    const conv = stored ?? (a.sheet ? conversionFromSheet(a.sheet) : null);
    if (!conv) throw new Error("Item belum punya konversi satuan");
    const totals = a.cuts ? cutTotals(conv, a.cuts) : null;
    const qty = a.cuts ? (totals?.baseQty ?? 0) : Number(a.qty);
    if (!(qty > 0)) throw new Error("Ukuran potongan / jumlah tidak valid");
    const r = issueBase({ stock: Number(item.stock || 0), openBase: Number(item.openBase || 0) }, conv.perUnit, qty);
    if (!r.ok) throw new Error(r.error);
    await update("inventory", String(item.id), { stock: r.next.stock, openBase: r.next.openBase, ...(stored ? {} : { conversion: conv }) });
    await add("movements", {
      item: String(item.name), itemId: String(item.id), type: "Pengeluaran", qty, unit: conv.baseUnit,
      by: a.actor || "Gudang", date: todayISO(), tone: "out", note: a.note, additional: true,
      ...(a.cuts && totals ? { cuts: a.cuts, cutTotals: totals } : {}), ...link,
      ...(a.vessel ? { purpose: a.vessel } : {}), ...(a.recipient ? { pic: a.recipient } : {}), ...(a.projectId ? { ref: { projectId: a.projectId } } : {}),
    }, { action: "barang keluar eceran/potongan", module: "Inventori" });
    return { baseQty: qty, baseUnit: conv.baseUnit, ...(totals ? { totals } : {}) };
  }, [data.inventory, add, update, resyncCollections]);
}
