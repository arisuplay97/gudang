import { useState, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import { useAuth } from "@/lib/auth-context";
import { apiFetch } from "@/lib/api";
import { formatNumber, formatDate, cn } from "@/lib/utils";
import {
  Boxes,
  PackageCheck,
  ShieldAlert,
  Wrench,
  ScanBarcode,
  Clock,
  ChevronRight,
  Search,
  Bell,
  Camera,
  RotateCcw,
  Truck,
  Plus,
  ArrowUpRight,
  Layers,
  MapPin,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import NotificationCenter from "@/components/notification-center";
import { MobileCameraModal } from "@/components/mobile/mobile-camera-modal";
import {
  IconCekStok,
  IconTerimaBarang,
  IconLacakKiriman,
  IconScanBarcode,
  IconCatatPasang,
  IconReturMaterial,
  IconPetaGis,
} from "@/components/mobile/mobile-feature-icons";

import { stockStatus, type BranchStockRow } from "@/lib/branch-stock";
import { countdown, initialFilters, percent, summarize, useAnalytics } from "@/components/dashboard/data";

interface Shipment {
  id: number;
  referenceNo: string;
  transactionDate: string;
  totalUnits: number;
  receivedUnits: number;
  receiptStatus: "PENDING" | "PARTIAL" | "COMPLETED";
}

export function MobileBranchHome() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [cameraOpen, setCameraOpen] = useState(false);

  // Queries
  const { data: branchStocksData } = useQuery<{ data: BranchStockRow[] } | BranchStockRow[]>({
    queryKey: ["branch-stocks", user?.branchId],
    queryFn: () => {
      const url = user?.branchId
        ? `/api/branch-stocks?branchId=${user.branchId}`
        : "/api/branch-stocks";
      return apiFetch<{ data: BranchStockRow[] } | BranchStockRow[]>(url);
    },
    refetchInterval: 30_000,
  });

  const { data, isError: analyticsError } = useAnalytics(initialFilters);
  const summary = summarize(data?.progress ?? []);
  const received = summary.total - summary.counts[0];
  const installedPercent = percent(summary.installed, received);

  const { data: shipmentsData } = useQuery<{ data: Shipment[] } | Shipment[]>({
    queryKey: ["branch-shipments"],
    queryFn: () => apiFetch<{ data: Shipment[] } | Shipment[]>("/api/branch/shipments"),
  });

  const allStocks: BranchStockRow[] = useMemo(() => {
    if (Array.isArray(branchStocksData)) return branchStocksData;
    return branchStocksData?.data || [];
  }, [branchStocksData]);

  const shipments: Shipment[] = useMemo(() => {
    if (Array.isArray(shipmentsData)) return shipmentsData;
    return shipmentsData?.data || [];
  }, [shipmentsData]);

  // Statistics
  const stockStats = useMemo(() => {
    let totalUnits = 0;
    let physical = 0;
    let reserved = 0;
    let safeCount = 0;
    let lowCount = 0;
    let outCount = 0;

    for (const item of allStocks) {
      totalUnits += item.availableQuantity;
      physical += item.quantity;
      reserved += item.reservedForReturn;
      const status = stockStatus(item);
      if (status === "out") outCount++;
      else if (status === "low") lowCount++;
      else safeCount++;
    }

    const totalItems = allStocks.length || 1;
    const safePercent = Math.round((safeCount / totalItems) * 100);

    return { physical, reserved, totalUnits, safeCount, lowCount, outCount, totalItems: allStocks.length, safePercent };
  }, [allStocks]);

  const pendingShipments = shipments.filter((s) => s.receiptStatus !== "COMPLETED");

  const initials = user?.fullName
    ? user.fullName
        .split(" ")
        .map((n) => n[0])
        .slice(0, 2)
        .join("")
        .toUpperCase()
    : "CB";

  const firstName = user?.fullName?.split(" ")[0] || "Petugas";
  const branchName = user?.branchName || "Cabang";

  // Tim lapangan diambil dari daftar teknisi sebenarnya
  const { data: techniciansData } = useQuery<{ id: number; fullName: string; username: string }[]>({
    queryKey: ["technicians-list"],
    queryFn: () => apiFetch<{ id: number; fullName: string; username: string }[]>("/api/users/technicians"),
  });
  const technicians = (techniciansData ?? []).map((t) => {
    const name = t.fullName || t.username;
    return { id: t.id, name: name.split(" ")[0], avatar: name.charAt(0).toUpperCase() };
  });

  return (
    <div className="space-y-5 pb-6">
      {/* ── 1. Ringkasan stok cabang (identitas & notifikasi sudah ada di header aplikasi) ── */}
      <div className="px-5 pt-4">
        <div className="rounded-2xl bg-card p-5 shadow-[var(--surface-shadow)]">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13px] text-muted-foreground">Stok aksesoris tersedia</span>
            <span className="truncate text-[12px] text-muted-foreground">{branchName}</span>
          </div>

          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-[40px] font-semibold leading-none tracking-tight text-foreground tabular-nums">
              {formatNumber(stockStats.totalUnits)}
            </span>
            <span className="text-[13px] text-muted-foreground">unit</span>
          </div>

          <p className="mt-2 text-xs tabular-nums text-muted-foreground">
            Stok fisik {formatNumber(stockStats.physical)} · Cadangan retur {formatNumber(stockStats.reserved)}
          </p>
          <div className="mt-5 grid grid-cols-3 gap-3">
            {[
              { value: stockStats.safeCount, label: "Aman", dot: "bg-emerald-500" },
              { value: stockStats.lowCount, label: "Menipis", dot: "bg-amber-500" },
              { value: pendingShipments.length, label: "SJ aktif", dot: "bg-primary" },
            ].map((m) => (
              <div key={m.label}>
                <p className="text-[19px] font-semibold leading-tight text-foreground tabular-nums">{m.value}</p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
                  <span className={`h-1.5 w-1.5 rounded-full ${m.dot}`} />
                  {m.label}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {(analyticsError || summary.waiting > 0 || !!data?.returns.units) && (
        <section className="space-y-2 px-5 text-xs">
          <h2 className="text-sm font-semibold">Perlu tindakan</h2>
          {analyticsError && <p role="alert">Pengingat belum termuat. Periksa pemasangan dan retur.</p>}
          {summary.waiting > 0 && (
            <button onClick={() => navigate("/cabang/pemasangan")} className="flex w-full items-center justify-between gap-3 rounded-xl border bg-card p-3 text-left">
              <span>
                <b className="block">{summary.waiting} unit belum dipasang</b>
                <span className="mt-1 block text-muted-foreground">Wajib dipasang dalam 7 hari sejak diterima.</span>
              </span>
              <b className={summary.late ? "text-destructive" : "text-primary"}>
                {summary.late ? `${summary.late} unit telat` : countdown(summary.nextDeadline)}
              </b>
            </button>
          )}
          {!!data?.returns.units && (
            <button onClick={() => navigate("/transaksi/retur")} className="flex w-full items-center justify-between gap-3 rounded-xl border bg-card p-3 text-left">
              <span>
                <b className="block">{data.returns.units} unit wajib diretur</b>
                <span className="mt-1 block text-muted-foreground">Kembalikan dalam 7 hari setelah verifikasi SPI.</span>
              </span>
              <b className={data.returns.due && Date.parse(data.returns.due) < Date.now() ? "text-destructive" : "text-primary"}>
                {countdown(data.returns.due) || "Retur"}
              </b>
            </button>
          )}
        </section>
      )}

      <div className="px-5 space-y-3">
        <div className="flex items-center justify-between px-0.5">
          <p className="text-[15px] font-semibold tracking-tight text-foreground">
            Layanan utama
          </p>
          <span className="text-[11px] font-medium text-slate-400">Operasional Cabang</span>
        </div>

        {/* 6 Core Functional Modules (3x2 Grid matching reference image) */}
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          {/* 1. Cek Stok */}
          <button
            onClick={() => navigate("/cabang/stok-material")}
            className="flex flex-col items-center justify-center p-3 rounded-2xl bg-card shadow-[var(--surface-shadow)] active:scale-95 transition-all aspect-square text-center group"
          >
            <div className="w-13 h-13 rounded-full bg-transparent flex items-center justify-center mb-1.5 transition-transform group-hover:scale-105">
              <IconCekStok className="w-10 h-10" />
            </div>
            <span className="text-[11px] font-semibold text-foreground tracking-tight leading-tight">
              Cek Stok
            </span>
          </button>

          {/* 2. Terima SJ */}
          <button
            onClick={() => navigate("/cabang/receive")}
            className="flex flex-col items-center justify-center p-3 rounded-2xl bg-card shadow-[var(--surface-shadow)] active:scale-95 transition-all aspect-square text-center group"
          >
            <div className="w-13 h-13 rounded-full bg-transparent flex items-center justify-center mb-1.5 transition-transform group-hover:scale-105">
              <IconTerimaBarang className="w-10 h-10" />
            </div>
            <span className="text-[11px] font-semibold text-foreground tracking-tight leading-tight">
              Terima SJ
            </span>
          </button>

          {/* 3. Lacak Kiriman */}
          <button
            onClick={() => navigate("/cabang/tracking")}
            className="flex flex-col items-center justify-center p-3 rounded-2xl bg-card shadow-[var(--surface-shadow)] active:scale-95 transition-all aspect-square text-center group"
          >
            <div className="w-13 h-13 rounded-full bg-transparent flex items-center justify-center mb-1.5 transition-transform group-hover:scale-105">
              <IconLacakKiriman className="w-10 h-10" />
            </div>
            <span className="text-[11px] font-semibold text-foreground tracking-tight leading-tight">
              Lacak Kiriman
            </span>
          </button>

          {/* 4. Scan Barcode */}
          <button
            onClick={() => setCameraOpen(true)}
            className="flex flex-col items-center justify-center p-3 rounded-2xl bg-card shadow-[var(--surface-shadow)] active:scale-95 transition-all aspect-square text-center group"
          >
            <div className="w-13 h-13 rounded-full bg-transparent flex items-center justify-center mb-1.5 transition-transform group-hover:scale-105">
              <IconScanBarcode className="w-10 h-10" />
            </div>
            <span className="text-[11px] font-semibold text-foreground tracking-tight leading-tight">
              Scan Barcode
            </span>
          </button>

          {/* 5. Catat Pasang */}
          <button
            onClick={() => navigate("/cabang/pemasangan")}
            className="flex flex-col items-center justify-center p-3 rounded-2xl bg-card shadow-[var(--surface-shadow)] active:scale-95 transition-all aspect-square text-center group"
          >
            <div className="w-13 h-13 rounded-full bg-transparent flex items-center justify-center mb-1.5 transition-transform group-hover:scale-105">
              <IconCatatPasang className="w-10 h-10" />
            </div>
            <span className="text-[11px] font-semibold text-foreground tracking-tight leading-tight">
              Catat Pasang
            </span>
          </button>

          {/* 6. Retur Material */}
          <button
            onClick={() => navigate("/transaksi/retur")}
            className="flex flex-col items-center justify-center p-3 rounded-2xl bg-card shadow-[var(--surface-shadow)] active:scale-95 transition-all aspect-square text-center group"
          >
            <div className="w-13 h-13 rounded-full bg-transparent flex items-center justify-center mb-1.5 transition-transform group-hover:scale-105">
              <IconReturMaterial className="w-10 h-10" />
            </div>
            <span className="text-[11px] font-semibold text-foreground tracking-tight leading-tight">
              Retur Material
            </span>
          </button>
        </div>

        {/* 7. Dedicated Titik GIS Interactive Hero Card */}
        <button
          onClick={() => navigate("/cabang/tracking?view=map")}
          className="w-full p-4 rounded-[24px] bg-white dark:bg-slate-900 shadow-[0_4px_16px_rgba(0,0,0,0.03)] active:scale-[0.99] transition-all flex items-center justify-between group text-left"
        >
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-transparent flex items-center justify-center shrink-0 transition-transform group-hover:scale-105">
              <IconPetaGis className="w-9 h-9" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-slate-900 dark:text-white">
                  Peta Titik Pemasangan GIS
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 font-semibold text-[9px]">
                  Aktif
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Lihat sebaran titik koordinat & meter air terpasang di lapangan
              </p>
            </div>
          </div>
          <div className="w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 group-hover:bg-primary/10 group-hover:text-primary transition-colors">
            <ArrowUpRight className="w-4 h-4" />
          </div>
        </button>
      </div>

      {data && <div className="px-5">
        <div className="p-4 rounded-3xl bg-card space-y-3 shadow-[var(--surface-shadow)]">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-foreground">
              Progres pemasangan
            </span>
            <span className="font-semibold text-foreground">
              {formatNumber(summary.installed)} unit terpasang
            </span>
          </div>

          <div className="h-2.5 w-full rounded-full bg-muted/60 overflow-hidden">
            <div
              className="h-full bg-primary rounded-full transition-all duration-500"
              style={{ width: `${installedPercent}%` }}
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-muted-foreground">
            <span>{installedPercent}% dari unit diterima</span>
            <span>{formatNumber(received)} unit diterima</span>
          </div>
        </div>
      </div>}

      {/* ── 4. TIM LAPANGAN CABANG (ala "Recipient" Image 2) ── */}
      <div className="px-5 space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-foreground">Tim Lapangan Cabang</p>
          <button
            onClick={() => navigate("/cabang/pemasangan")}
            className="text-[11px] font-semibold text-primary hover:underline"
          >
            Lihat Semua
          </button>
        </div>

        <div className="flex items-center gap-3 overflow-x-auto pb-1 pt-0.5 no-scrollbar">
          {/* Add Installation Action Button */}
          <button
            onClick={() => navigate("/cabang/pemasangan")}
            className="flex flex-col items-center gap-1.5 shrink-0 active:scale-95 transition-transform"
          >
            <div className="w-13 h-13 rounded-full border-2 border-dashed border-border flex items-center justify-center text-muted-foreground hover:border-primary hover:text-primary transition-colors bg-muted/60">
              <Plus className="w-5 h-5" />
            </div>
            <span className="text-[10px] font-medium text-muted-foreground">Pasang</span>
          </button>

          {/* Technician Avatars */}
          {technicians.map((t) => (
            <div
              key={t.id}
              className="flex flex-col items-center gap-1.5 shrink-0"
            >
              <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center font-semibold text-sm text-foreground shadow-2xs">
                {t.avatar}
              </div>
              <span className="text-[10px] font-semibold text-foreground max-w-[56px] truncate text-center">
                {t.name}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* ── 5. AKTIVITAS & PENGIRIMAN TERKINI (ala "Transaction" Image 2) ── */}
      <div className="px-5 space-y-2.5">
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-foreground">Pengiriman & Mutasi</p>
          {pendingShipments.length > 0 && (
            <button
              onClick={() => navigate("/cabang/tracking")}
              className="text-[11px] font-semibold text-primary hover:underline flex items-center gap-0.5"
            >
              Lihat Semua <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {shipments.length === 0 ? (
          <div className="p-6 rounded-3xl bg-card text-center space-y-1.5 shadow-[var(--surface-shadow)]">
            <Clock className="w-6 h-6 mx-auto text-muted-foreground/40" />
            <p className="text-xs font-semibold text-foreground">Tidak Ada Mutasi Baru</p>
            <p className="text-[11px] text-muted-foreground">Semua surat jalan telah diterima.</p>
          </div>
        ) : (
          <div className="space-y-2">
            {shipments.slice(0, 4).map((s) => {
              const isDone = s.receiptStatus === "COMPLETED";
              return (
                <button
                  key={s.id}
                  onClick={() => navigate(`/cabang/receive?shipment=${s.referenceNo}`)}
                  className="w-full text-left p-3.5 rounded-2xl bg-card flex items-center gap-3 active:scale-[0.99] transition-all shadow-[var(--surface-shadow)]"
                >
                  <div
                    className={cn(
                      "w-10 h-10 rounded-xl flex items-center justify-center shrink-0",
                      isDone
                        ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                        : "bg-blue-500/10 text-blue-600 dark:text-blue-400"
                    )}
                  >
                    {isDone ? (
                      <CheckCircle2 className="w-5 h-5" />
                    ) : (
                      <Truck className="w-5 h-5" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className=" text-xs font-semibold text-foreground truncate">
                      {s.referenceNo}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {s.transactionDate ? formatDate(s.transactionDate) : "Hari ini"} • Gudang Utama
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={cn(
                        "text-xs font-semibold leading-tight",
                        isDone ? "text-emerald-600 dark:text-emerald-400" : "text-blue-600 dark:text-blue-400"
                      )}
                    >
                      +{s.totalUnits} Unit
                    </p>
                    <span
                      className={cn(
                        "inline-block text-[9px] font-semibold px-2 py-0.5 rounded-full mt-0.5",
                        isDone
                          ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                          : "bg-blue-500/10 text-blue-700 dark:text-blue-400"
                      )}
                    >
                      {isDone ? "Diterima" : "Dalam Pengiriman"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── 6. OFFICIAL FOOTER BRANDING (Requested text change) ── */}
      <div className="text-center pt-3 pb-2 space-y-1 px-5">
        <p className="text-[11px] text-muted-foreground font-medium">
          Aplikasi Monitoring Aksesoris · Perumdam Tirta Ardhia Rinjani
        </p>
        <p className="text-[12px] font-semibold text-foreground">
          Inovasi Digital - Tim IT Sekretariat
        </p>
      </div>

      {/* Universal Camera Scanner Modal */}
      <MobileCameraModal
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
      />
    </div>
  );
}
