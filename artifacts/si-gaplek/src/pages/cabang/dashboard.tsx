import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowUUpLeft, QrCode, Stack, Truck, UsersThree, Wrench } from "@phosphor-icons/react";
import { BarcodeScanner } from "@/components/barcode-scanner";
import { Dashboard } from "@/components/dashboard/shell";
import { DataState, DataTable, Empty, More, Panel } from "@/components/dashboard/controls";
import { countdown, initialFilters, sum, useAnalytics, useDashboardData } from "@/components/dashboard/data";
import { Obligations, Stocks, Technicians } from "@/components/dashboard/operations";
import { useAuth } from "@/lib/auth-context";
import { formatDate, formatDateTime, formatNumber } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";
import { MobileBranchHome } from "./mobile-branch-home";

type Shipment = {
  id: number;
  referenceNo: string;
  transactionDate: string;
  warehouseName: string | null;
  items: { quantity: number; itemName: string }[];
  isFullyReceived: boolean;
  pendingUnits: number;
};

function Shipments() {
  const query = useDashboardData<{ data: Shipment[] }>("branch/shipments");
  const rows = query.data?.data;
  return (
    <Panel title="Kiriman gudang" subtitle="Pilih surat jalan untuk memeriksa atau menerima kiriman."
      action={<More href="/cabang/receive">Penerimaan barang</More>}>
      {!rows ? <DataState query={query} /> : !rows.length ? <Empty>Belum ada kiriman.</Empty> : (
        <DataTable labels={["Surat jalan", "Tanggal", "Gudang", "Jenis", "Unit", "Status", "Tindakan"]}>
          {rows.map(row => (
            <tr key={row.id}>
              <td className="font-medium">{row.referenceNo}</td>
              <td>{formatDate(row.transactionDate)}</td>
              <td>{row.warehouseName || "—"}</td>
              <td>{row.items.length}</td>
              <td>{formatNumber(sum(row.items, item => item.quantity))}</td>
              <td>{row.isFullyReceived ? "Diterima" : `${row.pendingUnits} belum diterima`}</td>
              <td><More href={`/cabang/receive?shipment=${encodeURIComponent(row.referenceNo)}`}>{row.isFullyReceived ? "Lihat" : "Terima"}</More></td>
            </tr>
          ))}
        </DataTable>
      )}
    </Panel>
  );
}

function Installations() {
  const query = useAnalytics(initialFilters);
  const rows = query.data?.progress.filter(row => row.nextDeadline)
    .sort((a, b) => Date.parse(a.nextDeadline!) - Date.parse(b.nextDeadline!));
  return (
    <Panel title="Menunggu pemasangan" subtitle="Wajib dipasang dalam 7 hari sejak diterima. Batas terdekat ditampilkan lebih dulu."
      action={<More href="/cabang/pemasangan">Alokasi dan bukti foto</More>}>
      {!rows ? <DataState query={query} /> : !rows.length ? <Empty>Tidak ada material yang menunggu pemasangan.</Empty> : (
        <DataTable labels={["Material", "Cabang", "Status", "Pelacakan", "Batas terdekat", "Sisa waktu"]}>
          {rows.map(row => (
            <tr key={`${row.branchId}-${row.itemId}-${row.status}`}>
              <td>{row.itemName}</td>
              <td>{row.branchName}</td>
              <td>{row.status === "DITERIMA_CABANG" ? "Diterima" : "Perlu bukti"}</td>
              <td>{formatNumber(row.total)}</td>
              <td>{formatDateTime(row.nextDeadline)}</td>
              <td className={row.lateInstallation ? "dash-warning" : ""}>{countdown(row.nextDeadline)}</td>
            </tr>
          ))}
        </DataTable>
      )}
      <div className="mt-4"><More href="/cabang/tracking">Riwayat pelacakan</More></div>
    </Panel>
  );
}

export default function CabangDashboardPage() {
  const { user } = useAuth();
  const [, navigate] = useLocation();
  const [scannerOpen, setScannerOpen] = useState(false);
  const mobile = useIsMobile();
  if (mobile && user?.role === "CABANG") return <MobileBranchHome />;
  return (
    <>
      <Dashboard
        view="branch"
        title={user?.branchName || "Operasional cabang"}
        subtitle="Kiriman, stok, dan batas pemasangan 7 hari sejak barang diterima."
        actions={[
          { label: "Pindai surat", icon: QrCode, onClick: () => setScannerOpen(true) },
          { label: "Catat pasang", icon: Wrench, onClick: () => navigate("/cabang/pemasangan") },
        ]}
        tabs={[
          { id: "shipments", label: "Kiriman", icon: Truck, content: <Shipments /> },
          { id: "install", label: "Pemasangan", icon: Wrench, content: <Installations /> },
          { id: "stock", label: "Stok", icon: Stack, content: <Stocks branch={user?.role === "CABANG"} /> },
          { id: "returns", label: "Retur", icon: ArrowUUpLeft, content: <Obligations /> },
          { id: "technicians", label: "Teknisi", icon: UsersThree, content: <Technicians /> },
        ]}
      />
      <BarcodeScanner open={scannerOpen} onClose={() => setScannerOpen(false)} onDetected={code => {
        setScannerOpen(false);
        navigate(`/cabang/receive?scan=${encodeURIComponent(code)}`);
      }} />
    </>
  );
}
