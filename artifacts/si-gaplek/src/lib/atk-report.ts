import {
  addDays, addMonths, addYears, differenceInCalendarDays, eachDayOfInterval, eachMonthOfInterval,
  endOfMonth, endOfYear, format, parseISO, startOfMonth, startOfWeek, startOfYear,
} from "date-fns";
import { id } from "date-fns/locale";
import * as XLSX from "xlsx";

export const periods = {
  day: "Harian", week: "Mingguan", month: "Bulanan", year: "Tahunan", custom: "Rentang tanggal",
};
export type Period = keyof typeof periods;
export interface Range { from: string; to: string }
interface Totals { totalQty: number; receiptCount: number }
interface ItemSummary extends Totals { itemCode: string; itemName: string; unit: string }
interface DestinationSummary extends Totals { destination: string; kind: "Cabang" | "Bidang"; receiver: string }
export interface AtkReport extends Totals {
  interval: "hour" | "day" | "month";
  timeline: (Totals & { period: string })[];
  periodUnits: { period: string; unit: string; totalQty: number }[];
  items: ItemSummary[];
  receivers: DestinationSummary[];
  breakdown: (ItemSummary & DestinationSummary)[];
  receiptLines?: {
    id: number; referenceNo: string; createdAt: string; recipientName: string;
    destination: string; period: string; kind: "Cabang" | "Bidang"; receiver: string;
    itemCode: string; itemName: string; unit: string; quantity: number;
  }[];
}

export const wita = "Asia/Makassar";
export const receiptDate = (date: string) => new Date(date).toLocaleDateString("id-ID", {
  timeZone: wita, day: "numeric", month: "short", year: "numeric",
});
export const todayWita = () => new Date().toLocaleDateString("sv-SE", { timeZone: wita });
export const dateKey = (date: Date) => format(date, "yyyy-MM-dd");
export const formatDay = (date: string, pattern = "d MMM yyyy") => format(parseISO(date), pattern, { locale: id });

export function rangeFor(period: Period, anchor: string): Range {
  const date = parseISO(anchor);
  if (period === "week") {
    const monday = startOfWeek(date, { weekStartsOn: 1 });
    return { from: dateKey(monday), to: dateKey(addDays(monday, 6)) };
  }
  if (period === "month") return { from: dateKey(startOfMonth(date)), to: dateKey(endOfMonth(date)) };
  if (period === "year") return { from: dateKey(startOfYear(date)), to: dateKey(endOfYear(date)) };
  return { from: anchor, to: anchor };
}

export function shiftRange(period: Period, range: Range, direction: 1 | -1) {
  const start = parseISO(range.from);
  const end = parseISO(range.to);
  if (period === "year") return rangeFor(period, dateKey(addYears(start, direction)));
  if (period === "month") return rangeFor(period, dateKey(addMonths(start, direction)));
  const offset = direction * (differenceInCalendarDays(end, start) + 1);
  return { from: dateKey(addDays(start, offset)), to: dateKey(addDays(end, offset)) };
}

export function periodLabel(period: Period, { from, to }: Range) {
  if (period === "year") return from.slice(0, 4);
  if (period === "month") return formatDay(from, "MMMM yyyy");
  if (from === to) return formatDay(from, "d MMMM yyyy");
  const startPattern = from.slice(0, 7) === to.slice(0, 7) ? "d"
    : from.slice(0, 4) === to.slice(0, 4) ? "d MMM" : "d MMM yyyy";
  return `${formatDay(from, startPattern)} – ${formatDay(to)}`;
}

export function timeline(report: AtkReport, range: Range) {
  const interval = { start: parseISO(range.from), end: parseISO(range.to) };
  const byPeriod = new Map(report.timeline.map(row => [row.period, row]));
  const keys = report.interval === "hour"
    ? Array.from({ length: 24 }, (_, i) => String(i).padStart(2, "0"))
    : report.interval === "month"
      ? eachMonthOfInterval(interval).map(date => format(date, "yyyy-MM"))
      : eachDayOfInterval(interval).map(dateKey);
  return keys.map(period => {
    const row = byPeriod.get(period);
    const label = report.interval === "hour" ? `${period}.00`
      : report.interval === "month" ? formatDay(`${period}-01`, "MMM yyyy") : formatDay(period);
    return { period, label, totalQty: row?.totalQty ?? 0, receiptCount: row?.receiptCount ?? 0 };
  });
}

