import * as XLSX from "xlsx";

export interface SpiAuditReportRow {
  evidenceId: number;
  referenceNo: string;
  branchName: string;
  detectedDistrict: string | null;
  targetDistrict: string | null;
  validGps: boolean;
  isCrossDistrict: boolean;
  locationMismatch: boolean;
  locationDeviationMeters: string | number | null;
  evidenceStatus: string;
  verificationStatus?: string;
  verificationNotes?: string;
  verifiedAt?: string;
  auditorName?: string;
  itemName: string;
  quantity: number | null;
  createdAt: string;
}

export function auditValues(row: SpiAuditReportRow) {
  const meters = row.validGps && row.locationDeviationMeters != null
    ? Number(row.locationDeviationMeters) : NaN;
  const anomaly = !row.validGps ? "GPS TIDAK VALID" : row.isCrossDistrict ? "LINTAS WILAYAH"
    : row.locationMismatch ? "DEVIASI TINGGI" : "TANPA ANOMALI";
  return {
    anomaly,
    district: row.validGps && row.detectedDistrict || "-",
    deviation: Number.isFinite(meters) ? meters.toFixed(2) : "-",
    status: row.verificationStatus || row.evidenceStatus,
    date: row.verifiedAt ? new Date(row.verifiedAt).toLocaleDateString("id-ID", { timeZone: "Asia/Makassar" }) : "-",
  };
}

export function auditExportRow(row: SpiAuditReportRow, index: number) {
  const values = auditValues(row);
  return [
    index + 1, row.referenceNo, row.branchName, values.district, row.itemName,
    row.quantity ?? "-", values.anomaly, values.deviation, values.status,
    row.verificationNotes || "-", values.date, row.auditorName || "-",
  ];
}

export function exportLaporanAuditSpiExcel(
  data: SpiAuditReportRow[],
  filename = `LAPORAN_AUDIT_SPI_${Date.now()}`
) {
  const wb = XLSX.utils.book_new();

  const rows: any[][] = [];

  rows.push([]);
  rows.push(["LAPORAN AUDIT & VERIFIKASI LAPANGAN (SPI)"]);
  rows.push([]);

  rows.push([
    "NO",
    "NO. SURAT JALAN",
    "CABANG ASAL",
    "KECAMATAN FISIK (GPS)",
    "NAMA AKSESORIS",
    "JUMLAH",
    "STATUS ANOMALI",
    "DEVIASI (METER)",
    "KEPUTUSAN SPI",
    "CATATAN AUDITOR",
    "TANGGAL AUDIT",
    "AUDITOR",
  ]);

  data.forEach((row, index) => rows.push(auditExportRow(row, index)));

  const ws = XLSX.utils.aoa_to_sheet(rows);

  ws["!cols"] = [
    { wch: 5 }, // NO
    { wch: 20 }, // SPK
    { wch: 18 }, // CABANG
    { wch: 25 }, // KECAMATAN
    { wch: 30 }, // NAMA AKSESORIS
    { wch: 10 }, // JUMLAH
    { wch: 18 }, // ANOMALI
    { wch: 15 }, // DEVIASI
    { wch: 15 }, // KEPUTUSAN
    { wch: 35 }, // CATATAN
    { wch: 15 }, // TGL AUDIT
    { wch: 20 }, // AUDITOR
  ];

  XLSX.utils.book_append_sheet(wb, ws, "Laporan_SPI");
  XLSX.writeFile(wb, `${filename}.xlsx`);
}
