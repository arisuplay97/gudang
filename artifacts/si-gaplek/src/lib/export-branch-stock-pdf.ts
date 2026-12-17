import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { formatDate } from "./utils";
import { stockLabel, stockMovement, stockStatus, type StockBalance } from "./branch-stock";

export interface BranchStockPdfRow extends StockBalance {
  branchName: string;
  itemCode: string;
  itemName: string;
  categoryName: string | null;
  unitName: string | null;
  updatedAt?: string;
}

export interface BranchLedgerPdfRow {
  movementDate: string;
  movementType: string;
  direction: "in" | "out";
  quantity: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceNo?: string | null;
  userName?: string | null;
  notes?: string | null;
}

// ── Palette Warna Resmi Perumdam ──
const NAVY: [number, number, number] = [15, 62, 104];
const TEAL: [number, number, number] = [2, 132, 199];
const TEXT_DARK: [number, number, number] = [30, 41, 59];
const TEXT_MUTED: [number, number, number] = [100, 116, 139];
const BORDER_COLOR: [number, number, number] = [226, 232, 240];

/**
 * 1. Cetak Berita Acara Rekapitulasi Sisa Stok Material Cabang
 */
export function exportBeritaAcaraStokCabangPdf(params: {
  branchName: string;
  rows: BranchStockPdfRow[];
  printedBy?: string;
}) {
  const { branchName, rows, printedBy = "Admin Cabang" } = params;
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const now = new Date();
  const dateStr = now.toLocaleDateString("id-ID", {
    timeZone: "Asia/Makassar",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const timeStr = now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar" });
  const year = now.toLocaleDateString("id-ID", { year: "numeric", timeZone: "Asia/Makassar" });
  const docNumber = `BA-STOK/${branchName.toUpperCase().replace(/\s+/g, "-")}/${year}/${String(now.getTime()).slice(-5)}`;

  // ── KOP SURAT RESMI ──
  doc.setFillColor(...NAVY);
  doc.rect(14, 12, 182, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...NAVY);
  doc.text("PERUMDAM TIRTA ARDHIA RINJANI", 14, 21);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text("KABUPATEN LOMBOK TENGAH - PROVINSI NUSA TENGGARA BARAT", 14, 26);
  doc.text("Sistem Informasi Pergudangan & Pelacakan Aksesoris (SI GAPLEK)", 14, 30);

  // Garis Pemisah Kop
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.5);
  doc.line(14, 33, 196, 33);
  doc.setDrawColor(...TEAL);
  doc.setLineWidth(1.2);
  doc.line(14, 33, 50, 33);

  // ── JUDUL BERITA ACARA ──
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.setTextColor(...NAVY);
  doc.text("BERITA ACARA REKAPITULASI SISA STOK MATERIAL CABANG", 105, 41, { align: "center" });

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text(`Nomor Registrasi: ${docNumber}`, 105, 46, { align: "center" });

  // ── METADATA KOTAK RINGKASAN ──
  const physical = rows.reduce((acc, r) => acc + r.quantity, 0);
  const reserved = rows.reduce((acc, r) => acc + r.reservedForReturn, 0);
  const available = rows.reduce((acc, r) => acc + r.availableQuantity, 0);

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.3);
  doc.roundedRect(14, 51, 182, 18, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(8);
  doc.setTextColor(...NAVY);
  doc.text("UNIT KERJA / CABANG:", 18, 57);
  doc.text("TANGGAL PENGECEKAN:", 18, 64);

  doc.setFont("helvetica", "normal");
  doc.setTextColor(...TEXT_DARK);
  doc.text(branchName, 60, 57);
  doc.text(`${dateStr} pukul ${timeStr} WITA`, 60, 64);

  doc.setFont("helvetica", "bold");
  doc.setTextColor(...NAVY);
  doc.text("FISIK / RETUR:", 125, 57);
  doc.text("TERSEDIA:", 125, 64);

  doc.setFont("helvetica", "normal");
  doc.setTextColor(...TEXT_DARK);
  doc.text(`${physical} / ${reserved} unit`, 155, 57);
  doc.text(`${available} unit`, 155, 64);

  // ── TABEL DATA STOK ──
  const tableBody = rows.map((r, idx) => [
      idx + 1,
      r.branchName,
      [r.itemCode, r.itemName, r.categoryName].filter(Boolean).join("\n"),
      r.quantity,
      r.reservedForReturn,
      r.availableQuantity,
      r.unitName || "pcs",
      r.minimumStock ?? 5,
      stockLabel[stockStatus(r)].toUpperCase(),
  ]);

  autoTable(doc, {
    startY: 73,
    margin: { left: 14, right: 14 },
    head: [
      [
        "NO",
        "CABANG",
        "KODE / MATERIAL / KATEGORI",
        "FISIK",
        "CADANGAN RETUR",
        "TERSEDIA",
        "SATUAN",
        "MIN.",
        "STATUS",
      ],
    ],
    body: tableBody,
    theme: "striped",
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: 1.6,
      textColor: TEXT_DARK,
      valign: "middle",
      lineColor: BORDER_COLOR,
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 7,
      halign: "center",
    },
    columnStyles: {
      0: { halign: "center", cellWidth: 9 },
      1: { cellWidth: 27 },
      2: { cellWidth: 47 },
      3: { halign: "right", cellWidth: 15 },
      4: { halign: "right", cellWidth: 20 },
      5: { halign: "right", cellWidth: 18, fontStyle: "bold" },
      6: { halign: "center", cellWidth: 15 },
      7: { halign: "right", cellWidth: 12 },
      8: { halign: "center", cellWidth: 19, fontStyle: "bold" },
    },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 8) {
        const text = String(data.cell.raw);
        if (text === "AMAN") {
          data.cell.styles.textColor = [22, 101, 52];
        } else if (text === "MENIPIS") {
          data.cell.styles.textColor = [194, 65, 12];
        } else {
          data.cell.styles.textColor = [185, 28, 28];
        }
      }
    },
  });

  // ── BLOK PENGESAHAN & TANDA TANGAN ──
  const finalY = (doc as any).lastAutoTable?.finalY || 160;
  let signY = finalY + 12;

  // Jika terlalu mepet ke footer (A4 tinggi 297mm), buat halaman baru
  if (signY > 230) {
    doc.addPage();
    signY = 25;
  }

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text("Stok tersedia adalah stok fisik dikurangi cadangan retur. Batas minimum berlaku untuk stok tersedia.", 14, signY);

  const signBoxY = signY + 8;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);

  // Kiri: Petugas Pembuat
  doc.text("Dihitung & Dibuat Oleh:", 25, signBoxY);
  doc.text("Admin Cabang,", 25, signBoxY + 5);

  doc.setFont("helvetica", "bold");
  doc.text(`(  ${printedBy}  )`, 25, signBoxY + 28);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text("Petugas Pelaksana Cabang", 25, signBoxY + 32);

  // Kanan: Mengetahui Kepala Cabang
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text(`Lombok Tengah, ${dateStr}`, 130, signBoxY);
  doc.text("Mengetahui & Menyetujui,", 130, signBoxY + 5);
  doc.text(branchName === "Semua Cabang Operasional" ? "Penanggung Jawab," : `Kepala ${branchName},`, 130, signBoxY + 9);

  doc.setFont("helvetica", "bold");
  doc.text("( .................................................... )", 130, signBoxY + 28);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text("NIP. ............................................", 130, signBoxY + 32);

  // ── FOOTER RESMI DI SETIAP HALAMAN ──
  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.4);
    doc.line(14, 285, 196, 285);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(
      "Dokumen resmi SI GAPLEK • Perumdam Tirta Ardhia Rinjani",
      14,
      290
    );
    doc.text(`Halaman ${i} dari ${pageCount}`, 196, 290, { align: "right" });
  }

  const filename = `BERITA_ACARA_STOK_${branchName.toUpperCase().replace(/\s+/g, "_")}_${now.toLocaleDateString("sv-SE", { timeZone: "Asia/Makassar" })}.pdf`;
  doc.save(filename);
}

