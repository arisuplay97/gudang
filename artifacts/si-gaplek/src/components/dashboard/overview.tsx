import type { ReactNode } from "react";
import {
  ArrowUpRight, Clock, Coins, Cube, Info, MapPin, NotePencil, Package, SealCheck, Stack,
  Truck, Wrench, ArrowUUpLeft, type Icon,
} from "@phosphor-icons/react";
import { useLocation } from "wouter";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatCurrency, formatDate, formatNumber } from "@/lib/utils";
import { Completion, Breakdown, Mix, Rates, TrackingStatus, Volume } from "./charts";
import { DataState } from "./controls";
import {
  compact, countdown, sum, summarize, useAnalytics, useDashboardData,
  type Analytics, type AtkStats, type Filters, type Summary, type View,
} from "./data";

interface MetricProps {
  icon: Icon;
  name: string;
  value: ReactNode;
  caption: ReactNode;
  hint: string;
  onClick: () => void;
  warning?: boolean;
}

export function Metric({ name, value, icon: Icon, caption, hint, onClick, warning }: MetricProps) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button type="button" className="dash-metric" onClick={onClick} data-warning={warning}>
          <span className="dash-metric-name">
            {name}<Info size={14} aria-hidden /><Icon size={21} weight="fill" aria-hidden />
          </span>
          <span className="dash-metric-value">{value}</span>
          <span className="dash-caption">
            <ArrowUpRight size={12} weight="bold" aria-hidden />
            <span>{caption}</span>
          </span>
        </button>
      </TooltipTrigger>
      <TooltipContent className="max-w-56">{hint}</TooltipContent>
    </Tooltip>
  );
}

function AtkMetric({ open }: { open: () => void }) {
  const { data, isError } = useDashboardData<AtkStats>("atk/stats");
  return (
    <Metric name="Surat ATK bulan ini" icon={NotePencil} value={data ? formatNumber(data.thisMonth.receiptCount) : isError ? "—" : "…"}
      caption={data ? <><b>{data.thisMonth.itemCount}</b> jenis ATK keluar</> : isError ? "Gagal dimuat" : "Memuat…"}
      hint="Jumlah surat penerimaan ATK bulan ini di semua cabang dan bidang, di luar filter material."
      onClick={open} />
  );
}

