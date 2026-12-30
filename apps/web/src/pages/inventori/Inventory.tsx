import { useEffect, useMemo, useRef, useState } from "react";
import { getSetting } from "../../utils/settings";
import { nextSku } from "../../utils/sku";
import { Link, useSearchParams } from "react-router-dom";
import {
  Plus,
  Package,
  ArrowDownToLine,
  ArrowUpFromLine,
  AlertTriangle,
  Warehouse,
  Eye,
  Pencil,
  ClipboardCheck,
  ClipboardList,
  Repeat,
  Barcode,
  BookmarkPlus,
  ListChecks,
  Printer,
  Upload,
  Download,
  FileSpreadsheet,
  Camera,
  History,
  Trash2,
  Check,
  ShoppingCart,
} from "lucide-react";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import { QRCodeSVG } from "qrcode.react";
import { Card, CardHeader, PageHeader, Badge, KpiCard, Tabs, ChartTooltip, Modal, Field, FormGrid, toast, EmptyState, ProgressBar, SortTh, toggleSort, sortRows, usePager, useDebouncedValue, ConfirmModal,
  NumInput, AsyncButton, SecureImg,
  SearchBox, rowMatches,
  RowAction,
  EntityPicker,
} from "../../components/ui";
import type { SortState } from "../../components/ui";
import { useStore, type StoreItem } from "../../data/store";
import { findUsages } from "../../utils/usages";
import { sameName } from "../../utils/names";
import { employeeOptions, isKnownEmployee } from "../../utils/employeeOptions";
import { categoryWarnings, katalogBadge, levelTally, warnLevelOf, warnRankOf, effectiveMinStock, type WarnLevel } from "../../utils/inventoryWarn";
import {
  DEAD_REASONS,
  deadImpactTone,
  deadPatch,
  deadStockRows,
  deadSummaryByReason,
  type DeadReason,
} from "../../utils/deadStock";
import {
  WAREHOUSE_TYPES,
  allWarehouseNames,
  movementFlow,
  movementTouchesWh,
  movementVessel,
  warehouseStockRows,
  type WarehouseStock,
} from "../../utils/warehouse";
import { useModuleSync } from "../../data/useModuleSync";
import { usePoActions } from "../../data/usePoActions";
import { useApproveMaterialRequest, useFulfillMaterialRequest } from "../../data/useMaterialRequest";
import type { CollectionKey } from "../../data/store";
import { apiFetch, isBackendConfigured } from "../../services/http";
import { uploadFile } from "../../services/upload";
import { fmtJumlah, fmtRupiah, fmtMiliar, fmtPersen, fmtTanggal, parseRupiah, todayISO } from "../../utils/format";
import { createdAtOf, lastTouchedAt } from "../../utils/timestamps";
import { exportExcel } from "../../utils/export";
import { vesselByName, vesselOfMovement } from "../../utils/materialUsage";
import { SearchSelect } from "../../components/SearchSelect";
import { exportWarehouseReport, exportWarehouseTemplate, inRowOf, isInRow, isOutRow, outRowOf, warehouseRowContext } from "../../utils/warehouseReport";
import { readSheetRows, sheetDate, sheetNumber } from "../../utils/readSheet";
import { sbTonasePlat, sbSjNumber, sbTtNumber, maxSeq, parseSjSeq } from "../../utils/sb";
import { pdfServerReady } from "../../services/pdfClient";
import { usePdfDoc } from "../../components/usePdfDoc";
import { FilterPopover } from "../../components/FilterPopover";
import { useT } from "../../i18n/LanguageContext";
import { n_inv } from "../../i18n/n_inv";
import { AlertBannerView, flashPick, notifRowId, useModuleAlert, useNotifFlash } from "../../components/AlertBanner";
import { useDeepLinkParams, useDeepLinkTarget } from "../../components/useDeepLink";
import { rowHighlightClass } from "../../components/rowHighlight";
import { itemTrend, lowStockTrend, stockValueTrend, warehouseTrend } from "../../data";
import CatalogMaterialForm, { type MaterialFormValues } from "./tabs/CatalogMaterialForm";
import ReceiveIssueTab from "./tabs/ReceiveIssueTab";
import { n_recv } from "../../i18n/n_recv";
import { buildUnitConversion, conversionRuleForCategory, defaultPurchaseUnitForCategory, formatUnitConversion, unitConversionOf, unitConversionRequiredForEdit } from "../../utils/unitConversion";
import { useAuth, hasPermission } from "../../auth/auth";
import { Select } from "../../components/inputs/Select";

const emptyForm: MaterialFormValues = {
  name: "", category: "Baja", sku: "", warehouse: "Gudang Baja A", rack: "", bin: "",
  stock: "0", minStock: "0", unit: "pcs", cost: "0", volume: "0", batch: "",
  conversionAmount: "", conversionBaseUnit: "", conversionLengthMm: "", conversionWidthMm: "",
  conversionThicknessMm: "", conversionWeightKg: "", photoUrl: "", matType: "habis-pakai", eceran: false,
};

/* Form gudang. `capacity` string (input angka) - dikonversi saat submit.
   `aktif` boolean untuk menonaktifkan gudang tanpa menghapusnya (baris
   historis movement tetap menunjuk nama yang sama). */
const emptyWhForm = { name: "", type: "", capacity: "", lokasi: "", pic: "", aktif: true };

/* Jenis material: habis-pakai | retur | service. Eceran = flag terpisah (konversi satuan). */
const MAT_TYPES = ["habis-pakai", "retur", "service"] as const;
function isEceran(it: StoreItem): boolean {
  return it.eceran === true || String((it as Record<string, unknown>).eceran ?? "").toLowerCase() === "true";
}
function matTypeOf(it: StoreItem): string {
  const v = String(it.matType ?? "habis-pakai").trim().toLowerCase();
  if (v === "eceran") return "habis-pakai";
  return (MAT_TYPES as readonly string[]).includes(v) ? v : "habis-pakai";
}
function matTone(t: string): "gray" | "blue" | "teal" {
  return t === "retur" ? "blue" : t === "service" ? "teal" : "gray";
}
function matLabel(t: string): string {
  return t === "retur" ? "Retur (bisa kembali)" : t === "service" ? "Service (jasa)" : "Habis pakai";
}

/* Label tabel surat jalan / tanda terima tidak lagi ada di FE: dokumennya
   dirakit server, dan labelnya ikut dari factory yang sama untuk semua
   pemanggil - jadi tidak ada lagi tempat kedua yang bisa berbeda. */

/* Label "Mon YYYY" untuk deret statis, bulan berjalan terakhir. */

/* Nomor DO format RawData: nn/DO-SB/SMD/m/yyyy. */
const ROMAWII = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
function doNumber(seq: number, date = new Date()): string {
  return `${String(seq).padStart(2, "0")}/DO-SB/SMD/${ROMAWII[date.getMonth()]}/${date.getFullYear()}`;
}

function moveLabel(type: string): string {
  if (type === "Penerimaan") return "Barang Masuk";
  if (type === "Pengeluaran") return "Barang Keluar";
  if (type === "Selisih Opname") return "Opname";
  if (type === "Transfer") return "Transfer";
  if (type === "Retur") return "Retur";
  return type;
}
/* whFlowOf() DIHAPUS. Fungsi ini menggabungkan asal+tujuan jadi satu string
   ("dari X · ke Y"), yang tidak bisa dipakai untuk:
     - memfilter per gudang (substring match bikin "Gudang B" kena "Gudang Baja A"),
     - menyortir asal dan tujuan terpisah,
     - menampilkan kolom Dari Gudang / Ke Gudang terpisah.
   Penggantinya: movementFlow() di utils/warehouse.ts yang mengembalikan
   { from, to, internal, kind } terstruktur. */
function grGiTip(type: string, locale: string): string {
  if (type === "Penerimaan") return locale === "en" ? "Goods in" : "Barang Masuk";
  if (type === "Pengeluaran") return locale === "en" ? "Goods out" : "Barang Keluar";
  return String(type);
}

function moveTone(type: string, tone: string): "green" | "amber" | "blue" | "navy" | "red" | "gray" {
  if (type === "Penerimaan") return "green";
  if (type === "Pengeluaran") return "amber";
  if (type === "Selisih Opname") return "blue";
  if (type === "Transfer") return "navy";
  if (type === "Retur") return "red";
  return tone === "in" ? "green" : "gray";
}

interface Reservation { project: string; qty: number }
interface BatchRow { batch: string; qty: number; date: string }

/* QR-only: barcode CSS lama dihapus, label memakai QRCodeSVG. */
function binOf(it: StoreItem): string {
  return String(it.bin ?? "").trim();
}

/* Payload QR eksternal: SKU stabil sebagai identifier scan. */
function qrPayloadOf(it: StoreItem): string {
  return String(it.sku ?? "").trim();
}

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorInstance {
  detect(source: HTMLVideoElement): Promise<DetectedBarcode[]>;
}

type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorInstance;

function getBarcodeDetector(): BarcodeDetectorCtor | undefined {
  return (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
}

/* Modal scan kamera: getUserMedia + BarcodeDetector native, tanpa dep. */
function ScanModal({ onDetect, onClose }: { onDetect: (value: string) => void; onClose: () => void }) {
  const { locale } = useT();
  const S = n_inv[locale];
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const cbRef = useRef(onDetect);
  cbRef.current = onDetect;
  const [msg, setMsg] = useState(S.scanPreparing);
  const [manual, setManual] = useState("");
  const [detectorOk, setDetectorOk] = useState(true);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let timer = 0;
    let stopped = false;
    const Ctor = getBarcodeDetector();
    if (!Ctor) setDetectorOk(false);
    const start = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          setMsg(S.scanNoCamera);
          return;
        }
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play().catch(() => undefined);
        }
        if (!Ctor) {
          setMsg(S.scanNoDetector);
          return;
        }
        const detector = new Ctor({ formats: ["qr_code", "code_128", "code_39", "ean_13", "ean_8", "upc_a"] });
        setMsg(S.scanAim);
        const tick = async () => {
          if (stopped) return;
          try {
            const v = videoRef.current;
            if (v && v.readyState >= 2) {
              const res = await detector.detect(v);
              const raw = res?.[0]?.rawValue?.trim() ?? "";
              if (raw) {
                cbRef.current(raw);
                return;
              }
            }
          } catch {
            /* abaikan error per-frame, coba lagi */
          }
          timer = window.setTimeout(() => { void tick(); }, 350);
        };
        void tick();
      } catch {
        setMsg(S.scanFail);
      }
    };
    void start();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  return (
    <Modal open onClose={onClose} title={S.scanTitle} subtitle={S.scanSub}>
      <div className="space-y-3">
        <video ref={videoRef} className="h-48 w-full rounded-xl bg-navy-900 object-cover" muted playsInline aria-label={S.scanPreviewAria} />
        <p className="text-xs text-steel-500">{msg}{detectorOk ? "" : S.scanManualMode}</p>
        <Field label={S.scanManualLabel}>
          <div className="flex gap-2">
            <input className="input font-mono" value={manual} onChange={(e) => setManual(e.target.value)} placeholder={S.phSku} />
            <button className="btn-primary shrink-0" onClick={() => { if (manual.trim()) cbRef.current(manual.trim()); }}>{S.useBtn}</button>
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function reservedOf(it: StoreItem): Reservation[] {
  return Array.isArray(it.reserved) ? (it.reserved as Reservation[]) : [];
}

function reservedQty(it: StoreItem): number {
  return reservedOf(it).reduce((s, r) => s + Number(r.qty || 0), 0);
}

function availOf(it: StoreItem): number {
  return Number(it.stock || 0) - reservedQty(it);
}

function batchesOf(it: StoreItem): BatchRow[] {
  return Array.isArray(it.batches) ? (it.batches as BatchRow[]) : [];
}

/* Konversi multi-UOM: konversi = isi UOM2 per 1 satuan utama (cth: 1 batang = 6 meter → konversi 6). */
function convOf(it: StoreItem): number {
  return unitConversionOf(it)?.perUnit ?? 0;
}

function uom2Of(it: StoreItem): string {
  return unitConversionOf(it)?.baseUnit ?? String(it.uom2 ?? "").trim();
}

function hasConversion(it: StoreItem): boolean {
  return uom2Of(it) !== "" && convOf(it) > 0;
}

function hasUom2(it: StoreItem): boolean {
  return isEceran(it) && hasConversion(it);
}

function qtyInUom2(it: StoreItem): number {
  // F3-G-03: termasuk sisa kemasan terbuka (openBase, satuan dasar).
  return Number(it.stock || 0) * convOf(it) + Math.max(0, Number(it.openBase || 0));
}

/* Minimum per gudang tetap dibaca untuk laporan lama; field inputnya dihapus dari form material. */
function minWhOf(it: StoreItem, wh?: string): number {
  const warehouse = wh ?? String(it.warehouse);
  const map = it.minStockByWarehouse as Record<string, number> | undefined;
  const value = map && typeof map === "object" ? Number(map[warehouse]) : NaN;
  return Number.isFinite(value) ? value : Number(it.minStock || 0);
}

/* Biaya rata-rata: avgCost bila ada, fallback ke cost master. */
function effCost(it: StoreItem): number {
  const a = Number(it.avgCost);
  return a > 0 ? a : Number(it.cost || 0);
}

function rackText(it: StoreItem): string {
  const rack = it.rack ?? it.location ?? "";
  if (!rack) return it.warehouse;
  if (String(rack).includes("·")) return String(rack);
  return `${it.warehouse} · ${rack}`;
}

function abcMap(items: StoreItem[]): Record<string, "A" | "B" | "C"> {
  const rows = items
    .map((i) => ({ id: i.id, v: Number(i.stock || 0) * effCost(i) }))
    .sort((a, b) => b.v - a.v);
  const total = rows.reduce((s, r) => s + r.v, 0);
  const map: Record<string, "A" | "B" | "C"> = {};
  if (total <= 0) {
    rows.forEach((r) => { map[r.id] = "C"; });
    return map;
  }
  let cum = 0;
  rows.forEach((r) => {
    cum += r.v;
    const p = cum / total;
    map[r.id] = p <= 0.7 ? "A" : p <= 0.9 ? "B" : "C";
  });
  return map;
}

function daysSince(dateISO: string): number {
  const t = Date.parse(dateISO ?? "");
  if (Number.isNaN(t)) return 9999;
  const now = Date.parse(todayISO());
  return Math.floor((now - t) / 86400000);
}

function agingBucket(days: number): string {
  if (days <= 30) return "0-30 hari";
  if (days <= 90) return "31-90 hari";
  if (days <= 180) return "91-180 hari";
  return ">180 hari";
}

const AGING_BUCKETS = ["0-30 hari", "31-90 hari", "91-180 hari", ">180 hari", "Belum ada barang masuk"];

/* INV-02: warna badge tetap per kategori; kategori baru dapat warna stabil
   dari hash nama supaya tidak berubah antar-render. */
const CAT_TONES = ["blue", "teal", "amber", "violet", "red", "green", "gray"] as const;
const CAT_TONE: Record<string, (typeof CAT_TONES)[number]> = { Baja: "blue", Cat: "teal", Pipa: "amber", Listrik: "violet", Consumable: "gray", Sparepart: "green" };
function catTone(category: string): (typeof CAT_TONES)[number] {
  if (CAT_TONE[category]) return CAT_TONE[category];
  let h = 0;
  for (const ch of category) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return CAT_TONES[h % CAT_TONES.length];
}

/* Tautan memakai slug pendek (?tab=terima); petakan ke nama tab supaya langsung terbuka. */
const TAB_SLUGS: Record<string, string> = {
  katalog: "Katalog", terima: "Terima & Keluar", keluar: "Terima & Keluar", "terima-keluar": "Terima & Keluar",
  gudang: "Stok per Gudang", bom: "BOM", pergerakan: "Pergerakan", tonase: "Tonase & Surat Jalan", "surat-jalan": "Tonase & Surat Jalan",
};
function tabFromParam(v: string | null): string | null {
  if (!v) return null;
  return TAB_SLUGS[v.trim().toLowerCase()] ?? v;
}

export default function Inventory() {
  const { locale } = useT();
  const S = n_inv[locale];
  const { data, add, update, remove, log, branch, resyncCollections } = useStore();
  const poActions = usePoActions();
  const approveMaterial = useApproveMaterialRequest();
  const fulfillMaterial = useFulfillMaterialRequest();
  /* Batch modul per tab: Inventory butuh 8 koleksi. Tanpa ini halaman ini
     memanggil resync() penuh (50+ koleksi) tiap dibuka lewat tombol refresh
     PageHeader, padahal isinya hanya butuh sebagian. */
  const INV_COLS: CollectionKey[] = [
    "inventory", "movements", "projects", "requisitions",
    "documents", "settings", "purchaseOrders", "payables", "warehouses", "materialRequests", "spareparts",
    "bomItems", "vendors",
    "employees", "subcontractors", "vessels",
];
  useModuleSync(INV_COLS);
  /* INV-01: tanpa tombol "Muat ulang". Selama realtime (F4-03) belum ada,
     tiga koleksi stok ditarik ulang tiap 30 detik saat tab terlihat. */
  useEffect(() => {
    const t = window.setInterval(() => {
      if (document.visibilityState === "visible") void resyncCollections(["inventory", "movements", "warehouses"]).catch(() => {});
    }, 30000);
    return () => window.clearInterval(t);
  }, [resyncCollections]);
  /* INV-09: surat jalan disembunyikan lewat setting; kode & PDF tetap ada. */
  const showSj = getSetting(data, "SHOW_SURAT_JALAN", 0) === 1;
  // Cabang movement: dari proyek tertaut (cocokkan teks ke id/vessel) atau fallback global.
  const moveBranch = (hay: string): string => String(
    (data.projects ?? []).find((p) => hay.includes(String(p.id)) || (p.vessel && hay.includes(String(p.vessel))))?.branch
    ?? (branch !== "SEMUA" ? branch : ""),
  );
  const inventory = data.inventory;
  const movements = data.movements;
  const projects = data.projects;
  const requisitions = data.requisitions;
  const modAlert = useModuleAlert("inventori");
  const flash = useNotifFlash();
  const deepParams = useDeepLinkParams();
  const notified = useMemo(() => new Set(modAlert.items.map((a) => a.rowId)), [modAlert.items]);
  const pdfDoc = usePdfDoc();
  const { user } = useAuth();
  const canWrite = hasPermission(user?.permissions, "inventory", "w");
  const canBom = hasPermission(user?.permissions, "bomItems", "w");
  const [bomForm, setBomForm] = useState<{ id: string | null; projectId: string; itemId: string; need: string; note: string } | null>(null);
  const [bomDel, setBomDel] = useState<{ id: string; label: string } | null>(null);
  /* `?tab=` membuka tab tertentu (tautan panduan demo & tautan berbagi). */
  const [tabParams] = useSearchParams();
  const [tab, setTab] = useState(() => tabFromParam(tabParams.get("tab")) || "Katalog");
  useEffect(() => {
    const wanted = tabFromParam(tabParams.get("tab"));
    if (wanted) setTab(wanted);
    const action = tabParams.get("action") || tabParams.get("modal");
    if (canWrite && (action === "tambah" || action === "add" || action === "tambah-material" || tabParams.get("tambah") === "material")) {
      const initialName = tabParams.get("name") || tabParams.get("nama") || "";
      setForm({ ...emptyForm, ...(initialName ? { name: initialName } : {}) });
      setEditing(null);
      setMaterialFormStep(0);
      setConversionEdited(false);
      setShowAdd(true);
    }
  }, [tabParams, canWrite]);
  const [bomProject, setBomProject] = useState("Semua proyek");
  const [q, setQ] = useState("");
  const [showScan, setShowScan] = useState(false);
  const [cat, setCat] = useState("Semua");
  const [warnF, setWarnF] = useState("Semua");
  const [wh, setWh] = useState("Semua");
  const [abcF, setAbcF] = useState("Semua");
  const [matF, setMatF] = useState("Semua");
  const [sort, setSort] = useState<SortState>({ key: null, dir: "asc" });
  const [sort2, setSort2] = useState<SortState>({ key: null, dir: "asc" });
  /* #75: pergerakan terbaru di atas secara bawaan. */
  const [sort3, setSort3] = useState<SortState>({ key: "tanggal", dir: "desc" });

  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [materialFormStep, setMaterialFormStep] = useState(0);
  const [conversionEdited, setConversionEdited] = useState(false);
  const [editing, setEditing] = useState<StoreItem | null>(null);
  /* Revisi CTO 29 Des: SKU (= kode material) otomatis lanjut dari kode terakhir.
     skuAutoRef menyimpan nilai yang diisi otomatis; selama isian SKU sama dengan
     nilai itu, server yang mengalokasikan nomor final saat simpan (anti-bentrok). */
  const suggestedSku = useMemo(() => nextSku(data.inventory.map((i) => String(i.sku ?? ""))), [data.inventory]);
  const skuAutoRef = useRef("");
  useEffect(() => {
    if (!showAdd || editing) return;
    setForm((f) => {
      if (f.sku.trim() !== "" && f.sku !== skuAutoRef.current) return f;
      skuAutoRef.current = suggestedSku;
      return f.sku === suggestedSku ? f : { ...f, sku: suggestedSku };
    });
  }, [showAdd, editing, suggestedSku]);
  const [detail, setDetail] = useState<StoreItem | null>(null);
  // Hapus item via ConfirmModal + daftar pemakai (blokir bila dipakai mutasi/PO).
  const [delInv, setDelInv] = useState<StoreItem | null>(null);
  /* Ubah movement HANYA metadata (tanggal/referensi/supplier/purpose/PIC) - qty/tipe/item
     TIDAK bisa diubah agar stok tak perlu dikoreksi (rumus bisnis tidak disentuh). */
  const [moveEdit, setMoveEdit] = useState<StoreItem | null>(null);
  const [moveEditForm, setMoveEditForm] = useState({ date: "", by: "", supplier: "", purpose: "", pic: "" });
  /* Hapus movement = hapus catatan SAJA, stok TIDAK dikoreksi (dengan toast peringatan). */
  const [delMove, setDelMove] = useState<StoreItem | null>(null);
  /* ==== CRUD GUDANG (tab Stok per Gudang) ====
     Sumber data: koleksi `warehouses`. inventory.warehouse tetap NAMA (lihat
     utils/warehouse.ts), jadi nama jadi kunci - unik ditegakkan di backend
     (checkNameUnique) dan dicek lagi di FE agar pesan error ramah. */
  const [showWh, setShowWh] = useState(false);
  const [whForm, setWhForm] = useState(emptyWhForm);
  const [whEditing, setWhEditing] = useState<string | null>(null);
  const [delWh, setDelWh] = useState<WarehouseStock | null>(null);
  const [labelItem, setLabelItem] = useState<StoreItem | null>(null);
  const [moveTarget, setMoveTarget] = useState<StoreItem | null>(null);
  const [moveKind, setMoveKind] = useState<"in" | "out">("in");
  const [moveQty, setMoveQty] = useState("");
  const [moveRef, setMoveRef] = useState("");
  const [moveBatch, setMoveBatch] = useState("");
  const [moveUom, setMoveUom] = useState("base");
  const [movePrice, setMovePrice] = useState("");
  const [movePo, setMovePo] = useState("");
  // Kolom RawData REPORT WAREHOUSE: supplier, pajak, purpose (U/TK kapal), PIC.
  const [moveSupplier, setMoveSupplier] = useState("");
  const [moveTax, setMoveTax] = useState("");
  const [movePurpose, setMovePurpose] = useState("");
  const [movePic, setMovePic] = useState("");
  /* Satu daftar pilihan untuk tiga field PIC di modul ini (mutasi, gudang,
     edit mutasi). Sebelumnya ketiganya input teks bebas dengan nama contoh
     yang berbeda-beda, jadi "Agus Setiawan" bisa tersimpan sebagai "agus". */
  const picOptions = useMemo(() => employeeOptions(data.employees), [data.employees]);
  const [importReport, setImportReport] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<"Katalog" | "IN" | "OUT">("Katalog");

  const [showOpname, setShowOpname] = useState(false);
  const [opItem, setOpItem] = useState("");
  const [opCount, setOpCount] = useState("");
  const [opReason, setOpReason] = useState("");
  const [showTransfer, setShowTransfer] = useState(false);
  const [trItem, setTrItem] = useState("");
  const [trQty, setTrQty] = useState("");
  const [trDest, setTrDest] = useState("");
  const [showRetur, setShowRetur] = useState(false);
  const [retItem, setRetItem] = useState("");
  const [retQty, setRetQty] = useState("");
  const [retUom, setRetUom] = useState("base");
  const [retVendor, setRetVendor] = useState("");
  const [retReason, setRetReason] = useState("");

  const [reservTarget, setReservTarget] = useState<StoreItem | null>(null);
  const [reservProject, setReservProject] = useState("");
  const [reservQtyInput, setReservQtyInput] = useState("");
  const photoInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  /* Preset plat roll→meter: panjang × lebar (m). */
  // Kalkulator tonase plat (RawData PERHITUNGAN + TABLE TONASE): P×L×T×7850.
  const [tonP, setTonP] = useState("6010");
  const [tonL, setTonL] = useState("1810");
  const [tonT, setTonT] = useState("12");
  const [tonPcs, setTonPcs] = useState("1");
  // Surat Jalan (form RawData SURAT JALAN 2024).
  const [sjTo, setSjTo] = useState("");
  const [sjVehicle, setSjVehicle] = useState("");
  const [sjPlate, setSjPlate] = useState("");
  const [sjDriver, setSjDriver] = useState("");
  const [sjDate, setSjDate] = useState(todayISO());
  const [sjItems, setSjItems] = useState<{ name: string; qty: string }[]>([{ name: "", qty: "" }]);
  const [sjReceiver, setSjReceiver] = useState("");
  const [sjGiver, setSjGiver] = useState("");
  /* SJ max+1: scan dash ids + sbRef via trailing digits (RawData SJ-SMD-YYYY-nnn). */
  const nextSjSeq = (): number => {
    const docs = (data.documents ?? []).filter((d) => d.type === "Surat Jalan");
    const nums = docs.flatMap((d) => [parseSjSeq(d.sbRef), parseSjSeq(d.id)]);
    return maxSeq(nums.map(String), /(\d+)$/) + 1;
  };
  const sjYearOf = (iso: string): number => Number(String(iso ?? "").slice(0, 4)) || new Date().getFullYear();
  // Tanda Terima (form RawData TANDA TERIMA: kop SB + penerima/penyerah + link SJ).
  const [ttDate, setTtDate] = useState(todayISO());
  const [ttSjId, setTtSjId] = useState("");
  const [ttItems, setTtItems] = useState<{ name: string; qty: string }[]>([{ name: "", qty: "" }]);
  const [ttReceiver, setTtReceiver] = useState("");
  const [ttGiver, setTtGiver] = useState("");
  const sjDocs = useMemo(
    () => (data.documents ?? []).filter((d) => d.type === "Surat Jalan"),
    [data.documents],
  );
  /* TT max+1: scan dash ids + sbRef via trailing digits (TT-SMD-YYYY-nnn). */
  const nextTtSeq = (): number => {
    const docs = (data.documents ?? []).filter((d) => d.type === "Tanda Terima");
    const nums = docs.flatMap((d) => [parseSjSeq(d.sbRef), parseSjSeq(d.id)]);
    return maxSeq(nums.map(String), /(\d+)$/) + 1;
  };
  // Delivery Order penuh: nomor nn/DO-SB/SMD/m/yyyy + cetak + link ke Surat Jalan.
  const [doTo, setDoTo] = useState("");
  const [doDate, setDoDate] = useState(todayISO());
  const [doSjId, setDoSjId] = useState("");
  const [doDriver, setDoDriver] = useState("");
  const [doItems, setDoItems] = useState<{ name: string; qty: string }[]>([{ name: "", qty: "" }]);
  /* Ubah DO terbit via update documents (tanpa ubah rumus stok/reservasi). */
  const [doEdit, setDoEdit] = useState<StoreItem | null>(null);
  const [doEditForm, setDoEditForm] = useState({ to: "", date: todayISO(), driver: "", sjId: "", items: [{ name: "", qty: "" }] as { name: string; qty: string }[] });
  /* Batalkan DO = hapus dokumen + kembalikan reservasi yang merujuk DO bila ada. */
  const [delDo, setDelDo] = useState<StoreItem | null>(null);
  const doDocs = useMemo(
    () => (data.documents ?? []).filter((d) => d.type === "Delivery Order"),
    [data.documents],
  );
  /* DO max+1: sbRef gaya PO (leading nn/...) + dash id (trailing nnn). */
  const nextDoSeq = (): number => {
    const lead = maxSeq(doDocs.map((d) => String(d.sbRef ?? "")), /^(\d+)\//);
    const trail = maxSeq(doDocs.map((d) => String(d.id ?? "")), /(\d+)$/);
    return Math.max(lead, trail) + 1;
  };
  /* DO dibuat server dari baris `documents` bertipe "Delivery Order", jadi
     item dan tujuannya dibaca dari arsip - bukan dari state layar yang bisa
     sudah berubah. */
  const printDoPdf = async (d: StoreItem) => {
    const id = String(d.id);
    if (!pdfServerReady()) {
      toast(S.saveFail, "info");
      return;
    }
    const done = await pdfDoc.request({ kind: "deliveryOrder", id, locale }, `DO-${id}`, false);
    if (done) toast(locale === "en" ? `DO ${id} printed as PDF` : `DO ${id} dicetak sebagai PDF`);
  };

  const printDo = (d: StoreItem) => {
    const items = (Array.isArray(d.doItems) ? d.doItems : []) as { name: string; qty: string }[];
    void exportExcel([
            ["DELIVERY ORDER", `NO: ${String(d.sbRef ?? d.id)}`], ["Tanggal", String(d.doDate ?? d.updated ?? "")],
      ["Tujuan", String(d.doTo ?? d.vessel ?? "-")], ["Driver", String(d.doDriver ?? "-")],
      ["Surat Jalan", String(d.doSjRef ?? d.doSjId ?? "-")], [],
      ["No", "Nama Barang", "Jumlah"], ...items.map((x, i) => [i + 1, String(x.name ?? ""), String(x.qty ?? "")]),
    ], `DO-${String(d.sbRef ?? d.id).replaceAll("/", "-")}`, "Delivery Order", { kop: true }).catch(() => toast(S.saveFail, "info"));
    toast(locale === "en" ? `DO ${String(d.sbRef ?? d.id)} printed` : `DO ${String(d.sbRef ?? d.id)} dicetak`);
  };

  const openDoEdit = (d: StoreItem) => {
    setDoEdit(d);
    const items = (Array.isArray(d.doItems) ? d.doItems : []) as { name: string; qty: string }[];
    setDoEditForm({
      to: String(d.doTo ?? d.vessel ?? ""),
      date: String(d.doDate ?? d.updated ?? todayISO()),
      driver: String(d.doDriver ?? ""),
      sjId: String(d.doSjId ?? ""),
      items: items.length > 0 ? items.map((x) => ({ name: String(x.name ?? ""), qty: String(x.qty ?? "") })) : [{ name: "", qty: "" }],
    });
  };

  const saveDoEdit = async () => {
    if (!doEdit) return;
    const items = doEditForm.items.filter((x) => x.name.trim() && x.qty.trim());
    if (!doEditForm.to.trim() || items.length === 0) { toast(S.sjNeedDest, "info"); return; }
    const sj = sjDocs.find((d) => String(d.id) === doEditForm.sjId);
    try {
      await update("documents", doEdit.id, {
        doTo: doEditForm.to.trim(),
        vessel: doEditForm.to.trim(),
        doDate: doEditForm.date,
        updated: todayISO(),
        doDriver: doEditForm.driver.trim(),
        doSjId: doEditForm.sjId,
        doSjRef: sj ? String(sj.sbRef || sj.id) : "",
        doItems: items.map((x) => ({ name: x.name.trim(), qty: x.qty.trim() })),
        related: doEditForm.sjId ? [doEditForm.sjId] : [],
      });
      log("mengubah delivery order", `${String(doEdit.sbRef ?? doEdit.id)} → ${doEditForm.to.trim()}`, "Inventori");
      toast(locale === "en" ? `DO ${String(doEdit.sbRef ?? doEdit.id)} updated` : `DO ${String(doEdit.sbRef ?? doEdit.id)} diubah`);
      setDoEdit(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    }
  };
  const [showPick, setShowPick] = useState(false);
  const [pickProject, setPickProject] = useState("");
  const [pickSel, setPickSel] = useState<string[]>([]);
  const [pickQty, setPickQty] = useState<Record<string, string>>({});
  const [pickFail, setPickFail] = useState<string[]>([]);

  // BOM Inbound (Penerimaan Barang) & Outbound (Pengeluaran Barang)
  const [bomInTab, setBomInTab] = useState<"procurement" | "additional">("procurement");
  const [bomOutTab, setBomOutTab] = useState<"request" | "additional">("request");
  /* Checklist BOM masuk/keluar dibuka dari tombol Aksi Material, bukan tabel
     panjang di bawah tab (permintaan 14 Okt). */
  const [showBomIn, setShowBomIn] = useState(false);
  const [showBomOut, setShowBomOut] = useState(false);
  const [selectedInIds, setSelectedInIds] = useState<string[]>([]);
  const [selectedOutIds, setSelectedOutIds] = useState<string[]>([]);
  const [inQtyInputs, setInQtyInputs] = useState<Record<string, string>>({});
  const [inWhInputs, setInWhInputs] = useState<Record<string, string>>({});

  // Additional In Form
  const [addInItem, setAddInItem] = useState("");
  const [addInQty, setAddInQty] = useState("");
  const [addInUnit, setAddInUnit] = useState("pcs");
  const [addInWh, setAddInWh] = useState("");
  const [addInSource, setAddInSource] = useState("");

  // Additional Out Form
  const [addOutItem, setAddOutItem] = useState("");
  const [addOutQty, setAddOutQty] = useState("");
  const [addOutUnit, setAddOutUnit] = useState("pcs");
  const [addOutWh, setAddOutWh] = useState("");
  const [addOutPurpose, setAddOutPurpose] = useState("");

  const dq = useDebouncedValue(q);
  const abc = useMemo(() => abcMap(inventory), [inventory]);

  /* Tren nilai stok: label "Mon YYYY". stockTrend berlabel tetap "Sep".."Ags"
     sementara invTrailingLabels() menghitung ulang 12 bulan terakhir dari
     tanggal hari ini lalu menempelkannya POSISIONAL ke data. Akibatnya titik
     "Ags" tampil sebagai "Sep 2026" dan seluruh grafik bergeser satu bulan
     tiap pergantian bulan, tanpa pernah memberi tahu. Sekarang data diputar
     mengikuti jendela label - pola yang sama sudah dipakai Equipment dan QC. */
  /* Nilai stok SENGAJA masih dari seed stockTrend.

     Berbeda dari invoice/inspeksi/jam, nilai stok tidak punya riwayat
     bertanggal di sistem: `inventory.stock` adalah kondisi saat ini, dan
     tidak ada snapshot bulanan. Movement bisa dijumlahkan, tapi itu
     mengubah nilai yang sama menjadi rekonstruksi, bukan data yang
     tercatat - lebih buruk daripada jujur memakai seed.

     Yang diperbaiki di sini adalah SUMBU dan FILTER TAHUN, bukan
     angkanya. Sumbu sekarang berurutan dan berakhir di bulan berjalan
     (monthAxis), dan label tidak lagi ditempel posisional ke seed yang tidak
     bergerak - yang membuat seluruh kurva bergeser satu bulan tiap
     pergantian bulan. Filter tahun memakai `key` YYYY-MM dari sumbu,
     bukan memotong 4 karakter terakhir dari label yang sudah dirender:
     begitu locale atau format label berubah, filternya ikut rusak. */
  const R = n_recv[locale];
  /* 12 bulan terakhir, berakhir di bulan berjalan. */
  const moveTrend = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 12 }, (_, i) => {
      const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 11 + i, 1));
      return { key: d.toISOString().slice(0, 7), label: d.toLocaleDateString(locale === "en" ? "en-GB" : "id-ID", { month: "short", year: "2-digit", timeZone: "UTC" }), masuk: 0, keluar: 0 };
    });
    const byKey = new Map(months.map((m) => [m.key, m]));
    for (const mv of data.movements) {
      const m = byKey.get(String(mv.date ?? "").slice(0, 7));
      if (!m) continue;
      if (mv.tone === "in") m.masuk += 1; else if (mv.tone === "out") m.keluar += 1;
    }
    return months;
  }, [data.movements, locale]);

