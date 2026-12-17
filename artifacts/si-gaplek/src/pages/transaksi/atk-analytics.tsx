import { useId, useState, type ReactNode } from "react";
import { ArrowRight, Buildings, Files, Notebook, Package } from "@phosphor-icons/react";
import { BarChart, Bar, Cell, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Composition } from "@/components/dashboard/charts";
import { Choice, DataTable, Empty, Panel } from "@/components/dashboard/controls";
import { compact, groupTotals } from "@/components/dashboard/data";
import { Metric } from "@/components/dashboard/overview";
import { formatDay, timeline, unitTotals, type AtkReport, type Range } from "@/lib/atk-report";
import { formatNumber } from "@/lib/utils";

const views = {
  items: "Per barang", receivers: "Per penerima", timeline: "Per waktu", breakdown: "Barang per penerima",
};
export type BreakdownView = keyof typeof views;
type ReportProps = { report: AtkReport; range: Range };

function Trend({ report, range, onOpen }: ReportProps & { onOpen: () => void }) {
  const id = useId();
  const [selected, setMetric] = useState<"totalQty" | "receiptCount">("totalQty");
  const mixed = new Set(report.items.map(item => item.unit)).size > 1;
  const metric = mixed ? "receiptCount" : selected;
  const rows = timeline(report, range);
  const peak = rows.reduce((a, b) => b[metric] > a[metric] ? b : a);
  const quantityUnit = report.items[0].unit;
  const unit = metric === "totalQty" ? quantityUnit : "surat";
  const quantities = unitTotals(report, "period");
  const step = { hour: "jam", day: "hari", month: "bulan" }[report.interval];
  return (
    <Panel className="atk-trend" title="Tren penyerahan" subtitle={`Jumlah ${unit} per ${step} · WITA`} action={
      !mixed && <div className="atk-segments" role="group" aria-label="Tampilan tren">
        <button type="button" aria-pressed={metric === "totalQty"} onClick={() => setMetric("totalQty")}>{quantityUnit}</button>
        <button type="button" aria-pressed={metric === "receiptCount"} onClick={() => setMetric("receiptCount")}>Surat</button>
      </div>
    }>
      <div className="atk-peak">
        <span className="dash-caption">Tertinggi</span>
        <b>{formatNumber(peak[metric])} {unit}</b>
        <span className="dash-muted">{peak.label}</span>
        <button type="button" className="dash-link ml-auto" onClick={onOpen}>Per waktu <ArrowRight /></button>
      </div>
      <div className="atk-plot">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={rows} margin={{ left: 0, right: 6, bottom: 0, top: 5 }} barCategoryGap="18%">
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#8bcd55" />
                <stop offset="100%" stopColor="#9ce56b" stopOpacity=".28" />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="var(--rule)" strokeDasharray="3 4" />
            <XAxis dataKey="period" tickLine={false} axisLine={false} tickMargin={8} minTickGap={16}
              tick={{ fill: "var(--sub)", fontSize: 10.5 }}
              tickFormatter={(key: string) => report.interval === "hour" ? `${key}.00`
                : report.interval === "month" ? formatDay(`${key}-01`, "MMM") : formatDay(key, "d MMM")} />
            <YAxis allowDecimals={false} tickFormatter={compact} width={38} tickLine={false} axisLine={false}
              tick={{ fill: "var(--sub)", fontSize: 10.5 }} />
            <Tooltip cursor={{ fill: "var(--track)" }} isAnimationActive={false} content={({ active, payload }) => {
              const row = payload?.[0]?.payload as typeof rows[number] | undefined;
              return active && row ? (
                <div className="atk-chart-info">
                  <span className="dash-caption">{row.label} · WITA</span>
                  <b>{quantities(row.period) ? `${quantities(row.period)} · ` : ""}{formatNumber(row.receiptCount)} surat</b>
                </div>
              ) : null;
            }} />
            <Bar dataKey={metric} radius={[4, 4, 1, 1]} maxBarSize={32} isAnimationActive={false}>
              {rows.map(row => (
                <Cell key={row.period} fill={row === peak ? "var(--leaf)" : `url(#${id})`} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

export function AtkOverview({ report, range, onReport, onHistory, children }: ReportProps & {
  onReport: (view: BreakdownView) => void; onHistory: () => void; children: ReactNode;
}) {
  const { items, receivers, receiptCount } = report;
  const branches = receivers.filter(r => r.kind === "Cabang").length;
  const [selectedUnit, setSelectedUnit] = useState("");
  const units = [...new Set(items.map(item => item.unit))];
  const unit = units.includes(selectedUnit) ? selectedUnit : units[0];
  const groups = groupTotals(items.filter(i => i.unit === unit), item => item.itemName, item => item.totalQty);
  const totals = unitTotals(report)();
  const rankBy = units.length === 1 ? "totalQty" : "receiptCount";
  const ranked = [...receivers].sort((a, b) => b[rankBy] - a[rankBy]);
  return (
    <>
      <div className="dash-metrics">
        <Metric name="ATK keluar" icon={Package} value={totals ? <span className="atk-amounts">{totals}</span> : "0"}
          caption="Rincian per tujuan" hint={totals || "Jumlah barang menurut satuan."}
          onClick={() => onReport("breakdown")} />
        <Metric name="Surat penerimaan" icon={Files} value={formatNumber(receiptCount)}
          caption="Lihat riwayat surat" hint="Satu surat dihitung sekali walaupun memuat beberapa barang."
          onClick={onHistory} />
        <Metric name="Jenis ATK" icon={Notebook} value={formatNumber(items.length)}
          caption="Rekap per barang" hint="Jumlah kode ATK berbeda yang diserahkan."
          onClick={() => onReport("items")} />
        <Metric name="Tujuan" icon={Buildings} value={formatNumber(receivers.length)}
          caption={<><b>{branches}</b> cabang · <b>{receivers.length - branches}</b> bidang</>}
          hint="Jumlah cabang dan bidang yang menerima ATK." onClick={() => onReport("receivers")} />
      </div>
      {!receiptCount ? (
        <Empty>Belum ada penyerahan ATK yang sesuai dengan filter.</Empty>
      ) : (
        <div className="dash-grid">
          <Trend report={report} range={range} onOpen={() => onReport("timeline")} />
          {report.receiptLines ? (
            <Panel title="Barang pilihan" subtitle="Jumlah keluar per barang" action={
              <button type="button" className="dash-link" onClick={() => onReport("items")}>Rekap <ArrowRight /></button>
            }>
              <DataTable labels={["Nama ATK", "Surat", "Jumlah"]}>
                {items.map(item => <tr key={item.itemCode}>
                  <td>{item.itemName}</td><td>{formatNumber(item.receiptCount)}</td><td>{formatNumber(item.totalQty)} {item.unit}</td>
                </tr>)}
              </DataTable>
            </Panel>
          ) : <Panel title="Komposisi ATK" subtitle="Jumlah keluar per satuan" className="dash-mix" action={
            units.length > 1
              ? <Choice label="Satuan ATK" value={unit} options={units.map(value => ({ value, label: value }))} onChange={setSelectedUnit} />
              : <button type="button" className="dash-link" onClick={() => onReport("items")}>Semua jenis <ArrowRight /></button>
          }>
            <Composition key={unit} groups={groups} unit={unit} />
          </Panel>}
          <Panel title="Penerima terbanyak" subtitle={rankBy === "receiptCount" ? "Berdasarkan jumlah surat berbeda" : `Berdasarkan jumlah yang diterima (${unit})`} action={
            <button type="button" className="dash-link" onClick={() => onReport("receivers")}>Semua tujuan <ArrowRight /></button>
          }>
            <ol className="atk-ranks">
              {ranked.slice(0, 5).map((row, i) => (
                <li key={row.destination}>
                  <span className="dash-muted">{String(i + 1).padStart(2, "0")}</span>
                  <div className="min-w-0">
                    <strong className="block truncate" title={row.receiver}>{row.receiver}</strong>
                    <span className="dash-caption">{row.kind}{rankBy === "totalQty" && ` · ${formatNumber(row.receiptCount)} surat`}</span>
                  </div>
                  <div className="atk-track"><span style={{ width: `${100 * row[rankBy] / ranked[0][rankBy]}%` }} /></div>
                  <b>{formatNumber(row[rankBy])} {rankBy === "receiptCount" ? "surat" : unit}</b>
                </li>
              ))}
            </ol>
          </Panel>
          {children}
        </div>
      )}
    </>
  );
}

export function AtkBreakdown({ report, range, view, onChange }: ReportProps & {
  view: BreakdownView; onChange: (view: BreakdownView) => void;
}) {
  const rows = view === "timeline" ? timeline(report, range) : report[view];
  const showItem = view === "items" || view === "breakdown";
  const showDestination = view === "receivers" || view === "breakdown";
  const totals = unitTotals(report)();
  const amounts = unitTotals(report, view === "timeline" ? "period" : "destination");
  const headings = [
    ...(showDestination ? ["Tujuan", "Jenis"] : []),
    ...(showItem ? ["Kode", "Nama ATK", "Satuan"] : []),
    ...(view === "timeline" ? ["Waktu (WITA)"] : []),
    "Surat", showItem ? "Jumlah ATK" : "Jumlah per satuan",
  ];
  return (
    <Panel className="atk-breakdown" title={`Rekap ${views[view].toLowerCase()}`}
      subtitle={report.receiptLines ? "PDF dan Excel hanya memuat barang pilihan dan rinciannya per surat." : "Pilih barang untuk membatasi isi rekap, PDF, dan Excel."}
      action={<Choice value={view} label="Kelompok rekap" onChange={value => onChange(value as BreakdownView)}
        options={Object.entries(views).map(([value, label]) => ({ value, label }))} />}>
      <DataTable labels={headings}>
        {rows.map((row, index) => (
          <tr key={index}>
            {showDestination && "receiver" in row && <><td>{row.receiver}</td><td className="dash-muted">{row.kind}</td></>}
            {showItem && "itemName" in row && <><td className="dash-muted">{row.itemCode}</td><td>{row.itemName}</td><td>{row.unit}</td></>}
            {"label" in row && <td>{row.label}</td>}
            <td>{formatNumber(row.receiptCount)}</td>
            <td>{!showItem
              ? amounts(view === "timeline" && "period" in row ? row.period : "destination" in row ? row.destination : "") || "0"
              : formatNumber(row.totalQty)}</td>
          </tr>
        ))}
      </DataTable>
      <div className="atk-total">
        <span>{formatNumber(report.receiptCount)} surat berbeda</span>
        <b>Total {totals || "0"}</b>
      </div>
    </Panel>
  );
}
