import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation } from "wouter";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  ArrowUpRight,
  CaretRight,
  CheckCircle,
  HourglassMedium,
  MapPinLine,
  NotePencil,
  Package,
  Plus,
  SealCheck,
  Stack,
  Timer,
  Truck,
  UsersThree,
  Warning,
  XCircle,
  type Icon,
} from "@phosphor-icons/react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { cn, formatDate, formatDateTime, formatNumber } from "@/lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import CabangDashboardPage from "./cabang/dashboard";

/* ── Types ── */
interface Summary {
  totalItems: number;
  totalStockOut: number;
  totalBranchStocks: number;
  todayStockOut: number;
  pendingTransactions: number;
  inventoryValue: number;
  trackedItems: number;
  nonTrackedItems: number;
  pendingBranchAcceptance?: number;
  installedThisMonth?: number;
  needsAttentionCount?: number;
}

interface RecentTx {
  id: number;
  referenceNo: string;
  type: string;
  status: string;
  description: string;
  createdAt: string;
}

interface TopBranch {
  branchId: number;
  branchName: string;
  totalQty: number;
  itemCount: number;
}

interface TopOutgoing {
  itemId: number;
  itemName: string;
  totalQty: number;
}

interface BranchStockRow {
  id: number;
  branchId: number;
  branchName: string;
  itemId: number;
  itemCode: string;
  itemName: string;
  categoryName: string | null;
  unitName: string | null;
  quantity: number;
  updatedAt: string;
}

interface StockMovementData {
  days: number;
  chartData: {
    date: string;
    label: string;
    dayName: string;
    stockOut: number;
    quantity: number;
  }[];
  summary: {
    totalTransactions: number;
    totalQuantity: number;
    avgPerDay: number;
    peakDate: string;
    peakQuantity: number;
  };
}

interface BranchRanking {
  rank: number;
  branchId: number;
  branchName: string;
  branchCode: string;
  totalAssigned: number;
  totalInstalled: number;
  onTimeCount: number;
  lateCount: number;
  onTimeRate: number;
  avgDurationHours: number | null;
  avgDurationText: string;
  score: number;
}

interface Exceptions {
  overdue: number;
  locationMismatch: number;
  evidenceRejected: number;
  waitingVerification: number;
}

interface Activity {
  id: number;
  action: string;
  entity: string;
  createdAt: string;
}

/* ── Warna & util ── */
type Tone = "neutral" | "blue" | "green" | "amber" | "red";

const TONE: Record<Tone, { chip: string; pill: string }> = {
  neutral: { chip: "bg-muted text-foreground/70", pill: "bg-muted text-muted-foreground" },
  blue: { chip: "bg-primary/10 text-primary", pill: "bg-primary/10 text-primary" },
  green: {
    chip: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
    pill: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-400",
  },
  amber: {
    chip: "bg-amber-500/15 text-amber-700 dark:text-amber-400",
    pill: "bg-amber-500/15 text-amber-800 dark:text-amber-300",
  },
  red: {
    chip: "bg-rose-500/12 text-rose-700 dark:text-rose-400",
    pill: "bg-rose-500/12 text-rose-700 dark:text-rose-300",
  },
};

const LOW_STOCK_LIMIT = 10;
const SHARE_COLORS = [
  "hsl(var(--primary))",
  "hsl(var(--primary) / 0.66)",
  "hsl(var(--primary) / 0.42)",
  "hsl(var(--primary) / 0.24)",
  "hsl(var(--muted-foreground) / 0.28)",
];
const AXIS_TICK = { fontSize: 12, fill: "hsl(var(--muted-foreground))" };

const compactRupiah = (value: number) =>
  "Rp " +
  new Intl.NumberFormat("id-ID", { notation: "compact", maximumFractionDigits: 1 }).format(value || 0);

function asList<T>(value: unknown): T[] {
  if (Array.isArray(value)) return value as T[];
  const data = (value as { data?: unknown } | null | undefined)?.data;
  return Array.isArray(data) ? (data as T[]) : [];
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 11) return "Selamat pagi";
  if (hour < 15) return "Selamat siang";
  if (hour < 18) return "Selamat sore";
  return "Selamat malam";
}

const TX_STATUS: Record<string, { label: string; tone: Tone }> = {
  dikirim: { label: "Dikirim", tone: "blue" },
  completed: { label: "Selesai", tone: "green" },
  selesai: { label: "Selesai", tone: "green" },
  draft: { label: "Draft", tone: "neutral" },
  void: { label: "Dibatalkan", tone: "red" },
};

/* ── Komponen dasar ── */
function Panel({
  title,
  description,
  action,
  className,
  children,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <section className={cn("flex flex-col rounded-2xl bg-card p-6 shadow-[var(--surface-shadow)]", className)}>
      <header className="mb-5 flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[15px] font-semibold leading-tight text-foreground">{title}</h2>
          {description && (
            <p className="mt-1 text-[13px] leading-snug text-muted-foreground">{description}</p>
          )}
        </div>
        {action}
      </header>
      {children}
    </section>
  );
}

