import assert from "node:assert/strict";
import test from "node:test";
import { tiaraSummary, type TiaraMap } from "./tiara-summary.ts";
import type { Analytics } from "@/components/dashboard/data";
import type { AtkReport } from "./atk-report";

const month = "2026-12";
const analytics: Analytics = {
  documents: 2, outgoing: [],
  progress: [{
    status: "MENUNGGU_VERIFIKASI", total: 3, installed: 2, onTime: 2, lateInstallation: 0,
    overdue: 0, nextDeadline: null, branchId: 4, branchName: "Praya", itemId: 1,
    itemCode: "V1", itemName: "Valve", category: "Valve",
  }],
  inventory: { physical: 5, reservedForReturn: 3, units: 2, locations: 1, items: 1, low: 1 },
  audit: { pending: 4, mismatch: 1, pendingMismatch: 0 },
  returns: { units: 1, due: null },
};

test("Tiara distinguishes pending stock reservations from confirmed returns", () => {
  const { content, actionLinks } = tiaraSummary("stok dan retur", "CABANG", { analytics, month });
  assert.match(content, /fisik 5 unit.*Cadangan retur 3 unit.*dipasang 2 unit.*1 unit wajib diretur/);
  assert.deepEqual(actionLinks.map(a => a.href), ["/cabang/stok-material", "/transaksi/retur"]);
  assert.match(tiaraSummary("distribusi", "ADMIN", { analytics, month }).content, /2 surat jalan. 2 unit terpasang/);
  assert.match(tiaraSummary("batas pemasangan", "CABANG", { month }).content, /7 hari sejak barang diterima/);
  assert.match(tiaraSummary("stok", "CABANG", { month }).content, /belum tersedia/);
});

test("Tiara never invents a distance and uses the full verification queue", () => {
  const properties = { status: "TERVERIFIKASI", locationMismatch: true, deviationMeters: null, itemName: "Valve", branchName: "Praya" };
  const gis: TiaraMap = { features: [
    { geometry: { coordinates: [116, -8] }, properties },
    { geometry: { coordinates: [0, 0] }, properties },
    { geometry: null, properties },
  ] };
  const { content } = tiaraSummary("Peta SPI", "SPI", { analytics, gis, month });
  assert.match(content, /1 bukti dengan GPS di peta, 1 terverifikasi SPI/);
  assert.match(content, /jarak tidak tercatat/);
  assert.match(content, /4 bukti menunggu/);
  assert.match(tiaraSummary("GIS", "ADMIN", { month }).content, /Data peta belum tersedia/);
});

test("Tiara respects ATK role, item, destination, and units", () => {
  const office = { destination: "branch:4", receiver: "Cabang Praya", kind: "Cabang" as const, receiptCount: 2, totalQty: 98 };
  const paper = { itemCode: "A", itemName: "HVS A4", unit: "rim", totalQty: 14, receiptCount: 2 };
  const pen = { itemCode: "B", itemName: "Pulpen", unit: "pcs", totalQty: 84, receiptCount: 2 };
  const atk: AtkReport = {
    interval: "day", totalQty: 98, receiptCount: 2, timeline: [], periodUnits: [],
    receivers: [office], items: [paper, pen], breakdown: [{ ...office, ...paper }, { ...office, ...pen }],
  };
  const summary = tiaraSummary("Rekap ATK", "GUDANG", { atk, month });
  assert.match(summary.content, /2 surat. 84 pcs · 14 rim/);
  const { content } = tiaraSummary("HVS A4 di cabang Praya", "ADMIN", { atk, month });
  assert.match(content, /Cabang Praya · HVS A4: 14 rim dari 2 surat/);
  assert.doesNotMatch(content, /pcs|Pulpen/);
  for (const role of ["CABANG", "SPI"] as const) {
    const response = tiaraSummary("ATK", role, { atk, month });
    assert.doesNotMatch(response.context, /HVS|Pulpen/);
    assert.deepEqual(response.actionLinks, []);
  }
});