/* Gudang: koleksi `warehouses` (CRUD) + fallback settings.WAREHOUSE_CAP.
     capacityOf() sudah menangani kedua sumber, jadi tab Stok per Gudang tetap
     punya progress bar untuk instalasi lama yang belum punya baris gudang. */
  const warehouseRows = useMemo(
    () => warehouseStockRows(data.warehouses, inventory, data.settings),
    [data.warehouses, inventory, data.settings],
  );
  const whSorted = useMemo(() => sortRows(warehouseRows, sort2, (row, k) => {
    if (k === "nama") return row.name;
    if (k === "jenis") return String(row.row?.type ?? "");
    if (k === "item") return row.items.length;
    if (k === "terisi") return row.used;
    if (k === "kapasitas") return row.capacity;
    return row.name;
}), [warehouseRows, sort2]);

  const list = useMemo(() => inventory.filter((i) => {
    const matchQ = rowMatches(i, dq, ["id", "name", "sku", "category", "matType", "warehouse", "rack", "bin"]);
    const matchCat = cat === "Semua" || i.category === cat;
    const matchWh = wh === "Semua" || i.warehouse === wh;
    const matchAbc = abcF === "Semua" || abc[i.id] === abcF;
    const matchMat = matF === "Semua" || matTypeOf(i) === matF;
    /* Filter tingkat warning (item 7 revisi 2 Oktober). Memakai
       `warnLevelOf` - sama dengan katalog badge dan banner modul, jadi
       klasifikasinya tidak bisa berbeda antar tempat. Ambang dikunci per
       kategori di `inventoryWarn`, bukan ditulis ulang di sini. */
    const matchWarn = warnF === "Semua" || warnLevelOf(i, wh === "Semua" ? undefined : wh).level === warnF;
    return matchQ && matchCat && matchWh && matchAbc && matchMat && matchWarn;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [inventory, dq, cat, wh, abcF, matF, abc, warnF]);
  const sorted = useMemo(() => sortRows(list, sort, (i, k) => {
    if (k === "qty") return Number(i.stock || 0);
    if (k === "volume") return Number(i.volume ?? 0);
    if (k === "total") return Number(i.stock || 0) * effCost(i);
    if (k === "kategori") return String(i.category ?? "");
    if (k === "abc") return String(abc[i.id] ?? "");
if (k === "mattype") return matTypeOf(i);
    /* Sort status memakai RANK dari utils/inventoryWarn (kritis > menipis >
       berlebih > aman), bukan nama level - pengurutan alfabetis akan
       menaruh "Aman" sebelum "Kritis". Dibalik (5 - rank) supaya saat
       ascending, item yang paling mendesak muncul duluan. */
    if (k === "status") return String(5 - warnRankOf(i));
    if (k === "rak") return String(rackText(i));
    if (k === "bin") return binOf(i);
    /* Tanggal rekam lewat `createdAtOf`/`lastTouchedAt`, yang sudah
       menormalkan ke ISO penuh. Field mentah tidak aman: `updated_at` server
       bertanda jam sedangkan `createdAt` bisa "YYYY-MM-DD", dan campuran
       keduanya dalam satu perbandingan teks mengurutkan tanggal terbalik. */
    if (k === "createdAt") return createdAtOf(i) ?? "";
    if (k === "updatedAt") return lastTouchedAt(i) ?? "";
    return String(i.name ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [list, sort, abc]);
  const pager = usePager(list.length, 25);
  const [movWh, setMovWh] = useState("Semua");
  /* Revisi CTO 30 Des: Barang Masuk & Barang Keluar punya kolom sendiri persis
     Excel Warehouse Report klien; "Semua" tetap untuk transfer/retur/opname. */
  const [movView, setMovView] = useState<"semua" | "masuk" | "keluar">("semua");
  /* Filter gudang terstruktur: dulu `whFlowOf(m).includes(movWh)` - substring
     pada string gabungan, jadi "Gudang B" ikut mencocokkan "Gudang Baja A",
     dan transfer antar gudang tak bisa dibedakan. movementTouchesWh()
     membandingkan endpoint dari/to satu per satu (longgar kapital/spasi). */
  const movFiltered = useMemo(() => {
    const byWh = movWh === "Semua" ? movements : movements.filter((m) => movementTouchesWh(m, movWh));
    if (movView === "masuk") return byWh.filter(isInRow);
    if (movView === "keluar") return byWh.filter(isOutRow);
    return byWh;
  }, [movements, movWh, movView]);
  const movPager = usePager(movFiltered.length, 25);
  useEffect(() => {
    movPager.reset();
  }, [movWh, movView]);
  const movRowCtx = useMemo(() => warehouseRowContext(inventory ?? [], data.vendors ?? []), [inventory, data.vendors]);
  const vesselPickOptions = useMemo(
    () => (data.vessels ?? []).map((v) => ({ value: String(v.name ?? v.id), label: String(v.name ?? v.id) })).filter((o) => o.label),
    [data.vessels],
  );
  /* Barang keluar yang purpose-nya nama kapal master ikut menyimpan kapalnya. */
  const vesselLinkOf = (purpose: string): Record<string, string> => {
    const v = vesselByName(purpose, data.vessels ?? []);
    return v ? { vessel: String(v.name ?? ""), vesselId: String(v.id) } : {};
  };
  /* Revisi CTO 30 Des: kolom Nama Kapal & Kode Material di tab Pergerakan. */
  const movVesselLook = useMemo(
    () => ({ vessels: data.vessels ?? [], projects: data.projects ?? [], purchaseOrders: data.purchaseOrders ?? [] }),
    [data.vessels, data.projects, data.purchaseOrders],
  );
  const skuById = useMemo(() => new Map((inventory ?? []).map((i) => [String(i.id), String(i.sku ?? "").trim()])), [inventory]);
  const movSkuOf = (m: StoreItem): string => skuById.get(String(m.itemId ?? "")) ?? "";
  const movSorted = useMemo(() => sortRows(movFiltered, sort3, (m, k) => {
    if (k === "kodeSupplier") return inRowOf(m, movRowCtx).kodeSupplier;
    if (k === "supplier") return String(m.supplier ?? "");
    if (k === "satuan") return inRowOf(m, movRowCtx).satuan;
    if (k === "harga") return Number(m.priceExcl || 0);
    if (k === "pajak") return Number(m.tax || 0);
    if (k === "purpose") return outRowOf(m, movRowCtx).purpose;
    if (k === "pic") return String(m.pic ?? "");
    if (k === "kapal") return movementVessel(m, movVesselLook);
    if (k === "kode") return skuById.get(String(m.itemId ?? "")) ?? "";
    if (k === "jumlah") return Number(m.qty || 0);
    if (k === "total") return isInRow(m) ? inRowOf(m, movRowCtx).total : Number(m.total || 0);
    if (k === "item") return String(m.item ?? "");
    if (k === "tipe") return String(m.type ?? "");
    if (k === "dari") return movementFlow(m).from;
    if (k === "ke") return movementFlow(m).to;
    if (k === "gudang") return `${movementFlow(m).from} ${movementFlow(m).to}`;
    if (k === "referensi") return String(m.by ?? "");
    if (k === "info") return String(`${m.supplier ?? ""} ${m.purpose ?? ""} ${m.pic ?? ""}`);
    // Tanggal sama → id sebagai penentu urutan yang tetap (transaksi lebih baru ber-id lebih besar).
    if (k === "tanggal") return `${String(m.date ?? "")}|${String(m.id ?? "")}`;
    return String(m.id ?? "");
  }), [movFiltered, sort3, movVesselLook, skuById, movRowCtx]);
  useEffect(() => {
    pager.reset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dq, cat, wh, abcF]);

  const pickNotifIds = (ids: string[]): void => {
    if (ids.length === 0) return;
    const idx = sorted.findIndex((r) => ids.includes(String(r.id)));
    if (idx >= 0) {
      if (tab === "Katalog") { flashPick(flash, ids, idx, pager.go, pager.size); return; }
      setTab("Katalog");
      window.setTimeout(() => flashPick(flash, ids, idx, pager.go, pager.size), 250);
      return;
    }
    const mIdx = movSorted.findIndex((m) => ids.includes(String(m.id)));
    if (mIdx >= 0) {
      if (tab === "Pergerakan") { flashPick(flash, ids, mIdx, movPager.go, movPager.size); return; }
      setTab("Pergerakan");
      window.setTimeout(() => flashPick(flash, ids, mIdx, movPager.go, movPager.size), 250);
      return;
    }
    flashPick(flash, ids, -1, () => {}, 100);
  };
  const pickNotif = (rowId: string) => pickNotifIds([rowId]);
  useDeepLinkTarget(tabFromParam(deepParams.tab) ?? "", deepParams.highlight, setTab, pickNotifIds);

  // Indeks tanggal pergerakan per barang: 1x scan O(movements), lookup O(1).
  // Sebelumnya tiap barang memindai + sort seluruh movements tiap render.
  const moveIdx = useMemo(() => {
    const out = new Map<string, string>();
    const inn = new Map<string, string>();
    for (const m of movements) {
      const d = String(m.date ?? "");
      if (!d) continue;
      const isOut = m.type === "Pengeluaran";
      const isIn = m.type === "Penerimaan" || m.tone === "in";
      if (!isOut && !isIn) continue;
      for (const k of [String(m.itemId ?? ""), String(m.item ?? "")]) {
        if (!k) continue;
        if (isOut && (!(out.has(k)) || d > (out.get(k) as string))) out.set(k, d);
        if (isIn && (!(inn.has(k)) || d > (inn.get(k) as string))) inn.set(k, d);
      }
    }
    return { out, inn };
  }, [movements]);

  const lastOutOf = (it: StoreItem): string | null =>
    moveIdx.out.get(String(it.id)) ?? moveIdx.out.get(String(it.name)) ?? null;

  const lastInOf = (it: StoreItem): string | null =>
    moveIdx.inn.get(String(it.id)) ?? moveIdx.inn.get(String(it.name)) ?? null;

  /* Warning inventory diklasifikasikan per kategori (utils/inventoryWarn).
     Ambang TIDAK seragam: kategori lead-time panjang (baja/pipa) diberi
     buffer lebih lebar, kategori jasa diabaikan karena tak punya stok fisik.
     Lihat utils/inventoryWarn.ts untuk tabel alasannya. */
  const lowStock = useMemo(
    () => inventory.filter((i) => {
      const lv = warnLevelOf(i).level;
      return lv === "low" || lv === "critical";
    }),
    [inventory],
  );
  const overStock = useMemo(
    () => inventory.filter((i) => warnLevelOf(i).level === "overstock"),
    [inventory],
  );
  /* Dipakai untuk ringkasan per kategori di tab Analisis + filter cepat.
     Banner besar di atas tabel Katalog DIHAPUS (lihat render katalogPrioritas). */
  const warnByCat = useMemo(
    () => categoryWarnings(inventory, { maxUrgentPerCategory: 4 }),
    [inventory],
  );

  /* Jumlah item per tingkat, untuk angka di dalam opsi dropdown filter. */
  const warnByLevel = useMemo(() => levelTally(inventory, wh === "Semua" ? undefined : wh), [inventory, wh]);

  /** Label dua bahasa per tingkat. Opsi `<option>` tidak bisa diberi warna,
      jadi angkanya yang dipakai; badge warnanya sudah ada di baris tabel
      lewat `katalogBadge`. */
  const LEVEL_OPTIONS: { id: WarnLevel; label: string }[] = [
    { id: "critical", label: locale === "en" ? "Critical" : "Kritis" },
    { id: "low", label: locale === "en" ? "Low" : "Menipis" },
    { id: "watch", label: locale === "en" ? "Watch" : "Waspada" },
    { id: "overstock", label: locale === "en" ? "Overstock" : "Berlebih" },
    { id: "none", label: locale === "en" ? "Healthy" : "Sehat" },
  ];
  const categories = useMemo(() => ["Semua", ...Array.from(new Set(inventory.map((i) => String(i.category ?? "").trim()).filter((c) => c && c !== "Semua")))], [inventory]);
  const totalValue = useMemo(() => inventory.reduce((s, i) => s + Number(i.stock || 0) * effCost(i), 0), [inventory]);
  /* Daftar gudang: baris terdaftar + yang hanya muncul di inventory.
     allWarehouseNames() sudah menyatukan keduanya (utils/warehouse.ts). */
  const warehouses = useMemo(
    () => allWarehouseNames(data.warehouses, inventory),
    [data.warehouses, inventory],
  );

  /* BOM per proyek (ADR-0020): BOM → procurement (PR → PO) → penerimaan →
     pengeluaran ke proyek. Per baris dihitung dari data nyata:
     - dikeluarkan = barang yang sudah keluar ke proyek lewat permintaan barang;
     - dalam pengadaan = PR proyek yang belum jadi PO + sisa PO proyek yang belum diterima;
     - kurang = kebutuhan - dikeluarkan - stok gudang - dalam pengadaan. */
  const bomRowsAll = useMemo(() => (data.bomItems ?? []).map((b) => {
    const projectId = String(b.projectId ?? "");
    const itemId = String(b.itemId ?? "");
    const item = inventory.find((i) => i.id === itemId);
    const need = Number(b.need) || 0;
    const issued = (data.materialRequests ?? [])
      .filter((m) => String(m.projectId ?? "") === projectId && String(m.itemId ?? "") === itemId)
      .reduce((s, m) => s + (Number(m.issued) || 0), 0);
    const prOpen = (data.requisitions ?? [])
      .filter((r) => String(r.projectId ?? "") === projectId && String(r.itemId ?? "") === itemId && !["Sudah PO", "Ditolak", "Dibatalkan"].includes(String(r.status ?? "")))
      .reduce((s, r) => s + (Number(r.qty) || 0), 0);
    const poOpen = (data.purchaseOrders ?? [])
      .filter((po) => String(po.project ?? po.projectId ?? "") === projectId && String(po.itemId ?? "") === itemId && !["Dibatalkan", "Ditolak"].includes(String(po.status ?? "")))
      .reduce((s, po) => s + Math.max(0, (Number(po.qty) || 0) - (Number(po.receivedQty) || 0) - (Number(po.cancelledQty) || 0)), 0);
    const stock = item ? Number(item.stock) || 0 : 0;
    const remaining = Math.max(0, need - issued);
    const net = Math.max(0, remaining - stock - prOpen - poOpen);
    const status: "done" | "stock" | "proc" | "short" = remaining === 0 ? "done" : net === 0 && stock >= remaining ? "stock" : net === 0 ? "proc" : "short";
    return {
      id: String(b.id), projectId, itemId, key: item?.name ?? String(b.item ?? itemId), unit: String(b.unit ?? item?.unit ?? ""),
      note: String(b.note ?? ""), item, need, issued, inProc: prOpen + poOpen, stock, net, status, ok: net === 0,
    };
  }), [data.bomItems, data.materialRequests, data.requisitions, data.purchaseOrders, inventory]);
  const bomRows = useMemo(
    () => bomRowsAll.filter((b) => bomProject === "Semua proyek" || b.projectId === bomProject),
    [bomRowsAll, bomProject],
  );

  const auditOf = (it: StoreItem) =>
    movements
      .filter((m) => m.itemId === it.id || m.item === it.name)
      .sort((a, b) => String(b.date).localeCompare(String(a.date)))
      .slice(0, 5);

  const slowItems = useMemo(() => inventory.filter((i) => {
    const d = lastOutOf(i);
    if (!d) return false;
    const days = daysSince(d);
    return days > 60 && days <= 180;
  }), [inventory, moveIdx]);
/* Dead stock: baris siap render (alasan ber-KODE + badge dampak nilai).
     deadStockRows() sudah computing-dead sendiri dari moveIdx, jadi tidak
     ada lagi daftar `deadItems` terpisah - dulu ada, sekarang duplikat. */
  const deadRows = useMemo(
    () => deadStockRows(inventory, {
      hasOut: (item) => lastOutOf(item) !== null,
      daysSinceLastOut: (item) => {
        const d = lastOutOf(item);
        return d ? daysSince(d) : 9999;
      },
    }),
    [inventory, moveIdx],
  );
  const deadSummary = useMemo(() => deadSummaryByReason(deadRows), [deadRows]);

  const agingRows = useMemo(() => inventory.map((i) => {
    const lastIn = lastInOf(i);
    const age = lastIn ? daysSince(lastIn) : 9999;
    return { item: i, lastIn, age, bucket: lastIn ? agingBucket(age) : "Belum ada barang masuk" };
  }), [inventory, moveIdx]);

  // Analisis + BOM + Stok: search PER CARD (bukan global), tanpa potong jumlah.
  const [slowQ, setSlowQ] = useState("");
  const [deadQ, setDeadQ] = useState("");
  const [agingQ, setAgingQ] = useState("");
  const [gudangQ, setGudangQ] = useState<Record<string, string>>({});
  const [bomNeedQ, setBomNeedQ] = useState("");
  const [bomFcQ, setBomFcQ] = useState("");
  const slowShown = useMemo(
    () => slowItems.filter((i) => rowMatches(i, slowQ, ["id", "name", "sku"])),
    [slowItems, slowQ],
  );
  const deadShown = useMemo(
    () => deadRows.filter((r) => rowMatches(r as unknown as Record<string, unknown>, deadQ, ["item", "reason", "note"])),
    [deadRows, deadQ],
  );
  const agingShown = useMemo(
    () => agingRows.filter((r) => rowMatches(r, agingQ, ["item", "lastIn"])),
    [agingRows, agingQ],
  );
  const bomNeedShown = useMemo(
    () => bomRows.filter((b) => rowMatches(b, bomNeedQ, ["key", "unit", "item"])),
    [bomRows, bomNeedQ],
  );

  const activeProjects = projects.filter((p) => String(p.status) !== "Selesai");
  const activeIds = new Set(activeProjects.map((p) => String(p.id)));
  const forecastRows = bomRowsAll
    .filter((b) => activeIds.has(b.projectId))
    .map((b) => ({ ...b, project: b.projectId, vessel: String(activeProjects.find((p) => String(p.id) === b.projectId)?.vessel ?? "") }));
  const forecastBase = useMemo(
    () => forecastRows.filter((f) => bomProject === "Semua proyek" || f.project === bomProject),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [forecastRows, bomProject],
  );

  const opTarget = inventory.find((i) => i.id === opItem) ?? null;
  const opSelisih = opTarget && opCount !== "" ? Number(opCount) - Number(opTarget.stock) : null;
  const trTarget = inventory.find((i) => i.id === trItem) ?? null;
  const moveBatches = moveTarget ? [...batchesOf(moveTarget)].sort((a, b) => String(a.date).localeCompare(String(b.date))) : [];
  const moveFresh = moveTarget ? (inventory.find((i) => i.id === moveTarget.id) ?? moveTarget) : null;
  const moveUseUom2 = moveFresh !== null && hasUom2(moveFresh) && moveUom === "uom2";
  const moveRawQty = Number(moveQty) || 0;
  const moveEffQty = moveUseUom2 && moveFresh ? moveRawQty / convOf(moveFresh) : moveRawQty;
  const freshDetail = detail ? (inventory.find((i) => i.id === detail.id) ?? detail) : null;

  const pickItems = pickProject
    ? inventory.filter((i) => reservedOf(i).some((r) => r.project === pickProject))
    : [];

  const conversionBaseline = editing ? {
    category: editing.category,
    unit: editing.unit,
    eceran: editing.eceran,
    conversion: editing.conversion,
    uom2: editing.uom2,
    konversi: editing.konversi,
  } : null;

  const poInboundItems = useMemo(() => {
    const list: Array<{
      id: string;
      poId: string;
      docNo: string;
      /** Nomor permintaan pengadaan (PR) asal PO ini: BOM → procurement → PO. */
      prNo: string;
      project: string;
      vendor: string;
      item: string;
      itemId?: string;
      unit: string;
      orderQty: number;
      receivedQty: number;
      remainingQty: number;
      status: string;
      targetWh: string;
    }> = [];

    (data.purchaseOrders ?? []).forEach((po) => {
      const pId = String(po.project ?? po.projectId ?? "");
      if (bomProject !== "Semua proyek" && pId !== bomProject && !String(po.vessel ?? "").includes(bomProject)) {
        return;
      }
      const vendorName = String(po.vendor ?? "-");
      const prNo = [...new Set([String(po.req ?? ""), ...(Array.isArray(po.prIds) ? (po.prIds as unknown[]).map(String) : [])])].filter((x) => x !== "" && x !== "-").join(", ");
      const defaultWh = String(po.targetWarehouse ?? (data.warehouses?.[0]?.name ?? "Gudang Utama"));

      if (Array.isArray(po.lines) && po.lines.length > 0) {
        po.lines.forEach((l: Record<string, unknown>, idx: number) => {
          const orderQ = Number(l.qty ?? 0);
          const recvQ = Number(l.receivedQty ?? (po.status === "Diterima" ? orderQ : 0));
          const remQ = Math.max(0, orderQ - recvQ);
          list.push({
            id: `${po.id}-${idx}`,
            poId: String(po.id),
            docNo: String(po.docNo ?? po.id),
            prNo,
            project: pId || String(po.vessel ?? "-"),
            vendor: vendorName,
            item: String(l.name ?? l.item ?? "-"),
            unit: String(l.unit ?? "pcs"),
            orderQty: orderQ,
            receivedQty: recvQ,
            remainingQty: remQ,
            status: String(po.status ?? "Menunggu"),
            targetWh: defaultWh,
          });
        });
      } else {
        const orderQ = Number(po.qty ?? 1);
        const recvQ = Number(po.receivedQty ?? (po.status === "Diterima" ? orderQ : 0));
        const remQ = Math.max(0, orderQ - recvQ);
        list.push({
          id: `${po.id}-0`,
          poId: String(po.id),
          docNo: String(po.docNo ?? po.id),
          prNo,
          project: pId || String(po.vessel ?? "-"),
          vendor: vendorName,
          item: String(po.item ?? "-"),
          itemId: po.itemId ? String(po.itemId) : undefined,
          unit: String(po.unit ?? "pcs"),
          orderQty: orderQ,
          receivedQty: recvQ,
          remainingQty: remQ,
          status: String(po.status ?? "Menunggu"),
          targetWh: defaultWh,
        });
      }
    });

    return list;
  }, [data.purchaseOrders, data.warehouses, bomProject]);

  const mrOutboundItems = useMemo(() => {
    const list: Array<{
      id: string;
      mrId: string;
      project: string;
      wbsTask: string;
      item: string;
      itemId?: string;
      unit: string;
      requestedQty: number;
      issuedQty: number;
      remainingQty: number;
      status: string;
      stockAvail: number;
      sourceWh: string;
    }> = [];

    (data.materialRequests ?? []).forEach((mr) => {
      const pId = String(mr.projectId ?? "");
      if (bomProject !== "Semua proyek" && pId !== bomProject) {
        return;
      }
      const reqQ = Number(mr.requested ?? 0);
      const issQ = Number(mr.issued ?? 0);
      const remQ = Math.max(0, reqQ - issQ);
      const matchedInv = (data.inventory ?? []).find((i) => i.id === mr.itemId || i.name.toLowerCase() === String(mr.item).toLowerCase());
      const stock = Number(matchedInv?.stock ?? 0);
      const defaultWh = matchedInv?.warehouse ? String(matchedInv.warehouse) : String(data.warehouses?.[0]?.name ?? "Gudang Utama");

      list.push({
        id: String(mr.id),
        mrId: String(mr.id),
        project: pId || "-",
        wbsTask: String(mr.wbsTask ?? mr.purpose ?? "-"),
        item: String(mr.item ?? "-"),
        itemId: mr.itemId ? String(mr.itemId) : matchedInv?.id,
        unit: String(mr.unit ?? matchedInv?.unit ?? "pcs"),
        requestedQty: reqQ,
        issuedQty: issQ,
        remainingQty: remQ,
        status: String(mr.status ?? "Menunggu"),
        stockAvail: stock,
        sourceWh: defaultWh,
      });
    });

    return list;
  }, [data.materialRequests, data.inventory, data.warehouses, bomProject]);

  const additionalInItems = useMemo(() => {
    return (data.movements ?? []).filter((m) => m.type === "Penerimaan" && String(m.by ?? "").startsWith("Additional:"));
  }, [data.movements]);

  const additionalOutItems = useMemo(() => {
    return (data.movements ?? []).filter((m) => m.type === "Pengeluaran" && String(m.by ?? "").startsWith("Additional:"));
  }, [data.movements]);

  /* Checklist BOM wajib lewat endpoint server, bukan CRUD langsung:
     - masuk: POST /api/purchaseOrders/:id/receive (stok + movement + status PO
       dalam satu transaksi, dan permintaan proyek yang menunggu PR/PO ini ikut
       terpenuhi);
     - keluar: endpoint permintaan barang (ADR-0018) - yang belum di-ACC gudang
       disetujui dulu, yang sudah di-ACC dipenuhi dari stok.
     Versi sebelumnya memotong stok lalu gagal mengubah permintaan (ditolak
     server), sehingga stok berkurang tanpa permintaan yang terpenuhi. */
  const handleVerifyInbound = async (itemsToProcess: typeof poInboundItems) => {
    if (itemsToProcess.length === 0) return;
    let countSuccess = 0;
    for (const it of itemsToProcess) {
      const qtyToReceive = Number(inQtyInputs[it.id] ?? it.remainingQty);
      if (!(qtyToReceive > 0)) continue;
      const po = (data.purchaseOrders ?? []).find((p) => String(p.id) === it.poId);
      if (!po) continue;
      const warehouse = inWhInputs[it.id] || it.targetWh || undefined;
      try {
        if (Array.isArray(po.lines) && po.lines.length > 0) {
          await poActions.receive(po, { lines: [{ name: it.item, itemId: it.itemId, qty: qtyToReceive, warehouse }] });
        } else {
          await poActions.receive(po, { qty: qtyToReceive, itemId: it.itemId ?? (po.itemId ? String(po.itemId) : undefined), warehouse });
        }
        countSuccess++;
      } catch (e) {
        toast(`${it.docNo} · ${it.item}: ${e instanceof Error ? e.message : S.saveFail}`, "info");
      }
    }
    if (countSuccess > 0) {
      log("menerima barang PO dari checklist BOM", `${countSuccess} item`, "Inventori");
      toast(S.bomToastInSuccess.replace("{n}", String(countSuccess)), "success");
      setSelectedInIds((prev) => prev.filter((id) => !itemsToProcess.some((x) => x.id === id)));
    }
  };

  const handleVerifyOutbound = async (itemsToProcess: typeof mrOutboundItems) => {
    if (itemsToProcess.length === 0) return;
    let countSuccess = 0;
    for (const it of itemsToProcess) {
      const mr = (data.materialRequests ?? []).find((m) => String(m.id) === it.mrId);
      if (!mr || it.remainingQty <= 0) continue;
      const approval = String(mr.approvalStatus ?? "");
      if (approval === "Ditolak") { toast(`${it.mrId}: ${S.bomMrRejected}`, "info"); continue; }
      if (it.stockAvail <= 0) { toast(S.bomToastStockShortage.replace("{a}", it.item).replace("{b}", `0 ${it.unit}`), "info"); continue; }
      try {
        // Jumlah keluar ditentukan server: sisa permintaan, dibatasi stok yang ada.
        await (approval === "Menunggu ACC" ? approveMaterial(it.mrId) : fulfillMaterial(it.mrId));
        countSuccess++;
      } catch (e) {
        toast(`${it.mrId}: ${e instanceof Error ? e.message : S.saveFail}`, "info");
      }
    }
    if (countSuccess > 0) {
      log("mengeluarkan barang dari checklist BOM", `${countSuccess} permintaan`, "Inventori");
      toast(S.bomToastOutSuccess.replace("{n}", String(countSuccess)), "success");
      setSelectedOutIds((prev) => prev.filter((id) => !itemsToProcess.some((x) => x.id === id)));
    }
  };

  const handleAddInboundSubmit = async () => {
    if (!addInItem.trim()) {
      toast(locale === "en" ? "Select or enter material name" : "Pilih atau ketik nama material", "info");
      return;
    }
    const q = Number(addInQty);
    if (!q || q <= 0) {
      toast(S.qtyGtZero, "info");
      return;
    }
    const wh = addInWh || String(data.warehouses?.[0]?.name ?? "Gudang Utama");
    const matched = (data.inventory ?? []).find((i) => i.id === addInItem || i.name.toLowerCase() === addInItem.trim().toLowerCase());
    /* Tersambung server: stok + movement ditulis server dalam satu transaksi.
       Barang wajib sudah ada di katalog - jangan sampai tercatat masuk tanpa stok. */
    if (isBackendConfigured()) {
      if (!matched) { toast(S.bomAddNotInCatalog, "info"); return; }
      if (addInSource.trim().length < 3) { toast(S.bomAddReasonReq, "info"); return; }
      try {
        await apiFetch(`/api/inventory/${encodeURIComponent(matched.id)}/additional`, { method: "POST", body: JSON.stringify({ direction: "in", qty: q, reason: addInSource.trim(), warehouse: wh }) });
        await resyncCollections(["inventory", "movements"]);
        log("mencatat penerimaan tambahan", `${matched.name} × ${fmtJumlah(q)}`, "Inventori");
        toast(S.bomToastAddInSuccess, "success");
        setAddInItem(""); setAddInQty(""); setAddInSource("");
      } catch (e) { toast(e instanceof Error ? e.message : S.saveFail, "info"); }
      return;
    }
    if (matched) {
      await update("inventory", matched.id, {
        stock: Number(matched.stock) + q,
        updatedAt: todayISO(),
      });
    }

    await add("movements", {
      item: matched?.name || addInItem.trim(),
      itemId: matched?.id || "",
      type: "Penerimaan",
      qty: q,
      by: `Additional: ${addInSource.trim() || "Penerimaan di luar procurement"}`,
      batch: `ADD-IN-${todayISO().replace(/-/g, "")}`,
      date: todayISO(),
      tone: "in",
      fromWh: "",
      toWh: wh,
      supplier: addInSource.trim() || "-",
    });

    toast(S.bomToastAddInSuccess, "success");
    setAddInItem("");
    setAddInQty("");
    setAddInSource("");
  };

  const handleAddOutboundSubmit = async () => {
    if (!addOutItem.trim()) {
      toast(locale === "en" ? "Select material" : "Pilih material", "info");
      return;
    }
    const q = Number(addOutQty);
    if (!q || q <= 0) {
      toast(S.qtyGtZero, "info");
      return;
    }
    const matched = (data.inventory ?? []).find((i) => i.id === addOutItem || i.name.toLowerCase() === addOutItem.trim().toLowerCase());
    if (isBackendConfigured()) {
      if (!matched) { toast(S.bomAddNotInCatalog, "info"); return; }
      if (addOutPurpose.trim().length < 3) { toast(S.bomAddReasonReq, "info"); return; }
      try {
        await apiFetch(`/api/inventory/${encodeURIComponent(matched.id)}/additional`, {
          method: "POST",
          body: JSON.stringify({ direction: "out", qty: q, reason: addOutPurpose.trim(), ...(bomProject !== "Semua proyek" ? { projectId: bomProject } : {}) }),
        });
        await resyncCollections(["inventory", "movements"]);
        log("mencatat pengeluaran tambahan", `${matched.name} × ${fmtJumlah(q)}`, "Inventori");
        toast(S.bomToastAddOutSuccess, "success");
        setAddOutItem(""); setAddOutQty(""); setAddOutPurpose("");
      } catch (e) { toast(e instanceof Error ? e.message : S.saveFail, "info"); }
      return;
    }
    if (matched) {
      const currStock = Number(matched.stock ?? 0);
      if (currStock < q) {
        toast(S.bomToastStockShortage.replace("{a}", matched.name).replace("{b}", `${currStock} ${matched.unit}`), "info");
        return;
      }
      const nextStock = currStock - q;
      await update("inventory", matched.id, {
        stock: nextStock,
        updatedAt: todayISO(),
      });
      if (nextStock < Number(matched.minStock || 0)) {
        toast(S.warnBelowMin.replace("{a}", matched.name).replace("{b}", `${fmtJumlah(Number(matched.minStock || 0))} ${matched.unit}`), "info");
      }
    }
    const wh = addOutWh || matched?.warehouse || String(data.warehouses?.[0]?.name ?? "Gudang Utama");

    await add("movements", {
      item: matched?.name || addOutItem.trim(),
      itemId: matched?.id || "",
      type: "Pengeluaran",
      qty: q,
      by: `Additional: ${addOutPurpose.trim() || "Pengeluaran di luar permintaan"}`,
      batch: `ADD-OUT-${todayISO().replace(/-/g, "")}`,
      date: todayISO(),
      tone: "out",
      fromWh: wh,
      toWh: "Pengeluaran Langsung",
    });

    toast(S.bomToastAddOutSuccess, "success");
    setAddOutItem("");
    setAddOutQty("");
    setAddOutPurpose("");
  };

  const setF = (key: keyof MaterialFormValues, value: string | boolean) => {
    if (key === "category" && typeof value === "string") {
      setConversionEdited(true);
      setForm((current) => ({
        ...current,
        category: value,
        unit: defaultPurchaseUnitForCategory(value, current.unit),
        conversionAmount: "",
        conversionBaseUnit: "",
        conversionLengthMm: "",
        conversionWidthMm: "",
        conversionThicknessMm: "",
        conversionWeightKg: "",
      }));
      return;
    }
    if (key === "unit" || key === "eceran" || String(key).startsWith("conversion")) setConversionEdited(true);
    setForm((current) => ({ ...current, [key]: value } as MaterialFormValues));
  };
  const closeMaterialForm = () => {
    setShowAdd(false);
    setEditing(null);
    setMaterialFormStep(0);
    setConversionEdited(false);
  };
  const nextMaterialFormStep = () => {
    if (materialFormStep === 0) {
      if (!form.name.trim() || !form.sku.trim()) { toast(S.nameSkuRequired, "info"); return; }
      if (inventory.some((item) => item.sku.toLowerCase() === form.sku.trim().toLowerCase() && item.id !== editing?.id)) {
        toast(S.skuDupe, "info");
        return;
      }
      if (!editing && form.category === "Mesin" && !form.batch.trim()) { toast(S.mesinBatchRequired, "info"); return; }
    }
    if (materialFormStep === 1 && !form.unit.trim()) { toast(S.purchaseUnitRequired, "info"); return; }
    if (materialFormStep === 2) {
      const conversion = buildUnitConversion(form.category, form.unit, form);
      const shouldRequire = unitConversionRequiredForEdit(form.category, form.unit, form.eceran, form, conversionBaseline);
      const canKeepExisting = Boolean(editing && !conversionEdited && unitConversionOf(editing));
      if (shouldRequire && !conversion && !canKeepExisting) { toast(S.conversionRequired, "info"); return; }
    }
    setMaterialFormStep((current) => Math.min(current + 1, 2));
  };

  /* Upload foto ke backend (/api/files); mode lokal tetap pakai URL manual. */
  const onPhotoFile = async (f: File | undefined) => {
    if (!f) return;
    if (!isBackendConfigured()) { toast(S.localPhotoUrl, "info"); return; }
    setUploadingPhoto(true);
    try {
      const url = await uploadFile(f);
      setF("photoUrl", url);
      toast(S.photoUploaded);
    } catch (e) {
      toast(e instanceof Error ? e.message : S.photoUploadFail, "info");
    } finally {
      setUploadingPhoto(false);
      if (photoInputRef.current) photoInputRef.current.value = "";
    }
  };

  const openMove = (it: StoreItem, kind: "in" | "out") => {
    setMoveTarget(it);
    setMoveKind(kind);
    setMoveQty("");
    setMoveRef("");
    setMoveBatch("");
    setMoveUom("base");
    setMovePrice("");
    setMovePo("");
    setMoveSupplier("");
    setMoveTax("");
    setMovePurpose("");
    setMovePic("");
  };

  const closeMove = () => {
    setMoveTarget(null);
    setMoveQty("");
    setMoveRef("");
    setMoveBatch("");
    setMoveUom("base");
    setMovePrice("");
    setMovePo("");
    setMoveSupplier("");
    setMoveTax("");
    setMovePurpose("");
    setMovePic("");
  };

  const openEdit = (i: StoreItem) => {
    setEditing(i);
    const conversion = unitConversionOf(i);
    const dims = conversion?.dims;
    const rule = conversionRuleForCategory(i.category);
    const legacyLengthMm = rule?.kind === "bar" && conversion?.baseUnit === "meter"
      ? String(Math.round(conversion.perUnit * 1000))
      : "";
    setForm({
      name: i.name, category: i.category, sku: i.sku, warehouse: i.warehouse,
      rack: String(i.rack ?? i.location ?? ""), bin: binOf(i), stock: String(i.stock), minStock: String(i.minStock),
      unit: i.unit, cost: String(i.cost), volume: String(i.volume ?? 0), batch: String(i.batch ?? ""),
      conversionAmount: conversion && (rule?.kind === "volume" || rule?.kind === "tonnage" || !rule)
        ? String(conversion.perUnit)
        : "",
      conversionBaseUnit: rule ? "" : conversion?.baseUnit ?? "",
      conversionLengthMm: String(dims?.lengthMm ?? (rule?.kind === "bar" ? legacyLengthMm : "")),
      conversionWidthMm: String(dims?.widthMm ?? ""),
      conversionThicknessMm: String(dims?.thicknessMm ?? ""),
      conversionWeightKg: String(dims?.weightKg ?? (rule?.kind === "plate" ? conversion?.perUnit ?? "" : "")),
      photoUrl: String(i.photoUrl ?? ""), matType: matTypeOf(i), eceran: isEceran(i),
    });
    setConversionEdited(false);
    setMaterialFormStep(0);
  };

  const save = async () => {
    if (!form.name.trim() || !form.sku.trim()) { toast(S.nameSkuRequired, "info"); return; }
    const dupe = inventory.some((i) => i.sku.toLowerCase() === form.sku.trim().toLowerCase() && i.id !== editing?.id);
    if (dupe) { toast(S.skuDupe, "info"); return; }
    if (!editing && form.category === "Mesin" && !form.batch.trim()) { toast(S.mesinBatchRequired, "info"); return; }
    if (!form.unit.trim()) { toast(S.purchaseUnitRequired, "info"); return; }
    const volume = Number(form.volume);
    if (form.volume.trim() !== "" && (Number.isNaN(volume) || volume < 0)) { toast(S.volumeInvalid, "info"); return; }
    const conversionDraft = buildUnitConversion(form.category, form.unit, form);
    const existingConversion = editing ? unitConversionOf(editing) : null;
    const canKeepExisting = Boolean(editing && !conversionEdited && existingConversion);
    const conversion = conversionDraft ?? (canKeepExisting ? existingConversion : null);
    const conversionRequired = unitConversionRequiredForEdit(form.category, form.unit, form.eceran, form, conversionBaseline);
    if (conversionRequired && !conversion) { toast(S.conversionRequired, "info"); return; }
    // #92: material baru selalu mulai dari stok 0; stok & lokasi ditetapkan lewat penerimaan PO/barang masuk.
    const numMin = form.minStock.trim() === "" ? 0 : Number(form.minStock);
    const numCost = parseRupiah(form.cost);
    if (!Number.isFinite(numMin) || numMin < 0) { toast(S.minInvalid, "info"); return; }
    if (!Number.isFinite(numCost) || numCost < 0) { toast(S.costInvalid, "info"); return; }
    const matType = (MAT_TYPES as readonly string[]).includes(String(form.matType ?? "").trim()) ? String(form.matType).trim() : "habis-pakai";
    const minWhMap = (editing?.minStockByWarehouse as Record<string, number> | undefined) ?? {};
    if (editing) {
      /* Kompatibilitas data lama: jangan menghapus lokasi atau saldo stok yang telah tercatat. */
      try {
        await update("inventory", editing.id, {
          name: form.name.trim(), category: form.category, sku: form.sku.trim(),
          warehouse: editing.warehouse ?? "",
          rack: editing.rack ?? "", bin: editing.bin ?? "", location: editing.location ?? editing.rack ?? "",
          stock: editing.stock ?? 0,
          minStock: numMin, unit: form.unit,
          cost: numCost, volume: volume || 0, batch: form.batch.trim(),
          conversion, uom2: conversion?.baseUnit ?? "", konversi: conversion?.perUnit ?? 0,
          minStockByWarehouse: minWhMap, photoUrl: form.photoUrl.trim(), matType, eceran: form.eceran,
        });
        toast(S.updatedId.replace("{n}", editing.id));
      } catch (e) {
        toast(e instanceof Error ? e.message : S.saveFail, "info");
        return;
      }
    } else {
      const batch = form.batch.trim();
      const skuAuto = skuAutoRef.current !== "" && form.sku.trim() === skuAutoRef.current;
      try {
        const created = await add("inventory", {
          name: form.name.trim(), category: form.category, sku: form.sku.trim(),
          ...(skuAuto ? { skuAuto: true } : {}),
          warehouse: "", rack: "", bin: "", location: "",
          stock: 0, minStock: numMin, unit: form.unit,
          cost: numCost, volume: volume || 0, batch,
          conversion, uom2: conversion?.baseUnit ?? "", konversi: conversion?.perUnit ?? 0,
          minStockByWarehouse: {}, photoUrl: form.photoUrl.trim(), avgCost: 0, matType, eceran: form.eceran,
          batches: [],
          reserved: [],
        }, { action: "mendaftarkan material", module: "Inventori" });
        toast(S.materialAdded.replace("{n}", `${created.id} · ${String(created.sku ?? "")}`));
      } catch (e) {
        toast(e instanceof Error ? e.message : S.saveFail, "info");
        return;
      }
    }
    setForm(emptyForm);
    closeMaterialForm();
  };

  const consumeReserved = (it: StoreItem, qty: number): Reservation[] => {
    let sisa = qty;
    const next: Reservation[] = [];
    for (const r of reservedOf(it)) {
      if (sisa <= 0) { next.push(r); continue; }
      const pakai = Math.min(Number(r.qty || 0), sisa);
      sisa -= pakai;
      const rest = Number(r.qty || 0) - pakai;
      if (rest > 0) next.push({ project: r.project, qty: rest });
    }
    return next;
  };

  const saveMove = async () => {
    if (!moveTarget) return;
    const fresh = inventory.find((i) => i.id === moveTarget.id) ?? moveTarget;
    const raw = Number(moveQty);
    if (!raw || raw <= 0) { toast(S.qtyPositive, "info"); return; }
    const useUom2 = hasUom2(fresh) && moveUom === "uom2";
    const qty = useUom2 ? raw / convOf(fresh) : raw;
    if (!Number.isFinite(qty) || qty <= 0) { toast(S.convBadQty, "info"); return; }
    if (moveKind === "out" && qty > Number(fresh.stock)) { toast(S.stockShort.replace("{n}", fmtJumlah(Number(fresh.stock))), "info"); return; }
    if (moveKind === "out" && !movePurpose.trim()) { toast(S.purposeRequired, "info"); return; }
    if (moveKind === "out" && !movePic.trim()) { toast(S.picRequired, "info"); return; }
    const next = moveKind === "in" ? Number(fresh.stock) + qty : Number(fresh.stock) - qty;
    const patch: Record<string, unknown> = { stock: next };
    if (moveKind === "out") {
      patch.reserved = consumeReserved(fresh, qty);
      /* FIFO: kurangi batch tertua dulu. */
      let sisa = qty;
      const nextBatches: { batch: string; qty: number; date: string }[] = [];
      for (const b of batchesOf(fresh)) {
        if (sisa <= 0) { nextBatches.push(b); continue; }
        const pakai = Math.min(Number(b.qty || 0), sisa);
        sisa -= pakai;
        const rest = Number(b.qty || 0) - pakai;
        if (rest > 0) nextBatches.push({ ...b, qty: rest });
      }
      patch.batches = nextBatches;
    }
    if (moveKind === "in") {
      const b = moveBatch.trim();
      patch.batches = b
        ? [...batchesOf(fresh), { batch: b, qty, date: todayISO() }]
        : batchesOf(fresh);
      if (b && !fresh.batch) patch.batch = b;
      /* Average cost: (nilai lama + qty × harga) / stok baru, hanya saat barang masuk ber-harga. */
      const price = Number(movePrice);
      if (movePrice.trim() !== "" && (!price || price <= 0)) { toast(S.grPriceInvalid, "info"); return; }
      if (price > 0) {
        const oldStock = Number(fresh.stock);
        const oldVal = oldStock * effCost(fresh);
        patch.avgCost = Math.round(((oldVal + qty * price) / (oldStock + qty)) * 100) / 100;
      }
    }
    const refBase = moveKind === "in"
      ? [movePo.trim(), moveRef.trim()].filter(Boolean).join(" · ") || "Barang masuk manual · tanpa PO"
      : (moveRef.trim() || "Barang keluar manual");
    const refNote = useUom2 ? `${refBase} · ${fmtJumlah(raw)} ${uom2Of(fresh)}` : refBase;
    const priceExcl = Number(movePrice) || 0;
    const taxAmt = Number(moveTax) || 0;
    try {
      await update("inventory", fresh.id, patch);
      if (moveKind === "out" && next < Number(fresh.minStock || 0)) {
        toast(S.warnBelowMin.replace("{a}", fresh.name).replace("{b}", `${fmtJumlah(Number(fresh.minStock || 0))} ${fresh.unit}`), "info");
      }
      await add("movements", {
        item: fresh.name, itemId: fresh.id,
        type: moveKind === "in" ? "Penerimaan" : "Pengeluaran",
        qty,
        by: refNote,
        batch: moveBatch.trim() || fresh.batch || "",
        date: todayISO(),
        tone: moveKind,
        /* Gudang asal/tujuan TERSTRUKTUR (bukan hanya string gabungan) supaya
           kolom Dari/Ke Gudang di tab Pergerakan bisa diisi langsung dan
           filter per gudang jadi akurat. Lihat utils/warehouse.ts. */
        fromWh: moveKind === "in" ? "" : String(fresh.warehouse ?? ""),
        toWh: moveKind === "in" ? String(fresh.warehouse ?? "") : "",
        ...(moveKind === "in" && movePo.trim() ? { po: movePo.trim() } : {}),
        supplier: moveSupplier.trim(),
        priceExcl,
        tax: taxAmt,
        total: priceExcl > 0 ? Math.round(qty * priceExcl) + taxAmt : 0,
        purpose: movePurpose.trim(),
        ...(moveKind === "out" ? vesselLinkOf(movePurpose) : {}),
        pic: movePic.trim(),
        // Cabang dari proyek tertaut (cocokkan purpose/ref ke id/vessel proyek) atau fallback global.
        branch: moveBranch(`${movePurpose} ${refNote}`),
      }, { action: moveKind === "in" ? "menerima barang" : "mengeluarkan barang", target: `${fresh.name} × ${qty}`, module: "Inventori" });
      toast(S.moveSaved.replace("{a}", moveKind === "in" ? "Barang Masuk" : "Barang Keluar").replace("{b}", fresh.name).replace("{n}", fmtJumlah(qty)));
      closeMove();
    } catch {
      toast(S.moveFailed.replace("{n}", moveKind === "in" ? "Barang Masuk" : "Barang Keluar"), "info");
    }
  };

  const openMoveEdit = (m: StoreItem) => {
    setMoveEdit(m);
    setMoveEditForm({
      date: String(m.date ?? todayISO()),
      by: String(m.by ?? ""),
      supplier: String(m.supplier ?? ""),
      purpose: String(m.purpose ?? ""),
      pic: String(m.pic ?? ""),
    });
  };

  /* Simpan ubah movement: metadata saja, stok/item/qty/tipe tidak disentuh. */
  const saveMoveEdit = async () => {
    if (!moveEdit) return;
    if (!moveEditForm.date) { toast(locale === "en" ? "Date is required" : "Tanggal wajib diisi", "info"); return; }
    try {
      await update("movements", moveEdit.id, {
        date: moveEditForm.date,
        by: moveEditForm.by.trim(),
        supplier: moveEditForm.supplier.trim(),
        purpose: moveEditForm.purpose.trim(),
        pic: moveEditForm.pic.trim(),
      });
      log("mengubah movement", `${moveEdit.id} · ${String(moveEdit.item ?? "")} (metadata saja, stok tidak diubah)`, "Inventori");
      toast(locale === "en" ? `Movement ${moveEdit.id} updated (stock untouched)` : `Movement ${moveEdit.id} diubah (stok tidak diubah)`);
      setMoveEdit(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    }
  };

  /* BOM explode → PR Draft, cegah duplikat PR terbuka untuk item sama. */
  /* PR dari BOM membawa proyek, material, jumlah, dan satuan supaya rantai
     BOM → PR → PO → penerimaan bisa ditelusuri (catatan CTO 14 Okt). */
  const buatPRDraft = async (itemName: string, qtyKurang: number, estAmount: number, link?: { projectId: string; itemId: string; unit: string }) => {
    const open = requisitions.some(
      (r) => String(r.item).toLowerCase() === itemName.toLowerCase()
        && (!link || String(r.projectId ?? "") === link.projectId)
        && ["Draft", "Draf", "Menunggu Approval", "RFQ", "Diajukan"].includes(String(r.status))
    );
    if (open) { toast(S.prOpenExists.replace("{n}", itemName), "info"); return; }
    try {
      const created = await add("requisitions", {
        item: itemName, by: "System BOM", amount: Math.max(0, Math.round(estAmount)), status: "Draft",
        ...(link ? { projectId: link.projectId, itemId: link.itemId, qty: qtyKurang, unit: link.unit } : {}),
      }, { action: "membuat PR Draft (BOM)", target: `${itemName} × ${fmtJumlah(qtyKurang)}`, module: "Inventori" });
      toast(S.prDraftMade.replace("{a}", created.id).replace("{b}", itemName).replace("{n}", fmtJumlah(qtyKurang)));
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    }
  };

  /* #308: PR cepat dari baris stok kritis/menipis. Jumlah = 2× minimum - stok
     (kembali ke level aman), vendor = vendor PO terakhir yang memuat item ini. */
  const canPr = hasPermission(user?.permissions, "requisitions", "w");
  const [prBusy, setPrBusy] = useState<string | null>(null);
  const prQtyOf = (it: StoreItem): number => Math.ceil(effectiveMinStock(it) * 2 - Number(it.stock || 0));
  const buatPRKritis = async (it: StoreItem) => {
    if (prBusy) return; // cegah klik ganda sebelum data requisitions segar
    const qty = prQtyOf(it);
    if (qty <= 0) return;
    const name = String(it.name ?? "").trim().toLowerCase();
    // Identitas item: itemId; nama hanya untuk PR lama tanpa itemId.
    const sameItem = (x: StoreItem): boolean => x.itemId ? String(x.itemId) === it.id : String(x.item ?? "").trim().toLowerCase() === name;
    const open = requisitions.some((r) => sameItem(r)
      && ["Draft", "Draf", "Menunggu Approval", "RFQ", "Diajukan", "Disetujui"].includes(String(r.status)));
    if (open) { toast(S.prOpenExists.replace("{n}", String(it.name)), "info"); return; }
    const poHas = (po: StoreItem): boolean => sameItem(po)
      || (Array.isArray(po.lines) && (po.lines as StoreItem[]).some((l) => l.itemId ? String(l.itemId) === it.id : String(l.name ?? "").trim().toLowerCase() === name));
    const lastPo = [...(data.purchaseOrders ?? [])].filter(poHas)
      .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))[0];
    setPrBusy(it.id);
    try {
      const created = await add("requisitions", {
        item: String(it.name), itemId: it.id, qty, unit: String(it.unit ?? ""), by: user?.name ?? "Gudang",
        amount: Math.round(qty * effCost(it)), status: "Diajukan",
        ...(lastPo?.vendor ? { vendorHint: String(lastPo.vendor) } : {}),
        note: S.prCriticalNote.replace("{a}", fmtJumlah(Number(it.stock || 0))).replace("{b}", fmtJumlah(effectiveMinStock(it))),
      }, { action: "membuat PR dari stok kritis", target: `${String(it.name)} × ${fmtJumlah(qty)}`, module: "Inventori" });
      toast(S.prDraftMade.replace("{a}", created.id).replace("{b}", String(it.name)).replace("{n}", fmtJumlah(qty)));
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    } finally {
      setPrBusy(null);
    }
  };

  const saveBom = async () => {
    if (!bomForm) return;
    const need = Number(bomForm.need);
    if (!bomForm.projectId || !bomForm.itemId) { toast(S.bomNeedPick, "info"); return; }
    if (!(need > 0)) { toast(S.qtyGtZero, "info"); return; }
    const item = inventory.find((i) => i.id === bomForm.itemId);
    const payload = { projectId: bomForm.projectId, itemId: bomForm.itemId, item: item?.name ?? "", unit: item?.unit ?? "", need, note: bomForm.note.trim() };
    try {
      if (bomForm.id) {
        await update("bomItems", bomForm.id, payload);
        log("mengubah BOM proyek", `${payload.projectId} · ${payload.item}`, "Inventori");
      } else {
        await add("bomItems", payload, { action: "menambah BOM proyek", target: `${payload.projectId} · ${payload.item}`, module: "Inventori" });
      }
      toast(S.bomSaved.replace("{a}", payload.item).replace("{b}", payload.projectId));
      setBomForm(null);
    } catch (e) { toast(e instanceof Error ? e.message : S.saveFail, "info"); }
  };

  const downloadTemplate = () => {
    void exportExcel(
      [
        ["nama", "sku", "kategori", "gudang", "stok", "minStok", "satuan", "harga", "rak", "bin"],
        ["Pelat Baja AH36 15mm", "AH36-15", "Baja", "Gudang Baja A", 100, 20, "kg", 150000, "A1-02", "B-03"],
      ],
      "Template-Inventori",
      "Template"
    ).then(() => toast(S.tplExcelDone)).catch(() => toast(S.saveFail, "info"));
  };


  const downloadTemplateIN = () => {
    void exportWarehouseTemplate("IN", "Template-Warehouse-IN")
      .then(() => toast(S.tplDone.replace("{n}", "Template-Warehouse-IN")))
      .catch(() => toast(S.saveFail, "info"));
  };

  const downloadTemplateOUT = () => {
    void exportWarehouseTemplate("OUT", "Template-Warehouse-OUT")
      .then(() => toast(S.tplDone.replace("{n}", "Template-Warehouse-OUT")))
      .catch(() => toast(S.saveFail, "info"));
  };

  const downloadWarehouseReport = () => {
    const year = todayISO().slice(0, 4);
    // Satu buku per tahun seperti berkas klien ("IN JAN-DES" = Januari-Desember).
    const inYear = movements.filter((m) => String(m.date ?? "").startsWith(year));
    void exportWarehouseReport({ inventory, movements: inYear, vendors: data.vendors ?? [] }, `Warehouse Report ${year}`)
      .then(() => toast(S.whReportDone.replace("{n}", year)))
      .catch((e) => toast(e instanceof Error ? e.message : S.saveFail, "info"));
  };

  const normHeader = (h: string): string =>
    h.trim().toLowerCase().replaceAll("-", "").replaceAll("_", "").replaceAll(" ", "");

  const colIndex = (headers: string[], names: string[]): number => {
    const normed = headers.map(normHeader);
    for (const n of names) {
      const i = normed.indexOf(normHeader(n));
      if (i >= 0) return i;
    }
    return -1;
  };

  const findItemByKode = (kode: string): StoreItem | undefined => {
    const k = kode.trim().toLowerCase();
    return inventory.find((i) => String(i.sku).toLowerCase() === k || String(i.id).toLowerCase() === k);
  };

  const validDateOrToday = (v: string): string | null => {
    if (!v.trim()) return todayISO();
    const t = sheetDate(v);
    return t && !Number.isNaN(Date.parse(t)) ? t : null;
  };

  const handleImportINFile = (file: File) => {
    void readSheetRows(file, /^IN\b/i).then(async (lines) => {
      if (lines.length === 0) { setImportReport([S.fileEmpty]); return; }
      const firstCells = lines[0];
      const hasHeader = firstCells.some((c) => {
        const nh = normHeader(c);
        return nh === "kode" || nh === "sku" || nh === "kodebarang" || nh === "tanggal" || nh === "tangggal";
      });
      const headers = hasHeader ? firstCells : [];
      const start = hasHeader ? 1 : 0;
      const idxTanggal = hasHeader ? colIndex(headers, ["tanggal", "tangggal", "date"]) : 0;
      const idxKode = hasHeader ? colIndex(headers, ["kode barang", "kodebarang", "kode", "sku", "code"]) : 1;
      const idxNama = hasHeader ? colIndex(headers, ["nama barang", "namabarang", "nama", "item"]) : 2;
      const idxSupplier = hasHeader ? colIndex(headers, ["nama supplier", "namasupplier", "supplier", "vendor"]) : 4;
      const idxQty = hasHeader ? colIndex(headers, ["jumlah barang masuk", "jumlahbarangmasuk", "jumlah", "quantity", "qty"]) : 5;
      const idxHarga = hasHeader ? colIndex(headers, ["harga (non ppn 11%)", "harganonppn11%", "harganonppn", "harganett", "harga", "price", "priceexcl"]) : 7;
      const idxPajak = hasHeader ? colIndex(headers, ["pajak (jika ada)", "pajakjikaada", "pajak", "tax", "ppn"]) : 8;
      const idxTotal = hasHeader ? colIndex(headers, ["total"]) : 9;
      const idxPurpose = hasHeader ? colIndex(headers, ["purpose", "untuk", "untukkapal", "keperluan", "u"]) : 7;
      const idxPic = hasHeader ? colIndex(headers, ["pic"]) : 8;
      if ((idxKode < 0 && idxNama < 0) || idxQty < 0) { setImportReport([S.badHeaderIn]); return; }
      const stockMap: Record<string, number> = Object.fromEntries(inventory.map((i) => [i.id, Number(i.stock || 0)]));
      const avgMap: Record<string, number> = Object.fromEntries(inventory.map((i) => [i.id, Number(i.avgCost) || 0]));
      const fails: string[] = [];
      let ok = 0;
      for (const [idx, line] of lines.slice(start).entries()) {
        const rowNo = idx + start + 1;
        const c = line;
        const kode = idxKode >= 0 ? (c[idxKode] ?? "").trim() : "";
        const item = kode ? findItemByKode(kode) : (idxNama >= 0 ? inventory.find((i) => String(i.name).toLowerCase() === (c[idxNama] ?? "").trim().toLowerCase()) : undefined);
        if (!item) { fails.push(S.rowUnknownCode.replace("{a}", String(rowNo)).replace("{b}", kode || (idxNama >= 0 ? (c[idxNama] ?? "") : "") || S.emptyParen)); continue; }
        const qty = sheetNumber(c[idxQty] ?? "");
        if (!Number.isFinite(qty) || qty <= 0) { fails.push(S.rowQty.replace("{a}", String(rowNo))); continue; }
        const price = idxHarga >= 0 && (c[idxHarga] ?? "") !== "" ? sheetNumber(c[idxHarga] ?? "") : 0;
        if (!Number.isFinite(price) || price < 0) { fails.push(S.rowPrice.replace("{a}", String(rowNo))); continue; }
        const tax = idxPajak >= 0 && (c[idxPajak] ?? "") !== "" ? sheetNumber(c[idxPajak] ?? "") : 0;
        if (!Number.isFinite(tax) || tax < 0) { fails.push(S.rowTax.replace("{a}", String(rowNo))); continue; }
        const date = validDateOrToday(idxTanggal >= 0 ? (c[idxTanggal] ?? "") : "");
        if (!date) { fails.push(S.rowDate.replace("{a}", String(rowNo))); continue; }
        const supplier = idxSupplier >= 0 ? (c[idxSupplier] ?? "").trim() : "";
        const rawTotal = idxTotal >= 0 ? (c[idxTotal] ?? "").trim() : "";
        const total = rawTotal !== "" ? sheetNumber(rawTotal) : Math.round(qty * price) + tax;
        if (!Number.isFinite(total) || total < 0) { fails.push(S.rowTotal.replace("{a}", String(rowNo))); continue; }
        const purpose = idxPurpose >= 0 ? (c[idxPurpose] ?? "").trim() : "";
        const pic = idxPic >= 0 ? (c[idxPic] ?? "").trim() : "";
        const oldStock = stockMap[item.id] ?? Number(item.stock || 0);
        const newStock = oldStock + qty;
        stockMap[item.id] = newStock;
        const patch: Record<string, unknown> = { stock: newStock };
        if (price > 0) {
          const oldAvg = avgMap[item.id] > 0 ? avgMap[item.id] : Number(item.cost || 0);
          const newAvg = Math.round(((oldStock * oldAvg + qty * price) / newStock) * 100) / 100;
          avgMap[item.id] = newAvg;
          patch.avgCost = newAvg;
        }
        try {
          await update("inventory", item.id, patch);
          await add("movements", {
            item: item.name, itemId: item.id, type: "Penerimaan", qty,
            by: supplier ? `Impor IN ${date} · ${supplier}` : `Impor IN ${date}`,
            batch: String(item.batch ?? ""), date, tone: "in",
            supplier, priceExcl: price, tax, total, purpose, pic,
            branch: moveBranch(`${purpose} ${supplier}`),
          }, { action: "mengimpor barang masuk", target: `${item.name} x ${qty}`, module: "Inventori" });
          ok++;
        } catch (e) {
          fails.push(e instanceof Error ? e.message : S.saveFail);
        }
      }
      setImportReport([S.inOk.replace("{n}", String(ok)), ...fails]);
      toast(S.inDone.replace("{a}", String(ok)).replace("{b}", String(fails.length)));
    }).catch((e) => toast(e instanceof Error ? e.message : S.saveFail, "info"));
  };

  const handleImportOUTFile = (file: File) => {
    void readSheetRows(file, /^OUT\b/i).then(async (lines) => {
      if (lines.length === 0) { setImportReport([S.fileEmpty]); return; }
      const firstCells = lines[0];
      const hasHeader = firstCells.some((c) => {
        const nh = normHeader(c);
        return nh === "kode" || nh === "sku" || nh === "kodebarang" || nh === "purpose" || nh === "tanggal";
      });
      const headers = hasHeader ? firstCells : [];
      const start = hasHeader ? 1 : 0;
      const idxTanggal = hasHeader ? colIndex(headers, ["tanggal", "date"]) : 0;
      const idxPurpose = hasHeader ? colIndex(headers, ["purpose", "untuk", "untukkapal", "keperluan", "u"]) : 1;
      const idxKode = hasHeader ? colIndex(headers, ["kode barang", "kodebarang", "kode", "sku", "code"]) : 2;
      const idxNama = hasHeader ? colIndex(headers, ["nama barang", "namabarang", "nama", "item"]) : 3;
      const idxQty = hasHeader ? colIndex(headers, ["jumlah barang keluar", "jumlahbarangkeluar", "jumlah", "quantity", "qty"]) : 4;
      const idxPic = hasHeader ? colIndex(headers, ["pic", "penerima"]) : 6;
      const idxKet = hasHeader ? colIndex(headers, ["keterangan", "note", "referensi", "ref", "by"]) : 5;
      if ((idxKode < 0 && idxNama < 0) || idxQty < 0) { setImportReport([S.badHeaderOut]); return; }
      const stockMap: Record<string, number> = Object.fromEntries(inventory.map((i) => [i.id, Number(i.stock || 0)]));
      const batchMap: Record<string, BatchRow[]> = Object.fromEntries(
        inventory.map((i) => [i.id, [...batchesOf(i)].sort((a, b) => String(a.date).localeCompare(String(b.date)))])
      );
      const reservedMap: Record<string, Reservation[]> = Object.fromEntries(
        inventory.map((i) => [i.id, [...reservedOf(i)]])
      );
      const fails: string[] = [];
      let ok = 0;
      for (const [idx, line] of lines.slice(start).entries()) {
        const rowNo = idx + start + 1;
        const c = line;
        const kode = idxKode >= 0 ? (c[idxKode] ?? "").trim() : "";
        const item = kode ? findItemByKode(kode) : (idxNama >= 0 ? inventory.find((i) => String(i.name).toLowerCase() === (c[idxNama] ?? "").trim().toLowerCase()) : undefined);
        if (!item) { fails.push(S.rowUnknownCode.replace("{a}", String(rowNo)).replace("{b}", kode || (idxNama >= 0 ? (c[idxNama] ?? "") : "") || S.emptyParen)); continue; }
        const qty = sheetNumber(c[idxQty] ?? "");
        if (!Number.isFinite(qty) || qty <= 0) { fails.push(S.rowQty.replace("{a}", String(rowNo))); continue; }
        const purpose = (idxPurpose >= 0 ? (c[idxPurpose] ?? "").trim() : "") || "Pemakaian Galangan";
        const pic = (idxPic >= 0 ? (c[idxPic] ?? "").trim() : "") || "Gudang";
        if (!purpose) { fails.push(S.rowPurpose.replace("{a}", String(rowNo))); continue; }
        if (!pic) { fails.push(S.rowPic.replace("{a}", String(rowNo))); continue; }
        const avail = stockMap[item.id] ?? Number(item.stock || 0);
        if (qty > avail) { fails.push(S.rowShort.replace("{a}", String(rowNo)).replace("{b}", kode).replace("{n}", String(avail))); continue; }
        const date = validDateOrToday(idxTanggal >= 0 ? (c[idxTanggal] ?? "") : "");
        if (!date) { fails.push(S.rowDate.replace("{a}", String(rowNo))); continue; }
        const ket = idxKet >= 0 ? (c[idxKet] ?? "").trim() : "";
        const newStock = avail - qty;
        stockMap[item.id] = newStock;
        let sisa = qty;
        const nextBatches: BatchRow[] = [];
        for (const b of (batchMap[item.id] ?? [])) {
          if (sisa <= 0) { nextBatches.push(b); continue; }
          const pakai = Math.min(Number(b.qty || 0), sisa);
          sisa -= pakai;
          const rest = Number(b.qty || 0) - pakai;
          if (rest > 0) nextBatches.push({ ...b, qty: rest });
        }
        batchMap[item.id] = nextBatches;
        let sisaRes = qty;
        const nextRes: Reservation[] = [];
        for (const r of (reservedMap[item.id] ?? [])) {
          if (sisaRes <= 0) { nextRes.push(r); continue; }
          const pakai = Math.min(Number(r.qty || 0), sisaRes);
          sisaRes -= pakai;
          const rest = Number(r.qty || 0) - pakai;
          if (rest > 0) nextRes.push({ project: r.project, qty: rest });
        }
        reservedMap[item.id] = nextRes;
        try {
          await update("inventory", item.id, { stock: newStock, batches: nextBatches, reserved: nextRes });
          if (newStock < Number(item.minStock || 0)) {
            toast(S.warnBelowMinSimple.replace("{n}", item.name), "info");
          }
          await add("movements", {
            item: item.name, itemId: item.id, type: "Pengeluaran", qty,
            by: ket || `${purpose} (Impor OUT)`, batch: String(item.batch ?? ""),
            date, tone: "out", supplier: "", priceExcl: 0, tax: 0, total: 0, purpose, pic, ...vesselLinkOf(purpose),
            branch: moveBranch(`${purpose} ${ket}`),
          }, { action: "mengimpor barang keluar", target: `${item.name} x ${qty}`, module: "Inventori" });
          ok++;
        } catch (e) {
          fails.push(e instanceof Error ? e.message : S.saveFail);
        }
      }
      setImportReport([S.outOk.replace("{n}", String(ok)), ...fails]);
      toast(S.outDone.replace("{a}", String(ok)).replace("{b}", String(fails.length)));
    }).catch((e) => toast(e instanceof Error ? e.message : S.saveFail, "info"));
  };

  /* Impor Excel/CSV manual: validasi SKU unik, laporan gagal per baris. */
  const handleImportFile = (file: File) => {
    void readSheetRows(file).then(async (lines) => {
      if (lines.length === 0) { setImportReport([S.fileEmpty]); return; }
      const start = (lines[0][0] ?? "").toLowerCase() === "nama" ? 1 : 0;
      const skuSeen = new Set(inventory.map((i) => String(i.sku).toLowerCase()));
      const fails: string[] = [];
      let ok = 0;
      for (const [idx, line] of lines.slice(start).entries()) {
        const c = line;
        const rowNo = idx + start + 1;
        const nama = c[0] ?? "";
        const sku = c[1] ?? "";
        if (!nama || !sku) { fails.push(S.rowNameSku.replace("{a}", String(rowNo))); continue; }
        if (skuSeen.has(sku.toLowerCase())) { fails.push(S.rowSkuDupe.replace("{a}", String(rowNo)).replace("{b}", sku)); continue; }
        if ((c[4] ?? "") !== "" && (Number.isNaN(Number(c[4])) || Number(c[4]) < 0)) { fails.push(S.rowStock.replace("{a}", String(rowNo))); continue; }
        if ((c[5] ?? "") !== "" && (Number.isNaN(Number(c[5])) || Number(c[5]) < 0)) { fails.push(S.rowMin.replace("{a}", String(rowNo))); continue; }
        if ((c[7] ?? "") !== "" && (Number.isNaN(Number(c[7])) || Number(c[7]) < 0)) { fails.push(S.rowPrice.replace("{a}", String(rowNo))); continue; }
        if (!c[3]) { fails.push(S.rowWh.replace("{a}", String(rowNo))); continue; }
        skuSeen.add(sku.toLowerCase());
        try {
          await add("inventory", {
            name: nama, sku, category: c[2] || "Lainnya", warehouse: c[3],
            stock: Number(c[4]) || 0, minStock: Number(c[5]) || 0, unit: c[6] || "pcs",
            cost: Number(c[7]) || 0, rack: c[8] || "", bin: (c[9] ?? "").trim(), location: c[8] || "",
            volume: 0, batch: "", batches: [], reserved: [],
            uom2: "", konversi: 0, minStockByWarehouse: {}, photoUrl: "", avgCost: 0,
          }, { action: "mengimpor material", module: "Inventori" });
          ok++;
        } catch (e) {
          fails.push(e instanceof Error ? e.message : S.saveFail);
        }
      }
      setImportReport([S.importOk.replace("{n}", String(ok)), ...fails]);
      toast(S.importDone.replace("{a}", String(ok)).replace("{b}", String(fails.length)));
    }).catch((e) => toast(e instanceof Error ? e.message : S.saveFail, "info"));
  };

  const saveOpname = async () => {
    if (!opTarget) { toast(S.pickItemFirst, "info"); return; }
    if (opCount === "" || Number.isNaN(Number(opCount)) || Number(opCount) < 0) { toast(S.opInvalid, "info"); return; }
    const selisih = Number(opCount) - Number(opTarget.stock);
    if (selisih === 0) { toast(S.opNoDiff, "info"); return; }
    const base = Math.max(5, Math.abs(Number(opTarget.stock)) * 0.2);
    if (Math.abs(selisih) > base) {
      const ok = window.confirm(S.opConfirmBig.replace("{a}", selisih > 0 ? "+" : "").replace("{b}", String(selisih)).replace("{n}", String(Number(opTarget.stock))));
      if (!ok) return;
    }
    const reason = opReason.trim().slice(0, 200);
    try {
      await update("inventory", opTarget.id, { stock: Number(opCount) });
      await add("movements", {
        item: opTarget.name, itemId: opTarget.id, type: "Selisih Opname", qty: selisih,
        by: `Opname ${todayISO()}`, date: todayISO(), tone: selisih > 0 ? "in" : "out",
        ...(reason ? { keterangan: reason } : {}),
        /* Opname terjadi di satu gudang - dari = ke = gudang tersebut, supaya
           kolom Dari/Ke Gudang tidak kosong dan bisa difilter per gudang. */
        fromWh: String(opTarget.warehouse ?? ""),
        toWh: String(opTarget.warehouse ?? ""),
      }, { action: "stok opname", target: `${opTarget.name}: selisih ${selisih > 0 ? "+" : ""}${selisih}`, module: "Inventori" });
      log("stok opname", `${opTarget.name}: tercatat ${Number(opCount)}, selisih ${selisih > 0 ? "+" : ""}${selisih}${reason ? ` · ${reason}` : ""}`, "Inventori");
      toast(S.opSaved.replace("{a}", opTarget.name).replace("{b}", `${selisih > 0 ? "+" : ""}${selisih}`));
      setShowOpname(false);
      setOpItem("");
      setOpCount("");
      setOpReason("");
    } catch {
      toast(S.opFailed.replace("{n}", opTarget.name), "info");
    }
  };

  const saveTransfer = async () => {
    if (!trTarget) { toast(S.pickItemFirst, "info"); return; }
    const qty = Number(trQty);
    if (!qty || qty <= 0) { toast(S.qtyGtZero, "info"); return; }
    if (qty > Number(trTarget.stock)) { toast(S.stockShort.replace("{n}", fmtJumlah(Number(trTarget.stock))), "info"); return; }
    if (!trDest) { toast(S.destRequired, "info"); return; }
    if (trDest === trTarget.warehouse) { toast(S.destSame, "info"); return; }
    const from = trTarget.warehouse;
    const srcStock = Number(trTarget.stock);
    /* Kunci item: itemId bila ada, fallback SKU dasar (tanpa sufiks "@gudang" lama). */
    const baseSkuOf = (sku: unknown): string => String(sku ?? "").split("@")[0].trim().toLowerCase();
    const srcKey = String((trTarget as StoreItem).itemId ?? "").trim() || baseSkuOf(trTarget.sku);
    const destRow = inventory.find((i) =>
      String(i.id) !== String(trTarget.id)
      && String(i.warehouse) === String(trDest)
      && (String((i as StoreItem).itemId ?? "").trim() || baseSkuOf(i.sku)) === srcKey
    ) ?? null;
    /* Ambil FIFO qty dari daftar batch sumber → {kept, moved}. */
    const splitBatches = (rows: BatchRow[], qtyNeed: number): { kept: BatchRow[]; moved: BatchRow[] } => {
      let sisa = qtyNeed;
      const kept: BatchRow[] = [];
      const moved: BatchRow[] = [];
      for (const b of rows) {
        if (sisa <= 0) { kept.push(b); continue; }
        const pakai = Math.min(Number(b.qty || 0), sisa);
        sisa -= pakai;
        if (Number(b.qty || 0) - pakai > 0) kept.push({ ...b, qty: Number(b.qty || 0) - pakai });
        if (pakai > 0) moved.push({ ...b, qty: pakai });
      }
      return { kept, moved };
    };
    /* Pindah reservasi proporsional qty → {kept, moved} (digabung per proyek di tujuan). */
    const splitReserved = (rows: Reservation[], qtyNeed: number): { kept: Reservation[]; moved: Reservation[] } => {
      let sisa = qtyNeed;
      const kept: Reservation[] = [];
      const moved: Reservation[] = [];
      for (const r of rows) {
        if (sisa <= 0) { kept.push(r); continue; }
        const pakai = Math.min(Number(r.qty || 0), sisa);
        sisa -= pakai;
        if (Number(r.qty || 0) - pakai > 0) kept.push({ project: r.project, qty: Number(r.qty || 0) - pakai });
        if (pakai > 0) moved.push({ project: r.project, qty: pakai });
      }
      return { kept, moved };
    };
    const mergeReserved = (a: Reservation[], b: Reservation[]): Reservation[] => {
      const map = new Map<string, number>();
      for (const r of [...a, ...b]) map.set(r.project, (map.get(r.project) ?? 0) + Number(r.qty || 0));
      return Array.from(map.entries()).map(([project, qty]) => ({ project, qty }));
    };
    try {
      const srcB = splitBatches([...batchesOf(trTarget)].sort((a, b) => String(a.date).localeCompare(String(b.date))), qty);
      const srcR = splitReserved(reservedOf(trTarget), qty);
      const srcMinMap = { ...((trTarget.minStockByWarehouse as Record<string, number> | undefined) ?? {}) };
      await update("inventory", trTarget.id, { stock: srcStock - qty, batches: srcB.kept, reserved: srcR.kept });
      if (destRow) {
        /* Kumpulkan ke baris tujuan ber-itemId sama: tambah stok + batch + reservasi + minStock. */
        const destMinMap = { ...((destRow.minStockByWarehouse as Record<string, number> | undefined) ?? {}), ...srcMinMap };
        await update("inventory", destRow.id, {
          stock: Number(destRow.stock || 0) + qty,
          batches: [...batchesOf(destRow), ...srcB.moved],
          reserved: mergeReserved(reservedOf(destRow), srcR.moved),
          minStock: Math.max(Number(destRow.minStock || 0), Number(trTarget.minStock || 0)),
          minStockByWarehouse: destMinMap,
        });
      } else {
        /* Buat baris tujuan: SKU ASLI, sufiks lokasi di bin/rack (bukan SKU). */
        const rackSrc = String(trTarget.rack ?? trTarget.location ?? "").trim();
        const binSrc = binOf(trTarget);
        await add("inventory", {
          name: trTarget.name, sku: String(trTarget.sku), category: trTarget.category, warehouse: trDest,
          rack: rackSrc ? `${rackSrc} (${trDest})` : trDest,
          bin: binSrc ? `${binSrc} (${trDest})` : trDest,
          stock: qty, minStock: Number(trTarget.minStock || 0), unit: trTarget.unit,
          cost: trTarget.cost, location: rackSrc ? `${rackSrc} (${trDest})` : trDest,
          volume: Number(trTarget.volume) || 0, batch: String(trTarget.batch ?? ""),
          uom2: String((trTarget as unknown as Record<string, unknown>).uom2 ?? ""), konversi: Number((trTarget as unknown as Record<string, unknown>).konversi) || 0,
          minStockByWarehouse: { ...srcMinMap },
          photoUrl: String(trTarget.photoUrl ?? ""), avgCost: Number((trTarget as unknown as Record<string, unknown>).avgCost) || 0,
          batches: srcB.moved, reserved: srcR.moved,
        }, { action: "transfer gudang", target: `${trTarget.name} × ${qty}: ${from} → ${trDest}`, module: "Inventori" });
      }
      await add("movements", {
        item: trTarget.name, itemId: trTarget.id, type: "Transfer", qty,
        /* `by` tetap diisi "A -> B" agar baris lama & laporan lama tetap
           terbaca; fromWh/toWh sekarang jadi sumber terstruktur. */
        by: `${from} → ${trDest}`,
        fromWh: from,
        toWh: trDest,
        date: todayISO(), tone: "in",
      }, { action: "transfer gudang", target: `${trTarget.name} × ${qty}: ${from} → ${trDest}`, module: "Inventori" });
      log("transfer gudang", `${trTarget.name} × ${qty}: ${from} → ${trDest}`, "Inventori");
      toast(S.transferDone.replace("{a}", trTarget.name).replace("{n}", String(qty)).replace("{b}", trDest));
      setShowTransfer(false);
      setTrItem("");
      setTrQty("");
      setTrDest("");
    } catch {
      toast(S.transferFailed.replace("{n}", trTarget.name), "info");
    }
  };

  const saveRetur = async () => {
    const item = inventory.find((i) => i.id === retItem) ?? null;
    if (!item) { toast("Pilih item retur dulu", "info"); return; }
    const raw = Number(retQty);
    if (!raw || raw <= 0) { toast(S.qtyGtZero, "info"); return; }
    /* Retur mendukung UOM2, sama seperti barang masuk/keluar. Versi lama
       memakai qty apa adanya, jadi retur 500 kg pada barang yang disimpan
       per lbr (1 lbr = 1100 kg) mengurangi 500 LEBAR dari stok, dan koreksi
       hutangnya ikut 500x lebih besar dari seharusnya. */
    const useUom2 = hasUom2(item) && retUom === "uom2";
    const qty = useUom2 ? raw / convOf(item) : raw;
    if (qty > Number(item.stock)) { toast(S.stockShort.replace("{n}", fmtJumlah(Number(item.stock))), "info"); return; }
    if (!retReason.trim()) { toast("Alasan retur wajib diisi", "info"); return; }
    const vendorTrim = retVendor.trim();
    const qtyNote = useUom2 ? `${fmtJumlah(raw)} ${uom2Of(item)} (${fmtJumlah(qty)} ${item.unit})` : fmtJumlah(qty);
    try {
      await update("inventory", item.id, { stock: Number(item.stock) - qty });
      await add("movements", {
        item: item.name, itemId: item.id, type: "Retur", qty,
        by: `Retur - ${retReason.trim()}${useUom2 ? ` · input ${qtyNote}` : ""}`,
        date: todayISO(), tone: "out",
        ...(vendorTrim ? { supplier: vendorTrim } : {}), purpose: retReason.trim(),
        branch: moveBranch(`${vendorTrim} ${retReason}`),
      }, { action: "meretur barang", target: `${item.name} × ${qtyNote} (${vendorTrim})`, module: "Inventori" });
      /* Koreksi hutang: cari payable po/item/vendor terkait, kurangi amt proporsional. */
      const cands = (data.payables ?? []).filter((a) => {
        const vendorOk = sameName(a.v ?? a.vendor, vendorTrim);
        const itemOk = sameName(a.item, item.name);
        const poOk = String(a.po ?? "").toLowerCase().includes(String(item.id).toLowerCase())
          || String(a.po ?? "").toLowerCase().includes(String(item.sku ?? "").split("@")[0].trim().toLowerCase());
        return (vendorOk && (itemOk || poOk || !a.item)) || (itemOk && !vendorTrim);
      });
      const unitVal = effCost(item);
      let corrected = 0;
      /* Tanpa field vendor, koreksi otomatis hanya aman bila semua hutang
         kandidat milik SATU vendor; selain itu vendor mana yang dikoreksi ambigu. */
      const candVendors = new Set(cands.map((a) => String(a.v ?? a.vendor ?? "").trim().toLowerCase()));
      const ambiguous = candVendors.size > 1;
      if (ambiguous) toast(n_recv[locale].returMultiVendor, "info");
      for (const a of ambiguous ? [] : cands) {
        const amt = Number(a.amt || 0);
        if (amt <= 0) continue;
        const red = Math.min(amt, Math.round(qty * unitVal * 100) / 100);
        if (red <= 0) continue;
        await update("payables", a.id, { amt: Math.round((amt - red) * 100) / 100 });
        log("koreksi hutang (retur)", `${a.id} · ${item.name} × ${qtyNote} → -${fmtRupiah(red)} (sisa ${fmtRupiah(amt - red)})`, "Inventori");
        corrected++;
      }
      log("meretur barang", `${item.name} × ${qtyNote} ke ${vendorTrim}: ${retReason.trim()}`, "Inventori");
      toast(corrected > 0
        ? `Retur ${item.name} × ${qtyNote} tersimpan + koreksi ${corrected} hutang`
        : `Retur ${item.name} × ${qtyNote} tersimpan (tanpa payable terkait)`);
      setShowRetur(false);
      setRetItem(""); setRetQty(""); setRetVendor(""); setRetReason(""); setRetUom("base");
    } catch {
      toast(S.transferFailed.replace("{n}", item.name), "info");
    }
  };

  const saveReservasi = async () => {
    if (!reservTarget) return;
    const fresh = inventory.find((i) => i.id === reservTarget.id) ?? reservTarget;
    if (!reservProject) { toast(S.projectFirst, "info"); return; }
    const qty = Number(reservQtyInput);
    if (!qty || qty <= 0) { toast(S.reservQtyReq, "info"); return; }
    if (qty > availOf(fresh)) { toast(S.overAvail.replace("{a}", fmtJumlah(availOf(fresh))).replace("{b}", fresh.unit), "info"); return; }
    const cur = reservedOf(fresh);
    const same = cur.find((r) => r.project === reservProject);
    const next = same
      ? cur.map((r) => (r.project === reservProject ? { project: r.project, qty: Number(r.qty) + qty } : r))
      : [...cur, { project: reservProject, qty }];
    try {
      await update("inventory", fresh.id, { reserved: next });
      log("reservasi stok", `${fresh.name} × ${qty} untuk ${reservProject}`, "Inventori");
      toast(S.reservSaved.replace("{a}", fresh.name).replace("{n}", String(qty)).replace("{b}", reservProject));
      setReservTarget(null);
      setReservProject("");
      setReservQtyInput("");
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    }
  };

  /* ================= CRUD GUDANG ================= */

  /**
   * Simpan alasan dead stock sebagai KODE + keterangan terpisah.
   * Field `deadReason` lama ikut ditulis (isi = label baku) supaya laporan
   * lama yang masih membacanya tidak kehilangan informasi.
   */
  const saveDeadReason = async (item: StoreItem, reason: DeadReason) => {
    try {
      await update("inventory", item.id, deadPatch(reason, String(item.deadNote ?? "")));
      log(
        "mengubah alasan dead stock",
        `${item.name} · ${locale === "en" ? reason.labelEn : reason.label}`,
        "Inventori",
      );
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    }
  };

  /** Buka form ubah. Gudang tanpa baris `warehouses` tetap bisa diisi
      kapasitasnya - baris baru dibuat dengan nama yang sama. */
  const openWhEdit = (row: { name: string; row?: StoreItem }) => {
    const r = row.row;
    setWhForm({
      name: row.name,
      type: String(r?.type ?? ""),
      capacity: r && Number(r.capacity) > 0 ? String(Number(r.capacity)) : "",
      lokasi: String(r?.lokasi ?? ""),
      pic: String(r?.pic ?? ""),
      aktif: r?.aktif === undefined || r?.aktif === null ? true : r.aktif !== false,
    });
    setWhEditing(r?.id ?? null);
    setShowWh(true);
  };

  const closeWh = () => {
    setShowWh(false);
    setWhEditing(null);
    setWhForm(emptyWhForm);
  };

  /**
   * Simpan gudang (create atau update).
   *
   * Menolak nama duplikat DI SISI FE juga, karena nama adalah kunci relasi:
   * dua gudang bernama sama akan menggabungkan kartu "Stok per Gudang" dan
   * membuat kolom Dari/Ke Gudang ambigu. Pengecekan yang sama ada di backend
   * (409) untuk menutup dua klien menulis bersamaan.
   */
  const saveWh = async () => {
    const name = whForm.name.trim();
    if (!name) {
      toast(locale === "en" ? "Warehouse name is required" : "Nama gudang wajib diisi", "info");
      return;
    }
    const cap = whForm.capacity.trim() === "" ? 0 : Number(whForm.capacity);
    if (!Number.isFinite(cap) || cap < 0) {
      toast(locale === "en" ? "Capacity must be a positive number" : "Kapasitas harus angka positif", "info");
      return;
    }
    const dup = (data.warehouses ?? []).find(
      (w) => sameName(w.name, name) && String(w.id) !== String(whEditing),
    );
    if (dup) {
      toast(
        locale === "en"
          ? `Name "${name}" is already used by another warehouse`
          : `Nama "${name}" sudah dipakai gudang lain`,
        "info",
      );
      return;
    }
    try {
      if (whEditing) {
        await update("warehouses", whEditing, {
          name,
          type: whForm.type.trim(),
          capacity: Math.round(cap),
          lokasi: whForm.lokasi.trim(),
          pic: whForm.pic.trim(),
          aktif: whForm.aktif,
        });
        log("mengubah gudang", name, "Inventori");
      } else {
        await add(
          "warehouses",
          {
            name,
            type: whForm.type.trim(),
            capacity: Math.round(cap),
            lokasi: whForm.lokasi.trim(),
            pic: whForm.pic.trim(),
            aktif: whForm.aktif,
          },
          { action: "mendaftarkan gudang", target: name, module: "Inventori" },
        );
        log("mendaftarkan gudang", name, "Inventori");
      }
      toast(
        locale === "en"
          ? `Warehouse ${name} saved`
          : `Gudang ${name} tersimpan`,
      );
      closeWh();
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    }
  };

  /**
   * Hapus gudang. Diblokir bila masih ada item yang tersimpan di sana:
   * menghapus barisnya tidak menghapus barang, hanya membuat stok jadi
   * tidak terlihat di tab Stok per Gudang. Saran: nonaktifkan (aktif=false)
   * alih-alih menghapus.
   */
  const confirmDelWh = async () => {
    if (!delWh) return;
    const name = String(delWh?.name ?? "");
    const items = inventory.filter((i) => sameName(i.warehouse, name));
    const moves = movements.filter((m) => {
      const f = movementFlow(m);
      return sameName(f.from.replace(/^Supplier:\s*/i, ""), name) || sameName(f.to, name);
    });
    if (items.length > 0 || moves.length > 0) {
      toast(
        locale === "en"
          ? `Cannot delete: ${items.length} item(s) and ${moves.length} movement(s) still reference this warehouse. Deactivate it instead.`
          : `Tidak dapat hapus: masih ada ${items.length} item dan ${moves.length} mutasi yang menunjuk gudang ini. Nonaktifkan saja.`,
        "info",
      );
      return;
    }
    try {
      await remove("warehouses", String(delWh.row?.id ?? ""));
      log("menghapus gudang", name, "Inventori");
      toast(locale === "en" ? `Warehouse ${name} deleted` : `Gudang ${name} dihapus`);
      setDelWh(null);
    } catch (e) {
      toast(e instanceof Error ? e.message : S.saveFail, "info");
    }
  };

  const openPick = () => {
    const first = projects[0]?.id ?? "";
    setPickProject(first);
    const rows = first ? inventory.filter((i) => reservedOf(i).some((r) => r.project === first)) : [];
    setPickSel(rows.map((i) => i.id));
    const q0: Record<string, string> = {};
    for (const i of rows) {
      const res = reservedOf(i).find((r) => r.project === first);
      q0[i.id] = String(Number(res?.qty ?? 0));
    }
    setPickQty(q0);
    setPickFail([]);
    setShowPick(true);
  };

  const savePick = async () => {
    if (!pickProject) { toast(S.projectFirst, "info"); return; }
    if (pickSel.length === 0) { toast(S.pickCheckOne, "info"); return; }
    let ok = 0;
    const fails: string[] = [];
    for (const id of pickSel) {
      const it = inventory.find((i) => i.id === id);
      if (!it) { fails.push(`${id}: item tidak ditemukan`); continue; }
      const res = reservedOf(it).find((r) => r.project === pickProject);
      if (!res || Number(res.qty) <= 0) { fails.push(`${it.name}: tanpa reservasi untuk ${pickProject}`); continue; }
      const want = pickQty[id] !== undefined && pickQty[id] !== "" ? Number(pickQty[id]) : Number(res.qty);
      if (!Number.isFinite(want) || want <= 0) { fails.push(`${it.name}: qty pick tidak valid`); continue; }
      if (want > Number(res.qty)) { fails.push(`${it.name}: pick ${fmtJumlah(want)} melebihi reservasi ${fmtJumlah(Number(res.qty))}`); continue; }
      if (want > Number(it.stock)) { fails.push(`${it.name}: stok ${fmtJumlah(Number(it.stock))} kurang untuk pick ${fmtJumlah(want)}`); continue; }
      try {
        const rest = Number(res.qty) - want;
        await update("inventory", it.id, {
          stock: Number(it.stock) - want,
          reserved: rest > 0
            ? reservedOf(it).map((r) => (r.project === pickProject ? { project: r.project, qty: rest } : r))
            : reservedOf(it).filter((r) => r.project !== pickProject),
        });
        await add("movements", {
          item: it.name, itemId: it.id, type: "Pengeluaran", qty: want,
          by: `${pickProject} (Pick List)`, date: todayISO(), tone: "out",
          fromWh: String(it.warehouse ?? ""),
          toWh: String(pickProject),
          purpose: String(pickProject),
          pic: "Pick List",
          branch: moveBranch(String(pickProject)),
        }, { action: "pick list", target: `${it.name} × ${want} (${pickProject})`, module: "Inventori" });
        ok++;
      } catch {
        fails.push(`${it.name}: gagal simpan`);
      }
    }
    setPickFail(fails);
    if (ok === 0) { toast(fails.length > 0 ? `Pick gagal: ${fails[0]}` : S.pickNothing, "info"); return; }
    toast(S.pickDone.replace("{a}", pickProject).replace("{n}", String(ok)).replace("{b}", fails.length > 0 ? S.pickFailSuffix.replace("{n}", String(fails.length)) : ""));
    if (fails.length === 0) {
      setShowPick(false);
      setPickSel([]);
    }
  };

  return (
    <div>
      <PageHeader
        title={S.pageTitle}
        subtitle={S.pageSub}
        icon={<Warehouse className="h-5 w-5" />}
        actions={
          <div className="flex items-center gap-2">
            <button className="btn-secondary" onClick={openPick}><ListChecks className="h-4 w-4" /> {S.pickTitle}</button>
            {canWrite && (
              <button className="btn-primary-gradient" onClick={() => { setForm(emptyForm); setEditing(null); setMaterialFormStep(0); setConversionEdited(false); setShowAdd(true); }}><Plus className="h-4 w-4" /> {S.btnNew}</button>
            )}
          </div>
        }
      />

      {modAlert.active && <AlertBannerView items={modAlert.items} onPick={pickNotif} dismiss={modAlert.dismiss} />}

      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <KpiCard onClick={() => { setTab("Katalog"); setWarnF("Semua"); }} label={S.kpiItems} value={String(inventory.length)} icon={<Package className="h-5 w-5" />} chip="navy" spark={itemTrend} hint={S.kpiItemsHint} />
        {/* Angka di bawah memakai klasifikasi per kategori, bukan `stock <= minStock`.
            `hint` menyebut jumlah item KRITIS supaya manajer tahu mana yang
            harus/PR hari ini, bukan cuma total yang "menipis". */}
        <KpiCard
          onClick={() => { setTab("Katalog"); setWarnF(warnByLevel.critical > 0 ? "critical" : "low"); }} label={S.kpiLow}
          value={String(lowStock.length)}
          delta={S.kpiLowDelta}
          deltaDirection="down"
          icon={<AlertTriangle className="h-5 w-5" />}
          chip="rose"
          spark={lowStockTrend}
          hint={
            warnByCat.reduce((s, c) => s + c.counts.critical, 0) > 0
              ? (locale === "en"
                ? `${warnByCat.reduce((s, c) => s + c.counts.critical, 0)} critical across ${warnByCat.filter((c) => c.counts.critical > 0).length} categories`
                : `${warnByCat.reduce((s, c) => s + c.counts.critical, 0)} kritis di ${warnByCat.filter((c) => c.counts.critical > 0).length} kategori`)
              : S.kpiLowDelta
          }
        />
        <KpiCard
          onClick={() => { setTab("Katalog"); setWarnF("overstock"); }} label={locale === "en" ? "Overstock items" : "Item Berlebih"}
          value={String(overStock.length)}
          icon={<Warehouse className="h-5 w-5" />}
          chip="blue"
          hint={locale === "en"
            ? "Stock far above min. Ties up working capital."
            : "Stok jauh di atas minimum. Mengikat modal kerja."}
        />
        <KpiCard onClick={() => { setTab("Katalog"); setWarnF("Semua"); }} label={S.kpiValue} value={fmtMiliar(totalValue)} hint={S.kpiValueHint} icon={<Package className="h-5 w-5" />} chip="teal" spark={stockValueTrend} />
        <KpiCard onClick={() => setTab("Stok per Gudang")} label={S.whLbl} value={S.whCount.replace("{n}", String(warehouses.length))} hint={warehouses.slice(0, 3).join(", ")} chip="violet" spark={warehouseTrend} />
      </div>

      <div className="card">
        <Tabs tabs={["Katalog", "Terima & Keluar", "Stok per Gudang", "BOM", "Pergerakan", "Tonase & Surat Jalan"]} active={tab} onChange={setTab} labels={{ "Terima & Keluar": n_recv[locale].tab, Katalog: S.tabKatalog, "Stok per Gudang": S.tabWh, BOM: S.tabBom, Pergerakan: S.tabMoves, "Tonase & Surat Jalan": showSj ? S.tabTonase : R.tabTonaseOnly }} />
        <div className="p-4">
          {tab === "Terima & Keluar" && <ReceiveIssueTab />}
          {tab === "Katalog" && (
            <>
              <p className="mb-3 rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-500">{S.fifoInfo}</p>
              {/* Warning notification tidak lagi berupa banner besar per kategori.
                  Sebelumnya: satu blok amber muncul begitu ADA SATU item menyentuh
                  minStok, sehingga 1 dari 400 item menghasilkan peringatan untuk
                  kategori yang sebenarnya sehat - dan tidak ada yang bisa tahu
                  item mana yang prioritas.

                  Sekarang: BANNER DIHAPUS, diganti strip ringkas yang
                  (a) hanya muncul bila ada item KRITIS,
                  (b) dikelompokkan per kategori dengan ambang berbeda
                      (utils/inventoryWarn.ts),
                  (c) bisa diklik untuk memfilter tabel ke item-item itu.
                  Detail lengkap ada di tab Analisis ("Warning per Kategori"). */}
              {warnByCat.length > 0 && (
                /* Item 7 revisi 2 Oktober: baris tombol `[jumlah][status]`
                   digantikan dropdown kategori. Tombolnya makan satu baris
penuh per kategori - dengan 10 kategori berproblem, strip
                   itu menutupi setengah katalog sebelum pengguna melihat satu
                   pun barang. Dropdown memuat semua kategori (termasuk yang
                   bersih) plus jumlahnya, jadi penyaringan per kategori jadi
                   satu kontrol, bukan tombol yang menumpuk. */
                <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-steel-200 bg-steel-50 px-3 py-2 text-xs">
                  <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
                  <label className="font-medium text-navy-900" htmlFor="inv-cat-warn">
                    {locale === "en" ? "Category" : "Kategori"}
                  </label>
                  <Select
                    id="inv-cat-warn"
                    className="input w-auto py-1 text-xs"
                    value={cat}
                    onChange={(e) => { setCat(e.target.value); setTab("Katalog"); }}
                  >
                    <option value="Semua">
                      {locale === "en" ? "All categories" : "Semua kategori"} ({categories.length})
                    </option>
                    {categories.map((name) => {
                      const w = warnByCat.find((c) => c.category === name);
                      const total = w?.total ?? 0;
                      const parts = [
                        w && w.counts.critical > 0 ? `${w.counts.critical} ${locale === "en" ? "critical" : "kritis"}` : "",
                        w && w.counts.low > 0 ? `${w.counts.low} ${locale === "en" ? "low" : "menipis"}` : "",
                        w && w.counts.overstock > 0 ? `${w.counts.overstock} ${locale === "en" ? "over" : "berlebih"}` : "",
                      ].filter(Boolean).join(", ");
                      return (
                        <option key={name} value={name}>
                          {parts === "" ? `${name} (${total})` : `${name} (${parts})`}
                        </option>
                      );
                    })}
                  </Select>
                  {/* Filter TINGKAT warning, berdampingan dengan filter
                      kategori di atasnya. Dua hal berbeda: kategori menjawab
                      "barang apa", tingkat menjawab "yang bermasalah mana".
                      Sebelumnya hanya ada kategori, jadi menemukan "stok
                      kritis" dipaksa menelusuri kategori satu per satu -
                      padahal angkanya sudah tersedia di `warnLevelOf`, yang
                      juga dipakai katalog badge dan banner modul. */}
                  <label className="font-medium text-navy-900" htmlFor="inv-warn-level">
                    {locale === "en" ? "Status" : "Status"}
                  </label>
                  <Select
                    id="inv-warn-level"
                    className="input w-auto py-1 text-xs"
                    value={warnF}
                    onChange={(e) => { setWarnF(e.target.value); setTab("Katalog"); }}
                  >
                    <option value="Semua">
                      {locale === "en" ? "All statuses" : "Semua status"} ({inventory.length})
                    </option>
                    {LEVEL_OPTIONS.filter((o) => warnByLevel[o.id] > 0).map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label} ({warnByLevel[o.id]})
                      </option>
                    ))}
                  </Select>
                  {warnF !== "Semua" && (
                    <button
                      type="button"
                      className="rounded-md border border-white bg-white px-2 py-0.5 text-[11px] font-medium text-steel-600 shadow-sm hover:text-navy-900"
                      onClick={() => setWarnF("Semua")}
                    >
                      {locale === "en" ? "Clear" : "Bersihkan"}
                    </button>
                  )}
                  {warnByCat.map((c) => (
                    <span
                      key={c.category}
                      className="inline-flex items-center gap-1.5 rounded-full border border-white bg-white px-2 py-0.5 font-medium shadow-sm"
                      title={locale === "en"
                        ? `${c.category}: ${c.counts.critical} critical, ${c.counts.low} low, ${c.counts.overstock} overstock.`
                        : `${c.category}: ${c.counts.critical} kritis, ${c.counts.low} menipis, ${c.counts.overstock} berlebih.`}
                    >
                      <span className="text-navy-900">{c.category}</span>
                      {c.counts.critical > 0 && <Badge tone="red">{c.counts.critical} {locale === "en" ? "critical" : "kritis"}</Badge>}
                      {c.counts.low > 0 && <Badge tone="amber">{c.counts.low} {locale === "en" ? "low" : "menipis"}</Badge>}
                      {c.counts.overstock > 0 && <Badge tone="blue">{c.counts.overstock} {locale === "en" ? "over" : "berlebih"}</Badge>}
                    </span>
                  ))}
                </div>
              )}
              <div className="mb-3 flex flex-wrap gap-3">
                <SearchBox
                  value={q}
                  onChange={setQ}
                  placeholder={S.searchPh}
                  ariaLabel={S.searchAria}
                  className="min-w-52 flex-1 sm:max-w-xs"
                />
                <FilterPopover
                  activeCount={[cat !== "Semua", wh !== "Semua", abcF !== "Semua", matF !== "Semua"].filter(Boolean).length}
                  initial={{ cat, wh, abc: abcF, mat: matF }}
                  onReset={() => { setCat("Semua"); setWh("Semua"); setAbcF("Semua"); setMatF("Semua"); }}
                  onApply={(d) => { setCat(d.cat); setWh(d.wh); setAbcF(d.abc); setMatF(d.mat ?? "Semua"); }}
                >
                  {(draft, setDraft) => (
                    <div className="space-y-3">
                      <Field label={locale === "en" ? "Warehouse (Semua gudang)" : "Gudang (Semua gudang)"}>
                        <Select className="input w-full" value={draft.wh} onChange={(e) => setDraft({ ...draft, wh: e.target.value })} aria-label={S.whAria}>
                          {["Semua", ...warehouses].map((w) => <option key={w} value={w}>{w === "Semua" ? "Semua gudang" : w}</option>)}
                        </Select>
                      </Field>
                      <Field label={locale === "en" ? "ABC class (All classes)" : "Kelas ABC (Semua kelas: A 70% nilai, B 20%, C 10%)"}>
                        <Select className="input w-full" value={draft.abc} onChange={(e) => setDraft({ ...draft, abc: e.target.value })} aria-label={S.abcAria}>
                          {["Semua", "A", "B", "C"].map((a) => <option key={a} value={a}>{a === "Semua" ? "Semua kelas" : `Kelas ${a}`}</option>)}
                        </Select>
                      </Field>
                      <Field label={locale === "en" ? "Material type (All types)" : "Jenis material (Semua jenis)"}>
                        <Select className="input w-full" value={draft.mat ?? "Semua"} onChange={(e) => setDraft({ ...draft, mat: e.target.value })}>
                          <option value="Semua">Semua jenis</option>
                          {[...MAT_TYPES].map((m) => <option key={m} value={m}>{matLabel(m)}</option>)}
                        </Select>
                      </Field>
                      <div>
                        <p className="mb-1.5 block text-xs font-medium text-steel-600">{S.catLbl}</p>
                        <div className="flex flex-wrap gap-1">
                          {categories.map((c) => (
                            <button key={c} onClick={() => setDraft({ ...draft, cat: c })}
                              className={`px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap ${draft.cat === c ? "bg-navy-700 text-white" : "border border-steel-200 text-steel-600 hover:bg-steel-100"}`}>
                              {c}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </FilterPopover>
                <button className="btn-secondary" onClick={() => setShowScan(true)} title={S.scanBtnTitle} aria-label={S.scanBtnAria}>
                  <Camera className="h-4 w-4" /> {S.scanBtn}
                </button>
                {/* INV-02: pilihan impor, template, dan impor CSV sebaris dengan Scan. */}
                <Select className="input w-auto py-1.5 text-xs" value={importMode} onChange={(e) => { setImportMode(e.target.value as "Katalog" | "IN" | "OUT"); setImportReport([]); }} aria-label={S.impModeAria}>
                  <option value="Katalog">{S.impKatalog}</option>
                  <option value="IN">{S.impIn}</option>
                  <option value="OUT">{S.impOut}</option>
                </Select>
                {importMode === "Katalog" && (
                  <button className="btn-secondary text-xs" onClick={downloadTemplate}><Download className="h-3.5 w-3.5" /> {S.btnTpl}</button>
                )}
                {importMode === "IN" && (
                  <button className="btn-secondary text-xs" onClick={downloadTemplateIN}><Download className="h-3.5 w-3.5" /> {S.btnTplIn}</button>
                )}
                {importMode === "OUT" && (
                  <button className="btn-secondary text-xs" onClick={downloadTemplateOUT}><Download className="h-3.5 w-3.5" /> {S.btnTplOut}</button>
                )}
                <label className="btn-secondary cursor-pointer text-xs" title={importMode === "Katalog" ? S.hintCols : importMode === "IN" ? S.hintColsIn : S.hintColsOut}>
                  <Upload className="h-3.5 w-3.5" /> {S.btnImport}
                  <input type="file" accept=".xlsx,.csv" className="hidden" aria-label={importMode === "Katalog" ? S.impAriaKatalog : importMode === "IN" ? S.impAriaIn : S.impAriaOut}
                    onChange={(e) => { const f = e.target.files?.[0]; if (f) { if (importMode === "IN") handleImportINFile(f); else if (importMode === "OUT") handleImportOUTFile(f); else handleImportFile(f); } e.target.value = ""; }} />
                </label>
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={downloadWarehouseReport}
                  title={S.whReportTitle}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                  {S.btnWhReport}
                </button>
              </div>
              {importReport.length > 0 && (
                <div className="mb-3 rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-600">
                  {importReport.map((r, idx) => <p key={idx} className={idx === 0 ? "font-semibold text-navy-900" : ""}>{r}</p>)}
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-surface sticky top-0 z-10">
                    <tr><SortTh label={S.thMaterial} sortKey="material" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.catLbl} sortKey="kategori" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={locale === "en" ? "Type" : "Jenis"} sortKey="mattype" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.thQty} sortKey="qty" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.thVolume} sortKey="volume" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.thTotal} sortKey="total" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.thStatus} sortKey="status" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.thRak} sortKey="rak" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.colCreated} sortKey="createdAt" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><SortTh label={S.colUpdated} sortKey="updatedAt" sort={sort} onSort={(k) => setSort((s) => toggleSort(s, k))} /><th className="th">{S.thAksi}</th></tr>
                  </thead>
                  <tbody className="divide-y divide-steel-100">
{pager.slice(sorted).map((i) => {
                       /* Badge status memakai klasifikasi per kategori, bukan
                          `stock <= minStock` polos. Kategori lead-time panjang
                          dapat lebih awal peringatan; kategori jasa (tanpa stok
                          fisik) tidak pernah amber. */
                       const badge = katalogBadge(i);
                       const minWh = effectiveMinStock(i);
                       const reserved = reservedQty(i);
                      const u2 = uom2Of(i);
                      const conversion = unitConversionOf(i);
                      return (
                        <tr key={i.id} id={notifRowId(String(i.id))} className={rowHighlightClass({ id: String(i.id), flash, notified: notified.has(String(i.id)), base: "hover:bg-surface" })}>
                          <td className="td">
                            <p className="font-medium text-navy-900 truncate" title={String(i.name)}>{i.name}</p>
                            <p className="text-xs text-steel-500 font-mono">{i.sku}</p>
                            {reserved > 0 && <p className="text-xs text-amber-600">Reservasi {fmtJumlah(reserved)} {i.unit}</p>}
                          </td>
                          <td className="td"><Badge tone={catTone(String(i.category))}>{i.category}</Badge></td>
                          <td className="td"><Badge tone={matTone(matTypeOf(i))}>{matLabel(matTypeOf(i))}{isEceran(i) ? " · Eceran" : ""}</Badge></td>
                          <td className="td font-semibold text-navy-900">
                            {/* Kemasan terbuka dihitung sebagai satu kemasan: "3 drum (550 L)". */}
                            {fmtJumlah(Number(i.stock) + (Number(i.openBase || 0) > 0 ? 1 : 0))} <span className="font-normal text-steel-400">{i.unit}</span>
                            {Number(i.openBase || 0) > 0 && <span className="ml-1 text-[11px] font-normal text-amber-700">{n_recv[locale].opened}</span>}
                            {hasConversion(i) && <p className="text-xs font-normal text-steel-400">≈ {fmtJumlah(qtyInUom2(i))} {u2} ({formatUnitConversion(String(i.unit), conversion, locale)})</p>}
                          </td>
                          <td className="td text-steel-600">{fmtJumlah(Number(i.volume ?? 0))}</td>
                          <td className="td font-semibold text-navy-900">{fmtRupiah(Number(i.stock) * effCost(i))}</td>
                          <td className="td">
                            <Badge tone={badge.tone} title={
                              minWh <= 0
                                ? (locale === "en" ? "No minimum set" : "Minimum stok belum diisi")
                                : `${fmtJumlah(Number(i.stock))} ${String(i.unit ?? "")} dari minimum ${fmtJumlah(minWh)} ${String(i.unit ?? "")}`
                            }>{locale === "en" ? badge.textEn : badge.text}</Badge>
                          </td>
                          <td className="td text-steel-600 font-mono text-xs truncate" title={rackText(i)}>{rackText(i)}</td>
                          <td className="td text-xs text-steel-600">{createdAtOf(i) !== null ? fmtTanggal(createdAtOf(i)) : <span className="text-steel-400">-</span>}</td>
                          <td className="td text-xs text-steel-600">{lastTouchedAt(i) !== null ? fmtTanggal(lastTouchedAt(i)) : <span className="text-steel-400">-</span>}</td>
                          <td className="td">
                            <div className="flex gap-1">
                              <RowAction icon={Eye} tone="neutral" label={S.actDetail} ariaLabel={S.actDetailAria.replace("{n}", i.name)} onClick={() => setDetail(i)} />
                              <RowAction icon={Pencil} tone="neutral" label={S.actEdit} ariaLabel={S.actEditAria.replace("{n}", i.name)} onClick={() => openEdit(i)} />
                              <RowAction icon={ArrowDownToLine} tone="success" label={S.actGrgi} ariaLabel={S.actGrgiAria.replace("{n}", i.name)} onClick={() => openMove(i, moveKind)} />
                              {/* Revisi CTO 29 Des: edit stok per material. Lewat opname supaya
                                  selisihnya tercatat sebagai movement + audit, bukan ditimpa diam-diam. */}
                              <RowAction icon={ClipboardCheck} tone="neutral" label={S.actAdjust} ariaLabel={S.actAdjustAria.replace("{n}", i.name)} onClick={() => { setOpItem(i.id); setOpCount(String(Number(i.stock) || 0)); setOpReason(""); setShowOpname(true); }} />
                              <RowAction icon={Barcode} tone="neutral" label={S.actLabel} ariaLabel={S.actLabelAria.replace("{n}", i.name)} onClick={() => setLabelItem(i)} />
                              {canPr && ["critical", "low"].includes(warnLevelOf(i).level) && prQtyOf(i) > 0 && <RowAction icon={ShoppingCart} tone="primary" label={S.prCriticalBtn} ariaLabel={S.prCriticalAria.replace("{n}", String(i.name))} disabled={prBusy !== null} onClick={() => { void buatPRKritis(i); }} />}
                              <RowAction icon={BookmarkPlus} tone="primary" label={S.reservBtn} ariaLabel={S.actReservAria.replace("{n}", i.name)} onClick={() => { setReservTarget(i); setReservProject(""); setReservQtyInput(""); }} />
                              <Link to={`/inventori/bom/${i.id}`} className="relative inline-flex shrink-0 items-center justify-center rounded-lg p-1.5 text-ocean-600 transition-colors hover:bg-steel-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ocean-400 focus-visible:ring-offset-1 after:absolute after:-inset-1.5 after:content-['']" title="BOM" aria-label={S.actBomAria.replace("{n}", i.name)}><Package className="h-4 w-4" aria-hidden="true" /></Link>
                              <RowAction icon={Trash2} tone="danger" label={locale === "en" ? "Delete" : "Hapus"} ariaLabel={`${locale === "en" ? "Delete" : "Hapus"} ${i.name}`} onClick={() => setDelInv(i)} />
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {list.length === 0 && <EmptyState title={S.emptyNoMatchT} subtitle={S.emptyNoMatchS} />}
                {pager.bar}
              </div>
            </>
          )}

{tab === "Stok per Gudang" && (
            <div className="space-y-4">
              {/* ==== HEADER + CRUD GUDANG ====
                  Dulunya tab ini hanya menampilkan kartu per gudang yang
                  TERDAFTAR di inventory, sehingga:
                    - gudang baru tidak bisa dibuat sebelum ada item di dalamnya,
                    - kapasitas hanya bisa diisi lewat settings.WAREHOUSE_CAP
                      (JSON mentah di halaman Pengaturan - tidak ada validasi),
                    - tidak ada edit/hapus sama sekali.
                  Sekarang baris `warehouses` (koleksi penuh, bukan JSON) jadi
                  sumber utama; kartu di bawah membaca dari sana. */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-navy-900">
                    {locale === "en" ? "Warehouse master & capacity" : "Data Gudang & Kapasitas"}
                  </h3>
                  <p className="text-xs text-steel-500">
                    {locale === "en"
                      ? "Capacity is a rough limit (mixed units). Set it here so utilisation can be tracked per warehouse."
                      : "Kapasitas adalah batas perkiraan (satuan tercampur). Diisi di sini agar utilisasi tiap gudang bisa dilacak."}
                  </p>
                </div>
                <button className="btn-primary-gradient" onClick={() => { setWhForm(emptyWhForm); setWhEditing(null); setShowWh(true); }}>
                  <Plus className="h-4 w-4" /> {locale === "en" ? "New warehouse" : "Tambah Gudang"}
                </button>
              </div>

              {/* ==== KARTU GUDANG (CRUD + KAPASITAS + RINCIAN STOK) ====
                  Tabel master Gudang yang pernah ada di atas dihapus. Grid
                  kartu ini sebenarnya sudah menampilkan gudang yang sama persis
                  (whSorted = sortRows(warehouseRows), bukan daftar lain), jadi
                  setiap gudang tampil DUA KALI: sekali sebagai baris 10 kolom,
                  sekali lagi sebagai kartu di bawahnya. Baris tabelnya yang
                  dipakai adalah kolom yang tidak ada di kartu - Jenis, PIC,
                  Status Aktif, dan id - jadi kolom itu dipindahkan ke kartu,
                  bukan dibuat presentasi ketiga. Utilisasi, item count, dan
                  kapasitas sudah ada di kartu sejak awal.

                  Konsekuensi yang disengaja: tabel tidak bisa diurutkan lewat
                  klik header, jadi pengurut dipindah jadi <select> di header
                  (pakai state sort2 yang sama). */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs text-steel-500">
                  {locale === "en" ? "Sort" : "Urutkan"}:
                </span>
                <Select
                  className="input w-auto py-1.5 text-xs"
                  value={`${sort2.key}:${sort2.dir}`}
                  onChange={(e) => {
                    const [key, dir] = e.target.value.split(":");
                    setSort2({ key, dir: dir === "asc" ? "asc" : "desc" } as SortState);
                  }}
                  aria-label={locale === "en" ? "Sort warehouses" : "Urutkan gudang"}
                >
                  <option value="nama:asc">{locale === "en" ? "Name A-Z" : "Nama A-Z"}</option>
                  <option value="nama:desc">{locale === "en" ? "Name Z-A" : "Nama Z-A"}</option>
                  <option value="jenis:asc">{locale === "en" ? "Type" : "Jenis"}</option>
                  <option value="item:desc">{locale === "en" ? "Most items" : "Paling banyak item"}</option>
                  <option value="item:asc">{locale === "en" ? "Fewest items" : "Paling sedikit item"}</option>
                  <option value="terisi:desc">{locale === "en" ? "Most filled" : "Paling terisi"}</option>
                  <option value="kapasitas:desc">{locale === "en" ? "Largest capacity" : "Kapasitas terbesar"}</option>
                </Select>
                <span className="text-xs text-steel-400">{whSorted.length} gudang</span>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {whSorted.map((row) => {
                const items = row.items;
                const gq = (gudangQ[row.name] ?? "").trim().toLowerCase();
                const shown = items.filter((i) => rowMatches(i, gudangQ[row.name] ?? "", ["id", "name", "sku", "bin"]));
                return (
                  <Card key={row.name} className="p-4">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-semibold text-navy-900 truncate" title={row.name}>{row.name}</h3>
                      <div className="flex shrink-0 gap-1">
                        <button
                          className="rounded-lg p-1 text-steel-400 hover:bg-steel-100 hover:text-navy-700"
                          title={locale === "en" ? "Edit warehouse" : "Ubah gudang"}
                          aria-label={`${locale === "en" ? "Edit" : "Ubah"} ${row.name}`}
                          onClick={() => openWhEdit(row)}
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          className="rounded-lg p-1 text-steel-400 hover:bg-rose-50 hover:text-rose-600"
                          title={locale === "en" ? "Delete warehouse" : "Hapus gudang"}
                          aria-label={`${locale === "en" ? "Delete" : "Hapus"} ${row.name}`}
                          onClick={() => setDelWh(row)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-steel-500">{items.length} item · {fmtJumlah(row.used)} unit{row.row?.lokasi ? ` · ${String(row.row.lokasi)}` : ""}</p>
                    {/* Kolom yang sebelumnya hanya ada di tabel master: Status
                        daftar, Jenis, PIC, dan id. Dipindah ke kartu supaya
                        tidak ada data gudang yang hanya terlihat di tabel. */}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {row.row
                        ? (row.row.aktif === false
                          ? <Badge tone="gray">{locale === "en" ? "Inactive" : "Nonaktif"}</Badge>
                          : <Badge tone="green">{locale === "en" ? "Active" : "Aktif"}</Badge>)
                        : <Badge tone="amber">{locale === "en" ? "Unregistered" : "Belum daftar"}</Badge>}
                      {row.row?.type ? <Badge tone="ocean">{String(row.row.type)}</Badge> : null}
                      {row.row?.id && <span className="font-mono text-[11px] text-steel-400">{String(row.row.id)}</span>}
                    </div>
                    {row.row?.pic ? (
                      <p className="mt-1.5 text-xs text-steel-600">
                        <span className="text-steel-400">{locale === "en" ? "PIC" : "PIC"}: </span>
                        {String(row.row.pic)}
                      </p>
                    ) : null}
                    {row.pct !== null && (
                      <div className="mt-2">
                        <ProgressBar value={row.pct} tone={row.tone} />
                        <p className="mt-1 text-[11px] text-steel-500">
                          {locale === "en" ? "Capacity" : "Kapasitas"}: {fmtJumlah(row.used)} / {fmtJumlah(row.capacity)} ({row.pct}%)
                          {row.over && <span className="ml-1 font-medium text-rose-600">{locale === "en" ? "over limit" : "melebihi batas"}</span>}
                        </p>
                      </div>
                    )}
                    {row.pct === null && (
                      <button className="btn-secondary mt-2 !py-1 text-[11px]" onClick={() => openWhEdit(row)}>
                        {locale === "en" ? "Set capacity" : "Tentukan kapasitas"}
                      </button>
                    )}
                    <SearchBox
                      value={gudangQ[row.name] ?? ""}
                      onChange={(v) => setGudangQ((m) => ({ ...m, [row.name]: v }))}
                      placeholder={S.anSearchPh}
                      ariaLabel={`${S.anSearchPh} ${row.name}`}
                      className="mt-2"
                    />
                    <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto pr-1">
                      {shown.map((i) => {
                        /* Badge memakai klasifikasi kategori (bukan stock<=min polos)
                           dan minimum per-gudang bila tersedia. */
                        const whMin = minWhOf(i, row.name);
                        const lv = warnLevelOf(i, row.name).level;
                        return (
                          <div key={i.id} className="flex items-center justify-between gap-2 text-sm">
                            <span className="text-steel-600 truncate" title={`${String(i.name)} · rak ${rackText(i)} · bin ${binOf(i) || "-"} · min gudang ${fmtJumlah(whMin)}`}>{i.name}{binOf(i) ? <span className="font-mono text-xs text-steel-400"> · {binOf(i)}</span> : null}</span>
                            <span className="flex shrink-0 items-center gap-1.5 font-medium">
                              {(lv === "critical" || lv === "low") && (
                                <Badge tone={lv === "critical" ? "red" : "amber"} title={locale === "en" ? `Minimum for this warehouse: ${whMin}` : `Minimum gudang ini: ${fmtJumlah(whMin)}`}>
                                  {lv === "critical" ? (locale === "en" ? "Critical" : "Kritis") : (locale === "en" ? "Low" : "Menipis")}
                                </Badge>
                              )}
                              {fmtJumlah(Number(i.stock))}
                            </span>
                          </div>
                        );
                      })}
                      {shown.length === 0 && (
                        <p className="py-3 text-center text-xs text-steel-400">
                          {gq ? (locale === "en" ? "No match" : "Tidak ada yang cocok") : (locale === "en" ? "No items stored" : "Belum ada barang")}
                        </p>
                      )}
                    </div>
                    {gq && <p className="mt-1 text-[11px] text-steel-400">{shown.length} / {items.length}</p>}
                  </Card>
                );
              })}
              {/* Empty state ikut pindah dari tabel yang dihapus - tanpa ini
                  tab "Stok per Gudang" kosong tanpa penjelasan begitu
                  pertama kali dibuka. */}
              {whSorted.length === 0 && (
                <div className="rounded-xl border border-dashed border-steel-300 bg-surface p-8 text-center md:col-span-2 lg:col-span-3">
                  <p className="text-sm font-medium text-steel-600">
                    {locale === "en" ? "No warehouses yet." : "Belum ada gudang."}
                  </p>
                  <p className="mt-1 text-xs text-steel-400">
                    {locale === "en"
                      ? "Add one to start tracking capacity."
                      : "Tambah dulu untuk mulai melacak kapasitas."}
                  </p>
                </div>
              )}
              </div>
            </div>
          )}

          {tab === "BOM" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-medium text-steel-600" htmlFor="bom-project">Proyek</label>
                <Select id="bom-project" className="input w-auto py-1.5 text-xs" value={bomProject} onChange={(e) => setBomProject(e.target.value)} aria-label="Filter BOM per proyek">
                  <option value="Semua proyek">Semua proyek</option>
                  {activeProjects.map((p) => <option key={p.id} value={p.id}>{p.id} - {p.vessel}</option>)}
                </Select>

              </div>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
              <Card className="p-5 lg:col-span-2">
                <CardHeader
                  title={bomProject === "Semua proyek" ? S.bomCardAll : S.bomCardOne.replace("{a}", `${bomProject} · ${String(activeProjects.find((p) => String(p.id) === bomProject)?.vessel ?? "")}`)}
                  subtitle={S.bomCardS}
                  action={canBom ? (
                    <button className="btn-primary text-xs" onClick={() => setBomForm({ id: null, projectId: bomProject === "Semua proyek" ? "" : bomProject, itemId: "", need: "", note: "" })}>
                      <Plus className="h-3.5 w-3.5" /> {S.bomAddBtn}
                    </button>
                  ) : undefined}
                />
                <SearchBox value={bomNeedQ} onChange={setBomNeedQ} placeholder={S.anSearchPh} ariaLabel={S.anSearchPh} className="mt-2" />
                {bomNeedShown.length === 0 ? (
                  <EmptyState title={S.bomEmptyT} subtitle={canBom ? S.bomEmptyS : S.bomEmptySRead} />
                ) : (
                  <div className="mt-3 max-h-[28rem] overflow-auto">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead className="sticky top-0 z-10 bg-surface">
                        <tr>
                          <th className="th">{S.bomThMat}</th>
                          <th className="th text-right">{S.bomThNeed}</th>
                          <th className="th text-right">{S.bomThIssued}</th>
                          <th className="th text-right">{S.stockLbl}</th>
                          <th className="th text-right">{S.bomThInProc}</th>
                          <th className="th">{S.bomThStatus}</th>
                          <th className="th"><span className="sr-only">{S.thAksi}</span></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-steel-100">
                        {bomNeedShown.map((b) => (
                          <tr key={b.id} className="align-top hover:bg-surface">
                            <td className="td">
                              <p className="font-medium text-navy-900">{b.key}</p>
                              <p className="text-[11px] text-steel-500">{bomProject === "Semua proyek" ? `${b.projectId} · ` : ""}{b.note || (b.item ? b.item.id : S.bomNoItem)}</p>
                              {b.item && <Link to={`/inventori/bom/${b.item.id}`} className="text-[11px] font-semibold text-ocean-600 hover:underline">{S.openBom}</Link>}
                            </td>
                            <td className="td text-right whitespace-nowrap">{fmtJumlah(b.need)} {b.unit}</td>
                            <td className="td text-right whitespace-nowrap">{fmtJumlah(b.issued)}</td>
                            <td className="td text-right whitespace-nowrap">{fmtJumlah(b.stock)}</td>
                            <td className="td text-right whitespace-nowrap">{fmtJumlah(b.inProc)}</td>
                            <td className="td">
                              <Badge tone={b.status === "done" ? "green" : b.status === "stock" ? "blue" : b.status === "proc" ? "amber" : "red"}>
                                {b.status === "done" ? S.bomStDone : b.status === "stock" ? S.bomStStock : b.status === "proc" ? S.bomStProc : S.bomStShort.replace("{n}", `${fmtJumlah(b.net)} ${b.unit}`)}
                              </Badge>
                              {b.status === "short" && b.item && (
                                <button className="btn-secondary mt-1.5 block text-xs" onClick={() => buatPRDraft(b.item!.name, b.net, b.net * Number(b.item!.cost || 0), { projectId: b.projectId, itemId: b.itemId, unit: b.unit })}>
                                  {S.btnPrDraft.replace("{a}", fmtJumlah(b.net)).replace("{b}", b.unit)}
                                </button>
                              )}
                            </td>
                            <td className="td">
                              {canBom && (
                                <div className="flex gap-1">
                                  <RowAction icon={Pencil} tone="neutral" label={S.bomEdit} ariaLabel={`${S.bomEdit} ${b.key}`} onClick={() => setBomForm({ id: b.id, projectId: b.projectId, itemId: b.itemId, need: String(b.need), note: b.note })} />
                                  <RowAction icon={Trash2} tone="danger" label={S.bomDelete} ariaLabel={`${S.bomDelete} ${b.key}`} onClick={() => setBomDel({ id: b.id, label: `${b.projectId} · ${b.key}` })} />
                                </div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
              <Card className="p-5">
                <CardHeader title={S.aksiMatT} subtitle={S.aksiMatS} />
                <div className="mt-4 space-y-3">
                  <button className="btn-primary w-full justify-center whitespace-nowrap py-5 text-base" title={grGiTip("Penerimaan", locale)} onClick={() => setShowBomIn(true)}><ArrowDownToLine className="h-4 w-4" /> {S.btnGr}</button>
                  <button className="btn-secondary w-full justify-center" title={grGiTip("Pengeluaran", locale)} onClick={() => setShowBomOut(true)}><ArrowUpFromLine className="h-4 w-4" /> {S.btnGi}</button>
                  <button className="btn-secondary w-full justify-center" onClick={() => setShowTransfer(true)}><Repeat className="h-4 w-4" /> {S.btnTransfer}</button>
                  <button className="btn-secondary w-full justify-center" onClick={() => { setRetItem(""); setRetQty(""); setRetVendor(""); setRetReason(""); setRetUom("base"); setShowRetur(true); }}><ArrowUpFromLine className="h-4 w-4" /> Retur ke Vendor</button>
                  <button className="btn-secondary w-full justify-center" onClick={() => { setOpReason(""); setShowOpname(true); }}><ClipboardCheck className="h-4 w-4" /> {S.opnameT}</button>
                </div>
              </Card>
              <Card className="p-5 lg:col-span-3">
                <CardHeader title={S.fcT} subtitle={S.fcS} />
                <SearchBox
                  value={bomFcQ}
                  onChange={setBomFcQ}
                  placeholder={S.anSearchPh}
                  ariaLabel={S.anSearchPh}
                  className="mt-2 max-w-xs"
                />
                <div className="mt-3 max-h-96 overflow-y-auto">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead className="bg-surface sticky top-0 z-10">
                      <tr><SortTh label={S.thProyek} sortKey="proyek" sort={sort2} onSort={(k) => setSort2((s) => toggleSort(s, k))} /><SortTh label={S.thNeed} sortKey="kebutuhan" sort={sort2} onSort={(k) => setSort2((s) => toggleSort(s, k))} /><SortTh label={S.stockLbl} sortKey="stok" sort={sort2} onSort={(k) => setSort2((s) => toggleSort(s, k))} /><SortTh label={S.thNet} sortKey="bersih" sort={sort2} onSort={(k) => setSort2((s) => toggleSort(s, k))} /><th className="th">{S.thAksi}</th></tr>
                    </thead>
                    <tbody className="divide-y divide-steel-100">
                      {sortRows(forecastBase.filter((f) => rowMatches(f, bomFcQ, ["project", "vessel", "key", "unit", "item"])), sort2, (f, k) => {
                        if (k === "kebutuhan") return Number(f.need || 0);
                        if (k === "stok") return Number(f.stock || 0);
                        if (k === "bersih") return Number(f.net || 0);
                        if (k === "proyek") return String(`${f.project ?? ""} ${f.vessel ?? ""}`);
                        return String(f.key ?? "");
                      }).map((f) => (
                        <tr key={`${f.project}-${f.key}`} className="hover:bg-surface">
                          <td className="td font-medium text-navy-900 truncate" title={`${f.project} - ${f.vessel}`}>{f.project} · {f.vessel}</td>
                          <td className="td text-steel-600 truncate" title={f.item ? String(f.item.name) : f.key}>{f.key} · butuh {fmtJumlah(f.need)} {f.unit}</td>
                          <td className="td text-steel-600">{fmtJumlah(f.stock)}</td>
                          <td className="td font-semibold text-navy-900">{fmtJumlah(f.net)} {f.unit}</td>
                          <td className="td">
                            {f.net > 0 && f.item
                              ? <RowAction icon={ClipboardList} tone="primary" label={S.btnBuatPr} ariaLabel={`${S.btnBuatPr} ${String(f.item.name)}`} onClick={() => buatPRDraft(f.item!.name, f.net, f.net * Number(f.item!.cost || 0))} />
                              : <span className="text-xs text-steel-400">-</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                </div>
                {forecastBase.length === 0 && <EmptyState title={S.emptyNoProjT} subtitle={S.emptyNoProjS} />}
              </Card>

              <Modal open={bomForm !== null} onClose={() => setBomForm(null)} title={bomForm?.id ? S.bomEdit : S.bomAddBtn}
                footer={<><button className="btn-secondary" onClick={() => setBomForm(null)}>{S.cancelBtn}</button><AsyncButton className="btn-primary" onAction={saveBom}>{S.saveBtn}</AsyncButton></>}>
                {bomForm && (
                  <FormGrid>
                    <Field label={S.thProyek} required>
                      <Select className="input" value={bomForm.projectId} disabled={bomForm.id !== null} onChange={(e) => setBomForm({ ...bomForm, projectId: e.target.value })}>
                        <option value="">{S.bomPickProject}</option>
                        {activeProjects.map((p) => <option key={p.id} value={p.id}>{p.id} - {p.vessel}</option>)}
                      </Select>
                    </Field>
                    <Field label={S.bomThMat} hint={S.bomItemHint} required>
                      <Select className="input" value={bomForm.itemId} disabled={bomForm.id !== null} onChange={(e) => setBomForm({ ...bomForm, itemId: e.target.value })}>
                        <option value="">{S.bomPickItem}</option>
                        {inventory.map((i) => <option key={i.id} value={i.id}>{i.name} ({i.unit})</option>)}
                      </Select>
                    </Field>
                    <Field label={`${S.bomThNeed}${bomForm.itemId ? ` (${inventory.find((i) => i.id === bomForm.itemId)?.unit ?? ""})` : ""}`}>
                      <NumInput min={0} className="input" value={bomForm.need} onChange={(e) => setBomForm({ ...bomForm, need: e.target.value })} />
                    </Field>
                    <Field label={S.bomNoteLbl}>
                      <input className="input" value={bomForm.note} onChange={(e) => setBomForm({ ...bomForm, note: e.target.value })} />
                    </Field>
                  </FormGrid>
                )}
              </Modal>
              <ConfirmModal open={bomDel !== null} danger title={S.bomDelete} confirmLabel={S.bomDelete}
                desc={S.bomDeleteDesc.replace("{a}", bomDel?.label ?? "")}
                onCancel={() => setBomDel(null)}
                onConfirm={async () => {
                  if (!bomDel) return;
                  try { await remove("bomItems", bomDel.id); log("menghapus BOM proyek", bomDel.label, "Inventori"); toast(S.bomDeleted.replace("{a}", bomDel.label)); }
                  catch (e) { toast(e instanceof Error ? e.message : S.saveFail, "info"); }
                  setBomDel(null);
                }} />

              {/* PENERIMAAN BARANG (INBOUND BOM): dibuka dari tombol "Terima Barang Masuk". */}
              <Modal open={showBomIn} onClose={() => setShowBomIn(false)} title={S.bomInboundTitle} subtitle={S.bomInboundSub} fullWidth>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div className="flex rounded-lg border border-steel-200 bg-surface p-1">
                    <button
                      type="button"
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        bomInTab === "procurement"
                          ? "bg-navy-900 text-white shadow-sm"
                          : "text-steel-600 hover:text-navy-900"
                      }`}
                      onClick={() => setBomInTab("procurement")}
                    >
                      {S.bomInTabProcurement} ({poInboundItems.filter((x) => x.remainingQty > 0).length})
                    </button>
                    <button
                      type="button"
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        bomInTab === "additional"
                          ? "bg-navy-900 text-white shadow-sm"
                          : "text-steel-600 hover:text-navy-900"
                      }`}
                      onClick={() => setBomInTab("additional")}
                    >
                      {S.bomInTabAdditional}
                    </button>
                  </div>
                </div>

                {bomInTab === "procurement" ? (
                  <div className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-steel-100 pb-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="rounded border-steel-300"
                          id="check-all-in"
                          checked={
                            selectedInIds.length > 0 &&
                            selectedInIds.length === poInboundItems.filter((x) => x.remainingQty > 0).length
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedInIds(poInboundItems.filter((x) => x.remainingQty > 0).map((x) => x.id));
                            } else {
                              setSelectedInIds([]);
                            }
                          }}
                        />
                        <label htmlFor="check-all-in" className="text-xs font-medium text-steel-700 cursor-pointer">
                          {S.bomChecklistSelectAll}
                        </label>
                      </div>
                      {selectedInIds.length > 0 && (
                        <button
                          type="button"
                          className="btn-primary text-xs py-1.5 px-3"
                          onClick={() => {
                            const toProc = poInboundItems.filter((x) => selectedInIds.includes(x.id));
                            handleVerifyInbound(toProc);
                          }}
                        >
                          <ArrowDownToLine className="h-3.5 w-3.5" />
                          {S.bomBtnVerifySelected.replace("{n}", String(selectedInIds.length))}
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="bg-surface sticky top-0 z-10">
                          <tr>
                            <th className="th w-10"></th>
                            <th className="th">{S.bomThDocProj}</th>
                            <th className="th">{S.bomThMaterial}</th>
                            <th className="th">{S.bomThQtyOrder}</th>
                            <th className="th">{S.bomThQtyRecv}</th>
                            <th className="th">{S.bomThQtyRemaining}</th>
                            <th className="th w-28">{S.bomThQtyInput}</th>
                            <th className="th w-40">{S.bomThTargetWh}</th>
                            <th className="th">{S.thStatus}</th>
                            <th className="th text-right">{S.thAksi}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-steel-100">
                          {poInboundItems.map((item) => {
                            const isPending = item.remainingQty > 0;
                            const isSelected = selectedInIds.includes(item.id);
                            return (
                              <tr key={item.id} className={isSelected ? "bg-amber-50/40" : "hover:bg-surface"}>
                                <td className="td">
                                  {isPending ? (
                                    <input
                                      type="checkbox"
                                      className="rounded border-steel-300"
                                      checked={isSelected}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedInIds((prev) => [...prev, item.id]);
                                        } else {
                                          setSelectedInIds((prev) => prev.filter((id) => id !== item.id));
                                        }
                                      }}
                                    />
                                  ) : (
                                    <Check className="h-4 w-4 text-emerald-600 inline" />
                                  )}
                                </td>
                                <td className="td">
                                  {item.prNo && <div className="text-[11px] font-medium text-ocean-700">{S.bomPrLabel} {item.prNo}</div>}
                                  <div className="font-semibold text-navy-900 text-xs">{item.docNo}</div>
                                  <div className="text-[11px] text-steel-500">{item.project}</div>
                                </td>
                                <td className="td">
                                  <div className="font-medium text-steel-800 text-xs">{item.item}</div>
                                  <div className="text-[11px] text-steel-400">{item.vendor}</div>
                                </td>
                                <td className="td text-xs text-steel-600 font-medium">
                                  {fmtJumlah(item.orderQty)} {item.unit}
                                </td>
                                <td className="td text-xs text-emerald-600 font-medium">
                                  {fmtJumlah(item.receivedQty)} {item.unit}
                                </td>
                                <td className="td text-xs font-bold text-amber-700">
                                  {fmtJumlah(item.remainingQty)} {item.unit}
                                </td>
                                <td className="td">
                                  {isPending ? (
                                    <input
                                      type="number"
                                      step="any"
                                      min="0"
                                      max={item.remainingQty}
                                      className="input py-1 px-2 text-xs w-24"
                                      placeholder={String(item.remainingQty)}
                                      value={inQtyInputs[item.id] ?? item.remainingQty}
                                      onChange={(e) =>
                                        setInQtyInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                                      }
                                    />
                                  ) : (
                                    <span className="text-xs text-steel-400">-</span>
                                  )}
                                </td>
                                <td className="td">
                                  {isPending ? (
                                    <Select
                                      className="input py-1 px-2 text-xs w-36"
                                      value={inWhInputs[item.id] ?? item.targetWh}
                                      onChange={(e) =>
                                        setInWhInputs((prev) => ({ ...prev, [item.id]: e.target.value }))
                                      }
                                    >
                                      {(data.warehouses ?? []).map((w) => (
                                        <option key={w.id} value={w.name}>
                                          {w.name}
                                        </option>
                                      ))}
                                    </Select>
                                  ) : (
                                    <span className="text-xs text-steel-500">{item.targetWh}</span>
                                  )}
                                </td>
                                <td className="td">
                                  <Badge tone={item.status === "Diterima" ? "green" : item.status === "Diterima Sebagian" ? "blue" : "amber"}>
                                    {item.status}
                                  </Badge>
                                </td>
                                <td className="td text-right">
                                  {isPending && (
                                    <button
                                      type="button"
                                      className="btn-secondary py-1 px-2 text-xs"
                                      onClick={() => handleVerifyInbound([item])}
                                    >
                                      <ArrowDownToLine className="h-3 w-3" />
                                      {S.bomBtnReceiveRow}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {poInboundItems.length === 0 && (
                      <EmptyState title={locale === "en" ? "No PO items" : "Belum ada item PO"} subtitle={locale === "en" ? "No procurement purchase order found for this project." : "Tidak ditemukan purchase order procurement untuk filter proyek ini."} />
                    )}
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-3">
                    <div className="rounded-xl border border-steel-200 bg-surface/50 p-4 lg:col-span-1">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-navy-800 mb-3">
                        {S.bomInAddTitle}
                      </h4>
                      <p className="text-xs text-steel-500 mb-4">{S.bomInAddDesc}</p>
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs font-medium text-steel-700">{S.bomLblMaterialName}</label>
                          <input
                            type="text"
                            className="input text-xs w-full mt-1"
                            placeholder="Contoh: Plat Baja 10mm / Pipa Galvanis"
                            value={addInItem}
                            onChange={(e) => setAddInItem(e.target.value)}
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-xs font-medium text-steel-700">{S.bomLblQty}</label>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              className="input text-xs w-full mt-1"
                              placeholder="0"
                              value={addInQty}
                              onChange={(e) => setAddInQty(e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="text-xs font-medium text-steel-700">{S.bomLblUnit}</label>
                            <input
                              type="text"
                              className="input text-xs w-full mt-1"
                              placeholder="pcs / kg / lembar"
                              value={addInUnit}
                              onChange={(e) => setAddInUnit(e.target.value)}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-medium text-steel-700">{S.bomLblTargetWh}</label>
                          <Select
                            className="input text-xs w-full mt-1"
                            value={addInWh}
                            onChange={(e) => setAddInWh(e.target.value)}
                          >
                            {(data.warehouses ?? []).map((w) => (
                              <option key={w.id} value={w.name}>
                                {w.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <label className="text-xs font-medium text-steel-700">{S.bomLblSource}</label>
                          <input
                            type="text"
                            className="input text-xs w-full mt-1"
                            placeholder="Hibah / Sisa Proyek Lain / Retur"
                            value={addInSource}
                            onChange={(e) => setAddInSource(e.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn-primary w-full justify-center text-xs py-2 mt-2"
                          onClick={handleAddInboundSubmit}
                        >
                          <ArrowDownToLine className="h-3.5 w-3.5" />
                          {S.bomBtnRecordIn}
                        </button>
                      </div>
                    </div>

                    <div className="lg:col-span-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-navy-800 mb-3">
                        {S.bomHistAddInTitle}
                      </h4>
                      <div className="overflow-x-auto max-h-80">
                        <table className="w-full text-left">
                          <thead className="bg-surface sticky top-0 z-10">
                            <tr>
                              <th className="th">{locale === "en" ? "Date" : "Tanggal"}</th>
                              <th className="th">{S.bomThMaterial}</th>
                              <th className="th">{S.thQty}</th>
                              <th className="th">{S.bomThTargetWh}</th>
                              <th className="th">{S.bomThSource}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-steel-100">
                            {additionalInItems.map((m) => (
                              <tr key={m.id} className="hover:bg-surface">
                                <td className="td text-xs text-steel-500">{fmtTanggal(m.date)}</td>
                                <td className="td text-xs font-semibold text-navy-900">{m.item}</td>
                                <td className="td text-xs font-bold text-emerald-600">+{fmtJumlah(Number(m.qty))}</td>
                                <td className="td text-xs text-steel-600">{m.toWh || "-"}</td>
                                <td className="td text-xs text-steel-500">{String(m.by ?? "").replace("Additional: ", "")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {additionalInItems.length === 0 && (
                        <p className="py-6 text-center text-xs text-steel-400">
                          {locale === "en" ? "No additional inbound records yet." : "Belum ada riwayat penerimaan tambahan."}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </Modal>

              {/* PENGELUARAN BARANG (OUTBOUND BOM): dibuka dari tombol "Keluarkan Barang Keluar". */}
              <Modal open={showBomOut} onClose={() => setShowBomOut(false)} title={S.bomOutboundTitle} subtitle={S.bomOutboundSub} fullWidth>
                <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
                  <div className="flex rounded-lg border border-steel-200 bg-surface p-1">
                    <button
                      type="button"
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        bomOutTab === "request"
                          ? "bg-navy-900 text-white shadow-sm"
                          : "text-steel-600 hover:text-navy-900"
                      }`}
                      onClick={() => setBomOutTab("request")}
                    >
                      {S.bomOutTabRequest} ({mrOutboundItems.filter((x) => x.remainingQty > 0).length})
                    </button>
                    <button
                      type="button"
                      className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                        bomOutTab === "additional"
                          ? "bg-navy-900 text-white shadow-sm"
                          : "text-steel-600 hover:text-navy-900"
                      }`}
                      onClick={() => setBomOutTab("additional")}
                    >
                      {S.bomOutTabAdditional}
                    </button>
                  </div>
                </div>

                {bomOutTab === "request" ? (
                  <div className="mt-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-steel-100 pb-3">
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          className="rounded border-steel-300"
                          id="check-all-out"
                          checked={
                            selectedOutIds.length > 0 &&
                            selectedOutIds.length === mrOutboundItems.filter((x) => x.remainingQty > 0).length
                          }
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedOutIds(mrOutboundItems.filter((x) => x.remainingQty > 0).map((x) => x.id));
                            } else {
                              setSelectedOutIds([]);
                            }
                          }}
                        />
                        <label htmlFor="check-all-out" className="text-xs font-medium text-steel-700 cursor-pointer">
                          {S.bomChecklistSelectAll}
                        </label>
                      </div>
                      {selectedOutIds.length > 0 && (
                        <button
                          type="button"
                          className="btn-primary text-xs py-1.5 px-3 bg-rose-600 hover:bg-rose-700"
                          onClick={() => {
                            const toProc = mrOutboundItems.filter((x) => selectedOutIds.includes(x.id));
                            handleVerifyOutbound(toProc);
                          }}
                        >
                          <ArrowUpFromLine className="h-3.5 w-3.5" />
                          {S.bomBtnIssueSelected.replace("{n}", String(selectedOutIds.length))}
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="bg-surface sticky top-0 z-10">
                          <tr>
                            <th className="th w-10"></th>
                            <th className="th">{S.bomThMrProj}</th>
                            <th className="th">{S.bomThMaterial}</th>
                            <th className="th">{S.bomThQtyReq}</th>
                            <th className="th">{S.bomThQtyIssued}</th>
                            <th className="th">{S.bomThQtyRemaining}</th>
                            <th className="th">{S.bomThStockAvail}</th>
                            <th className="th w-28">{S.bomThQtyOut}</th>
                            <th className="th w-40">{S.bomThSourceWh}</th>
                            <th className="th">{S.thStatus}</th>
                            <th className="th text-right">{S.thAksi}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-steel-100">
                          {mrOutboundItems.map((item) => {
                            const isPending = item.remainingQty > 0;
                            const isSelected = selectedOutIds.includes(item.id);
                            const hasStock = item.stockAvail > 0;
                            return (
                              <tr key={item.id} className={isSelected ? "bg-amber-50/40" : "hover:bg-surface"}>
                                <td className="td">
                                  {isPending ? (
                                    <input
                                      type="checkbox"
                                      className="rounded border-steel-300"
                                      checked={isSelected}
                                      onChange={(e) => {
                                        if (e.target.checked) {
                                          setSelectedOutIds((prev) => [...prev, item.id]);
                                        } else {
                                          setSelectedOutIds((prev) => prev.filter((id) => id !== item.id));
                                        }
                                      }}
                                    />
                                  ) : (
                                    <Check className="h-4 w-4 text-emerald-600 inline" />
                                  )}
                                </td>
                                <td className="td">
                                  <div className="font-semibold text-navy-900 text-xs">{item.mrId}</div>
                                  <div className="text-[11px] text-steel-500">{item.project} · {item.wbsTask}</div>
                                </td>
                                <td className="td">
                                  <div className="font-medium text-steel-800 text-xs">{item.item}</div>
                                </td>
                                <td className="td text-xs text-steel-600 font-medium">
                                  {fmtJumlah(item.requestedQty)} {item.unit}
                                </td>
                                <td className="td text-xs text-indigo-600 font-medium">
                                  {fmtJumlah(item.issuedQty)} {item.unit}
                                </td>
                                <td className="td text-xs font-bold text-rose-600">
                                  {fmtJumlah(item.remainingQty)} {item.unit}
                                </td>
                                <td className="td text-xs">
                                  <span className={`font-semibold ${item.stockAvail < item.remainingQty ? "text-rose-600" : "text-emerald-600"}`}>
                                    {fmtJumlah(item.stockAvail)} {item.unit}
                                  </span>
                                </td>
                                <td className="td">
                                  {/* Jumlah keluar diputuskan server: sisa permintaan, dibatasi stok. */}
                                  {isPending ? (
                                    <span className="text-xs font-semibold text-navy-900">{fmtJumlah(Math.min(item.remainingQty, item.stockAvail))} {item.unit}</span>
                                  ) : (
                                    <span className="text-xs text-steel-400">-</span>
                                  )}
                                </td>
                                <td className="td">
                                  <span className="text-xs text-steel-500">{item.sourceWh}</span>
                                </td>
                                <td className="td">
                                  <Badge tone={item.status.includes("Dipenuhi") ? "green" : "amber"}>
                                    {item.status}
                                  </Badge>
                                </td>
                                <td className="td text-right">
                                  {isPending && (
                                    <button
                                      type="button"
                                      className="btn-secondary py-1 px-2 text-xs"
                                      disabled={!hasStock}
                                      title={!hasStock ? "Stok di gudang tidak mencukupi" : ""}
                                      onClick={() => handleVerifyOutbound([item])}
                                    >
                                      <ArrowUpFromLine className="h-3 w-3" />
                                      {S.bomBtnIssueRow}
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                    {mrOutboundItems.length === 0 && (
                      <EmptyState title={locale === "en" ? "No Material Requests" : "Belum ada Material Request"} subtitle={locale === "en" ? "No material request found for this project." : "Tidak ditemukan permintaan material proyek untuk filter ini."} />
                    )}
                  </div>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-6 lg:grid-cols-3">
                    <div className="rounded-xl border border-steel-200 bg-surface/50 p-4 lg:col-span-1">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-navy-800 mb-3">
                        {S.bomOutAddTitle}
                      </h4>
                      <p className="text-xs text-steel-500 mb-4">{S.bomOutAddDesc}</p>
                      <div className="space-y-3">
                        <div>
                          <label className="text-xs font-medium text-steel-700">{S.bomLblMaterialSelect}</label>
                          <Select
                            className="input text-xs w-full mt-1"
                            value={addOutItem}
                            onChange={(e) => {
                              setAddOutItem(e.target.value);
                              const found = (data.inventory ?? []).find((i) => i.id === e.target.value);
                              if (found) {
                                setAddOutUnit(found.unit || "pcs");
                                setAddOutWh(found.warehouse || "");
                              }
                            }}
                          >
                            <option value="">{locale === "en" ? "-- Select Material --" : "-- Pilih Material --"}</option>
                            {(data.inventory ?? []).map((i) => (
                              <option key={i.id} value={i.id}>
                                {i.name} (Stok: {fmtJumlah(Number(i.stock))} {i.unit})
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="text-xs font-medium text-steel-700">{S.bomLblQty}</label>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              className="input text-xs w-full mt-1"
                              placeholder="0"
                              value={addOutQty}
                              onChange={(e) => setAddOutQty(e.target.value)}
                            />
                          </div>
                          <div>
                            <label className="text-xs font-medium text-steel-700">{S.bomLblUnit}</label>
                            <input
                              type="text"
                              className="input text-xs w-full mt-1"
                              disabled
                              value={addOutUnit}
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-medium text-steel-700">{S.bomLblSourceWh}</label>
                          <Select
                            className="input text-xs w-full mt-1"
                            value={addOutWh}
                            onChange={(e) => setAddOutWh(e.target.value)}
                          >
                            {(data.warehouses ?? []).map((w) => (
                              <option key={w.id} value={w.name}>
                                {w.name}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div>
                          <label className="text-xs font-medium text-steel-700">{S.bomLblPurpose}</label>
                          <input
                            type="text"
                            className="input text-xs w-full mt-1"
                            placeholder="Pemeliharaan Dock / Bengkel / Operasional"
                            value={addOutPurpose}
                            onChange={(e) => setAddOutPurpose(e.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn-primary w-full justify-center text-xs py-2 mt-2 bg-rose-600 hover:bg-rose-700"
                          onClick={handleAddOutboundSubmit}
                        >
                          <ArrowUpFromLine className="h-3.5 w-3.5" />
                          {S.bomBtnRecordOut}
                        </button>
                      </div>
                    </div>

                    <div className="lg:col-span-2">
                      <h4 className="text-xs font-semibold uppercase tracking-wider text-navy-800 mb-3">
                        {S.bomHistAddOutTitle}
                      </h4>
                      <div className="overflow-x-auto max-h-80">
                        <table className="w-full text-left">
                          <thead className="bg-surface sticky top-0 z-10">
                            <tr>
                              <th className="th">{locale === "en" ? "Date" : "Tanggal"}</th>
                              <th className="th">{S.bomThMaterial}</th>
                              <th className="th">{S.thQty}</th>
                              <th className="th">{S.bomThSourceWh}</th>
                              <th className="th">{S.bomThPurpose}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-steel-100">
                            {additionalOutItems.map((m) => (
                              <tr key={m.id} className="hover:bg-surface">
                                <td className="td text-xs text-steel-500">{fmtTanggal(m.date)}</td>
                                <td className="td text-xs font-semibold text-navy-900">{m.item}</td>
                                <td className="td text-xs font-bold text-rose-600">-{fmtJumlah(Number(m.qty))}</td>
                                <td className="td text-xs text-steel-600">{m.fromWh || "-"}</td>
                                <td className="td text-xs text-steel-500">{String(m.by ?? "").replace("Additional: ", "")}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                      {additionalOutItems.length === 0 && (
                        <p className="py-6 text-center text-xs text-steel-400">
                          {locale === "en" ? "No additional outbound records yet." : "Belum ada riwayat pengeluaran tambahan."}
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </Modal>
            </div>
            </div>
          )}

          {tab === "Pergerakan" && (
            <div className="space-y-4">
              {/* INV-07: dua tren (masuk & keluar) per bulan, dihitung dari
                  transaksi yang benar-benar tercatat - bukan nilai stok seed. */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {([["masuk", R.trendIn, "#047857"], ["keluar", R.trendOut, "#b45309"]] as const).map(([key, title, color]) => (
                  <Card key={key}>
                    <CardHeader title={title} subtitle={R.trendSub} />
                    <div className="h-44 p-4 pt-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={moveTrend} margin={{ top: 5, right: 5, left: -25, bottom: 0 }}>
                          <CartesianGrid strokeDasharray="3 3" stroke="#EBEBEB" vertical={false} />
                          <XAxis dataKey="label" stroke="#8F8F8F" axisLine={false} tickLine={false} tick={{ fontSize: 10 }} />
                          <YAxis stroke="#8F8F8F" axisLine={false} tickLine={false} allowDecimals={false} />
                          <Tooltip content={<ChartTooltip formatter={(v) => `${v} ${R.trendUnit}`} />} />
                          <Area type="monotone" dataKey={key} stroke={color} strokeWidth={2.5} fill={color} fillOpacity={0.12} />
                        </AreaChart>
                      </ResponsiveContainer>
                    </div>
                  </Card>
                ))}
              </div>
              <p className="rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-500" title={locale === "en" ? "Goods in = stock received · Goods out = stock issued" : "Barang masuk = stok diterima · Barang keluar = stok dikeluarkan"}>
                {locale === "en" ? "Goods in = stock received · Goods out = stock issued" : "Barang masuk = stok diterima · Barang keluar = stok dikeluarkan"}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-medium text-steel-600" htmlFor="mov-wh">{locale === "en" ? "Warehouse" : "Gudang"}</label>
                <Select id="mov-wh" className="input w-auto py-1.5 text-xs" value={movWh} onChange={(e) => setMovWh(e.target.value)}>
                  <option value="Semua">{locale === "en" ? "All warehouses" : "Semua gudang"}</option>
                  {warehouses.map((w) => <option key={w} value={w}>{w}</option>)}
                </Select>
                <div className="ml-auto inline-flex rounded-lg border border-steel-200 p-0.5" title={S.movViewHint}>
                  {([["masuk", S.movViewIn], ["keluar", S.movViewOut], ["semua", S.movViewAll]] as const).map(([v, label]) => (
                    <button key={v} type="button" aria-pressed={movView === v} onClick={() => setMovView(v)}
                      className={`rounded-md px-3 py-1 text-xs font-medium ${movView === v ? "bg-navy-900 text-white" : "text-steel-600 hover:text-navy-900"}`}>{label}</button>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full">
                  <thead className="bg-surface sticky top-0 z-10">
                    {movView === "masuk" ? (
                    <tr>
                      {/* Kolom = sheet "IN JAN-DES" Warehouse Report (QTY = satuan). */}
                      <SortTh label={S.dateLbl} sortKey="tanggal" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thKodeBarang} sortKey="kode" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thNamaBarang} sortKey="item" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thKodeSupplier} sortKey="kodeSupplier" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thNamaSupplier} sortKey="supplier" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thJumlahMasuk} sortKey="jumlah" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thSatuan} sortKey="satuan" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thHargaNonPpn} sortKey="harga" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thPajakAda} sortKey="pajak" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thTotalCol} sortKey="total" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <th className="th">{S.thAksi}</th>
                    </tr>
                    ) : movView === "keluar" ? (
                    <tr>
                      {/* Kolom = sheet "OUT JAN-DES" Warehouse Report (QTY = satuan). */}
                      <SortTh label={S.dateLbl} sortKey="tanggal" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thPurpose} sortKey="purpose" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thKodeBarang} sortKey="kode" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thNamaBarang} sortKey="item" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thJumlahKeluar} sortKey="jumlah" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thSatuan} sortKey="satuan" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thPic} sortKey="pic" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <th className="th">{S.thAksi}</th>
                    </tr>
                    ) : (
                    <tr>
                      {/* Revisi CTO 30 Des: urutan kolom sesuai permintaan klien.
                          "Ke" diganti Nama Kapal; Dari & Detail Transaksi dilepas;
                          id transaksi tetap terlihat kecil di bawah tanggal. */}
                      <SortTh label={S.thDateShort} sortKey="tanggal" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thVesselName} sortKey="kapal" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.itemLbl} sortKey="item" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thMatCode} sortKey="kode" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thType} sortKey="tipe" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.jumlahLbl} sortKey="jumlah" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thRef} sortKey="referensi" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <SortTh label={S.thTotalCol} sortKey="total" sort={sort3} onSort={(k) => setSort3((s) => toggleSort(s, k))} />
                      <th className="th">{S.thAksi}</th>
                    </tr>
                    )}
                  </thead>
                  <tbody className="divide-y divide-steel-100">
                    {movPager.slice(movSorted).map((m) => {
                      /* movementFlow() tetap dipakai: tujuan mutasi (gudang/pakai)
                         tampil kecil di bawah Nama Kapal bila berbeda, jadi info
                         kolom "Ke" lama tidak hilang. */
                      const flow = movementFlow(m);
                      const tipe = String(m.type ?? "");
                      const tipeLabel = moveLabel(m.type);
                      const vessel = movementVessel(m, movVesselLook);
                      const aksi = (
                        <td className="td">
                          <div className="flex gap-1">
                            <RowAction icon={Pencil} tone="neutral" label={locale === "en" ? "Edit movement (info only, stock untouched)" : "Ubah movement (info saja, stok tidak diubah)"} ariaLabel={`${locale === "en" ? "Edit movement" : "Ubah movement"} ${m.id}`} onClick={() => openMoveEdit(m)} />
                            <RowAction icon={Trash2} tone="danger" label={locale === "en" ? "Delete movement only (stock NOT adjusted)" : "Hapus movement saja (stok TIDAK dikoreksi)"} ariaLabel={`${locale === "en" ? "Delete movement" : "Hapus movement"} ${m.id}`} onClick={() => setDelMove(m)} />
                          </div>
                        </td>
                      );
                      const dash = <span className="text-steel-400">-</span>;
                      if (movView === "masuk") {
                        const r = inRowOf(m, movRowCtx);
                        return (
                          <tr key={m.id} className="hover:bg-surface">
                            <td className="td text-steel-600"><p>{fmtTanggal(r.date)}</p><p className="font-mono text-[11px] text-steel-400">{m.id}</p></td>
                            <td className="td font-mono text-xs text-steel-600">{r.kodeBarang || dash}</td>
                            <td className="td text-steel-600 truncate" title={r.namaBarang}>{r.namaBarang}</td>
                            <td className="td font-mono text-xs text-steel-600">{r.kodeSupplier || dash}</td>
                            <td className="td text-xs text-steel-600 truncate" title={r.namaSupplier}>{r.namaSupplier || dash}</td>
                            <td className="td font-semibold">{fmtJumlah(r.jumlah)}</td>
                            <td className="td text-xs text-steel-600">{r.satuan || dash}</td>
                            <td className="td text-xs">{r.harga ? fmtRupiah(r.harga) : dash}</td>
                            <td className="td text-xs">{r.pajak ? fmtRupiah(r.pajak) : dash}</td>
                            <td className="td text-xs font-semibold">{r.total ? fmtRupiah(r.total) : dash}</td>
                            {aksi}
                          </tr>
                        );
                      }
                      if (movView === "keluar") {
                        const r = outRowOf(m, movRowCtx);
                        return (
                          <tr key={m.id} className="hover:bg-surface">
                            <td className="td text-steel-600"><p>{fmtTanggal(r.date)}</p><p className="font-mono text-[11px] text-steel-400">{m.id}</p></td>
                            <td className="td text-xs font-medium text-navy-900 truncate" title={r.purpose}>
                              {(() => {
                                /* Revisi CTO 30 Des: purpose yang cocok dengan kapal master
                                   membuka halaman kapal, tempat modal material ditampilkan. */
                                const kapal = vesselOfMovement(m, data.vessels ?? []);
                                if (!kapal) return r.purpose || dash;
                                return (
                                  <Link to={`/kapal/${encodeURIComponent(String(kapal.id))}`} className="text-ocean-600 hover:underline" title={S.movVesselLink.replace("{n}", String(kapal.name ?? kapal.id))}>
                                    {r.purpose || String(kapal.name ?? kapal.id)}
                                  </Link>
                                );
                              })()}
                            </td>
                            <td className="td font-mono text-xs text-steel-600">{r.kodeBarang || dash}</td>
                            <td className="td text-steel-600 truncate" title={r.namaBarang}>{r.namaBarang}</td>
                            <td className="td font-semibold">{fmtJumlah(r.jumlah)}</td>
                            <td className="td text-xs text-steel-600">{r.satuan || dash}</td>
                            <td className="td text-xs text-steel-600 truncate" title={r.pic}>{r.pic || dash}</td>
                            {aksi}
                          </tr>
                        );
                      }
                      const semuaTotal = isInRow(m) ? inRowOf(m, movRowCtx).total : Number(m.total || 0);
                      return (
                      <tr key={m.id} className="hover:bg-surface">
                        <td className="td text-steel-600">
                          <p>{fmtTanggal(m.date)}</p>
                          <p className="font-mono text-[11px] text-steel-400">{m.id}</p>
                        </td>
                        <td className="td text-xs">
                          {vessel !== "" ? (
                            <p className="truncate font-medium text-navy-900" title={vessel}>{vessel}</p>
                          ) : (
                            <span className="text-steel-400" title={locale === "en" ? "Not for a vessel" : "Bukan untuk kapal"}>-</span>
                          )}
                          {flow.to !== "" && flow.to !== vessel && (
                            <p className="truncate text-[11px] text-steel-400" title={flow.to}>{flow.to}</p>
                          )}
                        </td>
                        <td className="td text-steel-600 truncate" title={String(m.item)}>{m.item}</td>
                        <td className="td font-mono text-xs text-steel-600">{movSkuOf(m) || "-"}</td>
                        <td className="td">
                          <span title={grGiTip(tipe, locale)}>
                            <Badge tone={moveTone(m.type, m.tone)}>
                              {tipeLabel}
                            </Badge>
                          </span>
                        </td>
                        <td className="td font-semibold">{fmtJumlah(Number(m.qty))}</td>
                        <td className="td font-mono text-xs text-steel-600 truncate" title={String(m.by)}>{m.by}</td>
                        <td className="td text-xs font-semibold">{semuaTotal ? fmtRupiah(semuaTotal) : "-"}</td>
                        {aksi}
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
                {movPager.bar}
              </div>
            </div>
          )}

          {tab === "Tonase & Surat Jalan" && (
            <>
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <Card className="p-5">
                <CardHeader title={S.tonT} subtitle={S.tonS} />
                <div className="mt-3 space-y-3">
                  <FormGrid>
                    <Field label={S.tonP} hint={S.tonPHint}><NumInput min={0} className="input" value={tonP} onChange={(e) => setTonP(e.target.value)} /></Field>
                    <Field label={S.tonL} hint={S.tonLHint}><NumInput min={0} className="input" value={tonL} onChange={(e) => setTonL(e.target.value)} /></Field>
                    <Field label={S.thickLbl}><NumInput min={0} className="input" value={tonT} onChange={(e) => setTonT(e.target.value)} /></Field>
                    <Field label={S.sheetsLbl}><NumInput min={1} className="input" value={tonPcs} onChange={(e) => setTonPcs(e.target.value)} /></Field>
                  </FormGrid>
                  <p className="rounded-lg bg-surface px-3 py-2 text-sm font-semibold text-navy-900">
                    Berat: {fmtJumlah(sbTonasePlat(Number(tonP) || 0, Number(tonL) || 0, Number(tonT) || 0, Number(tonPcs) || 0))} kg
                  </p>
                  <button className="btn-secondary w-full justify-center text-xs" onClick={async () => {
                    const kg = sbTonasePlat(Number(tonP) || 0, Number(tonL) || 0, Number(tonT) || 0, Number(tonPcs) || 0);
                    if (kg <= 0) { toast(S.dimsInvalid, "info"); return; }
                    try {
                      await add("inventory", {
                        name: `Plat ${tonT}mm ${tonP}x${tonL}`, category: "Baja", sku: `PLAT-${tonT}-${tonP}X${tonL}-${Date.now().toString(36).toUpperCase()}`,
                        warehouse: "Gudang Baja A", rack: "", bin: "", stock: Number(tonPcs) || 0, minStock: 0, unit: "lbr",
                        cost: 0, location: "", volume: kg, batch: "", uom2: "kg", konversi: kg / Math.max(1, Number(tonPcs) || 1),
                        minStockByWarehouse: {}, photoUrl: "", avgCost: 0, batches: [], reserved: [],
                      }, { action: "mendaftarkan plat dari kalkulator tonase", module: "Inventori" });
                      toast(S.plateAdded.replace("{a}", tonT).replace("{b}", String(kg)));
                    } catch (e) {
                      toast(e instanceof Error ? e.message : S.saveFail, "info");
                    }
                  }}>
                    {S.btnToCatalog}
                  </button>
                </div>
              </Card>
              {showSj && <>
              <Card className="p-5">
                <CardHeader title={S.sjT} subtitle={S.sjS} />
                <div className="mt-3 space-y-3">
                  <FormGrid>
                    <Field label={S.dateLbl}><input type="date" className="input" value={sjDate} onChange={(e) => setSjDate(e.target.value)} /></Field>
                    <Field label={S.fDest}><input className="input" value={sjTo} onChange={(e) => setSjTo(e.target.value)} placeholder={S.phDest} /></Field>
                    <Field label={S.vehicleLbl}><input className="input" value={sjVehicle} onChange={(e) => setSjVehicle(e.target.value)} /></Field>
                    <Field label={S.plateLbl}><input className="input font-mono" value={sjPlate} onChange={(e) => setSjPlate(e.target.value)} /></Field>
                    <Field label={S.driverLbl}><input className="input" value={sjDriver} onChange={(e) => setSjDriver(e.target.value)} /></Field>
                    <Field label={S.refNoLbl}><input className="input font-mono" value={sbSjNumber(nextSjSeq(), sjYearOf(sjDate))} readOnly /></Field>
                  </FormGrid>
                  {sjItems.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input className="input col-span-8" placeholder={S.itemPh.replace("{n}", String(idx + 1))} value={it.name} onChange={(e) => setSjItems((s) => s.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} />
                      <input className="input col-span-3" placeholder={S.jumlahLbl} value={it.qty} onChange={(e) => setSjItems((s) => s.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))} />
                      <button className="btn-secondary col-span-1 text-xs" aria-label={S.delSjRow.replace("{n}", String(idx + 1))} onClick={() => setSjItems((s) => s.filter((_, i) => i !== idx))}>×</button>
                    </div>
                  ))}
                  <button className="btn-secondary text-xs" onClick={() => setSjItems((s) => [...s, { name: "", qty: "" }])}>{S.addRow}</button>
                  <FormGrid>
                    <Field label={S.receiverLbl}><input className="input" value={sjReceiver} onChange={(e) => setSjReceiver(e.target.value)} /></Field>
                    <Field label={S.giverLbl}><input className="input" value={sjGiver} onChange={(e) => setSjGiver(e.target.value)} /></Field>
                  </FormGrid>
                  <button className="btn-primary w-full justify-center" onClick={async () => {
                    const items = sjItems.filter((x) => x.name.trim() && x.qty.trim());
                    if (!sjTo.trim() || items.length === 0) { toast(S.sjNeedDest, "info"); return; }
                    const seq = nextSjSeq();
                    const no = sbSjNumber(seq, sjYearOf(sjDate));
                    try {
                      await add("documents", {
                        id: `SJ-SMD-${sjYearOf(sjDate)}-${String(seq).padStart(3, "0")}`,
                        title: `Surat Jalan ke ${sjTo.trim()}`, type: "Surat Jalan", project: "-", vessel: sjTo.trim(),
                        owner: sjGiver.trim() || "Anda", sbRef: no, sjDate, sjVehicle: sjVehicle.trim(), sjPlate: sjPlate.trim(),
                        sjDriver: sjDriver.trim(), sjItems: items, sjReceiver: sjReceiver.trim(), sjGiver: sjGiver.trim(),
                        version: "v1.0", status: "Berlaku", updated: todayISO(), archived: false, docCopy: "Terkendali",
                        related: [], revisions: [{ version: "v1.0", at: todayISO(), by: sjGiver.trim() || "Anda", note: "Surat jalan diterbitkan" }],
                      }, { action: "menerbitkan surat jalan", target: no, module: "Inventori" });
                      /* PDF resmi dibuat dari baris arsip yang baru disimpan,
                         supaya berkas yang diarsipkan sama persis dengan isi
                         dokumen. Excel tetap sebagai pilihan kedua. */
                      if (!pdfServerReady()) {
                        toast(S.saveFail, "info");
                        return;
                      }
                      const sjDocId = `SJ-SMD-${sjYearOf(sjDate)}-${String(seq).padStart(3, "0")}`;
                      const done = await pdfDoc.request({ kind: "suratJalan", id: sjDocId, locale }, `SJ-${no.replaceAll("/", "-")}`, false);
                      if (!done) return;
                      void exportExcel([
                                                ["SURAT JALAN", `NO REF: ${no}`], ["Tanggal", sjDate], ["Tujuan", sjTo.trim()],
                        ["Kendaraan", sjVehicle.trim()], ["No. Polisi", sjPlate.trim()], ["Driver", sjDriver.trim()], [],
                        ["No", "Nama Barang", "Jumlah"], ...items.map((x, i) => [i + 1, x.name.trim(), x.qty.trim()]), [],
                        ["Yang Menerima", "Yang Menyerahkan"], [sjReceiver.trim(), sjGiver.trim()],
                      ], `SJ-${no.replaceAll("/", "-")}`, "Surat Jalan", { kop: true }).catch(() => toast(S.saveFail, "info"));
                      toast(S.sjIssued.replace("{n}", no));
                      setSjTo(""); setSjVehicle(""); setSjPlate(""); setSjDriver("");
                      setSjItems([{ name: "", qty: "" }]); setSjReceiver(""); setSjGiver("");
                    } catch (e) {
                      toast(e instanceof Error ? e.message : S.saveFail, "info");
                    }
                  }}>
                    {S.issueBtn}
                  </button>
                </div>
              </Card>
              <Card className="p-5">
                <CardHeader title={S.ttT} subtitle={S.ttS} />
                <div className="mt-3 space-y-3">
                  <FormGrid>
                    <Field label={S.dateLbl}><input type="date" className="input" value={ttDate} onChange={(e) => setTtDate(e.target.value)} /></Field>
                    <Field label={S.linkedSjLbl}><Select className="input" value={ttSjId} onChange={(e) => setTtSjId(e.target.value)}>
                      <option value="">{S.noSj}</option>
                      {sjDocs.map((d) => <option key={String(d.id)} value={String(d.id)}>{String(d.sbRef || d.id)} · {String(d.title)}</option>)}
                    </Select></Field>
                    <Field label={S.refNoLbl}><input className="input font-mono" value={sbTtNumber(nextTtSeq(), sjYearOf(ttDate))} readOnly /></Field>
                  </FormGrid>
                  {ttItems.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input className="input col-span-8" placeholder={S.itemPh.replace("{n}", String(idx + 1))} value={it.name} onChange={(e) => setTtItems((s) => s.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} />
                      <input className="input col-span-3" placeholder={S.jumlahLbl} value={it.qty} onChange={(e) => setTtItems((s) => s.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))} />
                      <button className="btn-secondary col-span-1 text-xs" aria-label={S.delTtRow.replace("{n}", String(idx + 1))} onClick={() => setTtItems((s) => s.filter((_, i) => i !== idx))}>×</button>
                    </div>
                  ))}
                  <button className="btn-secondary text-xs" onClick={() => setTtItems((s) => [...s, { name: "", qty: "" }])}>{S.addRow}</button>
                  <FormGrid>
                    <Field label={S.receiverLbl}><input className="input" value={ttReceiver} onChange={(e) => setTtReceiver(e.target.value)} /></Field>
                    <Field label={S.giverLbl}><input className="input" value={ttGiver} onChange={(e) => setTtGiver(e.target.value)} /></Field>
                  </FormGrid>
                  <button className="btn-primary w-full justify-center" onClick={async () => {
                    const items = ttItems.filter((x) => x.name.trim() && x.qty.trim());
                    if (items.length === 0) { toast(S.needOneItem, "info"); return; }
                    const seq = nextTtSeq();
                    const no = sbTtNumber(seq, sjYearOf(ttDate));
                    const sj = sjDocs.find((d) => String(d.id) === ttSjId);
                    try {
                      await add("documents", {
                        id: `TT-SMD-${sjYearOf(ttDate)}-${String(seq).padStart(3, "0")}`,
                        title: `Tanda Terima ${sj ? `(${String(sj.sbRef || sj.id)})` : ""}`.trim() || "Tanda Terima",
                        type: "Tanda Terima", project: "-", vessel: "-",
                        owner: ttGiver.trim() || "Anda", sbRef: no,
                        ttDate, ttSjId: ttSjId || "", ttItems: items,
                        ttReceiver: ttReceiver.trim(), ttGiver: ttGiver.trim(),
                        version: "v1.0", status: "Berlaku", updated: todayISO(), archived: false, docCopy: "Terkendali",
                        related: ttSjId ? [ttSjId] : [],
                        revisions: [{ version: "v1.0", at: todayISO(), by: ttGiver.trim() || "Anda", note: "Tanda terima diterbitkan" }],
                      }, { action: "menerbitkan tanda terima", target: no, module: "Inventori" });
                      if (!pdfServerReady()) {
                        toast(S.saveFail, "info");
                        return;
                      }
                      const ttDocId = `TT-SMD-${sjYearOf(ttDate)}-${String(seq).padStart(3, "0")}`;
                      const done = await pdfDoc.request({ kind: "tandaTerima", id: ttDocId, locale }, `TT-${no.replaceAll("/", "-")}`, false);
                      if (!done) return;
                      void exportExcel([
                                                ["TANDA TERIMA", `NO REF: ${no}`], ["Tanggal", ttDate],
                        ["Surat Jalan", sj ? String(sj.sbRef || sj.id) : "-"], [],
                        ["No", "Nama Barang", "Jumlah"], ...items.map((x, i) => [i + 1, x.name.trim(), x.qty.trim()]), [],
                        ["Yang Menerima", "Yang Menyerahkan"], [ttReceiver.trim(), ttGiver.trim()],
                      ], `TT-${no.replaceAll("/", "-")}`, "Tanda Terima", { kop: true }).catch(() => toast(S.saveFail, "info"));
                      toast(S.ttIssued.replace("{n}", no));
                      setTtDate(todayISO()); setTtSjId("");
                      setTtItems([{ name: "", qty: "" }]); setTtReceiver(""); setTtGiver("");
                    } catch (e) {
                      toast(e instanceof Error ? e.message : S.saveFail, "info");
                    }
                  }}>
                    {S.issueBtn}
                  </button>
                </div>
              </Card>
              <Card className="p-5">
                <CardHeader title={locale === "en" ? "Pick List / Delivery Order" : "Pick List / Delivery Order"} subtitle={locale === "en" ? "Pick = take stock · DO number nn/DO-SB/SMD/m/yyyy · print · link to Surat Jalan" : "Pick = ambil stok · DO nomor nn/DO-SB/SMD/m/yyyy · cetak · taut ke Surat Jalan"} />
                <div className="mt-3 space-y-3">
                  <FormGrid>
                    <Field label={S.dateLbl}><input type="date" className="input" value={doDate} onChange={(e) => setDoDate(e.target.value)} /></Field>
                    <Field label={S.fDest}><input className="input" value={doTo} onChange={(e) => setDoTo(e.target.value)} placeholder={S.phDest} /></Field>
                    <Field label={S.driverLbl}><input className="input" value={doDriver} onChange={(e) => setDoDriver(e.target.value)} /></Field>
                    <Field label={S.linkedSjLbl}><Select className="input" value={doSjId} onChange={(e) => setDoSjId(e.target.value)}>
                      <option value="">{S.noSj}</option>
                      {sjDocs.map((d) => <option key={String(d.id)} value={String(d.id)}>{String(d.sbRef || d.id)} · {String(d.title)}</option>)}
                    </Select></Field>
                    <Field label={S.refNoLbl}><input className="input font-mono" value={doNumber(nextDoSeq(), new Date(`${doDate}T00:00:00`))} readOnly /></Field>
                  </FormGrid>
                  {doItems.map((it, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2">
                      <input className="input col-span-8" placeholder={S.itemPh.replace("{n}", String(idx + 1))} value={it.name} onChange={(e) => setDoItems((s) => s.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)))} />
                      <input className="input col-span-3" placeholder={S.jumlahLbl} value={it.qty} onChange={(e) => setDoItems((s) => s.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)))} />
                      <button className="btn-secondary col-span-1 text-xs" aria-label={S.delSjRow.replace("{n}", String(idx + 1))} onClick={() => setDoItems((s) => s.filter((_, i) => i !== idx))}>×</button>
                    </div>
                  ))}
                  <button className="btn-secondary text-xs" onClick={() => setDoItems((s) => [...s, { name: "", qty: "" }])}>{S.addRow}</button>
                  <button className="btn-primary w-full justify-center" onClick={async () => {
                    const items = doItems.filter((x) => x.name.trim() && x.qty.trim());
                    if (!doTo.trim() || items.length === 0) { toast(S.sjNeedDest, "info"); return; }
                    const seq = nextDoSeq();
                    const no = doNumber(seq, new Date(`${doDate}T00:00:00`));
                    const sj = sjDocs.find((d) => String(d.id) === doSjId);
                    try {
                      await add("documents", {
                        id: `DO-SMD-${sjYearOf(doDate)}-${String(seq).padStart(3, "0")}`,
                        title: `Delivery Order ke ${doTo.trim()}`, type: "Delivery Order", project: "-", vessel: doTo.trim(),
                        owner: "Anda", sbRef: no, doDate, doDriver: doDriver.trim(), doTo: doTo.trim(),
                        doSjId: doSjId || "", doSjRef: sj ? String(sj.sbRef || sj.id) : "", doItems: items,
                        version: "v1.0", status: "Berlaku", updated: todayISO(), archived: false, docCopy: "Terkendali",
                        related: doSjId ? [doSjId] : [],
                        revisions: [{ version: "v1.0", at: todayISO(), by: "Anda", note: "Delivery order diterbitkan" }],
                      }, { action: "menerbitkan delivery order", target: no, module: "Inventori" });
                      toast(locale === "en" ? `DO ${no} issued` : `DO ${no} diterbitkan`);
                      setDoTo(""); setDoSjId(""); setDoDriver("");
                      setDoItems([{ name: "", qty: "" }]);
                    } catch (e) {
                      toast(e instanceof Error ? e.message : S.saveFail, "info");
                    }
                  }}>
                    {S.issueBtn}
                  </button>
                </div>
              </Card>
              </>}
            </div>
            {showSj && <Card className="mt-4 p-5">
              <CardHeader title={locale === "en" ? "Issued DOs" : "DO Terbit"} subtitle={locale === "en" ? "Print + linked delivery note" : "Cetak + Surat Jalan tertaut"} />
              <div className="mt-2 space-y-2">
                {doDocs.map((d) => (
                  <div key={String(d.id)} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-steel-100 px-3 py-2 text-sm">
                    <div className="min-w-0">
                      <p className="font-medium text-navy-900">{String(d.title)} <span className="font-mono text-xs text-steel-500">· {String(d.sbRef ?? d.id)}</span></p>
                      <p className="text-xs text-steel-500">{fmtTanggal(String(d.doDate ?? d.updated ?? ""))} · {String(d.doTo ?? "-")}</p>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {d.doSjId ? (
                        <Link to="/dokumen" className="btn-secondary text-xs" title={String(d.doSjRef ?? d.doSjId)}>
                          {locale === "en" ? "Open Surat Jalan" : "Buka Surat Jalan"}
                        </Link>
                      ) : null}
                      <button className="btn-secondary text-xs" onClick={() => printDoPdf(d)}><Printer className="h-3.5 w-3.5" /> {S.printPdfBtn}</button>
              <button className="btn-secondary text-xs" onClick={() => printDo(d)}>{S.printXlsxBtn}</button>
                      <button className="btn-secondary text-xs" onClick={() => openDoEdit(d)}>{locale === "en" ? "Edit" : "Ubah"}</button>
                      <button className="btn-secondary text-xs text-rose-600" onClick={() => setDelDo(d)}>{locale === "en" ? "Cancel DO" : "Batalkan"}</button>
                    </div>
                  </div>
                ))}
                {doDocs.length === 0 && <p className="text-xs text-steel-400">-</p>}
              </div>
            </Card>}
            </>
          )}

          {tab === "Pergerakan" && (
            <div className="space-y-4">
              {/* ==== KLASIFIKASI WARNING PER KATEGORI ====
                  Pindah dari Katalog ke sini. Di Katalog hanya ada strip
                  satu baris; daftar lengkap + alasan ambang per kategori ada
                  di card ini, supaya alarm tidak lagi sekadar "ada satu item
                  menipis" tapi "kategori Baja punya 3 kritis & 5 menipis
                  karena lead time 45 hari". */}
              <Card className="p-5">
                <CardHeader
                  title={locale === "en" ? "Warning by category" : "Warning per Kategori Barang"}
                  subtitle={
                    locale === "en"
                      ? "Thresholds differ per category: long lead-time items warn earlier, service items are excluded (no physical stock)."
                      : "Ambang berbeda per kategori: barang lead time panjang diperingatan lebih awal, kategori jasa dikecualikan (tanpa stok fisik)."
                  }
                />
                {warnByCat.length === 0 ? (
                  <p className="mt-3 rounded-lg bg-emerald-50 px-3 py-3 text-center text-sm text-emerald-700">
                    {locale === "en"
                      ? "All categories are within their thresholds. No warning."
                      : "Semua kategori dalam ambang. Tidak ada warning."}
                  </p>
                ) : (
<div className="mt-3 space-y-3">
                    {warnByCat.map((c) => (
                      <div key={c.category} className="rounded-xl border border-steel-200 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => { setCat(c.category); setTab("Katalog"); }}
                            className="text-sm font-semibold text-navy-900 hover:underline"
                          >
                            {c.category}
                          </button>
                          <Badge tone={c.top === "critical" ? "red" : c.top === "low" ? "amber" : c.top === "overstock" ? "blue" : "gray"}>
                            {locale === "en"
                              ? `${c.counts.critical} critical / ${c.counts.low} low / ${c.counts.overstock} over`
                              : `${c.counts.critical} kritis / ${c.counts.low} menipis / ${c.counts.overstock} berlebih`}
                          </Badge>
                          <span className="text-[11px] text-steel-400">
                            {locale === "en"
                              ? `lead time ${c.leadTimeDays}d · ${c.total} items total`
                              : `lead time ${c.leadTimeDays} hari · total ${c.total} item`}
                          </span>
                        </div>
                        <div className="mt-2 flex items-center gap-3">
                          <ProgressBar
                            value={Math.round((c.counts.critical / Math.max(1, c.total)) * 100)}
                            tone={c.counts.critical > 0 ? "red" : "amber"}
                            className="flex-1"
                          />
                          <span className="shrink-0 text-[11px] text-steel-500">
                            {fmtPersen((c.counts.critical / Math.max(1, c.total)) * 100)}
                          </span>
                        </div>
                        {c.urgent.length > 0 && (
                          <ul className="mt-2 space-y-0.5">
                            {c.urgent.map((it) => {
                              const lv = warnLevelOf(it);
                              return (
                                <li key={it.id} className="flex items-center justify-between gap-2 text-xs">
                                  <span className="truncate text-steel-600" title={String(it.name)}>{it.name}</span>
                                  <span className="flex shrink-0 items-center gap-1.5">
                                    <Badge tone={lv.tone}>
                                      {locale === "en" ? lv.labelEn : lv.label}
                                    </Badge>
                                    <span className="text-steel-400">
                                      {fmtJumlah(Number(it.stock))} / {fmtJumlah(effectiveMinStock(it))} {it.unit}
                                    </span>
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <Card className="p-5">
                  <CardHeader title={S.slowT} subtitle={S.slowS} />
                  <SearchBox
                    value={slowQ}
                    onChange={setSlowQ}
                    placeholder={S.anSearchPh}
                    ariaLabel={S.anSearchPh}
                    className="mt-2"
                  />
                  <div className="mt-2 max-h-96 space-y-2 overflow-y-auto pr-1">
                    {slowShown.length === 0 && <p className="py-4 text-center text-sm text-steel-400">{S.slowEmpty}</p>}
                    {slowShown.map((i) => (
                      <div key={i.id} className="flex items-center justify-between gap-3 border-b border-steel-100 py-2 text-sm">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-navy-900" title={String(i.name)}>{i.name}</p>
                          <p className="text-xs text-steel-400">Terakhir keluar {fmtTanggal(lastOutOf(i))}</p>
                        </div>
                        <Badge tone="amber">{locale === "en" ? "Slow" : "Lambat"}</Badge>
                      </div>
                    ))}
                  </div>
                </Card>
                <Card className="p-5">
                  <CardHeader
                    title={locale === "en" ? "Dead stock - reason label" : "Dead Stock - Badge Alasan"}
                    subtitle={
                      locale === "en"
                        ? "Each item carries a coded reason badge with impact level and follow-up hint."
                        : "Setiap item punya badge alasan berkode + tingkat dampak + saran tindak lanjut."
                    }
                  />
                  {/* Ringkasan per alasan - ini yang membuat alasannya bisa
                      dihitung ("5 item mati karena Proyek Dibatalkan"), bukan
                      sekadar teks yang hilang setelah dibaca. */}
                  {deadSummary.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {deadSummary.map((s) => (
                        <span key={s.reason.code} className="inline-flex items-center gap-1.5 rounded-full border border-steel-200 bg-steel-50 px-2 py-0.5 text-[11px]">
                          <Badge tone={deadImpactTone(s.reason.impact)}>{locale === "en" ? s.reason.labelEn : s.reason.label}</Badge>
                          <span className="font-semibold text-navy-900">{s.count}</span>
                          <span className="text-steel-400">·</span>
                          <span className="text-steel-500">{fmtRupiah(s.value)}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  <SearchBox
                    value={deadQ}
                    onChange={setDeadQ}
                    placeholder={S.anSearchPh}
                    ariaLabel={S.anSearchPh}
                    className="mt-3"
                  />
                  <div className="mt-2 max-h-96 space-y-2 overflow-y-auto pr-1">
                    {deadShown.length === 0 && <p className="py-4 text-center text-sm text-steel-400">{S.deadEmpty}</p>}
                    {deadShown.map((row) => {
                      const it = row.item;
                      return (
                        <div key={it.id} className="flex items-start justify-between gap-3 border-b border-steel-100 py-2 text-sm">
                          <div className="min-w-0">
                            <p className="truncate font-medium text-navy-900" title={String(it.name)}>{it.name}</p>
                            <p className="text-xs text-steel-400">
                              {locale === "en" ? "Stock" : "Stok"} {fmtJumlah(Number(it.stock))} {it.unit} · {fmtRupiah(row.value)}
                              {it.warehouse ? ` · ${it.warehouse}` : ""}
                            </p>
                            {row.note !== "" && (
                              <p className="mt-0.5 text-xs italic text-steel-500" title={row.note}>
                                {locale === "en" ? "Note" : "Ket"}: {row.note}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 flex-col items-end gap-1">
                            {/* Badge alasan = classify, bukan teks polos.
                                `title` memuat saran tindak lanjut supaya alasan
                                itu punya konsekuensi, bukan sekadar label. */}
                            <Badge
                              tone={deadImpactTone(row.reason.impact)}
                              title={
                                locale === "en"
                                  ? `${row.reason.hintEn} (${row.reason.action})`
                                  : `${row.reason.hint} (${row.reason.action})`
                              }
                            >
                              {locale === "en" ? row.reason.labelEn : row.reason.label}
                            </Badge>
                            {!row.manual && (
                              <Badge tone="gray" title={locale === "en" ? "Reason derived from stock movement; override it if you know better." : "Alasan diturunkan dari mutasi stok. Ubah bila ada informasi lain."}>
                                {locale === "en" ? "auto" : "otomatis"}
                              </Badge>
                            )}
                            <Select
                              className="input !w-auto !py-1 text-[11px]"
                              value={row.reason.code}
                              onChange={(e) => {
                                const picked = DEAD_REASONS.find((r) => r.code === e.target.value);
                                if (picked) void saveDeadReason(it, picked);
                              }}
                              aria-label={`${locale === "en" ? "Dead stock reason" : "Alasan dead stock"} ${it.name}`}
                            >
                              {DEAD_REASONS.map((r) => (
                                <option key={r.code} value={r.code}>
                                  {locale === "en" ? r.labelEn : r.label}
                                </option>
                              ))}
                            </Select>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </Card>
              </div>
              <Card className="p-5">
                <CardHeader title={S.agingT} subtitle={S.agingS} />
                <SearchBox
                  value={agingQ}
                  onChange={setAgingQ}
                  placeholder={S.anSearchPh}
                  ariaLabel={S.anSearchPh}
                  className="mt-2 max-w-xs"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  {AGING_BUCKETS.map((b) => (
                    <span key={b} className="rounded-lg bg-steel-50 px-3 py-1.5 text-xs font-medium text-steel-600">
                      {b}: <span className="font-bold text-navy-900">{agingRows.filter((r) => r.bucket === b).length}</span> item
                    </span>
                  ))}
                </div>
                <div className="mt-3 max-h-96 space-y-2 overflow-y-auto pr-1">
                  {agingShown.map((r) => (
                    <div key={r.item.id} className="flex items-center justify-between gap-3 border-b border-steel-100 py-2 text-sm">
                      <div className="min-w-0">
                        <p className="truncate font-medium text-navy-900" title={String(r.item.name)}>{r.item.name}</p>
                        <p className="text-xs text-steel-400">
                          {r.lastIn ? `Barang masuk terakhir ${fmtTanggal(r.lastIn)} · ${r.age} hari lalu` : "Belum pernah ada barang masuk"} · Stok {fmtJumlah(Number(r.item.stock))} {r.item.unit}
                        </p>
                      </div>
                      <Badge tone={r.bucket === "0-30 hari" ? "green" : r.bucket === "31-90 hari" ? "blue" : r.bucket === "91-180 hari" ? "amber" : "red"}>{r.bucket}</Badge>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}
        </div>
      </div>

      <CatalogMaterialForm
        open={showAdd || editing !== null}
        editing={editing}
        form={form}
        step={materialFormStep}
        warehouses={warehouses}
        photoInputRef={photoInputRef}
        uploadingPhoto={uploadingPhoto}
        skuHint={!editing && form.sku !== "" && form.sku === skuAutoRef.current ? S.skuAutoHint : undefined}
        onFieldChange={setF}
        onClose={closeMaterialForm}
        onSave={save}
        onNext={nextMaterialFormStep}
        onBack={() => setMaterialFormStep((current) => Math.max(current - 1, 0))}
        onPhotoFile={(file) => { void onPhotoFile(file); }}
      />

      {/* Modal Barang Masuk / Barang Keluar */}
      <Modal open={moveTarget !== null} onClose={closeMove} title={(moveKind === "in" ? S.moveTitleIn : S.moveTitleOut).replace("{n}", moveTarget?.name ?? "")}
        subtitle={moveFresh ? S.moveSub.replace("{a}", fmtJumlah(Number(moveFresh.stock))).replace("{b}", `${fmtJumlah(availOf(moveFresh))} ${moveFresh.unit}${hasUom2(moveFresh) ? ` (≈ ${fmtJumlah(qtyInUom2(moveFresh))} ${uom2Of(moveFresh)})` : ""}`) : ""}
        footer={<><button className="btn-secondary" onClick={closeMove}>{S.cancelBtn}</button><AsyncButton className="btn-primary" onAction={saveMove}>{S.btnSaveTx}</AsyncButton></>}>
        <div className="space-y-3">
          <Field label={S.txTypeLbl}>
            <div className="flex gap-2">
              {(["in", "out"] as const).map((k) => (
                <button key={k} onClick={() => setMoveKind(k)} title={grGiTip(k === "in" ? "Penerimaan" : "Pengeluaran", locale)}
                  className={`flex-1 rounded-xl border px-3 py-2 text-sm font-medium ${moveKind === k ? "border-navy-700 bg-navy-700 text-white" : "border-steel-200 text-steel-600"}`}>
                  {k === "in" ? S.txIn : S.txOut}
                </button>
              ))}
            </div>
          </Field>
          {moveKind === "out" && moveBatches.length > 0 && (
            <div className="rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-600">
              <p className="font-semibold text-navy-900">{S.fifoTitle}</p>
              {moveBatches.map((b) => <p key={`${b.batch}-${b.date}`} className="font-mono">{b.batch} · {fmtJumlah(Number(b.qty))} · {fmtTanggal(b.date)}</p>)}
            </div>
          )}
          <FormGrid>
            <Field label={S.jumlahLbl}><NumInput min={1} className="input" value={moveQty} onChange={(e) => setMoveQty(e.target.value)} /></Field>
            {moveFresh && hasUom2(moveFresh) ? (
              <Field label={S.inputUnitLbl} hint={S.inputUnitHint.replace("{a}", moveFresh.unit).replace("{b}", `${fmtJumlah(convOf(moveFresh))} ${uom2Of(moveFresh)}`)}>
                <Select className="input" value={moveUom} onChange={(e) => setMoveUom(e.target.value)} aria-label={S.inputUnitAria}>
                  <option value="base">{S.optBase.replace("{n}", moveFresh.unit)}</option>
                  <option value="uom2">{S.optUom2.replace("{n}", uom2Of(moveFresh))}</option>
                </Select>
              </Field>
            ) : (
              <Field label={S.refLbl} hint={S.hintRef}>
                <input className="input font-mono" value={moveRef} onChange={(e) => setMoveRef(e.target.value)} />
              </Field>
            )}
          </FormGrid>
          {moveFresh && hasUom2(moveFresh) && (
            <Field label={S.refLbl} hint={S.hintRef}>
              <input className="input font-mono" value={moveRef} onChange={(e) => setMoveRef(e.target.value)} />
            </Field>
          )}
          {moveUseUom2 && moveFresh && moveRawQty > 0 && (
            <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700">
              {fmtJumlah(moveRawQty)} {uom2Of(moveFresh)} ÷ {fmtJumlah(convOf(moveFresh))} = {fmtJumlah(moveEffQty)} {moveFresh.unit} (tercatat dalam satuan utama)
            </p>
          )}
          {moveKind === "in" && (
            <FormGrid>
              <Field label={S.priceExLbl} hint={S.hintPriceEx}>
                <NumInput min={0} className="input" value={movePrice} onChange={(e) => setMovePrice(e.target.value)} placeholder={S.phPrice} />
              </Field>
              <Field label={S.taxLbl} hint={S.hintTax}>
                <NumInput min={0} className="input" value={moveTax} onChange={(e) => setMoveTax(e.target.value)} placeholder="0" />
              </Field>
            </FormGrid>
          )}
          {moveKind === "in" && (
            <Field label={S.supplierLbl} hint={S.hintSupplier}>
              <input className="input" value={moveSupplier} onChange={(e) => setMoveSupplier(e.target.value)} placeholder={S.phSupplier} />
            </Field>
          )}
          {moveKind === "in" && (
            <Field label="PO terkait (opsional)" hint="Pilih PO terbuka agar penerimaan terhubung ke PO. Kosong = dicatat tanpa PO.">
              <Select className="input" value={movePo} onChange={(e) => setMovePo(e.target.value)}>
                <option value="">Tanpa PO</option>
                {(data.purchaseOrders ?? [])
                  .filter((p) => ["Diajukan", "Disetujui", "Dikirim"].includes(String(p.status)))
                  .map((p) => <option key={String(p.id)} value={String(p.id)}>{String(p.id)} · {String(p.item ?? "-")} · {String(p.vendor ?? "-")}</option>)}
              </Select>
            </Field>
          )}
          <FormGrid>
            <Field label={S.purposeLbl} hint={S.hintPurpose}>
              {/* Revisi CTO 30 Des: pilih kapal dari master (tetap boleh ketik bebas,
                  mis. BUBUT) supaya barang keluar tersambung ke halaman kapal. */}
              <SearchSelect value={movePurpose} onChange={setMovePurpose} options={vesselPickOptions} placeholder={S.phPurpose} ariaLabel={S.purposeLbl} allowCustom />
            </Field>
            <Field label={S.picLbl} hint={S.hintPic}>
              <EntityPicker value={movePic} onChange={setMovePic} options={picOptions} placeholder={S.phPic} ariaLabel={S.picLbl} emptyText={locale === "en" ? "No matching employee." : "Tidak ada karyawan yang cocok."} allowCustom invalid={movePic.trim() !== "" && !isKnownEmployee(data.employees, movePic)} />
            </Field>
          </FormGrid>
          <Field label={S.batchLbl} hint={S.hintMoveBatch}>
            <input className="input font-mono" value={moveBatch} onChange={(e) => setMoveBatch(e.target.value)} placeholder={S.phBatch} />
          </Field>
        </div>
      </Modal>

      {/* Modal opname */}
      <Modal open={showOpname} onClose={() => setShowOpname(false)} title={S.opnameT} subtitle={S.opSub}
        footer={<><button className="btn-secondary" onClick={() => setShowOpname(false)}>{S.cancelBtn}</button><AsyncButton className="btn-primary" onAction={saveOpname}>{S.btnSaveOp}</AsyncButton></>}>
        <div className="space-y-3">
          <Field label={S.itemLbl}>
            <Select className="input" value={opItem} onChange={(e) => setOpItem(e.target.value)}>
              <option value="">{S.pickItem}</option>
              {inventory.map((i) => <option key={i.id} value={i.id}>{i.name} · stok {fmtJumlah(Number(i.stock))} {i.unit}</option>)}
            </Select>
          </Field>
          <Field label={S.countedLbl} hint={opTarget ? S.recordedHint.replace("{a}", fmtJumlah(Number(opTarget.stock))).replace("{b}", opTarget.unit) : undefined}>
            <NumInput min={0} className="input" value={opCount} onChange={(e) => setOpCount(e.target.value)} />
          </Field>
          <Field label={S.opReasonLbl} hint={S.opReasonHint}>
            <input className="input" maxLength={200} value={opReason} onChange={(e) => setOpReason(e.target.value)} placeholder={S.opReasonPh} />
          </Field>
          {opSelisih !== null && opSelisih !== 0 && (
            <p className="rounded-lg bg-blue-50 px-3 py-2 text-xs font-medium text-blue-700">
              {S.diffNote.replace("{a}", opSelisih > 0 ? "+" : "").replace("{b}", fmtJumlah(opSelisih))}
            </p>
          )}
        </div>
      </Modal>

      {/* Modal transfer gudang */}
      <Modal open={showTransfer} onClose={() => setShowTransfer(false)} title={S.btnTransfer} subtitle={S.trSub}
        footer={<><button className="btn-secondary" onClick={() => setShowTransfer(false)}>{S.cancelBtn}</button><AsyncButton className="btn-primary" onAction={saveTransfer}>{S.btnSaveTr}</AsyncButton></>}>
        <div className="space-y-3">
          <Field label={S.itemLbl}>
            <Select className="input" value={trItem} onChange={(e) => setTrItem(e.target.value)}>
              <option value="">{S.pickItem}</option>
              {inventory.map((i) => <option key={i.id} value={i.id}>{i.name} · {i.warehouse}</option>)}
            </Select>
          </Field>
          <FormGrid>
            <Field label={S.qtyTrLbl} hint={trTarget ? S.availHint.replace("{a}", fmtJumlah(Number(trTarget.stock))).replace("{b}", trTarget.unit) : undefined}>
              <NumInput min={1} className="input" value={trQty} onChange={(e) => setTrQty(e.target.value)} />
            </Field>
            <Field label={S.destLbl}>
              <Select className="input" value={trDest} onChange={(e) => setTrDest(e.target.value)}>
                <option value="">{S.pickWh}</option>
                {/* #93: gudang asal item tidak ditawarkan sebagai tujuan. */}
                {warehouses.filter((w) => w !== String(trTarget?.warehouse ?? "")).map((w) => <option key={w}>{w}</option>)}
              </Select>
            </Field>
          </FormGrid>
        </div>
      </Modal>

      {/* Modal retur ke vendor */}
      <Modal open={showRetur} onClose={() => setShowRetur(false)} title="Retur ke Vendor" subtitle="Kurangi stok + movement Retur + koreksi hutang terkait"
        footer={<><button className="btn-secondary" onClick={() => setShowRetur(false)}>{S.cancelBtn}</button><button className="btn-primary" onClick={saveRetur}>Simpan Retur</button></>}>
        <div className="space-y-3">
          <Field label={S.itemLbl}>
            <Select className="input" value={retItem} onChange={(e) => setRetItem(e.target.value)}>
              <option value="">{S.pickItem}</option>
              {inventory.map((i) => <option key={i.id} value={i.id}>{i.name} · stok {fmtJumlah(Number(i.stock))} {i.unit}</option>)}
            </Select>
          </Field>
          <FormGrid>
            <Field label={S.qtyTrLbl}>
              <NumInput min={1} className="input" value={retQty} onChange={(e) => setRetQty(e.target.value)} />
            </Field>

          </FormGrid>
          {(() => {
            const sel = inventory.find((i) => i.id === retItem);
            if (!sel || !hasUom2(sel)) return null;
            return (
              <Field label={S.inputUnitLbl} hint={S.inputUnitHint.replace("{a}", sel.unit).replace("{b}", `${fmtJumlah(convOf(sel))} ${uom2Of(sel)}`)}>
                <Select className="input" value={retUom} onChange={(e) => setRetUom(e.target.value)} aria-label={S.inputUnitAria}>
                  <option value="base">{S.optBase.replace("{n}", sel.unit)}</option>
                  <option value="uom2">{S.optUom2.replace("{n}", uom2Of(sel))}</option>
                </Select>
              </Field>
            );
          })()}
          <Field label="Alasan retur" hint="Wajib diisi, dicatat di movement + log koreksi hutang">
            <input className="input" value={retReason} onChange={(e) => setRetReason(e.target.value)} placeholder="Cth: barang cacat / salah kirim" />
          </Field>
        </div>
      </Modal>

      {/* Modal reservasi */}
      <Modal open={reservTarget !== null} onClose={() => setReservTarget(null)} title={S.reservTitle.replace("{n}", reservTarget?.name ?? "")}
        subtitle={reservTarget ? S.tersediaSub.replace("{a}", fmtJumlah(availOf(inventory.find((i) => i.id === reservTarget.id) ?? reservTarget))).replace("{b}", reservTarget.unit) : ""}
        footer={<><button className="btn-secondary" onClick={() => setReservTarget(null)}>{S.cancelBtn}</button><button className="btn-primary" onClick={saveReservasi}>{S.btnSaveReserv}</button></>}>
        <div className="space-y-3">
          <Field label={S.proyekLbl}>
            <Select className="input" value={reservProject} onChange={(e) => setReservProject(e.target.value)}>
              <option value="">{S.pickProject}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.id} - {p.vessel}</option>)}
            </Select>
          </Field>
          <Field label={S.reservQtyLbl}><NumInput min={1} className="input" value={reservQtyInput} onChange={(e) => setReservQtyInput(e.target.value)} /></Field>
        </div>
      </Modal>

      {/* Modal pick list */}
      <Modal open={showPick} onClose={() => setShowPick(false)} title={S.pickTitle} subtitle={S.pickSub}
        wide footer={<><button className="btn-secondary" onClick={() => setShowPick(false)}>{S.cancelBtn}</button><button className="btn-primary" onClick={savePick}>{S.btnPickGo}</button></>}>
        <div className="space-y-3">
          <Field label={S.proyekLbl}>
            <Select className="input" value={pickProject} onChange={(e) => {
              setPickProject(e.target.value);
              const rows = inventory.filter((i) => reservedOf(i).some((r) => r.project === e.target.value));
              setPickSel(rows.map((i) => i.id));
              const q0: Record<string, string> = {};
              for (const i of rows) {
                const res = reservedOf(i).find((r) => r.project === e.target.value);
                q0[i.id] = String(Number(res?.qty ?? 0));
              }
              setPickQty(q0);
              setPickFail([]);
            }}>
              <option value="">{S.pickProject}</option>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.id} - {p.vessel}</option>)}
            </Select>
          </Field>
          {pickProject && pickItems.length === 0 && <EmptyState title={S.pickEmptyT} subtitle={S.pickEmptyS.replace("{n}", pickProject)} />}
          {pickItems.map((i) => {
            const res = reservedOf(i).find((r) => r.project === pickProject);
            const checked = pickSel.includes(i.id);
            return (
              <div key={i.id} className="flex items-center gap-3 rounded-xl border border-steel-200 px-3 py-2 text-sm">
                <input type="checkbox" checked={checked} onChange={(e) => setPickSel((s) => (e.target.checked ? [...s, i.id] : s.filter((x) => x !== i.id)))} aria-label={S.takeAria.replace("{n}", i.name)} />
                <span className="min-w-0 flex-1 truncate font-medium text-navy-900" title={String(i.name)}>{i.name}</span>
                <span className="shrink-0 text-xs text-steel-500">reservasi {fmtJumlah(Number(res?.qty ?? 0))} · stok {fmtJumlah(Number(i.stock))} {i.unit}</span>
                <NumInput min={0} className="input w-24 !py-1.5 text-xs" value={pickQty[i.id] ?? ""} onChange={(e) => setPickQty((m) => ({ ...m, [i.id]: e.target.value }))} aria-label={`Qty pick ${i.name}`} />
              </div>
            );
          })}
          {pickFail.length > 0 && (
            <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              <p className="font-semibold">Gagal pick ({pickFail.length}):</p>
              {pickFail.map((f, idx) => <p key={idx}>• {f}</p>)}
            </div>
          )}
        </div>
      </Modal>

      {/* Modal label QR */}
      <Modal open={labelItem !== null} onClose={() => setLabelItem(null)} title={S.labelTitle.replace("{n}", labelItem?.name ?? "")} subtitle={labelItem ? `${labelItem.id} · ${labelItem.sku}` : ""}
        footer={<><button className="btn-secondary" onClick={() => setLabelItem(null)}>{S.closeBtn}</button><button className="btn-primary" onClick={() => window.print()}><Printer className="h-4 w-4" /> {S.printBtn}</button></>}>
        {labelItem && (
          <div id="label-print" className="rounded-xl border border-steel-200 p-4 text-center">
            <p className="text-sm font-bold text-navy-900">{labelItem.name}</p>
            <p className="font-mono text-xs text-steel-500">{labelItem.sku}</p>
            <p className="font-mono text-xs text-steel-500">{rackText(labelItem)}{binOf(labelItem) ? ` · Bin ${binOf(labelItem)}` : ""}</p>
            <div className="mt-3 flex justify-center" title={S.qrTitle}>
              <QRCodeSVG value={qrPayloadOf(labelItem) || String(labelItem.id)} size={140} level="M" />
            </div>
            <p className="mt-1 font-mono text-[11px] text-steel-500" title={S.qrTitle}>QR: {qrPayloadOf(labelItem)}</p>
            <p className="mt-1 text-[11px] text-steel-400">Pindai QR untuk buka detail material</p>
          </div>
        )}
      </Modal>

      {/* Modal detail */}
      <Modal open={detail !== null} onClose={() => setDetail(null)} title={freshDetail?.name ?? ""} subtitle={freshDetail ? `${freshDetail.id} · ${freshDetail.sku}` : ""}>
        {freshDetail && (
          <dl className="dl-div text-sm">
            {freshDetail.photoUrl ? (
              <SecureImg src={String(freshDetail.photoUrl)} alt={String(freshDetail.name)} name={String(freshDetail.name)} className="h-32 w-full rounded-xl border border-steel-200 object-cover" />
            ) : (
              <SecureImg src="" alt={String(freshDetail.name)} name={String(freshDetail.name)} className="h-16 w-16 rounded-full" />
            )}
            {([
              [S.catLbl, freshDetail.category],
              [S.dlWh, rackText(freshDetail)],
              [S.binLbl, binOf(freshDetail) || "-"],
              [S.dlQr, qrPayloadOf(freshDetail)],
              [S.stockLbl, `${fmtJumlah(Number(freshDetail.stock))} ${freshDetail.unit}${hasConversion(freshDetail) ? ` (≈ ${fmtJumlah(qtyInUom2(freshDetail))} ${uom2Of(freshDetail)} · ${formatUnitConversion(String(freshDetail.unit), unitConversionOf(freshDetail), locale)})` : ""}`],
              [S.dlAvail, `${fmtJumlah(availOf(freshDetail))} ${freshDetail.unit}`],
              [S.dlReserv, reservedOf(freshDetail).length > 0 ? reservedOf(freshDetail).map((r) => `${r.project} × ${fmtJumlah(Number(r.qty))}`).join("; ") : "-"],
              [S.volLbl, fmtJumlah(Number(freshDetail.volume ?? 0))],
              [S.dlMinGlobal, fmtJumlah(Number(freshDetail.minStock))],
              [S.dlMinWh.replace("{n}", freshDetail.warehouse), fmtJumlah(minWhOf(freshDetail))],
              [S.batchLbl, freshDetail.batch ? String(freshDetail.batch) : "-"],
              [S.abcLbl, abc[freshDetail.id] ?? "-"],
              [S.dlCost, fmtRupiah(Number(freshDetail.cost))],
              [S.dlAvg, Number(freshDetail.avgCost) > 0 ? fmtRupiah(Number(freshDetail.avgCost)) : "- (pakai harga master)"],
              [S.dlTotal, fmtRupiah(Number(freshDetail.stock) * effCost(freshDetail))],
            ] as [string, string][]).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4"><dt className="text-steel-500">{k}</dt><dd className="font-medium text-navy-900 text-right">{v}</dd></div>
            ))}
            <div className="rounded-xl bg-steel-50 px-3 py-2">
              <p className="flex items-center gap-1.5 text-xs font-semibold text-navy-900"><History className="h-3.5 w-3.5" /> {S.histTitle}</p>
              {auditOf(freshDetail).length === 0 && <p className="mt-1 text-xs text-steel-400">{S.histEmpty}</p>}
              {auditOf(freshDetail).map((m) => (
                <p key={m.id} className="mt-1 flex items-center justify-between gap-2 text-xs text-steel-600">
                  <span className="truncate">{fmtTanggal(m.date)} · <Badge tone={moveTone(m.type, m.tone)}>{moveLabel(m.type)}</Badge> {fmtJumlah(Number(m.qty))}</span>
                  <span className="shrink-0 font-mono">{m.by}</span>
                </p>
              ))}
            </div>
            <Link to={`/inventori/bom/${freshDetail.id}`} className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-ocean-600 hover:underline">{S.openBomPage}</Link>
          </dl>
        )}
      </Modal>

      {showScan && (
        <ScanModal
          onClose={() => setShowScan(false)}
          onDetect={(v) => { setQ(v); setShowScan(false); toast(S.scanResult.replace("{n}", v)); }}
        />
      )}

      {/* ==== MODAL CRUD GUDANG ==== */}
      <Modal
        open={showWh}
        onClose={closeWh}
        title={
          whEditing
            ? (locale === "en" ? `Edit warehouse - ${whForm.name}` : `Ubah Gudang - ${whForm.name}`)
            : (locale === "en" ? "New warehouse" : "Tambah Gudang")
        }
        subtitle={
          locale === "en"
            ? "Name is the key: inventory and movements reference warehouses by name."
            : "Nama adalah kunci: item dan mutasi menunjuk gudang berdasarkan nama."
        }
        footer={
          <>
            <button className="btn-secondary" onClick={closeWh}>{locale === "en" ? "Cancel" : "Batal"}</button>
            <AsyncButton className="btn-primary" onAction={saveWh}>
              {locale === "en" ? "Save" : "Simpan"}
            </AsyncButton>
          </>
        }
      >
        <div className="space-y-3">
          <FormGrid>
            <Field label={locale === "en" ? "Name" : "Nama Gudang"}>
              <input
                className="input"
                value={whForm.name}
                placeholder="Gudang Baja A"
                onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
              />
            </Field>
            <Field label={locale === "en" ? "Type" : "Jenis Barang"}>
              <Select
                className="input"
                value={whForm.type}
                onChange={(e) => setWhForm({ ...whForm, type: e.target.value })}
              >
                <option value="">{locale === "en" ? "-- pick --" : "-- pilih --"}</option>
                {WAREHOUSE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
              </Select>
            </Field>
            <Field
              label={locale === "en" ? "Capacity (mixed units)" : "Kapasitas (satuan tercampur)"}
              hint={
                locale === "en"
                  ? "Leave 0 for no limit. Used only for the utilisation bar."
                  : "Isi 0 bila tanpa batas. Dipakai hanya untuk bar utilisasi."
              }
            >
              <NumInput
                min={0}
                className="input"
                value={whForm.capacity}
                placeholder="0"
                onChange={(e) => setWhForm({ ...whForm, capacity: e.target.value })}
              />
            </Field>
            <Field label={locale === "en" ? "Location" : "Lokasi"}>
              <input
                className="input"
                value={whForm.lokasi}
                placeholder="Area A - Dek Kiri"
                onChange={(e) => setWhForm({ ...whForm, lokasi: e.target.value })}
              />
            </Field>
            <Field label={locale === "en" ? "Person in charge" : "Penanggung Jawab"}>
              <EntityPicker
                value={whForm.pic}
                onChange={(v) => setWhForm({ ...whForm, pic: v })}
                options={picOptions}
                placeholder="Agus Setiawan"
                ariaLabel={locale === "en" ? "Person in charge" : "Penanggung jawab"}
                emptyText={locale === "en" ? "No matching employee." : "Tidak ada karyawan yang cocok."}
                allowCustom
                invalid={whForm.pic.trim() !== "" && !isKnownEmployee(data.employees, whForm.pic)}
              />
            </Field>
            <Field label={locale === "en" ? "Status" : "Status"}>
              <label className="flex h-10 items-center gap-2 text-sm text-navy-900">
                <input
                  type="checkbox"
                  checked={whForm.aktif}
                  onChange={(e) => setWhForm({ ...whForm, aktif: e.target.checked })}
                />
                {locale === "en" ? "Active" : "Aktif"}
              </label>
            </Field>
          </FormGrid>
          <p className="rounded-lg bg-steel-50 px-3 py-2 text-xs text-steel-500">
            {locale === "en"
              ? "Changing the name does not move stored items. Items keep their own warehouse field; move them with Transfer first if you need to rename."
              : "Mengubah nama tidak memindahkan barang tersimpan. Item tetap pada kolom gudangnya; pindahkan lewat Transfer bila perlu mengganti nama."}
          </p>
        </div>
      </Modal>

      <ConfirmModal
        open={delWh !== null}
        title={delWh ? (locale === "en" ? `Delete warehouse ${delWh.name}?` : `Hapus gudang ${delWh.name}?`) : ""}
        desc={(() => {
          if (!delWh) return "";
          const name = String(delWh.name ?? "");
          const items = inventory.filter((i) => sameName(i.warehouse, name));
          const moves = movements.filter((m) => {
            const f = movementFlow(m);
            return sameName(f.from.replace(/^Supplier:\s*/i, ""), name) || sameName(f.to, name);
          });
          if (items.length > 0 || moves.length > 0) {
            return locale === "en"
              ? `Blocked: ${items.length} item(s) and ${moves.length} movement(s) still point at this warehouse. Deactivate it instead so history stays intact.`
              : `Diblokir: masih ada ${items.length} item dan ${moves.length} mutasi yang menunjuk gudang ini. Nonaktifkan saja agar riwayat tetap utuh.`;
          }
          return locale === "en"
            ? "The warehouse record will be permanently deleted."
            : "Data gudang akan dihapus permanen.";
        })()}
        confirmLabel={locale === "en" ? "Delete" : "Hapus"}
        danger
        confirmDisabled={(() => {
          if (!delWh) return true;
          const name = String(delWh.name ?? "");
          return (
            inventory.some((i) => sameName(i.warehouse, name))
            || movements.some((m) => {
              const f = movementFlow(m);
              return sameName(f.from.replace(/^Supplier:\s*/i, ""), name) || sameName(f.to, name);
            })
          );
        })()}
        onCancel={() => setDelWh(null)}
        onConfirm={confirmDelWh}
      />

      <ConfirmModal
        open={delInv !== null}
        title={delInv ? (locale === "en" ? `Delete item ${delInv.id}?` : `Hapus item ${delInv.id}?`) : ""}
        desc={(() => {
          if (!delInv) return "";
          const used = findUsages(data, "inventory", String(delInv.id));
          const base = locale === "en"
            ? `Item ${delInv.name} (${delInv.sku ?? delInv.id}) will be permanently deleted.`
            : `Item ${delInv.name} (${delInv.sku ?? delInv.id}) akan dihapus permanen.`;
          return used.length > 0
            ? (locale === "en" ? `${base} Used in: ${used.join(", ")}. Deletion blocked.` : `${base} Dipakai di: ${used.join(", ")}. Penghapusan diblokir.`)
            : base;
        })()}
        confirmLabel={delInv && findUsages(data, "inventory", String(delInv.id)).length > 0
          ? (locale === "en" ? "Blocked - still in use" : "Diblokir - masih dipakai")
          : (locale === "en" ? "Delete" : "Hapus")}
        danger
        confirmDisabled={delInv ? findUsages(data, "inventory", String(delInv.id)).length > 0 : false}
        onCancel={() => setDelInv(null)}
        onConfirm={async () => {
          if (!delInv) return;
          const usedBy = findUsages(data, "inventory", String(delInv.id));
          if (usedBy.length > 0) { toast(locale === "en" ? `Delete blocked - used in: ${usedBy.join(", ")}` : `Hapus diblokir - dipakai di: ${usedBy.join(", ")}`, "info"); return; }
          try {
            await remove("inventory", String(delInv.id));
            log("menghapus item inventori", `${delInv.id} · ${delInv.name}`, "Inventori");
            toast(locale === "en" ? `Item ${delInv.id} deleted` : `Item ${delInv.id} dihapus`);
          } catch (e) { toast(e instanceof Error ? e.message : S.saveFail, "info"); }
          setDelInv(null);
        }}
      />

      {/* Modal ubah movement: metadata saja (tanggal/referensi/supplier/purpose/PIC).
          Qty/tipe/item dikunci agar stok tak perlu dikoreksi. */}
      <Modal open={moveEdit !== null} onClose={() => setMoveEdit(null)}
        title={moveEdit ? (locale === "en" ? `Edit movement ${moveEdit.id}` : `Ubah movement ${moveEdit.id}`) : ""}
        subtitle={locale === "en" ? "Info only - stock is NOT recalculated" : "Info saja - stok TIDAK dihitung ulang"}
        footer={<><button className="btn-secondary" onClick={() => setMoveEdit(null)}>{S.cancelBtn}</button><AsyncButton className="btn-primary" onAction={saveMoveEdit}>{S.saveBtn}</AsyncButton></>}>
        <div className="space-y-3">
          <FormGrid>
            <Field label={S.dateLbl} required><input type="date" className="input" value={moveEditForm.date} onChange={(e) => setMoveEditForm((f) => ({ ...f, date: e.target.value }))} /></Field>
            <Field label={S.refLbl}><input className="input font-mono" value={moveEditForm.by} onChange={(e) => setMoveEditForm((f) => ({ ...f, by: e.target.value }))} /></Field>
            <Field label={S.supplierLbl}><input className="input" value={moveEditForm.supplier} onChange={(e) => setMoveEditForm((f) => ({ ...f, supplier: e.target.value }))} /></Field>
            <Field label={S.picLbl}><EntityPicker value={moveEditForm.pic} onChange={(v) => setMoveEditForm((f) => ({ ...f, pic: v }))} options={picOptions} ariaLabel={S.picLbl} emptyText={locale === "en" ? "No matching employee." : "Tidak ada karyawan yang cocok."} allowCustom invalid={moveEditForm.pic.trim() !== "" && !isKnownEmployee(data.employees, moveEditForm.pic)} /></Field>
          </FormGrid>
          <Field label={S.purposeLbl}><input className="input" value={moveEditForm.purpose} onChange={(e) => setMoveEditForm((f) => ({ ...f, purpose: e.target.value }))} /></Field>
        </div>
      </Modal>

      <ConfirmModal
        open={delMove !== null}
        title={delMove ? (locale === "en" ? `Delete movement ${delMove.id}?` : `Hapus movement ${delMove.id}?`) : ""}
        desc={delMove ? (locale === "en"
          ? `Record ${moveLabel(String(delMove.type ?? ""))} ${String(delMove.item ?? "")} x ${fmtJumlah(Number(delMove.qty ?? 0))} (${String(delMove.by ?? "")}) will be deleted. STOCK IS NOT ADJUSTED - use Opname if stock needs correction.`
          : `Catatan ${moveLabel(String(delMove.type ?? ""))} ${String(delMove.item ?? "")} x ${fmtJumlah(Number(delMove.qty ?? 0))} (${String(delMove.by ?? "")}) akan dihapus. STOK TIDAK DIKOREKSI - gunakan Opname bila stok perlu disesuaikan.`) : ""}
        confirmLabel={locale === "en" ? "Delete without stock correction" : "Hapus tanpa koreksi stok"}
        danger
        onCancel={() => setDelMove(null)}
        onConfirm={async () => {
          if (!delMove) return;
          const mid = String(delMove.id);
          const summary = `${moveLabel(String(delMove.type ?? ""))} ${String(delMove.item ?? "")} x ${fmtJumlah(Number(delMove.qty ?? 0))}`;
          try {
            await remove("movements", mid);
            log("menghapus movement (tanpa koreksi stok)", `${mid} · ${summary}`, "Inventori");
            toast(locale === "en"
              ? `Movement ${mid} deleted - STOCK NOT adjusted. Use Opname if correction is needed.`
              : `Movement ${mid} dihapus - STOK TIDAK diubah. Gunakan Opname bila perlu koreksi.`, "info");
          } catch (e) { toast(e instanceof Error ? e.message : S.saveFail, "info"); }
          setDelMove(null);
        }}
      />

      {/* Modal ubah DO terbit */}
      <Modal open={doEdit !== null} onClose={() => setDoEdit(null)}
        title={doEdit ? (locale === "en" ? `Edit DO ${String(doEdit.sbRef ?? doEdit.id)}` : `Ubah DO ${String(doEdit.sbRef ?? doEdit.id)}`) : ""}
        subtitle={locale === "en" ? "Number stays the same" : "Nomor DO tetap sama"}
        wide footer={<><button className="btn-secondary" onClick={() => setDoEdit(null)}>{S.cancelBtn}</button><AsyncButton className="btn-primary" onAction={saveDoEdit}>{S.saveBtn}</AsyncButton></>}>
        <div className="space-y-3">
          <FormGrid>
            <Field label={S.dateLbl}><input type="date" className="input" value={doEditForm.date} onChange={(e) => setDoEditForm((f) => ({ ...f, date: e.target.value }))} /></Field>
            <Field label={S.fDest} required><input className="input" value={doEditForm.to} onChange={(e) => setDoEditForm((f) => ({ ...f, to: e.target.value }))} /></Field>
            <Field label={S.driverLbl}><input className="input" value={doEditForm.driver} onChange={(e) => setDoEditForm((f) => ({ ...f, driver: e.target.value }))} /></Field>
            <Field label={S.linkedSjLbl}><Select className="input" value={doEditForm.sjId} onChange={(e) => setDoEditForm((f) => ({ ...f, sjId: e.target.value }))}>
              <option value="">{S.noSj}</option>
              {sjDocs.map((d) => <option key={String(d.id)} value={String(d.id)}>{String(d.sbRef || d.id)} · {String(d.title)}</option>)}
            </Select></Field>
          </FormGrid>
          {doEditForm.items.map((it, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-2">
              <input className="input col-span-8" placeholder={S.itemPh.replace("{n}", String(idx + 1))} value={it.name} onChange={(e) => setDoEditForm((f) => ({ ...f, items: f.items.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)) }))} />
              <input className="input col-span-3" placeholder={S.jumlahLbl} value={it.qty} onChange={(e) => setDoEditForm((f) => ({ ...f, items: f.items.map((x, i) => (i === idx ? { ...x, qty: e.target.value } : x)) }))} />
              <button className="btn-secondary col-span-1 text-xs" aria-label={S.delSjRow.replace("{n}", String(idx + 1))} onClick={() => setDoEditForm((f) => ({ ...f, items: f.items.filter((_, i) => i !== idx) }))}>×</button>
            </div>
          ))}
          <button className="btn-secondary text-xs" onClick={() => setDoEditForm((f) => ({ ...f, items: [...f.items, { name: "", qty: "" }] }))}>{S.addRow}</button>
        </div>
      </Modal>

      <ConfirmModal
        open={delDo !== null}
        title={delDo ? (locale === "en" ? `Cancel DO ${String(delDo.sbRef ?? delDo.id)}?` : `Batalkan DO ${String(delDo.sbRef ?? delDo.id)}?`) : ""}
        desc={delDo ? (locale === "en"
          ? `DO ${String(delDo.sbRef ?? delDo.id)} (${String(delDo.title ?? "")}) will be cancelled. Linked reservations, if any, will be released back.`
          : `DO ${String(delDo.sbRef ?? delDo.id)} (${String(delDo.title ?? "")}) akan dibatalkan. Reservasi yang merujuk DO ini, bila ada, akan dikembalikan.`) : ""}
        confirmLabel={locale === "en" ? "Cancel DO" : "Batalkan DO"}
        danger
        onCancel={() => setDelDo(null)}
        onConfirm={async () => {
          if (!delDo) return;
          const doId = String(delDo.id);
          const doRef = String(delDo.sbRef ?? "");
          try {
            /* Kembalikan reservasi yang merujuk DO ini (pembuatan DO tidak
               menyentuh stok, jadi pembatalan pun tidak menyentuh stok). */
            let released = 0;
            for (const it of inventory) {
              const cur = reservedOf(it);
              if (!cur.some((r) => r.project === doId || (doRef !== "" && r.project === doRef))) continue;
              const next = cur.filter((r) => r.project !== doId && (doRef === "" || r.project !== doRef));
              await update("inventory", it.id, { reserved: next });
              released += cur.length - next.length;
            }
            await remove("documents", doId);
            log("membatalkan delivery order", `${doRef || doId} · reservasi kembali: ${released}`, "Inventori");
            toast(locale === "en"
              ? `DO ${doRef || doId} cancelled${released > 0 ? ` - ${released} reservation(s) released` : " - no linked reservations"}`
              : `DO ${doRef || doId} dibatalkan${released > 0 ? ` - ${released} reservasi dikembalikan` : " - tanpa reservasi terkait"}`);
          } catch (e) { toast(e instanceof Error ? e.message : S.saveFail, "info"); }
          setDelDo(null);
        }}
      />
    </div>
  );
}