function Metrics({ data, view, summary, onTab }: {
  data: Analytics; view: View; summary: Summary; onTab: (value: string) => void;
}) {
  const [, navigate] = useLocation();
  const { inventory, outgoing, audit, returns } = data;
  const value = sum(outgoing, item => item.value ?? 0);
  const stock = (
    <Metric name="Stok tersedia" icon={Stack} value={formatNumber(inventory.units)}
      caption={<>Fisik <b>{formatNumber(inventory.physical)}</b> · Retur <b>{formatNumber(inventory.reservedForReturn)}</b></>}
      hint={`${inventory.items} jenis material. Stok tersedia adalah stok fisik saat ini dikurangi cadangan retur.`}
      onClick={() => navigate("/cabang/stok-material")} />
  );
  if (view === "warehouse") return (
    <>
      {stock}
      <Metric name="Nilai distribusi" icon={Coins} value={`Rp${compact(value)}`}
        caption={<><b>{data.documents}</b> surat jalan</>} hint={`${formatCurrency(value)} berdasarkan harga pada surat jalan.`}
        onClick={() => onTab("distribution")} />
      <Metric name="Material keluar" icon={Cube} value={formatNumber(sum(outgoing, row => row.quantity))}
        caption={<><b>{outgoing.length}</b> jenis dikirim</>} hint="Jumlah unit pada surat jalan yang sudah dikirim."
        onClick={() => navigate("/transaksi/keluar")} />
      <AtkMetric open={() => onTab("atk")} />
    </>
  );
  if (view === "branch") return (
    <>
      {stock}
      <Metric name="Surat jalan" icon={Truck} value={formatNumber(data.documents)}
        caption={<><b>{summary.counts[0]}</b> unit belum diterima</>} hint="Jumlah surat jalan dan unit yang masih dalam perjalanan."
        onClick={() => onTab("shipments")} />
      <Metric name="Belum dipasang" icon={Wrench} value={formatNumber(summary.waiting)} warning={summary.late > 0}
        caption={summary.late ? <><b>{summary.late}</b> lewat batas waktu</> : countdown(summary.nextDeadline) || "Tidak ada antrean"}
        hint={summary.nextDeadline ? `Batas pasang terdekat: ${formatDate(summary.nextDeadline)}.` : "Batas pasang 7 hari sejak diterima."}
        onClick={() => onTab("install")} />
      <Metric name="Wajib retur" icon={ArrowUUpLeft} value={formatNumber(returns.units)}
        caption={countdown(returns.due) || (returns.units ? "Kembalikan ke gudang" : "Tidak ada sisa")}
        warning={!!returns.due && Date.parse(returns.due) < Date.now()}
        hint="Unit tersisa dari pemasangan harus kembali ke gudang dalam 7 hari sejak disetujui SPI."
        onClick={() => onTab("returns")} />
    </>
  );
  return (
    <>
      <Metric name="Unit dilacak" icon={Package} value={formatNumber(summary.total)}
        caption={<><b>{summary.verified}</b> terverifikasi</>} hint="Jumlah unit dalam pengawasan SPI, termasuk selisih untuk retur."
        onClick={() => onTab("branches")} />
      <Metric name="Antrean verifikasi" icon={SealCheck} value={formatNumber(audit.pending)}
        caption={<><b>{audit.pendingMismatch}</b> lokasi berbeda</>} hint="Berkas bukti pemasangan yang belum diperiksa SPI."
        onClick={() => onTab("queue")} />
      <Metric name="Lewat batas" icon={Clock} value={formatNumber(summary.overdue)} warning={summary.overdue > 0}
        caption={<><b>{summary.late}</b> unit telat pasang</>} hint="Unit yang belum dipasang dalam 7 hari sejak diterima."
        onClick={() => onTab("followup")} />
      <Metric name="GPS berbeda" icon={MapPin} value={formatNumber(audit.mismatch)}
        caption="Lihat sebaran di peta" hint="Bukti dengan lokasi yang berbeda dari titik rencana."
        onClick={() => navigate("/spi/gis")} />
    </>
  );
}

export function Overview({ view, filters, onTab }: { view: View; filters: Filters; onTab: (value: string) => void }) {
  const query = useAnalytics(filters);
  if (!query.data && query.isPending) return (
    <div aria-busy="true" aria-label="Memuat ringkasan" className="animate-pulse">
      <div className="dash-metrics">{[1, 2, 3, 4].map(n => <div className="dash-metric" key={n} />)}</div>
      <div className="dash-grid">{[1, 2, 3, 4].map(n => <div className="dash-panel dash-rates" key={n} />)}</div>
    </div>
  );
  if (!query.data) return <DataState query={query} />;
  const data = query.data;
  const summary = summarize(data.progress);
  const chart = { view, data, summary };
  return (
    <>
      {query.isError && <p role="alert" className="dash-caption mb-3">Pembaruan gagal. Data terakhir masih ditampilkan.</p>}
      {filters.days !== "all" && (
        <p className="dash-caption mb-3">Periode mengikuti tanggal surat jalan. {view === "warehouse"
          ? "Stok saat ini dan ATK bulan ini tidak mengikuti periode." : view === "branch" && "Stok saat ini tidak mengikuti periode."}</p>
      )}
      <div className="dash-metrics">
        <Metrics {...chart} onTab={onTab} />
      </div>
      <div className="dash-grid">
        <Rates {...chart} />
        <Mix {...chart} />
        <Breakdown {...chart} />
        <TrackingStatus {...chart} />
        <Volume {...chart} />
        <Completion {...chart} onTab={onTab} />
      </div>
    </>
  );
}
