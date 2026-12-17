/* Tab "Lembur": karyawan yang bekerja melewati jam pulang, dari ringkasan
 * harian mesin (server: /api/attendance/device-daily). Banner peringatan baru
 * muncul 1 jam setelah jam pulang supaya yang pulang telat beberapa menit
 * tidak langsung dianggap lembur. */
import { useCallback, useEffect, useId, useState } from "react";
import { AlarmClock } from "lucide-react";
import { Badge, EmptyState } from "../../components/ui";
import { useT } from "../../i18n/LanguageContext";
import { n_emp } from "../../i18n/n_emp";
import { apiFetch } from "../../services/http";
import type { Alert } from "../../utils/alerts";

interface Row { id: string; employee: { id: string; name: string }; checkIn: string; checkOut: string; overtimeMin: number; flags: string[] }
interface Daily { rows: Row[]; workHours: { start: string; end: string } }
export interface OtRow { id: string; name: string; checkIn: string; checkOut: string; overMin: number; stillIn: boolean }

const witaNow = (): Date => new Date(Date.now() + 8 * 3600_000);
const todayWita = (): string => witaNow().toISOString().slice(0, 10);
const nowMinWita = (): number => witaNow().getUTCHours() * 60 + witaNow().getUTCMinutes();
const toMin = (t: string): number => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
/** Masa tunggu sebelum notifikasi lembur muncul (menit setelah jam pulang). */
const ALERT_DELAY_MIN = 60;

/** Ambil daftar lembur satu tanggal. Karyawan yang masih di kantor (belum
 *  scan pulang) dihitung sampai sekarang, hanya untuk hari ini. */
function useOvertime(day: string): { rows: OtRow[]; end: string; loaded: boolean } {
  const [res, setRes] = useState<{ rows: OtRow[]; end: string; loaded: boolean }>({ rows: [], end: "17:00", loaded: false });
  const load = useCallback(async (): Promise<void> => {
    if (day === "") return;
    try {
      const d = await apiFetch<Daily>(`/api/attendance/device-daily?from=${day}&to=${day}`);
      const end = d.workHours?.end ?? "17:00";
      const live = day === todayWita() ? nowMinWita() - toMin(end) : 0;
      const rows = d.rows.flatMap((r): OtRow[] => {
        const stillIn = r.flags.includes("in_office");
        const overMin = stillIn ? Math.max(0, live) : r.overtimeMin;
        return overMin > 0 ? [{ id: r.id, name: r.employee.name, checkIn: r.checkIn, checkOut: stillIn ? "" : r.checkOut, overMin, stillIn }] : [];
      }).sort((a, b) => b.overMin - a.overMin);
      setRes({ rows, end, loaded: true });
    } catch { setRes((p) => ({ ...p, loaded: true })); }
  }, [day]);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    return () => window.clearInterval(t);
  }, [load]);
  return res;
}

const dur = (min: number, locale: string): string => {
  const h = Math.floor(min / 60), m = min % 60;
  return locale === "en" ? `${h}h ${m}m` : `${h} j ${m} m`;
};

/** Banner notifikasi di modul Absensi: tampil ≥1 jam setelah jam pulang hari
 *  ini bila masih ada yang bekerja lewat jam pulang. */
export function OvertimeAlert({ onOpen }: { onOpen: () => void }) {
  const { locale } = useT();
  const E = n_emp[locale];
  const { rows, end } = useOvertime(todayWita());
  if (nowMinWita() < toMin(end) + ALERT_DELAY_MIN || rows.length === 0) return null;
  return (
    <div role="status" className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
      <AlarmClock className="h-5 w-5 shrink-0 text-amber-700" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-navy-900">{E.otAlertTitle.replace("{n}", String(rows.length))}</p>
        <p className="text-xs text-steel-600">{E.otAlertSub.replace("{b}", end)}</p>
      </div>
      <button type="button" className="btn-secondary text-xs" onClick={onOpen}>{E.otAlertOpen}</button>
    </div>
  );
}

/** Item lonceng: muncul ≥1 jam setelah jam pulang hari ini bila masih ada yang
 *  lewat jam pulang. Id berisi tanggal supaya status "dibaca" berlaku per hari. */
export function useOvertimeBell(enabled: boolean, locale: string): Alert | null {
  const { rows, end } = useOvertime(enabled ? todayWita() : "");
  if (!enabled || rows.length === 0 || nowMinWita() < toMin(end) + ALERT_DELAY_MIN) return null;
  const E = n_emp[locale === "en" ? "en" : "id"];
  return { id: `overtime-${todayWita()}`, tone: "amber", text: E.otAlertTitle.replace("{n}", String(rows.length)), to: "/absensi?tab=Lembur" };
}

export default function OvertimeTab() {
  const { locale } = useT();
  const E = n_emp[locale];
  const [day, setDay] = useState(todayWita());
  const dateId = useId();
  const { rows, end, loaded } = useOvertime(day);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h3 className="text-[15px] font-semibold text-navy-900">{E.otTitle}</h3>
          <p className="text-xs text-steel-500">{E.otSub.replace("{b}", end)}</p>
        </div>
        <label htmlFor={dateId} className="flex flex-col text-xs text-steel-500">{E.dayDate}
          <input id={dateId} type="date" className="input mt-1 w-auto" value={day} max={todayWita()} onChange={(e) => { if (e.target.value) setDay(e.target.value); }} />
        </label>
      </div>
      {!loaded ? null : rows.length === 0 ? <EmptyState title={E.otEmpty} /> : (
        <div className="overflow-x-auto rounded-xl border border-steel-200">
          <table className="w-full text-sm">
            <thead className="bg-surface text-xs uppercase tracking-wide text-steel-500">
              <tr>
                <th scope="col" className="px-3 py-2 text-left">{E.otColEmp}</th>
                <th scope="col" className="px-3 py-2 text-center">{E.otColIn}</th>
                <th scope="col" className="px-3 py-2 text-center">{E.otColOut}</th>
                <th scope="col" className="px-3 py-2 text-right">{E.otColOver}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-steel-100">
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="px-3 py-2 font-medium text-navy-900">{r.name}</td>
                  <td className="px-3 py-2 text-center tabular-nums">{r.checkIn || "-"}</td>
                  <td className="px-3 py-2 text-center">{r.stillIn ? <Badge tone="green">{E.otStillIn}</Badge> : <span className="tabular-nums">{r.checkOut || "-"}</span>}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums text-ocean-700">+{dur(r.overMin, locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
