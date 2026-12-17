import { Link } from "wouter";
import { CaretRight, type Icon } from "@phosphor-icons/react";
import { formatDate, formatNumber } from "@/lib/utils";
import type { BranchStockRow } from "@/lib/branch-stock";
import { DataState, DataTable, Empty, More, Panel } from "./controls";
import { countdown, initialFilters, percent, sum, summarize, useAnalytics, useDashboardData, type Progress } from "./data";

interface Task {
  icon: Icon;
  name: string;
  count: number;
  href: string;
}

export function TaskList({ rows }: { rows: Task[] }) {
  return (
    <ul className="dash-tasks">
      {rows.map(({ name, icon: Icon, count, href }) => (
        <li key={name}>
          <Link href={href}>
            <Icon size={17} weight="duotone" />
            <span className="flex-1">{name}</span>
            <b data-active={count > 0}>{formatNumber(count)}</b>
            <CaretRight size={13} />
          </Link>
        </li>
      ))}
    </ul>
  );
}

interface Technician {
  name: string;
  branchName: string;
  count: number;
  verifiedCount: number;
  totalUnits: number;
}

export function Technicians() {
  const query = useDashboardData<{ leaderboard: Technician[] }>("reports/technicians?summaryOnly=true");
  const rows = query.data?.leaderboard;
  return (
    <Panel title="Teknisi teratas" subtitle="Urutan berdasarkan jumlah unit terpasang. Bukti batal atau ditolak tidak dihitung."
      action={<More href="/laporan/teknisi">Laporan teknisi</More>}>
      {!rows ? <DataState query={query} /> : !rows.length ? <Empty>Belum ada pemasangan.</Empty> : (
        <DataTable labels={["Peringkat", "Teknisi", "Cabang", "Titik pemasangan", "Terverifikasi", "Unit"]}>
          {rows.map((row, i) => (
            <tr key={`${row.name}-${row.branchName}`}>
              <td>{i + 1}</td>
              <td className="font-medium">{row.name}</td>
              <td>{row.branchName}</td>
              <td>{formatNumber(row.count)}</td>
              <td>{formatNumber(row.verifiedCount)}</td>
              <td className="font-semibold">{formatNumber(row.totalUnits)}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </Panel>
  );
}

export function Stocks({ branch = false }: { branch?: boolean }) {
  const query = useDashboardData<{ data: BranchStockRow[] }>("branch-stocks");
  const rows = query.data?.data;
  const total = sum(rows ?? [], row => row.availableQuantity);
  return (
    <Panel title="Persediaan cabang" className="dash-wide"
      subtitle={rows && `${formatNumber(total)} unit tersedia · ${rows.filter(row => row.availableQuantity <= row.minimumStock).length} baris di batas minimum atau kurang`}
      action={<More href="/cabang/stok-material">Buka stok</More>}>
      {!rows ? <DataState query={query} /> : !rows.length ? <Empty>Belum ada persediaan.</Empty> : (
        <DataTable labels={[...(branch ? [] : ["Cabang"]), "Kode", "Material", "Batas minimum", "Stok fisik", "Cadangan retur", "Tersedia", "Pembaruan"]}>
          {rows.map(row => (
            <tr key={row.id}>
              {!branch && <td>{row.branchName}</td>}
              <td className="dash-muted">{row.itemCode}</td>
              <td>{row.itemName}</td>
              <td>{row.minimumStock}</td>
              <td>{formatNumber(row.quantity)}</td>
              <td>{formatNumber(row.reservedForReturn)}</td>
              <td className={row.availableQuantity <= row.minimumStock ? "dash-warning" : "font-semibold"}>{formatNumber(row.availableQuantity)} {row.unitName}</td>
              <td>{formatDate(row.updatedAt)}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </Panel>
  );
}

export function Branches() {
  const query = useAnalytics(initialFilters);
  const groups = new Map<number, Progress[]>();
  for (const row of query.data?.progress ?? []) {
    const group = groups.get(row.branchId) ?? [];
    group.push(row);
    groups.set(row.branchId, group);
  }
  const rows = Array.from(groups, ([id, group]) => ({
    id, name: group[0].branchName, ...summarize(group),
  })).sort((a, b) => b.installed - a.installed || b.verified - a.verified);
  return (
    <Panel title="Pemasangan per cabang" className="dash-wide"
      subtitle="Semua periode · diurutkan berdasarkan jumlah pelacakan yang sudah dipasang."
      action={<More href="/laporan/pemasangan-aksesoris">Laporan pemasangan</More>}>
      {!query.data ? <DataState query={query} /> : !rows.length ? <Empty /> : (
        <DataTable labels={["Cabang", "Dikirim", "Belum dipasang", "Telat pasang", "Terpasang", "Terverifikasi", "Progres"]}>
          {rows.map(row => (
            <tr key={row.id}>
              <td className="font-medium">{row.name}</td>
              <td>{formatNumber(row.total)}</td>
              <td>{formatNumber(row.waiting)}</td>
              <td className={row.late ? "dash-warning" : ""}>{formatNumber(row.late)}</td>
              <td>{formatNumber(row.installed)}</td>
              <td>{formatNumber(row.verified)}</td>
              <td>{percent(row.installed, row.total)}%</td>
            </tr>
          ))}
        </DataTable>
      )}
    </Panel>
  );
}

interface Obligation {
  allocationId: number;
  referenceNo: string;
  branchName: string;
  itemName: string;
  outstandingQty: number;
  returnDueAt: string | null;
  overdue: boolean;
}

export function Obligations({ audit = false }: { audit?: boolean }) {
  const query = useDashboardData<Obligation[]>("branch/return-obligations");
  const rows = query.data;
  return (
    <Panel title="Selisih wajib retur" className="dash-wide"
      subtitle="Kembalikan ke gudang maksimal 7 hari setelah verifikasi SPI."
      action={!audit && <More href="/transaksi/retur">Kelola retur</More>}>
      {!rows ? <DataState query={query} /> : !rows.length ? <Empty>Tidak ada sisa yang wajib dikembalikan.</Empty> : (
        <DataTable labels={["Surat jalan", "Cabang", "Material", "Sisa unit", "Batas retur", "Status"]}>
          {rows.map(row => (
            <tr key={row.allocationId}>
              <td>{row.referenceNo}</td>
              <td>{row.branchName}</td>
              <td>{row.itemName}</td>
              <td>{formatNumber(row.outstandingQty)}</td>
              <td>{formatDate(row.returnDueAt)}</td>
              <td className={row.overdue ? "dash-warning" : ""}>{countdown(row.returnDueAt) || "Wajib retur"}</td>
            </tr>
          ))}
        </DataTable>
      )}
    </Panel>
  );
}
