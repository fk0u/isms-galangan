/* Barang keluar langsung dari gudang untuk kapal (revisi klien 22 Des).
 * Tiga cara: utuh (satuan beli), eceran (satuan dasar), atau potongan kecil
 * dengan beberapa ukuran sekaligus. Selalu tersambung ke kapal, dan ke proyek
 * kapal itu bila ada, sehingga muncul di halaman kapal dan proyek. */
import { useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { AsyncButton, Card, Field, FormGrid, NumInput, toast } from "../../../components/ui";
import { Select } from "../../../components/inputs/Select";
import { SearchSelect } from "../../../components/SearchSelect";
import { useStore, type StoreItem } from "../../../data/store";
import { useStockIssue } from "../../../data/useStockIssue";
import { useT } from "../../../i18n/LanguageContext";
import { n_recv } from "../../../i18n/n_recv";
import { fmtJumlah, todayISO } from "../../../utils/format";
import { normVessel } from "../../../utils/materialUsage";
import { conversionFromSheet, cutTotals, sheetFromName, type CutPiece } from "../../../utils/stockIssue";
import { unitConversionOf } from "../../../utils/unitConversion";

type Mode = "utuh" | "eceran" | "potong";
interface CutRow { l: string; w: string; pcs: string }
interface SheetForm { l: string; w: string; t: string; kg: string }
const EMPTY_CUT: CutRow = { l: "", w: "", pcs: "1" };
const EMPTY_SHEET: SheetForm = { l: "", w: "", t: "", kg: "" };
const EMPTY = { itemId: "", qty: "", vessel: "", projectId: "", recipient: "", reason: "" };

export default function DirectIssueCard({ actor, itemOptions, stockLabel }: {
  actor: string;
  itemOptions: { value: string; label: string; subLabel?: string }[];
  stockLabel: (it: StoreItem) => string;
}) {
  const { locale } = useT();
  const T = n_recv[locale];
  const { data, add, update } = useStore();
  const issue = useStockIssue();
  const [form, setForm] = useState(EMPTY);
  const [mode, setMode] = useState<Mode>("utuh");
  const [shape, setShape] = useState<"plat" | "batang">("plat");
  const [cuts, setCuts] = useState<CutRow[]>([EMPTY_CUT]);
  const [sheet, setSheet] = useState<SheetForm>(EMPTY_SHEET);

  const item = (data.inventory ?? []).find((i) => String(i.id) === form.itemId);
  const conv = item ? unitConversionOf(item) : null;
  const isPlate = conv ? !!conv.dims?.lengthMm && !!conv.dims?.widthMm : shape === "plat";
  const canCut = !conv || isPlate || conv.baseUnit === "meter";

  const vesselOptions = useMemo(() => (data.vessels ?? []).map((v) => ({ value: String(v.name ?? v.id), label: String(v.name ?? v.id) })), [data.vessels]);
  // Penerima = karyawan atau pemborong; boleh ketik bebas bila belum terdaftar.
  const recipientOptions = useMemo(() => [
    ...(data.employees ?? []).map((e) => ({ value: String(e.name ?? e.id), label: String(e.name ?? e.id), subLabel: T.recvEmp })),
    ...(data.subcontractors ?? []).map((c) => ({ value: String(c.name ?? c.id), label: String(c.name ?? c.id), subLabel: T.recvSub })),
  ].filter((o) => o.label), [data.employees, data.subcontractors, T.recvEmp, T.recvSub]);
  const projectsOf = (vessel: string): StoreItem[] => {
    const v = normVessel(vessel);
    return v === "" ? [] : ((data.projects ?? []) as unknown as StoreItem[]).filter((p) => normVessel(p.vessel) === v)
      .sort((a, b) => Number(a.status === "Selesai") - Number(b.status === "Selesai") || String(b.start ?? "").localeCompare(String(a.start ?? "")));
  };
  const vesselProjects = projectsOf(form.vessel);

  const pickItem = (itemId: string) => {
    const it = (data.inventory ?? []).find((i) => String(i.id) === itemId);
    const s = it ? sheetFromName(it.name) : null;
    setForm({ ...form, itemId, qty: "" });
    setMode("utuh");
    setCuts([EMPTY_CUT]);
    setShape(s || !it || /plat|pelat/i.test(String(it.name)) ? "plat" : "batang");
    setSheet(s ? { l: String(s.lengthMm), w: String(s.widthMm ?? ""), t: String(s.thicknessMm ?? ""), kg: "" } : EMPTY_SHEET);
  };
  // Hanya proyek yang masih berjalan dipilih otomatis; proyek selesai harus dipilih sendiri.
  const pickVessel = (vessel: string) => {
    const aktif = projectsOf(vessel).filter((p) => p.status !== "Selesai");
    setForm({ ...form, vessel, projectId: aktif.length === 1 ? String(aktif[0].id) : "" });
  };

  const n = (s: string): number => Number(s) || 0;
  const sheetSize = conv ? undefined : {
    lengthMm: n(sheet.l), ...(isPlate && n(sheet.w) > 0 ? { widthMm: n(sheet.w) } : {}),
    ...(isPlate && n(sheet.t) > 0 ? { thicknessMm: n(sheet.t) } : {}), ...(n(sheet.kg) > 0 ? { weightKg: n(sheet.kg) } : {}),
  };
  const sheetReady = conv !== null || (n(sheet.l) > 0 && (!isPlate || n(sheet.w) > 0));
  const cutConv = conv ?? (sheetSize && sheetReady ? conversionFromSheet(sheetSize) : null);
  const pieces: CutPiece[] = cuts.map((c) => ({ lengthMm: n(c.l), ...(isPlate ? { widthMm: n(c.w) } : {}), pcs: n(c.pcs) }));
  const totals = cutConv ? cutTotals(cutConv, pieces) : null;

  const save = async () => {
    if (!item) { toast(T.pickItem, "info"); return; }
    // Gudang mengeluarkan langsung tanpa permintaan/persetujuan; cukup catat kapal & penerima.
    const vessel = form.vessel.trim();
    const recipient = form.recipient.trim();
    if (!vessel) { toast(T.vesselReq, "info"); return; }
    if (!recipient) { toast(T.recipientReq, "info"); return; }
    const vesselId = (data.vessels ?? []).find((v) => normVessel(v.name) === normVessel(vessel))?.id;
    const note = [`${T.vessel}: ${vessel}`, `${T.recipient}: ${recipient}`, form.reason.trim()].filter(Boolean).join(" · ").slice(0, 500);
    const link = { vessel, ...(vesselId ? { vesselId: String(vesselId) } : {}), recipient };
    try {
      if (mode === "utuh") {
        const qty = n(form.qty);
        if (!(qty > 0)) { toast(T.qtyInvalid, "info"); return; }
        if (qty > Number(item.stock || 0)) { toast(T.stockShort, "info"); return; }
        await update("inventory", String(item.id), { stock: Number(item.stock || 0) - qty });
        await add("movements", {
          item: String(item.name), itemId: String(item.id), type: "Pengeluaran", qty, unit: String(item.unit ?? "pcs"),
          by: `${recipient} (${vessel})`, date: todayISO(), tone: "out", note, additional: true,
          ...link, purpose: vessel, pic: recipient, ...(form.projectId ? { ref: { projectId: form.projectId } } : {}),
        }, { action: "barang keluar additional", target: `${String(item.name)} × ${qty}`, module: "Inventori" });
        toast(T.outAddDone.replace("{n}", `${String(item.name)} × ${fmtJumlah(qty)}`));
      } else {
        if (mode === "potong" && !totals) { toast(T.cutInvalid, "info"); return; }
        if (mode === "eceran" && !(n(form.qty) > 0)) { toast(T.qtyInvalid, "info"); return; }
        const res = await issue({
          itemId: String(item.id), note, actor, ...link, ...(form.projectId ? { projectId: form.projectId } : {}),
          ...(mode === "potong" ? { cuts: pieces, ...(sheetSize ? { sheet: sheetSize } : {}) } : { qty: n(form.qty) }),
        });
        toast(T.outAddDone.replace("{n}", `${String(item.name)} ${fmtJumlah(res.baseQty)} ${res.baseUnit}`));
      }
      setForm(EMPTY); setMode("utuh"); setCuts([EMPTY_CUT]); setSheet(EMPTY_SHEET);
    } catch (e) { toast(e instanceof Error ? e.message : String(e), "info"); }
  };

  const modes: [Mode, string][] = [
    ["utuh", T.modeWhole.replace("{u}", String(item?.unit ?? ""))],
    ...(conv && !isPlate ? [["eceran", T.modeBase.replace("{u}", conv.baseUnit)] as [Mode, string]] : []),
    ...(canCut ? [["potong", T.modeCut] as [Mode, string]] : []),
  ];
  const setCut = (i: number, patch: Partial<CutRow>) => setCuts(cuts.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  return (
    <Card className="p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-navy-900">{T.addOutTitle}</h3>
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800">{T.badgeAdditional}</span>
      </div>
      <p className="mb-3 mt-0.5 text-xs text-steel-500">{T.addOutSub}</p>
      <Field label={T.item} required>
        <SearchSelect value={form.itemId} onChange={pickItem} options={itemOptions} placeholder={T.pickSearch} ariaLabel={T.item} emptyText={T.noItem} />
      </Field>
      {item && (
        <>
          <p className="mt-1 text-xs text-steel-600">{T.stockLbl}: <strong className="text-navy-900">{stockLabel(item)}</strong></p>
          <div className="my-3 flex flex-wrap gap-1.5" role="group" aria-label={T.modeLbl}>
            {modes.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={mode === k} onClick={() => setMode(k)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${mode === k ? "border-navy-900 bg-navy-900 text-white" : "border-steel-200 bg-white text-steel-600 hover:bg-steel-50"}`}>{label}</button>
            ))}
          </div>
        </>
      )}
      {mode !== "potong" ? (
        <div className={item ? "" : "mt-3"}>
        <Field label={mode === "eceran" && conv ? T.unitBase.replace("{u}", conv.baseUnit) : item?.unit ? T.unitBase.replace("{u}", String(item.unit)) : T.qty} required>
          <NumInput min={0} step={0.01} className="input" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} />
        </Field>
        </div>
      ) : (
        <div className="space-y-3 rounded-xl border border-steel-200 bg-surface p-3">
          {conv ? (
            <p className="text-xs text-steel-600">
              {isPlate
                ? T.cutHint.replace("{L}", fmtJumlah(Number(conv.dims?.lengthMm))).replace("{W}", fmtJumlah(Number(conv.dims?.widthMm))).replace("{kg}", fmtJumlah(Number(conv.dims?.weightKg ?? conv.perUnit)))
                : T.barHint.replace("{m}", fmtJumlah(conv.perUnit))}
            </p>
          ) : (
            <div>
              <p className="text-xs font-semibold text-navy-900">{T.sheetTitle}</p>
              <p className="mb-2 text-xs text-steel-500">{T.sheetHint}</p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                <Field label={T.shape}>
                  <Select className="input" value={shape} onChange={(e) => setShape(e.target.value === "batang" ? "batang" : "plat")}>
                    <option value="plat">{T.shapePlate}</option>
                    <option value="batang">{T.shapeBar}</option>
                  </Select>
                </Field>
                <Field label={T.sheetL}><NumInput min={0} className="input" value={sheet.l} onChange={(e) => setSheet({ ...sheet, l: e.target.value })} /></Field>
                {isPlate && <Field label={T.sheetW}><NumInput min={0} className="input" value={sheet.w} onChange={(e) => setSheet({ ...sheet, w: e.target.value })} /></Field>}
                {isPlate && <Field label={T.sheetT}><NumInput min={0} step={0.1} className="input" value={sheet.t} onChange={(e) => setSheet({ ...sheet, t: e.target.value })} /></Field>}
                <Field label={T.sheetKg}><NumInput min={0} step={0.01} className="input" value={sheet.kg} placeholder={isPlate && cutConv ? fmtJumlah(cutConv.perUnit) : ""} onChange={(e) => setSheet({ ...sheet, kg: e.target.value })} /></Field>
              </div>
            </div>
          )}
          {cuts.map((c, i) => (
            <div key={i} className={`grid items-end gap-2 ${isPlate ? "grid-cols-[1fr_1fr_4.5rem_auto]" : "grid-cols-[1fr_4.5rem_auto]"}`}>
              <Field label={T.cutL}><NumInput min={0} className="input" value={c.l} onChange={(e) => setCut(i, { l: e.target.value })} /></Field>
              {isPlate && <Field label={T.cutW}><NumInput min={0} className="input" value={c.w} onChange={(e) => setCut(i, { w: e.target.value })} /></Field>}
              <Field label={T.cutPcs}><NumInput min={1} step={1} className="input" value={c.pcs} onChange={(e) => setCut(i, { pcs: e.target.value })} /></Field>
              <button type="button" className="mb-2 rounded p-1 text-rose-600 hover:bg-rose-50 disabled:opacity-30" disabled={cuts.length === 1} aria-label={T.cutDel} onClick={() => setCuts(cuts.filter((_, j) => j !== i))}><Trash2 className="h-4 w-4" /></button>
            </div>
          ))}
          <button type="button" className="btn-secondary text-xs" onClick={() => setCuts([...cuts, EMPTY_CUT])}><Plus className="h-3.5 w-3.5" /> {T.cutAdd}</button>
          <div className="grid grid-cols-3 gap-2 rounded-lg bg-white p-3 text-center" aria-live="polite">
            {([[T.totPcs, totals ? fmtJumlah(totals.pcs) : "-"],
              [T.totDim, totals ? (isPlate ? `${fmtJumlah(totals.areaM2)} m²` : `${fmtJumlah(totals.lengthM)} m`) : "-"],
              [T.totKg, totals && totals.weightKg > 0 ? `${fmtJumlah(totals.weightKg)} kg` : "-"]] as const).map(([label, v]) => (
              <div key={label}><p className="text-[11px] text-steel-500">{label}</p><p className="text-base font-bold tabular-nums text-navy-900">{v}</p></div>
            ))}
          </div>
        </div>
      )}
      <div className="mt-3">
      <FormGrid>
        <Field label={T.vessel} required>
          <SearchSelect value={form.vessel} onChange={pickVessel} options={vesselOptions} placeholder={T.vesselPh} ariaLabel={T.vessel} allowCustom />
        </Field>
        <Field label={T.colProject} hint={form.vessel && vesselProjects.length === 0 ? T.projNone : T.projHint}>
          <Select className="input" value={form.projectId} disabled={vesselProjects.length === 0} onChange={(e) => setForm({ ...form, projectId: e.target.value })}>
            <option value="">{T.projEmpty}</option>
            {vesselProjects.map((p) => <option key={String(p.id)} value={String(p.id)}>{String(p.id)} · {String(p.status ?? "")}</option>)}
          </Select>
        </Field>
        <Field label={T.recipient} required>
          <SearchSelect value={form.recipient} onChange={(v) => setForm({ ...form, recipient: v })} options={recipientOptions} placeholder={T.recipientPh} ariaLabel={T.recipient} allowCustom />
        </Field>
        <Field label={T.noteOpt}>
          <input className="input" maxLength={300} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder={T.reasonPh} />
        </Field>
      </FormGrid>
      </div>
      <AsyncButton className="btn-primary mt-3 text-xs" onAction={save}>{T.outSave}</AsyncButton>
    </Card>
  );
}
