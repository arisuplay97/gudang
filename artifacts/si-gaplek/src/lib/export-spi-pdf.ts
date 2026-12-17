import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { auditExportRow, type SpiAuditReportRow } from "./export-spi-excel";

export function exportLaporanAuditSpiPdf(
  data: SpiAuditReportRow[],
  filename = `LAPORAN_AUDIT_SPI_${Date.now()}`
) {
  const doc = new jsPDF({
    orientation: "landscape",
    unit: "mm",
    format: "a4",
  });

  // Title
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("LAPORAN AUDIT & VERIFIKASI LAPANGAN (SPI)", 14, 20);

  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("PERUMDAM TIRTA ARDHIA RINJANI KABUPATEN LOMBOK TENGAH", 14, 26);

  const tableData = data.map(auditExportRow);

  autoTable(doc, {
    startY: 35,
    margin: { left: 14, right: 14 },
    head: [
      [
        "NO",
        "NO. SURAT JALAN",
        "CABANG ASAL",
        "KEC. FISIK",
        "NAMA AKSESORIS",
        "JUMLAH",
        "STATUS ANOMALI",
        "DEVIASI (M)",
        "KEPUTUSAN",
        "CATATAN",
        "TGL AUDIT",
        "AUDITOR",
      ],
    ],
    body: tableData,
    theme: "grid",
    headStyles: {
      fillColor: [12, 74, 110], // sky-900
      textColor: 255,
      fontSize: 7,
      halign: "center",
      valign: "middle",
    },
    bodyStyles: {
      fontSize: 7,
      valign: "middle",
    },
    columnStyles: {
      0: { halign: "center", cellWidth: 10 },
      1: { cellWidth: 25 },
      2: { cellWidth: 20 },
      3: { cellWidth: 20 },
      4: { cellWidth: 35 },
      5: { halign: "center", cellWidth: 15 },
      6: { cellWidth: 25 },
      7: { halign: "center", cellWidth: 15 },
      8: { halign: "center", cellWidth: 29 },
      10: { halign: "center", cellWidth: 20 },
      11: { cellWidth: 25 },
    },
    styles: {
      overflow: "linebreak",
      cellPadding: 2,
    },
    alternateRowStyles: {
      fillColor: [248, 250, 252], // slate-50
    },
  });

  doc.save(`${filename}.pdf`);
}