export function formatQuantities(rows: { unit?: string; quantity: number }[]) {
  const totals = new Map<string, number>();
  for (const row of rows) {
    const unit = row.unit || "pcs";
    totals.set(unit, (totals.get(unit) ?? 0) + row.quantity);
  }
  return formatUnits(totals);
}

function formatUnits(totals?: Map<string, number>) {
  return Array.from(totals ?? []).sort(([a], [b]) => a.localeCompare(b, "id"))
    .map(([unit, qty]) => `${qty.toLocaleString("id-ID")} ${unit}`).join(" · ");
}

export function unitTotals(report: AtkReport, by?: "destination" | "period") {
  const groups = new Map<string, Map<string, number>>();
  const rows: { period?: string; destination?: string; unit: string; totalQty: number }[] =
    by === "period" ? report.periodUnits : by === "destination" ? report.breakdown : report.items;
  for (const row of rows) {
    const key = by ? row[by]! : "all";
    const totals = groups.get(key) ?? new Map<string, number>();
    totals.set(row.unit, (totals.get(row.unit) ?? 0) + row.totalQty);
    groups.set(key, totals);
  }
  return (key = "all") => formatUnits(groups.get(key));
}

export function atkWorkbook(report: AtkReport, range: Range, period: Period, destination: string) {
  const book = XLSX.utils.book_new();
  const heading = `Rekap ATK · ${periods[period]} · ${periodLabel(period, range)} (WITA)`;
  function sheet(name: string, headings: string[], rows: (number | string)[][], widths: number[]) {
    const ws = XLSX.utils.aoa_to_sheet([[heading], [destination], [], headings, ...rows]);
    ws["!cols"] = widths.map(wch => ({ wch }));
    ws["!merges"] = [0, 1].map(r => ({ s: { r, c: 0 }, e: { r, c: headings.length - 1 } }));
    ws["!autofilter"] = { ref: XLSX.utils.encode_range({ r: 3, c: 0 }, { r: rows.length + 3, c: headings.length - 1 }) };
    XLSX.utils.book_append_sheet(book, ws, name);
  }
  const amountsByPeriod = unitTotals(report, "period");
  const receivers = unitTotals(report, "destination");
  sheet("Ringkasan", ["Surat berbeda", "Jenis ATK", "Cabang dan bidang", "Jumlah per satuan"],
    [[report.receiptCount, report.items.length, report.receivers.length, unitTotals(report)()]], [25, 20, 28, 64]);
  sheet("Per waktu", ["Periode WITA", "Surat", "Jumlah per satuan"],
    timeline(report, range).map(row => [row.label, row.receiptCount, amountsByPeriod(row.period) || "0"]), [28, 16, 64]);
  sheet("Per barang", ["Kode", "Nama ATK", "Satuan", "Surat", "Jumlah"],
    report.items.map(r => [r.itemCode, r.itemName, r.unit, r.receiptCount, r.totalQty]), [18, 38, 13, 12, 15]);
  if (report.receiptLines) {
    sheet("Per surat", ["Tanggal WITA", "Nomor surat", "Jenis", "Tujuan", "Penerima", "Kode", "Nama ATK", "Satuan", "Jumlah"],
      report.receiptLines.map(r => [receiptDate(r.createdAt), r.referenceNo, r.kind, r.receiver, r.recipientName,
        r.itemCode, r.itemName, r.unit, r.quantity]), [18, 30, 14, 32, 30, 18, 38, 12, 15]);
  }
  sheet("Per penerima", ["Jenis", "Tujuan", "Surat", "Jumlah per satuan"],
    report.receivers.map(r => [r.kind, r.receiver, r.receiptCount, receivers(r.destination)]), [14, 38, 12, 64]);
  sheet("Rincian", ["Jenis", "Tujuan", "Kode", "Nama ATK", "Satuan", "Surat", "Jumlah"],
    report.breakdown.map(r => [r.kind, r.receiver, r.itemCode, r.itemName, r.unit, r.receiptCount, r.totalQty]),
    [14, 38, 18, 38, 13, 12, 15]);
  return book;
}

export function atkFileName(report: AtkReport, range: Range, period: Period) {
  const item = report.items.length === 1 ? report.items[0].itemCode : `${report.items.length}-barang`;
  return `Rekap-ATK-${report.receiptLines ? `${item}-` : ""}${periods[period]}-${range.from}_${range.to}`;
}

export function exportAtk(report: AtkReport, range: Range, period: Period, destination: string) {
  XLSX.writeFile(atkWorkbook(report, range, period, destination),
    `${atkFileName(report, range, period)}.xlsx`);
}
