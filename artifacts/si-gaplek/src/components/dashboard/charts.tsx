import { useId, useState } from "react";
import { Sector } from "recharts";
import { ArrowRight, Cube, SealCheck } from "@phosphor-icons/react";
import { formatCurrency, formatNumber } from "@/lib/utils";
import {
  compact, groupTotals, percent, stage, stages, sum, type Analytics, type Outgoing, type Progress, type Summary, type View,
} from "./data";
import { Choice, Empty, More, Panel } from "./controls";
import "./charts.css";

type ChartProps = { data: Analytics; summary: Summary; view: View };
const colors = ["#62b924", "#ff922e", "#8871e9", "#4386ef", "#a4b3ad"];
const category = (row: { category: string | null }) => row.category || "Tanpa kategori";
const branch = (row: Progress) => row.branchName.replace(/^Cabang\s+/i, "");

export function Rates({ data, view, summary }: ChartProps) {
  const audit = view === "audit";
  const byBranch = view !== "branch" && new Set(data.progress.map(p => p.branchId)).size > 1;
  const [grouping, setGrouping] = useState(byBranch ? "branch" : "item");
  const [highlight, setHighlight] = useState<string>();
  const choices = [
    ...(byBranch ? [{ value: "branch", label: "Per cabang" }] : []),
    { value: "item", label: "Per material" },
    { value: "category", label: "Per kategori" },
  ];
  const mode = !byBranch && grouping === "branch" ? "item" : grouping;
  const groups = groupTotals(data.progress,
    row => mode === "branch" ? branch(row) : mode === "category" ? category(row) : row.itemName,
    row => row.total,
    row => audit ? (stage(row.status) === 5 ? row.total : 0) : row.installed,
    4,
  );
  const overall = percent(audit ? summary.verified : summary.installed, summary.total);
  const best = groups.reduce((a, b) => b.done / b.total > a.done / a.total ? b : a, groups[0]);
  const selected = groups.find(g => g.name === highlight) ?? best;
  const title = audit ? "Verifikasi" : "Pemasangan";
  return (
    <section className="dash-panel dash-rates">
      <header className="dash-panel-head">
        <div className="rate-mode">
          <h2>{title}</h2>
          <Choice className="rate-select" label="Kelompok" options={choices} value={mode} onChange={setGrouping} />
        </div>
        {summary.total > 0 && (
          <div className="rate-total">
            <strong>{overall}%</strong>
            <span className="dash-caption">total</span>
            <svg width="45" height="22" viewBox="0 0 45 22" fill="none" aria-hidden="true">
              <path d="M0 13H12L15 7L20 19L25 2L29 13H45" stroke="#81bd5f" strokeWidth="1.5" />
            </svg>
          </div>
        )}
      </header>
      {!groups.length ? <Empty>Belum ada pelacakan pada periode ini.</Empty> : (
        <div className="rate-plot" role="group" aria-label={`${title} per kelompok. Garis putus-putus: ${overall}% dari seluruh unit.`}>
          <div className="rate-axis" aria-hidden="true">
            {[100, 75, 50, 25, 0].map(tick => Math.abs(overall - tick) > 9 && (
              <span key={tick} style={{ bottom: `${tick}%` }}>{tick}%</span>
            ))}
          </div>
          <div className="rate-baseline" style={{ bottom: `${overall}%` }} aria-hidden="true">
            <span>{overall}%</span>
          </div>
          {groups.map(group => {
            const rate = percent(group.done, group.total);
            const label = `${group.name}: ${group.done} dari ${group.total} (${rate}%)`;
            return (
              <button
                key={group.name}
                type="button"
                className="rate-column"
                aria-label={label}
                title={label}
                aria-pressed={group === selected}
                onClick={() => setHighlight(group.name)}
              >
                <span className="rate-fill" style={{ height: `${rate}%` }} />
                <span className="rate-bubble" style={{ bottom: `clamp(5px, ${rate}% - 33px, 100% - 33px)` }}>
                  <b>{rate}%</b>
                  <small>{compact(group.done)}/{compact(group.total)}</small>
                </span>
                <span className="rate-label">{group.name}</span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}

export function Composition({ groups, unit }: { groups: { name: string; total: number }[]; unit: string }) {
  const [pinned, setPinned] = useState<string>();
  const [hovered, setHovered] = useState<string>();
  const total = sum(groups, g => g.total);
  if (!total) return <Empty />;
  const segments = groups.map((g, i) => {
    const start = 90 - 360 * sum(groups.slice(0, i), prev => prev.total) / total;
    const sweep = 360 * g.total / total;
    const gap = groups.length === 1 ? 0 : Math.min(sweep / 8, 1.1);
    const fraction = g.total / total;
    return {
      ...g, color: colors[i % colors.length], start: start - gap, end: start - sweep + gap,
      share: fraction < 0.001 ? "<0,1%" : fraction.toLocaleString("id-ID", { style: "percent", maximumFractionDigits: 1 }),
    };
  });
  const active = segments.find(g => g.name === (hovered ?? pinned));
  const toggle = (name: string) => {
    setHovered(undefined);
    setPinned(name === pinned ? undefined : name);
  };
  return (
    <div className="mix-chart" onMouseLeave={() => setHovered(undefined)}>
      <div className="mix-ring">
        <svg viewBox="0 0 200 200" aria-hidden="true" onMouseLeave={() => setHovered(undefined)}>
          {segments.map((g, i) => (
            <Sector key={i} cx={100} cy={100} innerRadius={68} outerRadius={active === g ? 98 : 93}
              startAngle={g.start} endAngle={g.end} fill={g.color} cornerRadius={3}
              opacity={active && active !== g ? 0.38 : 1} onMouseEnter={() => setHovered(g.name)} onClick={() => toggle(g.name)} />
          ))}
        </svg>
        <div className="mix-center" aria-live="polite">
          <strong>{active?.share ?? (total >= 100000 ? compact(total) : formatNumber(total))}</strong>
          <span title={active?.name}>{active?.name ?? unit}</span>
        </div>
      </div>
      <ul className="mix-key" onMouseLeave={() => setHovered(undefined)}>
        {segments.map((g, i) => (
          <li key={i}>
            <button type="button" title={`${g.name}: ${formatNumber(g.total)} (${g.share})`}
              aria-pressed={pinned === g.name} data-active={active === g}
              onMouseEnter={() => setHovered(g.name)} onClick={() => toggle(g.name)}>
              <i style={{ background: g.color }} />
              <span className="truncate">{g.name}</span>
              <b>{formatNumber(g.total)}</b>
              <span className="dash-muted">{g.share}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Mix({ data, view }: ChartProps) {
  const [mode, setMode] = useState("category");
  const audit = view === "audit";
  const rows: (Outgoing | Progress)[] = audit ? data.progress : data.outgoing;
  const groups = groupTotals(rows,
    row => mode === "category" ? category(row) : row.itemName,
    row => "quantity" in row ? row.quantity : row.total,
  );
  const title = audit ? "Komposisi pelacakan" : view === "branch" ? "Komposisi kiriman" : "Komposisi distribusi";
  return (
    <Panel title={title} className="dash-mix"
      subtitle={mode === "category" ? "Berdasarkan kategori material" : "Berdasarkan jenis material"}
      action={<Choice label="Komposisi" value={mode} onChange={setMode}
        options={[{ value: "category", label: "Kategori" }, { value: "item", label: "Material" }]} />}>
      <Composition key={mode} groups={groups} unit="total unit" />
    </Panel>
  );
}

function MiniShare({ share }: { share: number }) {
  return (
    <span className="mini-share">
      <span aria-hidden="true">
        {[0, 25, 50, 75].map(tick => <i key={tick} data-on={share > tick} />)}
      </span>
      {share}%
    </span>
  );
}

export function Breakdown({ data, view, summary }: ChartProps) {
  const audit = view === "audit";
  const warehouse = view === "warehouse";
  const units = sum(data.outgoing, item => item.quantity);
  const value = sum(data.outgoing, item => item.value ?? 0);
  const branches = groupTotals(data.progress, branch, p => p.total, p => stage(p.status) === 5 ? p.total : 0, 6);
  const title = audit ? "Verifikasi per cabang" : warehouse ? "Material terbanyak keluar" : "Material kiriman";
  const rows = audit
    ? branches.slice(0, 5).map(g => ({
      name: g.name, amount: `${g.done}/${g.total}`, detail: "selesai", share: percent(g.done, g.total),
    }))
    : data.outgoing.slice(0, 5).map(item => ({
      name: item.itemName, amount: formatNumber(item.quantity),
      detail: warehouse ? `Rp${compact(item.value ?? 0)}` : `${item.documents} SJ`,
      share: percent(item.quantity, units),
    }));
  return (
    <Panel title={title} className="dash-breakdown" action={
      <span className="dash-tag">
        <Cube weight="fill" size={13} color="#ef7a15" />
        {audit ? (branches.length > 5 ? "5 teratas" : `${branches.length} cabang`) : `${data.documents} surat jalan`}
      </span>
    }>
      {!rows.length ? <Empty /> : (
        <>
          <div className="breakdown-total">
            <span className="dash-number" title={warehouse ? formatCurrency(value) : undefined}>
              {audit ? formatNumber(summary.verified) : warehouse ? `Rp${compact(value)}` : formatNumber(units)}
            </span>
            <span className="dash-muted">
              {audit ? `dari ${summary.total} unit` : warehouse ? `nilai ${formatNumber(units)} unit` : "unit dikirim"}
            </span>
          </div>
          <table className="breakdown-table">
            <thead className="sr-only">
              <tr>{[audit ? "Cabang" : "Material", audit ? "Diverifikasi" : "Unit", warehouse ? "Nilai" : audit ? "Status" : "Surat jalan", "Persentase"].map(label => <th key={label}>{label}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.name}>
                  <td title={row.name}><span>{row.name}</span></td>
                  <td>{row.amount}</td>
                  <td>{row.detail}</td>
                  <td><MiniShare share={row.share} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Panel>
  );
}

function Flower({ counts }: { counts: number[] }) {
  const id = useId();
  const petals = [1, 2, 3, 4, 5, 0];
  return (
    <svg className="tracking-flower" viewBox="0 0 220 202" role="img"
      aria-label={counts.map((value, i) => `${stages[i]}: ${value}`).join(", ")}>
      <defs>
        <path id={`${id}-petal`} d="M110 98 L68 25 Q56 3 82 3 H138 Q164 3 152 25 Z" />
        <clipPath id={`${id}-clip`}>
          {petals.map((stage, i) => (
            <use key={stage} href={`#${id}-petal`} transform={`rotate(${i * 60} 110 101)`} />
          ))}
        </clipPath>
        <filter id={`${id}-blur`} x="-45%" y="-45%" width="190%" height="190%">
          <feGaussianBlur stdDeviation="12" />
        </filter>
      </defs>
      <g clipPath={`url(#${id}-clip)`}>
        <rect width="220" height="202" fill="var(--track)" />
        <g filter={`url(#${id}-blur)`} className="flower-colors">
          <ellipse cx="110" cy="65" rx="68" ry="39" fill="#82e374" />
          <ellipse cx="112" cy="96" rx="58" ry="35" fill="#ffd565" />
          <ellipse cx="97" cy="115" rx="40" ry="23" fill="#ff9175" />
          <ellipse cx="174" cy="76" rx="15" ry="19" fill="#91e7a4" />
        </g>
      </g>
      {petals.map((index, i) => {
        const angle = i * Math.PI / 3;
        return (
          <g key={index} textAnchor="middle" fill="currentColor"
            transform={`translate(${110 + Math.sin(angle) * 70} ${101 - Math.cos(angle) * 70})`}>
            <text fontSize="16" fontWeight="590">{compact(counts[index])}</text>
            <text y="13" fontSize="10" opacity=".8">{stages[index]}</text>
          </g>
        );
      })}
    </svg>
  );
}

export function TrackingStatus({ summary, view }: ChartProps) {
  const audit = view === "audit";
  const done = audit ? summary.verified : summary.installed;
  const rate = percent(done, summary.total);
  return (
    <Panel title="Status pelacakan" className="dash-status"
      action={summary.total > 0 && <span className="dash-tag">{rate}% {audit ? "disetujui" : "terpasang"}</span>}>
      {!summary.total ? <Empty /> : (
        <div className="status-split">
          <Flower counts={summary.counts} />
          <div className="status-summary">
            <div className="flex flex-wrap items-baseline gap-1.5">
              <span className="dash-number">{formatNumber(summary.total)}</span>
              <span className="dash-muted">unit</span>
            </div>
            <div>
              <b>{percent(summary.verified, summary.total)}% selesai</b>
              <p className="dash-caption mt-2">{summary.verified} dari {summary.total} sudah diverifikasi SPI</p>
            </div>
            {audit ? <More href="/spi/verifikasi">Periksa bukti</More> : <More href="/cabang/tracking">Lihat pelacakan</More>}
          </div>
        </div>
      )}
    </Panel>
  );
}

type Axis = { name: string; code: string; value: number };

function Radar({ axes }: { axes: Axis[] }) {
  const id = useId();
  const max = Math.max(...axes.map(row => row.value), 1);
  const point = (i: number, r: number) => {
    const angle = i * Math.PI * 2 / axes.length;
    return [106 + Math.sin(angle) * r, 94 - Math.cos(angle) * r];
  };
  const polygon = (radius: (row: Axis) => number) => axes.map((row, i) => point(i, radius(row)).join(",")).join(" ");
  return (
    <svg viewBox="0 0 212 185" aria-hidden="true" className="dash-radar">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#f6aa24" stopOpacity=".25" />
          <stop offset="40%" stopColor="#ffc445" stopOpacity=".88" />
          <stop offset="74%" stopColor="#8cd12c" stopOpacity=".92" />
          <stop offset="100%" stopColor="#8cd12c" stopOpacity=".18" />
        </linearGradient>
      </defs>
      {[29, 59].map(r => <polygon key={r} points={polygon(() => r)} stroke="var(--rule)" fill="none" />)}
      {axes.map(({ code }, i) => {
        const [x, y] = point(i, 68);
        const [tx, ty] = point(i, 80);
        return (
          <g key={i}>
            <path d={`M106 94 L${x} ${y}`} stroke="var(--leaf)" strokeOpacity=".45" />
            <circle cx={x} cy={y} r="1.7" fill="var(--leaf)" />
            <text x={tx} y={ty + 3} fontSize="10" textAnchor="middle" fill="currentColor">
              {code.length > 8 ? `${code.slice(0, 7)}…` : code}
            </text>
          </g>
        );
      })}
      <polygon points={polygon(row => row.value / max * 59)} fill={`url(#${id})`} stroke="var(--leaf)" strokeWidth="1.3" />
    </svg>
  );
}

export function Volume({ data, view }: ChartProps) {
  const [mode, setMode] = useState("quantity");
  const choices = [{ label: "Unit", value: "quantity" }, { label: "Surat", value: "documents" }];
  if (view === "warehouse") choices.push({ label: "Nilai", value: "value" });
  const rows = data.outgoing.map(item => ({
    name: item.itemName, code: item.itemCode,
    value: mode === "value" ? item.value ?? 0 : mode === "documents" ? item.documents : item.quantity,
  })).sort((a, b) => b.value - a.value);
  const top = rows.slice(0, 5);
  const total = mode === "documents" ? data.documents : sum(rows, row => row.value);
  return (
    <Panel title="Sebaran material" className="dash-volume"
      subtitle={mode === "documents" ? "Porsi surat yang memuat tiap material" : `${data.outgoing.length} jenis material dikirim`}
      action={<div className="dash-segment" role="group" aria-label="Ukuran sebaran">
        {choices.map(c => (
          <button key={c.value} type="button" aria-pressed={mode === c.value} onClick={() => setMode(c.value)}>{c.label}</button>
        ))}
      </div>}>
      {!total ? <Empty /> : (
        <div className="volume-split">
          <ol>
            {top.map(row => (
              <li key={row.code} title={`${row.code} · ${row.name}`}>
                <span className="truncate">{row.name}</span>
                <b>{mode === "value" ? `Rp${compact(row.value)}` : formatNumber(row.value)}</b>
                <span className="dash-caption">{percent(row.value, total)}%</span>
              </li>
            ))}
          </ol>
          {top.length >= 3 && <Radar axes={top} />}
        </div>
      )}
    </Panel>
  );
}

export function Completion({ summary, view, onTab }: ChartProps & { onTab: (tab: string) => void }) {
  const audit = view === "audit";
  const done = audit ? summary.verifiedInstalled : summary.onTime;
  const rate = percent(done, summary.installed);
  return (
    <Panel title={audit ? "Progres verifikasi" : "Ketepatan pemasangan"} className="dash-completion"
      subtitle={audit ? "Unit terpasang yang disetujui SPI" : "Maksimal 7 hari sejak diterima cabang"}
      action={<button type="button" className="dash-tag" onClick={() => onTab(view === "warehouse" ? "branches" : audit ? "queue" : "install")}>
        <SealCheck size={13} color="#ed7b14" weight="fill" /> Rincian <ArrowRight size={12} />
      </button>}>
      {!summary.installed ? <Empty>Belum ada pemasangan.</Empty> : (
        <>
          <div className="completion-values">
            <div><span className="dash-number">{formatNumber(done)}</span> <span className="dash-muted">{audit ? "disetujui" : "tepat waktu"}</span></div>
            <div className="text-right"><b>{formatNumber(summary.installed)}</b><p className="dash-caption">Terpasang</p></div>
          </div>
          <div className="completion-label">
            <b>{audit ? "Terverifikasi" : "Tepat waktu"}</b>
            <span><b>{rate}%</b> dari {formatNumber(summary.installed)} unit</span>
          </div>
          <div className="completion-bar" role="progressbar" aria-label={audit ? "Terverifikasi" : "Tepat waktu"} aria-valuenow={done} aria-valuemax={summary.installed}>
            <div style={{ width: `${rate}%` }} />
            <span>0</span><span>{formatNumber(summary.installed)}</span>
          </div>
        </>
      )}
    </Panel>
  );
}
