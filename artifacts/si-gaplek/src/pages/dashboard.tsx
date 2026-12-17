import { useState } from "react";
import { Link, useLocation } from "wouter";
import {
  ArrowUUpLeft, Buildings, ClipboardText, Clock, FileText, MapPin, Plus, SealCheck, Truck, UsersThree,
} from "@phosphor-icons/react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Dashboard } from "@/components/dashboard/shell";
import { Choice, DataState, DataTable, Empty, More, Panel } from "@/components/dashboard/controls";
import { initialFilters, summarize, useAnalytics, useDashboardData, type AtkStats } from "@/components/dashboard/data";
import { Branches, Stocks, TaskList, Technicians } from "@/components/dashboard/operations";
import { useAuth } from "@/lib/auth-context";
import { formatDateTime, formatNumber } from "@/lib/utils";
import CabangDashboardPage from "./cabang/dashboard";
import SpiDashboardPage from "./spi/dashboard";

type Movement = {
  chartData: { date: string; label: string; quantity: number; stockOut: number }[];
  summary: { totalTransactions: number; totalQuantity: number; peakDate: string; peakQuantity: number };
};

function Distribution() {
  const { user } = useAuth();
  const admin = user?.role === "ADMIN";
  const [days, setDays] = useState("7");
  const trend = useDashboardData<Movement>(`dashboard/stock-movement?days=${days}`);
  const query = useAnalytics(initialFilters);
  const transactions = useDashboardData<{ id: number; referenceNo: string; status: string; createdAt: string }[]>("dashboard/recent-transactions");
  const history = useDashboardData<{ id: number; action: string; entity: string; createdAt: string }[]>("dashboard/activity", admin);
  const summary = trend.data?.summary;
  return (
    <div className="dash-grid">
      <Panel title="Tren pengeluaran" subtitle="Jumlah unit yang dikirim per hari" action={
        <Choice label="Periode tren" value={days} onChange={setDays}
          options={["7", "30"].map(value => ({ value, label: `${value} hari` }))} />
      }>
        {!trend.data || !summary ? <DataState query={trend} /> : (
          <>
            <dl className="dash-facts">
              <div><dt>Unit keluar</dt><dd>{formatNumber(summary.totalQuantity)}</dd></div>
              <div><dt>Surat jalan</dt><dd>{formatNumber(summary.totalTransactions)}</dd></div>
              <div><dt>Terbanyak · {summary.peakDate}</dt><dd>{formatNumber(summary.peakQuantity)}</dd></div>
            </dl>
            <ResponsiveContainer width="100%" height={180}>
              <AreaChart data={trend.data.chartData} margin={{ left: -20, right: 12, top: 5 }}>
                <defs>
                  <linearGradient id="outgoing-fill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0" stopColor="#7abc29" stopOpacity=".4" />
                    <stop offset="1" stopColor="#7abc29" stopOpacity=".01" />
                  </linearGradient>
                </defs>
                <CartesianGrid vertical={false} stroke="var(--rule)" />
                <XAxis dataKey="label" minTickGap={16} tickLine={false} axisLine={false} fontSize={10} />
                <YAxis allowDecimals={false} tickLine={false} axisLine={false} fontSize={10} />
                <Tooltip contentStyle={{ background: "var(--paper)", borderColor: "var(--rule)", borderRadius: 8 }} />
                <Area dataKey="quantity" type="monotone" name="Unit keluar" stroke="var(--leaf)" strokeWidth={2} fill="url(#outgoing-fill)" />
              </AreaChart>
            </ResponsiveContainer>
          </>
        )}
      </Panel>
      <Panel title="Perlu tindakan" subtitle="Semua periode dan cabang">
        {!query.data ? <DataState query={query} /> : <TaskList rows={[
          { name: "Pelacakan telat pasang", icon: Clock, count: summarize(query.data.progress).late, href: "/cabang/tracking" },
          { name: "Unit wajib retur", icon: ArrowUUpLeft, count: query.data.returns.units, href: "/transaksi/retur" },
          { name: "Menunggu verifikasi", icon: SealCheck, count: query.data.audit.pending, href: admin ? "/spi/verifikasi" : "/cabang/tracking" },
          { name: "Bukti dengan GPS berbeda", icon: MapPin, count: query.data.audit.mismatch, href: admin ? "/spi/gis" : "/laporan/pemasangan-aksesoris" },
        ]} />}
      </Panel>
      <Panel title="Distribusi terbaru" action={<More href="/transaksi/keluar">Lihat semua</More>}>
        {!transactions.data ? <DataState query={transactions} /> : !transactions.data.length ? <Empty /> : (
          <DataTable labels={["Nomor surat", "Waktu", "Status"]}>
            {transactions.data.map(row => (
              <tr key={row.id}><td>{row.referenceNo}</td><td>{formatDateTime(row.createdAt)}</td><td>{row.status}</td></tr>
            ))}
          </DataTable>
        )}
      </Panel>
      {admin && <Panel title="Aktivitas terbaru" action={<More href="/laporan/log">Log audit</More>}>
        {!history.data ? <DataState query={history} /> : !history.data.length ? <Empty /> : (
          <ul className="mt-3 divide-y divide-current/5">
            {history.data.map(row => (
              <li key={row.id} className="flex items-center justify-between gap-3 py-2">
                <span className="truncate" title={row.entity}>{row.entity || row.action}</span>
                <span className="dash-caption shrink-0">{formatDateTime(row.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>}
    </div>
  );
}

function Stationery() {
  const query = useDashboardData<AtkStats>("atk/stats");
  const [selected, setSelected] = useState("");
  if (!query.data) return <DataState query={query} />;
  const { thisMonth, topItems, topReceivers } = query.data;
  const units = [...new Set(topItems.map(item => item.unit))];
  const unit = units.includes(selected) ? selected : units[0];
  const ranked = topItems.filter(item => item.unit === unit);
  return (
    <div className="dash-grid">
      <Panel title="Penerimaan ATK" className="dash-wide" action={
        <div className="flex flex-wrap items-center gap-3">
          <More href="/transaksi/atk">Kelola dan cetak surat</More>
          <Link href="/transaksi/atk?baru=1" className="dash-button dash-primary"><Plus />Buat Surat Penerimaan</Link>
        </div>
      }>
        <dl className="dash-facts">
          <div><dt>Jenis ATK bulan ini</dt><dd>{formatNumber(thisMonth.itemCount)}</dd></div>
          <div><dt>Surat bulan ini</dt><dd>{formatNumber(thisMonth.receiptCount)}</dd></div>
          <div><dt>Terbanyak{unit && ` (${unit})`} · semua periode</dt><dd>{ranked[0]?.itemName ?? "—"}</dd></div>
          <div><dt>Penerima surat terbanyak · semua periode</dt><dd>{topReceivers[0]?.receiver ?? "—"}</dd></div>
        </dl>
      </Panel>
      <Panel title="ATK paling banyak keluar" subtitle="Per satuan · semua periode" action={units.length > 1 &&
        <Choice label="Satuan ATK" value={unit} options={units.map(value => ({ value, label: value }))} onChange={setSelected} />}>
        {!topItems.length ? <Empty /> : (
          <DataTable labels={["ATK", "Satuan", "Jumlah"]}>
            {ranked.map(row => <tr key={row.itemCode}><td>{row.itemName}</td><td>{row.unit}</td><td>{formatNumber(row.totalQty)}</td></tr>)}
          </DataTable>
        )}
      </Panel>
      <Panel title="Cabang dan bidang penerima" subtitle="Berdasarkan jumlah surat · semua periode">
        {!topReceivers.length ? <Empty /> : (
          <DataTable labels={["Tujuan", "Jenis ATK", "Surat"]}>
            {topReceivers.map(row => <tr key={row.destination}><td>{row.receiver}</td><td>{row.itemCount}</td><td>{formatNumber(row.receiptCount)}</td></tr>)}
          </DataTable>
        )}
      </Panel>
    </div>
  );
}

export default function DashboardPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  if (user?.role === "CABANG") return <CabangDashboardPage />;
  if (user?.role === "SPI") return <SpiDashboardPage />;
  return (
    <Dashboard
      view="warehouse"
      title="Analisis gudang"
      subtitle="Distribusi material, pemasangan di cabang, dan penerimaan ATK."
      actions={[
        { label: "Laporan", icon: FileText, onClick: () => navigate("/laporan/transaksi") },
        { label: "Distribusi", icon: Plus, onClick: () => navigate("/transaksi/keluar") },
      ]}
      tabs={[
        { id: "distribution", label: "Distribusi", icon: Truck, content: <Distribution /> },
        { id: "branches", label: "Cabang", icon: Buildings, content: <div className="dash-grid"><Branches /><Stocks /></div> },
        { id: "technicians", label: "Teknisi", icon: UsersThree, content: <Technicians /> },
        { id: "atk", label: "Penerimaan ATK", icon: ClipboardText, content: <Stationery /> },
      ]}
    />
  );
}
