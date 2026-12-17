import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { atkFileName, periodLabel, periods, receiptDate, timeline, unitTotals, wita, type AtkReport, type Period, type Range } from "./atk-report.ts";

const navy = "#123654";
const ink = "#172b39";
const muted = "#536878";
const blue = "#076b91";
const number = (value: number) => value.toLocaleString("id-ID");

export function atkPdf(report: AtkReport, range: Range, period: Period, destination: string, logo: Uint8Array) {
  const doc = new jsPDF({ format: "a4", unit: "mm", compress: true });
  const dates = periodLabel(period, range);
  const { receiptLines } = report;
  const single = receiptLines && report.items.length === 1 ? report.items[0] : null;
  const heading = receiptLines ? "Rekap ATK per Barang" : "Rekap Penerimaan ATK";
  const title = [heading, single?.itemName, dates].filter(Boolean).join(" · ");
  doc.setProperties({ title, author: "Perumdam Tirta Ardhia Rinjani" });
  const stamp = new Date().toLocaleString("id-ID", {
    timeZone: wita, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  function text(value: string, x: number, y: number, size: number, color = ink, bold = false, right = false) {
    doc.setFont("helvetica", bold ? "bold" : "normal").setFontSize(size).setTextColor(color);
    doc.text(value, x, y, { align: right ? "right" : "left" });
  }
  const receiverLines: string[] = doc.setFont("helvetica", "normal").setFontSize(9).splitTextToSize(destination, 118);
  const top = 52 + (receiverLines.length - 1) * 4;
  let y = top;
  if (single) {
    const names: string[] = doc.setFont("helvetica", "bold").setFontSize(13).splitTextToSize(single.itemName, 106);
    const height = 22 + (names.length - 1) * 6;
    doc.setFillColor("#f0f6fa").roundedRect(15, y, 180, height, 1, 1, "F");
    text(`Barang  /  ${single.itemCode}`, 20, y + 7, 8.5, muted);
    names.forEach((line, i) => text(line, 20, y + 15 + i * 6, 13, navy, true));
    text(`Total keluar · ${number(report.receiptCount)} surat`, 190, y + 7, 8.5, muted, false, true);
    const qty = `${number(single.totalQty)} ${single.unit}`;
    text(qty, 190, y + 15, Math.min(15, 295 / qty.length), navy, true, true);
    y += height + 7;
  } else {
    const metrics: [string, number][] = [
      ["Surat penerimaan", report.receiptCount], ["Jenis ATK", report.items.length], ["Cabang dan bidang", report.receivers.length],
    ];
    doc.setFillColor("#f0f6fa").roundedRect(15, y, 180, 19, 1, 1, "F");
    metrics.forEach(([label, value], i) => {
      const x = 15 + i * (180 / metrics.length);
      if (i) doc.setLineWidth(0.2).setDrawColor("#d4e1ea").line(x, y + 4, x, y + 15);
      text(label, x + 5, y + 6, 8, muted);
      text(number(value), x + 5, y + 14, value > 99999999 ? 11 : 15, navy, true);
    });
    y += 25;
    const amounts = doc.setFont("helvetica", "normal").setFontSize(8.5).splitTextToSize(`Jumlah per satuan: ${unitTotals(report)()}`, 178);
    doc.setTextColor(muted).text(amounts, 15, y);
    y += 4 * amounts.length + 2;
  }

  function section(name: string, headers: string[], widths: number[], body: string[][]) {
    if (!body.length) return;
    if (y + 24 > 276) { doc.addPage(); y = top; }
    autoTable(doc, {
      startY: y, margin: { left: 15, right: 15, top, bottom: 21 },
      theme: "plain", showHead: "everyPage", rowPageBreak: "avoid",
      head: [[{ content: name, colSpan: headers.length, styles: {
        fillColor: navy, textColor: "#ffffff", fontSize: 9, cellPadding: 2.2, halign: "left",
      } }], headers],
      body,
      styles: { font: "helvetica", fontSize: 8.6, cellPadding: 1.85, valign: "middle", textColor: ink, overflow: "linebreak" },
      headStyles: { fillColor: "#e7eff5", fontSize: 8, textColor: navy, fontStyle: "bold" },
      alternateRowStyles: { fillColor: "#f6f9fb" },
      columnStyles: Object.fromEntries(widths.map((width, i) => [i, { cellWidth: width }])),
      didParseCell: ({ cell, column, section }) => {
        if (headers[column.index] === "Surat" || column.index === headers.length - 1) cell.styles.halign = "right";
        if (section === "body" && column.index === headers.length - 1) cell.styles.fontStyle = "bold";
      },
      didDrawPage: ({ cursor }) => { if (cursor) y = cursor.y + 7; },
    });
  }
  if (!single) section(receiptLines ? "Jumlah per barang" : "01    ATK yang diserahkan", ["Kode", "Nama ATK", "Satuan", "Surat", "Jumlah"], [32, 80, 22, 22, 24],
    report.items.map(r => [r.itemCode, r.itemName, r.unit, number(r.receiptCount), number(r.totalQty)]));
  if (!receiptLines) {
    const amounts = unitTotals(report, "destination");
    section("02    Cabang dan bidang penerima", ["Jenis", "Tujuan", "Surat", "Jumlah per satuan"], [24, 61, 18, 77],
      report.receivers.map(r => [r.kind, r.receiver, number(r.receiptCount), amounts(r.destination)]));
  }
  if (!receiptLines || report.receivers.length > 1) {
    section(`${receiptLines ? "" : "03    "}Rincian barang per penerima`, ["Tujuan", "Nama ATK", "Satuan", "Surat", "Jumlah"], [54, 65, 21, 17, 23],
      [...report.breakdown].sort((a, b) => a.receiver.localeCompare(b.receiver, "id") || b.totalQty - a.totalQty)
        .map(r => [r.receiver, r.itemName, r.unit, number(r.receiptCount), number(r.totalQty)]));
  }
  if (receiptLines) {
    section("Rincian per surat", ["Tanggal", "Nomor surat", "Tujuan / Penerima", ...(single ? [] : ["Barang"]), "Jumlah"],
      single ? [32, 55, 61, 32] : [24, 45, 44, 42, 25],
      receiptLines.map(r => [receiptDate(r.createdAt), r.referenceNo, `${r.receiver}\n${r.recipientName}`,
        ...(single ? [] : [r.itemName]), `${number(r.quantity)} ${r.unit}`]));
    if (single && y < 275) {
      doc.setDrawColor("#cbd9e2").line(15, y - 6, 195, y - 6);
      text(`Total ${number(report.receiptCount)} surat`, 17, y, 9, navy, true);
      text(`${number(single.totalQty)} ${single.unit}`, 193, y, 10, navy, true, true);
    }
  } else {
    const amounts = unitTotals(report, "period");
    section("04    Waktu penyerahan", ["Periode (WITA)", "Surat", "Jumlah per satuan"], [60, 25, 95],
      timeline(report, range).map(r => [r.label, number(r.receiptCount), amounts(r.period) || "0"]));
  }
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.addImage(logo, "PNG", 15, 11, 11.2, 16, "perumdam", "FAST");
    text("PERUMDAM TIRTA ARDHIA RINJANI", 30, 16, 12, navy, true);
    text("KABUPATEN LOMBOK TENGAH", 30, 21, 8, ink, true);
    text("Bidang Gudang", 30, 25, 8.5, muted);
    text("LAPORAN GUDANG", 195, 17, 8, blue, true, true);
    text(`Rekap ${periods[period].toLowerCase()}`, 195, 23, 10, navy, false, true);
    doc.setDrawColor(navy).setLineWidth(0.45).line(15, 30, 195, 30);
    text(heading, 15, 39, 15, navy, true);
    text(dates, 195, 39, 10, navy, true, true);
    receiverLines.forEach((line, index) => text(line, 15, 45 + index * 4, 9, muted));
    text("Zona waktu: WITA", 195, 45, 8.5, muted, false, true);
    doc.setLineWidth(0.25).setDrawColor("#cbd9e2").line(15, 281, 195, 281);
    text(`SI GAPLEK    /    Dicetak ${stamp} WITA`, 15, 287, 8, muted);
    text(`Halaman ${i} dari ${pages}`, 195, 287, 8, navy, true, true);
  }
  return doc;
}

export async function exportAtkPdf(report: AtkReport, range: Range, period: Period, destination: string) {
  const response = await fetch(`${import.meta.env.BASE_URL}logo-perumdam.png`);
  if (!response.ok) throw new Error("Logo Perumdam gagal dimuat.");
  const doc = atkPdf(report, range, period, destination, new Uint8Array(await response.arrayBuffer()));
  doc.save(`${atkFileName(report, range, period)}.pdf`);
}
