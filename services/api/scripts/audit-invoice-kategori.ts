/* Laporan invoice yang baris materialnya tersimpan sebagai Jasa (revisi CTO 29 Des).
 *
 * PPh 23 = tarif x nilai JASA, dan nilai jasa adalah jumlah baris berkategori
 * Jasa. Form memberi kategori default Jasa, jadi baris "Rincian Biaya Material
 * ..." yang lupa diganti ikut terhitung jasa dan PPh-nya terlalu besar
 * (laporan CTO 29 Des: PPh tercetak 2% x TOTAL).
 *
 * HANYA MEMBACA. Tidak ada yang ditulis ke database. Perbaikan dilakukan lewat
 * form "Ubah invoice" (ganti kategori baris ke Material, simpan): server
 * menghitung ulang PPh/grand total dan mencatat audit. Invoice Lunas /
 * Dihapusbukukan nominalnya terkunci - perlu keputusan keuangan (nota koreksi).
 *
 *   npm run audit:invoice-kategori
 */
import { closeDb, q } from "../src/db.js";
import { guessLineKategori, INVOICE_LOCKED_STATUS, invoiceMath } from "../src/invoiceMath.js";

type Data = Record<string, unknown>;

function rate(v: unknown, fallback: number): number {
  if (v === undefined || v === null || String(v).trim() === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 && n <= 100 ? n : fallback;
}

const rp = (n: number): string => `Rp ${Math.round(n).toLocaleString("id-ID")}`;

try {
  const rows = await q<{ id: string; data: string }>("SELECT id, data FROM invoices", []);
  let hit = 0;
  let locked = 0;
  for (const r of rows) {
    let d: Data;
    try { d = JSON.parse(r.data) as Data; } catch { continue; }
    const lines = Array.isArray(d.lines) ? (d.lines as unknown[]).filter((l): l is Data => typeof l === "object" && l !== null) : [];
    if (lines.length === 0) continue;
    const salah = lines.filter((l) => {
      const g = guessLineKategori(String(l.desc ?? ""));
      return g !== null && g !== (String(l.kategori ?? "Jasa") === "Material" ? "Material" : "Jasa");
    });
    if (salah.length === 0) continue;
    hit += 1;
    let jasa = 0;
    let material = 0;
    for (const l of lines) {
      const kat = guessLineKategori(String(l.desc ?? "")) ?? (String(l.kategori ?? "Jasa") === "Material" ? "Material" : "Jasa");
      const amt = Number(l.amount) || 0;
      if (kat === "Material") material += amt; else jasa += amt;
    }
    const pctBlank = d.retentionPct === undefined || d.retentionPct === null || String(d.retentionPct).trim() === "";
    const m = invoiceMath({
      jasa, material,
      ppnRate: rate(d.ppnRate, 12), pphRate: rate(d.pphRate, 2), skdt: d.skdt === true,
      dpApplied: Number(d.dpApplied) || 0, retentionPct: rate(d.retentionPct, 0),
      ...(pctBlank && Number(d.retentionAmt) > 0 ? { retentionFixed: Number(d.retentionAmt) } : {}),
    });
    const status = String(d.status ?? "");
    const isLocked = INVOICE_LOCKED_STATUS.has(status);
    if (isLocked) locked += 1;
    console.log(`${r.id} | ${String(d.noInv ?? "-")} | status ${status || "-"}${isLocked ? " (TERKUNCI)" : ""}`);
    for (const l of salah) console.log(`   baris "${String(l.desc ?? "").slice(0, 70)}" tersimpan ${String(l.kategori ?? "Jasa") || "Jasa"}, uraian menunjukkan ${guessLineKategori(String(l.desc ?? ""))}`);
    console.log(`   PPh sekarang ${rp(Number(d.pphAmt) || 0)} -> seharusnya ${rp(m.pph)}; grand ${rp(Number(d.grandTotal) || 0)} -> ${rp(m.grand)}`);
  }
  console.log(`\n${hit} dari ${rows.length} invoice punya baris dengan kategori bertentangan dengan uraiannya (${locked} terkunci: Lunas/Dihapusbukukan).`);
  if (hit > 0) console.log("Perbaiki lewat Keuangan > Piutang > Ubah invoice: ganti kategori baris ke Material lalu simpan. Tidak ada data yang diubah oleh skrip ini.");
} finally {
  await closeDb();
}
