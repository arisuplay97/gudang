import type { Analytics } from "@/components/dashboard/data";
import type { Role } from "./auth-context";
import { unitTotals, type AtkReport } from "./atk-report.ts";
import { evidenceLocation } from "./evidence-location.ts";

export interface TiaraMap {
  features: {
    geometry: { coordinates: [number, number] } | null;
    properties: {
      itemName: string;
      branchName: string;
      status: string;
      locationMismatch: boolean;
      deviationMeters: number | null;
    };
  }[];
}

export interface ActionLink {
  label: string;
  href: string;
  icon: "map" | "box" | "audit";
}

export const asksAtk = (prompt: string) => /\batk\b|alat tulis|hvs|pulpen/i.test(prompt);
export const canReadAtk = (role: Role) => role === "ADMIN" || role === "GUDANG";

function mapSummary(gis?: TiaraMap) {
  if (!gis) return "Data peta belum tersedia.";
  const points = gis.features.filter(({ geometry }) => {
    const [lng, lat] = geometry?.coordinates ?? [];
    return evidenceLocation(lat, lng) !== null;
  }).map(feature => feature.properties);
  const verified = points.filter(p => p.status === "TERVERIFIKASI").length;
  const mismatch = points.filter(p => p.locationMismatch);
  const details = mismatch.slice(0, 4).map(p => {
    const distance = p.deviationMeters == null ? "jarak tidak tercatat" : `${Math.round(p.deviationMeters)} m`;
    return `- ${p.itemName} · ${p.branchName}: ${distance}`;
  });
  return [
    `${points.length} bukti dengan GPS di peta, ${verified} terverifikasi SPI. ${mismatch.length} lokasi berbeda dari rencana.`,
    ...details,
  ].join("\n");
}

function atkSummary(prompt: string, month: string, report?: AtkReport) {
  if (!report) return "Rekap ATK belum tersedia.";
  const words = new Set(prompt.toLowerCase().split(/[^\p{L}\p{N}]+/u));
  const destinations = new Set(report.receivers.filter(r => {
    const name = r.receiver.replace(/^(cabang|bidang)\s+/i, "").toLowerCase().trim();
    return name && name.split(/\s+/).every(word => words.has(word));
  }).map(r => r.destination));
  const matches = report.items.filter(row => row.itemName.toLowerCase().split(/\s+/).some(word => word.length > 1 && words.has(word)));
  const selected = new Set(matches.map(item => item.itemCode));
  const rows = destinations.size
    ? report.breakdown.filter(row => destinations.has(row.destination) && (!selected.size || selected.has(row.itemCode)))
    : matches.length ? matches : report.items;
  const heading = `ATK bulan ${month} (WITA)` + (destinations.size || selected.size
    ? ":" : `, semua tujuan: ${report.receiptCount} surat. ${unitTotals(report)() || "Belum ada barang keluar."}`);
  if (destinations.size && !rows.length) return `${heading} Barang tersebut tidak tercatat untuk tujuan ini.`;
  const lines = rows.slice(0, 24).map(row =>
    `- ${"receiver" in row ? `${row.receiver} · ` : ""}${row.itemName}: ${row.totalQty} ${row.unit} dari ${row.receiptCount} surat`);
  if (rows.length > lines.length) lines.push("Rincian lainnya tersedia di Rekap ATK.");
  return [heading, ...lines].join("\n");
}

export function tiaraSummary(prompt: string, role: Role, data: {
  analytics?: Analytics; gis?: TiaraMap; month: string; atk?: AtkReport;
}) {
  const { analytics, gis, month, atk } = data;
  const stock = analytics?.inventory;
  const stockText = stock
    ? `Stok fisik ${stock.physical} unit · Cadangan retur ${stock.reservedForReturn} unit · Tersedia untuk dipasang ${stock.units} unit. ${analytics.returns.units} unit wajib diretur setelah verifikasi SPI.`
    : "Ringkasan stok belum tersedia.";
  const mapText = mapSummary(gis);
  const audit = analytics ? `${analytics.audit.pending} bukti menunggu verifikasi SPI.` : "Data antrean SPI belum tersedia.";
  const installed = analytics?.progress.reduce((sum, p) => sum + p.installed, 0);
  const overdue = analytics?.progress.reduce((sum, p) => sum + p.overdue, 0);
  const installation = analytics
    ? `${analytics.documents} surat jalan. ${installed} unit terpasang, ${overdue} unit terlambat dipasang.`
    : "Data kiriman belum tersedia.";
  const rules = "Pasang dalam 7 hari sejak barang diterima cabang. Barang yang dicadangkan untuk retur tidak bisa dipasang. Batas retur 7 hari setelah verifikasi SPI.";
  const atkText = asksAtk(prompt) ? canReadAtk(role) ? atkSummary(prompt, month, atk) : "Rekap ATK hanya tersedia untuk Admin dan Gudang." : "";
  const context = [stockText, installation, audit, mapText, rules, atkText].filter(Boolean).join("\n");
  const actionLinks: ActionLink[] = [];
  let content: string;
  if (atkText) {
    content = atkText;
    if (canReadAtk(role)) actionLinks.push({ label: "Rekap per barang dan penerima", href: "/transaksi/atk?tab=report", icon: "box" });
  } else if (/stok|retur|menipis|inventaris|persediaan|restock/i.test(prompt)) {
    content = `### Stok cabang\n${stockText}\n\n${rules}`;
    actionLinks.push({ label: "Lihat stok cabang", href: "/cabang/stok-material", icon: "box" });
    if (role !== "SPI") actionLinks.push({ label: "Lihat retur", href: "/transaksi/retur", icon: "box" });
  } else {
    const locationQuery = /deviasi|gis|gps|koordinat|peta|lokasi|audit|spi|verifikasi/i.test(prompt);
    content = locationQuery
      ? `### Peta dan verifikasi\n${mapText}\n\n${audit}`
      : `### Distribusi dan pemasangan\n${installation}\n\n${audit}\n\n${rules}`;
    if (role !== "SPI" && (!locationQuery || role !== "ADMIN")) {
      actionLinks.push({ label: "Pelacakan material", href: "/cabang/tracking", icon: "box" });
    }
    if (role === "ADMIN" || role === "SPI") {
      if (locationQuery) actionLinks.push({ label: "Peta material", href: "/spi/gis", icon: "map" });
      actionLinks.push({ label: "Verifikasi SPI", href: "/spi/verifikasi", icon: "audit" });
    }
  }
  return { context, content, actionLinks };
}