/**
 * 2. Cetak Kartu Riwayat Mutasi (Ledger) per Satuan Material
 */
export function exportKartuStokMaterialPdf(params: {
  branchName: string;
  itemCode: string;
  itemName: string;
  categoryName?: string | null;
  unitName?: string | null;
  currentStock: number;
  reservedForReturn: number;
  availableQuantity: number;
  minimumStock: number;
  movements: BranchLedgerPdfRow[];
  printedBy?: string;
}) {
  const {
    branchName,
    itemCode,
    itemName,
    categoryName,
    currentStock,
    reservedForReturn,
    availableQuantity,
    minimumStock,
    movements,
    printedBy = "Admin Cabang",
  } = params;
  const unitName = params.unitName || "pcs";

  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const now = new Date();
  const dateStr = now.toLocaleDateString("id-ID", {
    timeZone: "Asia/Makassar",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const timeStr = now.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Makassar" });

  // ── KOP SURAT ──
  doc.setFillColor(...NAVY);
  doc.rect(14, 12, 182, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(...NAVY);
  doc.text("PERUMDAM TIRTA ARDHIA RINJANI", 14, 21);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_MUTED);
  doc.text("KABUPATEN LOMBOK TENGAH - PROVINSI NUSA TENGGARA BARAT", 14, 26);
  doc.text("KARTU KENDALI SISA PERSEDIAAN & RIWAYAT MUTASI CABANG", 14, 30);

  doc.setDrawColor(...BORDER_COLOR);
  doc.setLineWidth(0.5);
  doc.line(14, 33, 196, 33);
  doc.setDrawColor(...TEAL);
  doc.setLineWidth(1.2);
  doc.line(14, 33, 50, 33);

  // ── INFO ITEM BOX ──
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(...BORDER_COLOR);
  doc.roundedRect(14, 38, 182, 32, 2, 2, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(9);
  doc.setTextColor(...NAVY);
  doc.text("NAMA AKSESORIS:", 18, 45);
  doc.text("KODE MATERIAL:", 18, 51);
  doc.text("CABANG PENYIMPAN:", 18, 57);
  doc.text("BATAS MINIMUM:", 18, 63);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.setTextColor(...TEXT_DARK);
  doc.text(`${itemName} (${categoryName || "Umum"})`, 55, 44, { maxWidth: 70, lineHeightFactor: 0.95 });
  doc.text(`${itemCode} [Satuan: ${unitName}]`, 55, 51);
  doc.text(branchName, 55, 57);
  doc.text(`${minimumStock} ${unitName}`, 55, 63);

  doc.setFont("helvetica", "bold");
  doc.setTextColor(...NAVY);
  doc.text("STOK FISIK:", 130, 45);
  doc.text("CADANGAN RETUR:", 130, 51);
  doc.text("TERSEDIA:", 130, 57);
  doc.text("STATUS:", 130, 63);

  doc.setFont("helvetica", "normal");
  doc.setTextColor(...TEXT_DARK);
  doc.text(`${currentStock} ${unitName}`, 165, 45);
  doc.text(`${reservedForReturn} ${unitName}`, 165, 51);
  doc.text(`${availableQuantity} ${unitName}`, 165, 57);
  doc.text(stockLabel[stockStatus({ availableQuantity, minimumStock })], 165, 63);

  // ── TABEL MUTASI (LEDGER) ──
  const tableData = movements.map((m, idx) => {
    const isMasuk = m.direction === "in";
    const typeLabel = stockMovement(m.movementType);

    const tgl = m.movementDate ? formatDate(m.movementDate) : "-";

    return [
      idx + 1,
      tgl,
      typeLabel,
      m.referenceNo || "-",
      isMasuk ? `+${m.quantity}` : "-",
      !isMasuk ? `-${m.quantity}` : "-",
      `${m.balanceAfter} ${unitName}`,
      m.userName || "-",
    ];
  });

  autoTable(doc, {
    startY: 74,
    margin: { left: 14, right: 14 },
    head: [
      [
        "NO",
        "TANGGAL",
        "JENIS TRANSAKSI",
        "NO. REFERENSI / SPK",
        "MASUK",
        "KELUAR",
        "SALDO AKHIR",
        "PETUGAS",
      ],
    ],
    body: tableData.length > 0 ? tableData : [["-", "-", "Belum ada riwayat mutasi tercatat", "-", "-", "-", `${currentStock} ${unitName}`, "-"]],
    theme: "grid",
    styles: {
      font: "helvetica",
      fontSize: 8,
      cellPadding: 2.5,
      textColor: TEXT_DARK,
      valign: "middle",
      lineColor: BORDER_COLOR,
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: NAVY,
      textColor: [255, 255, 255],
      fontStyle: "bold",
      fontSize: 8,
      halign: "center",
    },
    columnStyles: {
      0: { halign: "center", cellWidth: 10 },
      1: { halign: "center", cellWidth: 26 },
      2: { cellWidth: 38, fontStyle: "bold" },
      3: { cellWidth: 32 },
      4: { halign: "right", cellWidth: 16, textColor: [22, 101, 52], fontStyle: "bold" },
      5: { halign: "right", cellWidth: 18, textColor: [185, 28, 28], fontStyle: "bold" },
      6: { halign: "right", cellWidth: 20, fontStyle: "bold" },
      7: { cellWidth: 22 },
    },
  });

  const finalY = (doc as any).lastAutoTable?.finalY || 160;
  let signY = finalY + 12;
  if (signY > 240) {
    doc.addPage();
    signY = 25;
  }

  // Tanda Tangan
  doc.setFont("helvetica", "normal");
  doc.setFontSize(8.5);
  doc.setTextColor(...TEXT_DARK);
  doc.text(`Dicetak pada ${dateStr} ${timeStr} WITA oleh ${printedBy}`, 14, signY);

  const signBoxY = signY + 6;
  doc.text("Admin Cabang,", 25, signBoxY);
  doc.text(`(  ${printedBy}  )`, 25, signBoxY + 22);

  doc.text("Pengawas / Verifikator Lapangan,", 130, signBoxY);
  doc.text("( .................................................... )", 130, signBoxY + 22);

  // Footer di setiap halaman
  const pageCount = (doc as any).internal.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(...BORDER_COLOR);
    doc.setLineWidth(0.4);
    doc.line(14, 285, 196, 285);

    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text("Kartu Kendali Mutasi Stok • SI GAPLEK Perumdam", 14, 290);
    doc.text(`Halaman ${i} dari ${pageCount}`, 196, 290, { align: "right" });
  }

  const filename = `KARTU_STOK_${itemCode}_${branchName.toUpperCase().replace(/\s+/g, "_")}.pdf`;
  doc.save(filename);
}