function TextLink({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1 rounded-md text-[13px] font-medium text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      {children}
      <ArrowRight size={14} weight="bold" />
    </button>
  );
}

function EmptyState({ icon: IconCmp, children }: { icon: Icon; children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2.5 py-8 text-center">
      <span className="grid h-11 w-11 place-items-center rounded-full bg-muted text-muted-foreground">
        <IconCmp size={20} weight="duotone" />
      </span>
      <p className="max-w-[240px] text-[13px] leading-snug text-muted-foreground">{children}</p>
    </div>
  );
}

function RowSkeleton({ rows = 4, height = "h-10" }: { rows?: number; height?: string }) {
  return (
    <div className="space-y-3">
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className={cn("w-full rounded-lg", height)} />
      ))}
    </div>
  );
}

function StatCard({
  icon: IconCmp,
  tone,
  label,
  value,
  hint,
  loading,
  onClick,
}: {
  icon: Icon;
  tone: Tone;
  label: string;
  value: number;
  hint: React.ReactNode;
  loading: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", TONE[tone].chip)}>
        <IconCmp size={22} weight="duotone" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-2">
          <span className="truncate text-[13px] font-medium text-muted-foreground">{label}</span>
          {onClick && (
            <ArrowUpRight
              size={16}
              className="shrink-0 text-muted-foreground/50 transition group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
            />
          )}
        </span>
        {loading ? (
          <Skeleton className="mt-2 h-8 w-20 rounded-lg" />
        ) : (
          <span className="mt-1 block text-[24px] font-semibold leading-none tracking-tight tabular-nums text-foreground">
            {formatNumber(value)}
          </span>
        )}
        <span className="mt-2 block text-[12.5px] leading-snug text-muted-foreground">{hint}</span>
      </span>
    </>
  );
  const base = "group flex items-start gap-3.5 rounded-2xl bg-card p-4 text-left shadow-[var(--surface-shadow)]";
  if (!onClick) return <div className={base}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        base,
        "transition-shadow hover:shadow-[var(--surface-shadow-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
      )}
    >
      {body}
    </button>
  );
}

function ActionRow({
  icon: IconCmp,
  tone,
  label,
  description,
  count,
  onClick,
}: {
  icon: Icon;
  tone: Tone;
  label: string;
  description: string;
  count: number;
  onClick?: () => void;
}) {
  const active = count > 0;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className="group flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-left transition-colors enabled:hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
    >
      <span
        className={cn(
          "grid h-9 w-9 shrink-0 place-items-center rounded-lg",
          TONE[active ? tone : "neutral"].chip,
        )}
      >
        <IconCmp size={18} weight="duotone" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium text-foreground">{label}</span>
        <span className="block text-[12.5px] leading-snug text-muted-foreground">{description}</span>
      </span>
      <span
        className={cn(
          "min-w-8 rounded-full px-2 py-0.5 text-center text-[13px] font-semibold tabular-nums",
          TONE[active ? tone : "neutral"].pill,
        )}
      >
        {formatNumber(count)}
      </span>
      {onClick && (
        <CaretRight size={14} className="shrink-0 text-muted-foreground/50 group-hover:text-foreground" />
      )}
    </button>
  );
}

function RankList({
  rows,
  unit,
}: {
  rows: { key: number; name: string; value: number }[];
  unit?: string;
}) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <ol className="space-y-4">
      {rows.map((row, idx) => (
        <li key={row.key}>
          <div className="flex items-baseline justify-between gap-3 text-[13.5px]">
            <span className="flex min-w-0 items-baseline gap-2.5">
              <span className="w-4 shrink-0 text-[12.5px] tabular-nums text-muted-foreground">{idx + 1}</span>
              <span className="truncate font-medium text-foreground">{row.name}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-foreground">
              {formatNumber(row.value)}
              {unit && <span className="ml-1 text-[12px] font-normal text-muted-foreground">{unit}</span>}
            </span>
          </div>
          <div className="ml-[26px] mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <div
              className={cn("h-full rounded-full", idx === 0 ? "bg-primary" : "bg-primary/45")}
              style={{ width: `${Math.max(4, Math.round((row.value / max) * 100))}%` }}
            />
          </div>
        </li>
      ))}
    </ol>
  );
}

function ChartTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  const d = payload[0].payload;
  return (
    <div className="min-w-[156px] rounded-xl bg-foreground px-3.5 py-3 text-[12.5px] text-background shadow-xl">
      <p className="font-medium opacity-70">
        {d.dayName}, {d.label}
      </p>
      <div className="mt-2 flex items-center justify-between gap-5">
        <span className="opacity-70">Volume keluar</span>
        <span className="font-semibold tabular-nums">{formatNumber(d.quantity)} unit</span>
      </div>
      <div className="mt-1 flex items-center justify-between gap-5">
        <span className="opacity-70">Surat jalan</span>
        <span className="font-semibold tabular-nums">{d.stockOut} transaksi</span>
      </div>
    </div>
  );
}

