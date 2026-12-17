import { Link, useLocation } from "wouter";
import { Buildings, Clock, FileText, MapTrifold, SealCheck, UsersThree } from "@phosphor-icons/react";
import { Dashboard } from "@/components/dashboard/shell";
import { DataState, DataTable, Empty, More, Panel } from "@/components/dashboard/controls";
import { countdown, initialFilters, useAnalytics, useDashboardData } from "@/components/dashboard/data";
import { Branches, Obligations, Technicians } from "@/components/dashboard/operations";
import { formatDateTime } from "@/lib/utils";
import { evidenceLocation } from "@/lib/evidence-location";

type Queue = {
  data: {
    evidenceUuid: string;
    branchName: string;
    referenceNo: string;
    itemName: string;
    locationMismatch: boolean;
    latitude: string | null;
    longitude: string | null;
    isCrossDistrict: boolean;
    createdAt: string;
  }[];
  pagination: { total: number };
};

function VerificationQueue() {
  const query = useDashboardData<Queue>("spi/pending?limit=20");
  const queue = query.data;
  return (
    <Panel title="Antrean verifikasi" subtitle={queue && `${queue.data.length} dari ${queue.pagination.total} bukti · paling lama menunggu`}
      action={<More href="/spi/verifikasi">Periksa bukti</More>}>
      {!queue ? <DataState query={query} /> : !queue.data.length ? <Empty>Semua bukti sudah diperiksa.</Empty> : (
        <DataTable labels={["Dikirim", "Surat jalan", "Cabang", "Material", "Lokasi"]}>
          {queue.data.map(row => (
            <tr key={row.evidenceUuid}>
              <td>{formatDateTime(row.createdAt)}</td>
              <td><Link className="font-medium text-primary hover:underline" href={`/spi/verifikasi?bukti=${encodeURIComponent(row.evidenceUuid)}`}>{row.referenceNo}</Link></td>
              <td>{row.branchName}</td>
              <td>{row.itemName}</td>
              <td className={!evidenceLocation(row.latitude, row.longitude) || row.locationMismatch || row.isCrossDistrict ? "dash-warning" : ""}>
                {!evidenceLocation(row.latitude, row.longitude) ? "GPS tidak valid" : row.isCrossDistrict ? "Lintas wilayah" : row.locationMismatch ? "GPS berbeda" : "GPS tersedia"}
              </td>
            </tr>
          ))}
        </DataTable>
      )}
    </Panel>
  );
}

function FollowUp() {
  const query = useAnalytics(initialFilters);
  const rows = query.data?.progress.filter(row => row.lateInstallation)
    .sort((a, b) => b.lateInstallation - a.lateInstallation);
  return (
    <div className="dash-grid">
      <Panel title="Lewat batas pemasangan" className="dash-wide" subtitle="Belum dipasang lebih dari 7 hari setelah cabang menerima barang."
        action={<More href="/spi/laporan-audit">Laporan audit</More>}>
        {!rows ? <DataState query={query} /> : !rows.length ? <Empty>Tidak ada pemasangan yang terlambat.</Empty> : (
          <DataTable labels={["Cabang", "Material", "Unit telat", "Batas paling awal", "Keterlambatan"]}>
            {rows.map(row => (
              <tr key={`${row.branchId}-${row.itemId}-${row.status}`}>
                <td>{row.branchName}</td><td>{row.itemName}</td><td>{row.lateInstallation}</td>
                <td>{formatDateTime(row.nextDeadline)}</td><td className="dash-warning">{countdown(row.nextDeadline)}</td>
              </tr>
            ))}
          </DataTable>
        )}
      </Panel>
      <Obligations audit />
    </div>
  );
}

export default function SpiDashboardPage() {
  const [, navigate] = useLocation();
  return (
    <Dashboard
      view="audit"
      title="Pengawasan SPI"
      subtitle="Ketepatan pemasangan, lokasi GPS, dan verifikasi bukti cabang."
      actions={[
        { label: "Peta GIS", icon: MapTrifold, onClick: () => navigate("/spi/gis") },
        { label: "Verifikasi", icon: SealCheck, onClick: () => navigate("/spi/verifikasi") },
      ]}
      tabs={[
        { id: "queue", label: "Antrean bukti", icon: FileText, content: <VerificationQueue /> },
        { id: "branches", label: "Cabang", icon: Buildings, content: <Branches /> },
        { id: "followup", label: "Tindak lanjut", icon: Clock, content: <FollowUp /> },
        { id: "technicians", label: "Teknisi", icon: UsersThree, content: <Technicians /> },
      ]}
    />
  );
}