function ChartStat({ label, value, note }: { label: string; value: React.ReactNode; note?: string }) {
  return (
    <div>
      <p className="text-[12.5px] text-muted-foreground">{label}</p>
      <p className="mt-1 text-[17px] font-semibold leading-none tabular-nums text-foreground">
        {value}
        {note && <span className="ml-1.5 text-[12.5px] font-normal text-muted-foreground">{note}</span>}
      </p>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  if (user?.role === "CABANG") {
    return <CabangDashboardPage />;
  }
  return <MainDashboard />;
}

function MainDashboard() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [chartDays, setChartDays] = useState<7 | 30>(7);

  const role = user?.role ?? "";
  const canDistribute = role === "ADMIN" || role === "GUDANG";
  const canAudit = role === "ADMIN" || role === "SPI";
  const go = (href: string) => () => navigate(href);

  // 1. Dashboard summary
  const { data: summary, isLoading: loadingSummary } = useQuery({
    queryKey: ["dashboard-summary"],
    queryFn: () => apiFetch<Summary>("/api/dashboard/summary"),
    refetchInterval: 30_000,
  });

  // 3. Stock Movement Chart Query (7 or 30 days)
  const { data: movementData, isLoading: loadingMovement } = useQuery<StockMovementData>({
    queryKey: ["dashboard-stock-movement", chartDays],
    queryFn: () => apiFetch<StockMovementData>(`/api/dashboard/stock-movement?days=${chartDays}`),
    refetchInterval: 30_000,
  });

  // 4. Branch Installation On-Time Ranking
  const { data: branchRankingsData, isLoading: loadingRankings } = useQuery<BranchRanking[]>({
    queryKey: ["dashboard-branch-rankings"],
    queryFn: () => apiFetch<BranchRanking[]>("/api/dashboard/branch-installation-ranking"),
    refetchInterval: 30_000,
  });

  const branchRankings: BranchRanking[] = useMemo(() => {
    if (Array.isArray(branchRankingsData)) return branchRankingsData;
    return (branchRankingsData as any)?.data || [];
  }, [branchRankingsData]);

  // 5. Branch Stocks for executive summary
  const { data: branchStocksData, isLoading: loadingBranchStocks } = useQuery({
    queryKey: ["branch-stocks", "preview-summary"],
    queryFn: () => apiFetch<{ data: BranchStockRow[] }>("/api/branch-stocks"),
    refetchInterval: 30_000,
  });

  // 6. Top Branches
  const { data: topBranches, isLoading: loadingBranches } = useQuery<TopBranch[]>({
    queryKey: ["dashboard-top-branches"],
    queryFn: () => apiFetch<TopBranch[]>("/api/dashboard/top-branches"),
  });

  // 7. Top Outgoing Accessories
  const { data: topOutgoing, isLoading: loadingOutgoing } = useQuery<TopOutgoing[]>({
    queryKey: ["dashboard-top-outgoing"],
    queryFn: () => apiFetch<TopOutgoing[]>("/api/dashboard/top-outgoing"),
  });

  // 8. Recent Stock Out Transactions
  const { data: recentTx, isLoading: loadingTx } = useQuery<RecentTx[]>({
    queryKey: ["dashboard-recent"],
    queryFn: () => apiFetch<RecentTx[]>("/api/dashboard/recent-transactions"),
    refetchInterval: 30_000,
  });

  // 9. Hal yang perlu ditangani
  const { data: exceptions, isLoading: loadingExceptions } = useQuery<Exceptions>({
    queryKey: ["dashboard-exceptions"],
    queryFn: () => apiFetch<Exceptions>("/api/dashboard/exceptions"),

    refetchInterval: 30_000,
  });

  const { data: techniciansData, isLoading: loadingTechnicians } = useQuery({
    queryKey: ["dashboard-technicians"],
    queryFn: () => apiFetch<any>("/api/reports/technicians"),
  });

  const technicianLeaders: { name: string; totalUnits: number; count: number; verifiedCount: number; branchName: string }[] =
    Array.isArray(techniciansData?.leaderboard) ? techniciansData.leaderboard : [];

  // 10. Aktivitas terakhir (hanya peran yang boleh melihat audit log)
  const { data: activityData, isLoading: loadingActivity } = useQuery<Activity[]>({
    queryKey: ["dashboard-activity"],
    queryFn: () => apiFetch<Activity[]>("/api/dashboard/activity"),
    enabled: canAudit,
    refetchInterval: 60_000,
  });

  const safeTopBranches = useMemo(() => asList<TopBranch>(topBranches), [topBranches]);
  const safeTopOutgoing = useMemo(() => asList<TopOutgoing>(topOutgoing), [topOutgoing]);
  const safeRecentTx = useMemo(() => asList<RecentTx>(recentTx), [recentTx]);
  const activity = useMemo(() => asList<Activity>(activityData), [activityData]);
  const stockRows = useMemo(() => asList<BranchStockRow>(branchStocksData), [branchStocksData]);

  const stock = useMemo(() => {
    const totalQty = stockRows.reduce((sum, r) => sum + (r.quantity || 0), 0);
    const byBranch = new Map<number, { id: number; name: string; qty: number }>();
    for (const row of stockRows) {
      const entry = byBranch.get(row.branchId) ?? { id: row.branchId, name: row.branchName, qty: 0 };
      entry.qty += row.quantity || 0;
      byBranch.set(row.branchId, entry);
    }
    const sorted = [...byBranch.values()].sort((a, b) => b.qty - a.qty);
    const shares = sorted.slice(0, 4);
    const restQty = sorted.slice(4).reduce((sum, b) => sum + b.qty, 0);
    if (restQty > 0) shares.push({ id: -1, name: "Cabang lainnya", qty: restQty });
    const low = stockRows
      .filter((r) => r.quantity <= LOW_STOCK_LIMIT)
      .sort((a, b) => a.quantity - b.quantity);
    return {
      totalQty,
      branchCount: sorted.length,
      uniqueItems: new Set(stockRows.map((r) => r.itemId)).size,
      shares,
      low,
    };
  }, [stockRows]);

  const chart = movementData?.chartData ?? [];
  const chartSummary = movementData?.summary;
  const peak = chartSummary?.peakQuantity ?? 0;
  const avg = chartSummary?.avgPerDay ?? 0;

  const actions = [
    {
      icon: Timer,
      tone: "red" as Tone,
      label: "Melewati batas SLA",
      description: "Lewat tenggat, belum terverifikasi",
      count: exceptions?.overdue ?? 0,
      href: canDistribute ? "/cabang/tracking" : canAudit ? "/spi/verifikasi" : undefined,
    },
    {
      icon: SealCheck,
      tone: "amber" as Tone,
      label: "Menunggu verifikasi",
      description: "Bukti pasang menunggu auditor SPI",
      count: exceptions?.waitingVerification ?? 0,
      href: canAudit ? "/spi/verifikasi" : undefined,
    },
    {
      icon: XCircle,
      tone: "red" as Tone,
      label: "Bukti ditolak",
      description: "Perlu foto ulang dari cabang",
      count: exceptions?.evidenceRejected ?? 0,
      href: canAudit ? "/spi/verifikasi" : undefined,
    },
    {
      icon: MapPinLine,
      tone: "amber" as Tone,
      label: "Lokasi tidak sesuai",
      description: "Titik GPS di luar wilayah cabang",
      count: exceptions?.locationMismatch ?? 0,
      href: canAudit ? "/spi/gis" : undefined,
    },
    {
      icon: NotePencil,
      tone: "blue" as Tone,
      label: "Draft distribusi",
      description: "Surat jalan belum difinalisasi",
      count: summary?.pendingTransactions ?? 0,
      href: canDistribute ? "/transaksi/keluar" : undefined,
    },
    {
      icon: Package,
      tone: "amber" as Tone,
      label: "Stok cabang menipis",
      description: `Sisa ${LOW_STOCK_LIMIT} unit atau kurang`,
      count: stock.low.length,
      href: "/cabang/stok-material",
    },
  ];
  const openActions = actions.filter((a) => a.count > 0).length;
  const loadingActions = loadingExceptions || loadingSummary || loadingBranchStocks;

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-[1600px] space-y-6 p-5 md:p-8">
        {/* ── Header ── */}
        <header className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <p className="text-[13px] text-muted-foreground">
              {new Date().toLocaleDateString("id-ID", {
                weekday: "long",
                year: "numeric",
                month: "long",
                day: "numeric",
              })}
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-[28px]">
              {greeting()}, {user?.fullName ?? "Administrator"}
            </h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              Monitoring distribusi material, ketepatan waktu instalasi cabang, dan stok real-time
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <Button variant="outline" onClick={go("/laporan/teknisi")} className="h-10 gap-2 px-4 text-[13.5px]">
              <UsersThree size={17} weight="duotone" />
              Laporan Teknisi
            </Button>
            {canDistribute ? (
              <Button onClick={go("/transaksi/keluar")} className="h-10 gap-2 px-4 text-[13.5px]">
                <Plus size={16} weight="bold" />
                Distribusi Baru
              </Button>
            ) : (
              <Button onClick={go("/spi/verifikasi")} className="h-10 gap-2 px-4 text-[13.5px]">
                <SealCheck size={17} weight="bold" />
                Verifikasi Bukti
              </Button>
            )}
          </div>
        </header>

        {/* ── Ringkasan ── */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <section className="flex min-h-[196px] flex-col rounded-2xl bg-primary p-5 text-primary-foreground shadow-[var(--surface-shadow)] xl:col-span-4">
            <div className="flex items-center gap-3 text-[13.5px] font-medium text-white/85">
              <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/15">
                <Stack size={20} weight="duotone" />
              </span>
              Total Sisa Stok
            </div>
            {loadingSummary ? (
              <Skeleton className="mt-6 h-12 w-32 rounded-lg bg-white/20" />
            ) : (
              <p className="mt-5 text-[40px] font-semibold leading-none tracking-tight tabular-nums">
                {formatNumber(summary?.totalBranchStocks ?? 0)}
              </p>
            )}
            <p className="mt-2.5 text-[13.5px] text-white/80">Unit tersimpan di cabang</p>
            <dl className="mt-auto grid grid-cols-2 gap-3 pt-5">
              <div className="rounded-xl bg-white/12 px-3.5 py-3">
                <dt className="text-[12px] text-white/75">Nilai persediaan</dt>
                <dd className="mt-0.5 text-[15px] font-semibold tabular-nums">
                  {loadingSummary ? "…" : compactRupiah(summary?.inventoryValue ?? 0)}
                </dd>
              </div>
              <div className="rounded-xl bg-white/12 px-3.5 py-3">
                <dt className="text-[12px] text-white/75">Jenis material</dt>
                <dd className="mt-0.5 text-[15px] font-semibold tabular-nums">
                  {loadingSummary ? "…" : formatNumber(summary?.totalItems ?? 0)}
                </dd>
              </div>
            </dl>
          </section>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:col-span-8">
            <StatCard
              icon={Truck}
              tone="blue"
              label="Distribusi Keluar"
              value={summary?.totalStockOut ?? 0}
              loading={loadingSummary}
              hint={
                <>
                  <span className="font-semibold text-foreground">+{summary?.todayStockOut ?? 0} hari ini</span> ke
                  cabang
                </>
              }
              onClick={go(canDistribute ? "/transaksi/keluar" : "/laporan/transaksi")}
            />
            <StatCard
              icon={HourglassMedium}
              tone={(summary?.pendingBranchAcceptance ?? 0) > 0 ? "amber" : "neutral"}
              label="Menunggu ACC Cabang"
              value={summary?.pendingBranchAcceptance ?? 0}
              loading={loadingSummary}
              hint="Surat Jalan / item dlm perjalanan"
              onClick={canDistribute ? go("/cabang/tracking") : undefined}
            />
            <StatCard
              icon={CheckCircle}
              tone="green"
              label="Terpasang Bulan Ini"
              value={summary?.installedThisMonth ?? 0}
              loading={loadingSummary}
              hint="Realisasi pasang aksesoris"
              onClick={go("/laporan/pemasangan-aksesoris")}
            />
            <StatCard
              icon={Warning}
              tone={(summary?.needsAttentionCount ?? 0) > 0 ? "red" : "neutral"}
              label="Perlu Perhatian"
              value={summary?.needsAttentionCount ?? 0}
              loading={loadingSummary}
              hint="Melewati batas SLA / kendala"
              onClick={canDistribute ? go("/cabang/tracking") : canAudit ? go("/spi/verifikasi") : undefined}
            />
          </div>
        </div>

        {/* ── Tren & tindakan ── */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <Panel
            className="xl:col-span-8"
            title="Tren Pengeluaran Aksesoris"
            description="Volume pergerakan distribusi material ke cabang wilayah"
            action={
              <div className="inline-flex shrink-0 rounded-xl bg-muted p-1 text-[13px]" role="tablist">
                {([7, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="tab"
                    aria-selected={chartDays === d}
                    onClick={() => setChartDays(d)}
                    className={cn(
                      "rounded-lg px-3.5 py-1.5 font-medium transition-colors",
                      chartDays === d
                        ? "bg-card text-foreground shadow-[var(--surface-shadow)]"
                        : "text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {d} Hari
                  </button>
                ))}
              </div>
            }
          >
            <div className="flex flex-wrap items-end gap-x-10 gap-y-4">
              <div>
                <p className="text-[12.5px] text-muted-foreground">Total Terdistribusi</p>
                <p className="mt-1 text-[32px] font-semibold leading-none tracking-tight tabular-nums text-foreground">
                  {loadingMovement ? "…" : formatNumber(chartSummary?.totalQuantity ?? 0)}
                  <span className="ml-1.5 text-sm font-normal tracking-normal text-muted-foreground">unit</span>
                </p>
              </div>
              <ChartStat label="Rata-rata Harian" value={loadingMovement ? "…" : formatNumber(avg)} note="unit/hr" />
              <ChartStat
                label="Puncak Volume"
                value={loadingMovement ? "…" : `${formatNumber(peak)} unit`}
                note={peak > 0 ? chartSummary?.peakDate : undefined}
              />
              <ChartStat
                label="Surat Jalan"
                value={loadingMovement ? "…" : formatNumber(chartSummary?.totalTransactions ?? 0)}
                note="transaksi"
              />
            </div>

            <div className="relative mt-6 h-[260px]">
              {loadingMovement ? (
                <Skeleton className="h-full w-full rounded-xl" />
              ) : (
                <>
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={chart} margin={{ top: 16, right: 4, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="trendFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.28} />
                          <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeDasharray="3 5" />
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        tickMargin={12}
                        tick={AXIS_TICK}
                        interval={chartDays === 7 ? 0 : 3}
                      />
                      <YAxis
                        allowDecimals={false}
                        tickLine={false}
                        axisLine={false}
                        width={40}
                        tickCount={5}
                        tick={AXIS_TICK}
                      />
                      <Tooltip
                        cursor={{ stroke: "hsl(var(--border))", strokeWidth: 1 }}
                        content={<ChartTooltip />}
                        isAnimationActive={false}
                      />
                      <Area
                        type="monotone"
                        dataKey="quantity"
                        stroke="hsl(var(--primary))"
                        strokeWidth={2.25}
                        fill="url(#trendFill)"
                        dot={false}
                        activeDot={{ r: 4, strokeWidth: 0, fill: "hsl(var(--primary))" }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                  {(chartSummary?.totalQuantity ?? 0) === 0 && (
                    <p className="pointer-events-none absolute inset-x-0 top-[42%] text-center text-[13px] text-muted-foreground">
                      Belum ada distribusi pada periode ini
                    </p>
                  )}
                </>
              )}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <i className="h-2 w-6 rounded-full bg-primary" />
                Volume pengeluaran aksesoris per hari
              </span>
              <span>Data terintegrasi dari Surat Jalan Pusat (BK-*) · Periode {chartDays} Hari Terakhir</span>
            </div>
          </Panel>

          <Panel
            className="xl:col-span-4"
            title="Perlu Tindakan"
            description={
              loadingActions
                ? "Memeriksa…"
                : openActions > 0
                  ? `${openActions} hal menunggu penanganan`
                  : "Tidak ada yang perlu ditangani saat ini"
            }
          >
            {loadingActions ? (
              <RowSkeleton rows={6} height="h-11" />
            ) : (
              <div className="-mx-2.5 space-y-0.5">
                {actions.map((a) => (
                  <ActionRow
                    key={a.label}
                    icon={a.icon}
                    tone={a.tone}
                    label={a.label}
                    description={a.description}
                    count={a.count}
                    onClick={a.href ? go(a.href) : undefined}
                  />
                ))}
              </div>
            )}
          </Panel>
        </div>

        {/* ── Kinerja cabang & sebaran stok ── */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <Panel
            className="xl:col-span-7"
            title="Peringkat Ketepatan Pemasangan"
            description="Kinerja cabang menyelesaikan pasang sesuai SLA"
            action={
              <span className="shrink-0 rounded-full bg-muted px-2.5 py-1 text-[12px] font-medium text-muted-foreground">
                SLA Evaluasi
              </span>
            }
          >
            {loadingRankings ? (
              <RowSkeleton rows={4} height="h-12" />
            ) : branchRankings.length === 0 ? (
              <EmptyState icon={Timer}>Belum ada data evaluasi instalasi cabang</EmptyState>
            ) : (
              <div>
                <div className="hidden grid-cols-[28px_minmax(0,1fr)_84px_88px_190px] items-center gap-4 px-2.5 pb-2 text-[12px] font-medium text-muted-foreground sm:grid">
                  <span>#</span>
                  <span>Cabang</span>
                  <span className="text-right">Terpasang</span>
                  <span className="text-right">Rata-rata</span>
                  <span>Tepat waktu</span>
                </div>
                <ol className="-mx-0 space-y-1">
                  {branchRankings.slice(0, 6).map((item) => {
                    const has = item.totalInstalled > 0;
                    const rateTone =
                      item.onTimeRate >= 90 ? "bg-emerald-500" : item.onTimeRate >= 70 ? "bg-amber-500" : "bg-rose-500";
                    return (
                      <li
                        key={item.branchId}
                        className="grid grid-cols-[28px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-xl px-2.5 py-2.5 odd:bg-muted/50 sm:grid-cols-[28px_minmax(0,1fr)_84px_88px_190px]"
                      >
                        <span
                          className={cn(
                            "grid h-7 w-7 place-items-center rounded-full text-[12.5px] font-semibold tabular-nums",
                            item.rank === 1 && has
                              ? "bg-primary text-primary-foreground"
                              : "bg-card text-muted-foreground shadow-[var(--surface-shadow)]",
                          )}
                        >
                          {item.rank}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate text-[14px] font-medium text-foreground">
                            {item.branchName}
                          </span>
                          <span className="block text-[12px] text-muted-foreground sm:hidden">
                            Terpasang: {item.totalInstalled} · Rata-rata: {item.avgDurationText}
                          </span>
                        </span>
                        <span className="hidden text-right text-[14px] font-semibold tabular-nums text-foreground sm:block">
                          {formatNumber(item.totalInstalled)}
                        </span>
                        <span className="hidden text-right text-[13px] tabular-nums text-muted-foreground sm:block">
                          {item.avgDurationText}
                        </span>
                        {has ? (
                          <span className="flex items-center gap-3">
                            <span className="hidden h-1.5 flex-1 overflow-hidden rounded-full bg-muted sm:block">
                              <span
                                className={cn("block h-full rounded-full", rateTone)}
                                style={{ width: `${Math.max(item.onTimeRate, 4)}%` }}
                              />
                            </span>
                            <span className="shrink-0 whitespace-nowrap text-right text-[13px] font-semibold tabular-nums text-foreground">
                              {item.onTimeRate}% Tepat
                            </span>
                          </span>
                        ) : (
                          <span className="text-[12.5px] text-muted-foreground sm:text-left">Belum Ada Pasang</span>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
            <div className="mt-auto flex items-center justify-between gap-3 pt-5 text-[12.5px] text-muted-foreground">
              <span className="inline-flex items-center gap-1.5">
                <Timer size={15} weight="duotone" />
                Target SLA standar: 48 Jam
              </span>
              {canDistribute && <TextLink onClick={go("/cabang/tracking")}>Cek Pelacakan</TextLink>}
            </div>
          </Panel>

          <Panel
            className="xl:col-span-5"
            title="Sisa Stok Aksesoris di Cabang"
            description="Proporsi persediaan fisik yang siap digunakan per cabang"
          >
            {loadingBranchStocks ? (
              <Skeleton className="h-[164px] w-full rounded-xl" />
            ) : stock.totalQty === 0 ? (
              <EmptyState icon={Stack}>Belum ada data persediaan cabang tercatat</EmptyState>
            ) : (
              <div className="flex flex-col items-center gap-5 sm:flex-row">
                <div className="relative h-[164px] w-[164px] shrink-0">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={stock.shares}
                        dataKey="qty"
                        nameKey="name"
                        innerRadius={56}
                        outerRadius={80}
                        paddingAngle={stock.shares.length > 1 ? 2.5 : 0}
                        cornerRadius={5}
                        startAngle={90}
                        endAngle={-270}
                        stroke="none"
                        isAnimationActive={false}
                      >
                        {stock.shares.map((b, i) => (
                          <Cell key={b.id} fill={b.id === -1 ? SHARE_COLORS[4] : SHARE_COLORS[i]} />
                        ))}
                      </Pie>
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[24px] font-semibold leading-none tracking-tight tabular-nums text-foreground">
                      {formatNumber(stock.totalQty)}
                    </span>
                    <span className="mt-1.5 text-[12px] text-muted-foreground">unit material</span>
                  </div>
                </div>
                <ul className="w-full min-w-0 flex-1 space-y-3">
                  {stock.shares.map((b, i) => (
                    <li key={b.id} className="flex items-center gap-2.5 text-[13.5px]">
                      <i
                        className="h-2.5 w-2.5 shrink-0 rounded-[3px]"
                        style={{ background: b.id === -1 ? SHARE_COLORS[4] : SHARE_COLORS[i] }}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium text-foreground">{b.name}</span>
                      <span className="font-semibold tabular-nums text-foreground">{formatNumber(b.qty)}</span>
                      <span className="w-9 text-right text-[12.5px] tabular-nums text-muted-foreground">
                        {Math.round((b.qty / stock.totalQty) * 100)}%
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <dl className="mt-6 grid grid-cols-3 gap-3">
              {[
                { label: "Cabang", value: stock.branchCount, unit: "aktif" },
                { label: "Variasi Item", value: stock.uniqueItems, unit: "jenis" },
                { label: "Stok Menipis", value: stock.low.length, unit: "item", warn: stock.low.length > 0 },
              ].map((m) => (
                <div key={m.label} className="rounded-xl bg-muted/60 px-3.5 py-3">
                  <dt className="text-[12px] text-muted-foreground">{m.label}</dt>
                  <dd
                    className={cn(
                      "mt-0.5 text-[17px] font-semibold tabular-nums",
                      m.warn ? "text-amber-700 dark:text-amber-400" : "text-foreground",
                    )}
                  >
                    {loadingBranchStocks ? "…" : formatNumber(m.value)}
                    <span className="ml-1 text-[12px] font-normal text-muted-foreground">{m.unit}</span>
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-auto flex items-center justify-between gap-3 pt-5 text-[12.5px] text-muted-foreground">
              <span>Data real-time tersinkronisasi otomatis</span>
              <TextLink onClick={go("/cabang/stok-material")}>Buka Modul Inventaris Cabang</TextLink>
            </div>
          </Panel>
        </div>

        {/* ── Peringkat volume & stok menipis ── */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          <Panel title="Volume Distribusi Cabang" description="Cabang penerima material terbanyak">
            {loadingBranches ? (
              <RowSkeleton />
            ) : safeTopBranches.length === 0 ? (
              <EmptyState icon={Truck}>Belum ada data distribusi</EmptyState>
            ) : (
              <RankList
                unit="unit"
                rows={safeTopBranches.slice(0, 5).map((b) => ({ key: b.branchId, name: b.branchName, value: b.totalQty }))}
              />
            )}
          </Panel>

          <Panel title="Top Aksesoris Keluar" description="Aksesoris paling sering didistribusikan">
            {loadingOutgoing ? (
              <RowSkeleton />
            ) : safeTopOutgoing.length === 0 ? (
              <EmptyState icon={Package}>Belum ada distribusi aksesoris</EmptyState>
            ) : (
              <RankList
                unit="unit"
                rows={safeTopOutgoing.slice(0, 5).map((i) => ({ key: i.itemId, name: i.itemName, value: i.totalQty }))}
              />
            )}
          </Panel>

          <Panel
            title="Teknisi Teratas"
            description="Pemasangan terverifikasi terbanyak"
            action={<TextLink onClick={go("/laporan/teknisi")}>Lihat Laporan</TextLink>}
          >
            {loadingTechnicians ? (
              <RowSkeleton />
            ) : technicianLeaders.length === 0 ? (
              <EmptyState icon={UsersThree}>Belum ada pemasangan tercatat</EmptyState>
            ) : (
              <ul className="space-y-3.5">
                {technicianLeaders.slice(0, 5).map((t, i) => (
                  <li key={t.name} className="flex items-center gap-3">
                    <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-muted text-[12.5px] font-semibold tabular-nums text-muted-foreground">
                      {i + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-foreground">{t.name}</span>
                      <span className="block truncate text-[12.5px] text-muted-foreground">
                        {t.branchName} · {t.count} pemasangan
                      </span>
                    </span>
                    <span className="shrink-0 rounded-full bg-primary/10 px-2.5 py-1 text-[12.5px] font-semibold tabular-nums text-primary">
                      {formatNumber(t.totalUnits)} unit
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>

        {/* ── Riwayat & aktivitas ── */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <Panel
            className={canAudit ? "xl:col-span-7" : "xl:col-span-12"}
            title="Riwayat Distribusi Keluar"
            description="Pengiriman surat jalan logistik terbaru"
            action={
              <TextLink onClick={go(canDistribute ? "/transaksi/keluar" : "/laporan/transaksi")}>Lihat Semua</TextLink>
            }
          >
            {loadingTx ? (
              <RowSkeleton rows={5} height="h-11" />
            ) : safeRecentTx.length === 0 ? (
              <EmptyState icon={Truck}>Belum ada surat jalan keluar</EmptyState>
            ) : (
              <ul className="space-y-1">
                {safeRecentTx.slice(0, 6).map((t) => {
                  const st = TX_STATUS[String(t.status).toLowerCase()] ?? { label: t.status, tone: "neutral" as Tone };
                  return (
                    <li key={t.id} className="flex items-center gap-3 rounded-xl px-2.5 py-2.5 odd:bg-muted/50">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-card text-muted-foreground shadow-[var(--surface-shadow)]">
                        <Truck size={17} weight="duotone" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-mono text-[13px] font-semibold text-foreground">
                          {t.referenceNo}
                        </span>
                        <span className="block text-[12.5px] text-muted-foreground">
                          {t.createdAt ? formatDate(t.createdAt) : "-"}
                        </span>
                      </span>
                      <span className={cn("shrink-0 rounded-full px-2.5 py-1 text-[12px] font-semibold", TONE[st.tone].pill)}>
                        {st.label}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </Panel>

          {canAudit && (
            <Panel
              className="xl:col-span-5"
              title="Aktivitas Terakhir"
              description="Perubahan data terbaru di sistem"
              action={<TextLink onClick={go("/laporan/log")}>Audit Log</TextLink>}
            >
              {loadingActivity ? (
                <RowSkeleton rows={5} height="h-11" />
              ) : activity.length === 0 ? (
                <EmptyState icon={NotePencil}>Belum ada aktivitas tercatat</EmptyState>
              ) : (
                <ol className="relative space-y-4 pl-5 before:absolute before:bottom-2 before:left-[4px] before:top-2 before:w-px before:bg-border">
                  {activity.slice(0, 6).map((a) => (
                    <li key={a.id} className="relative">
                      <i className="absolute -left-5 top-1.5 h-[9px] w-[9px] rounded-full bg-primary ring-4 ring-card" />
                      <p className="text-[13.5px] leading-snug text-foreground">{a.entity}</p>
                      <p className="mt-0.5 text-[12.5px] text-muted-foreground">
                        {formatDateTime(a.createdAt)}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </Panel>
          )}
        </div>
      </div>
    </div>
  );
}
