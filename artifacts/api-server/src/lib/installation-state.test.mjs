import test from "node:test";
import assert from "node:assert/strict";
import { aggregateProgress, projectLine, technicianReport, WEEK_MS } from "./installation-state.ts";

const receivedAt = new Date("2026-01-31T16:00:00Z");
const shipment = {
  branchId: 4, branchName: "Praya", itemId: 1, itemCode: "A", itemName: "Valve", category: "Valve",
  transactionItemId: 1, quantity: 3, receivedAt, status: "DITERIMA_CABANG",
};
const first = {
  id: 1, trackingId: 1, quantity: 2, installedQty: 2, returnedQty: 0, status: "VERIFIED",
  evidenceStatus: "TERVERIFIKASI", capturedAt: new Date(+receivedAt + WEEK_MS),
};
const sum = (rows, field) => rows.reduce((n, row) => n + row[field], 0);

for (const count of [1, 3]) {
  test(`one shipment with ${count} QR(s): deadlines and totals follow evidence per point`, () => {
    const rows = Array.from({ length: count }, (_, index) => ({ ...shipment, id: index + 1 }));
    const second = {
      ...first, id: 2, trackingId: count, quantity: 1, installedQty: 1,
      status: "MENUNGGU_VERIFIKASI", evidenceStatus: "PENDING", capturedAt: new Date(+receivedAt + WEEK_MS + 1),
    };
    const units = projectLine(rows, [first, second]);
    const totals = aggregateProgress(units);
    assert.equal(sum(totals, "total"), 3);
    assert.equal(sum(totals, "installed"), 3);
    assert.equal(sum(totals, "onTime"), 2);
    assert.equal(sum(totals, "overdue"), 0);
    assert.equal(sum(units, "verifiedQuantity"), 2);
    assert.equal(sum(units, "installationMs"), WEEK_MS * 3 + 1);
    for (const status of ["DIBATALKAN", "DITOLAK", null]) {
      const corrected = projectLine(rows, [first, { ...second, evidenceStatus: status }]);
      assert.equal(sum(corrected, "installedQuantity"), 2);
      assert.equal(sum(corrected, "waitingQuantity"), 1);
      assert.equal(sum(corrected, "remainingQuantity"), 0);
    }
  });

  test(`${count} QR(s): a return is not an installation or a new job`, () => {
    const rows = Array.from({ length: count }, (_, index) => ({ ...shipment, id: index + 1 }));
    const result = projectLine(rows, [{ ...first, quantity: 3, installedQty: 1, returnedQty: 1 }]);
    assert.equal(sum(result, "waitingQuantity"), 0);
    assert.equal(sum(result, "returnedQuantity"), 1);
    assert.equal(sum(result, "returnQuantity"), 1);
    assert.equal(sum(aggregateProgress(result), "installed"), 1);
    const zero = projectLine(rows, [{ ...first, quantity: 3, installedQty: 0 }]);
    assert.equal(sum(aggregateProgress(zero), "installed"), 0);
    assert.equal(sum(zero, "returnQuantity"), 3);
  });
}

test("shipment in transit has no installation deadline or allocatable stock", () => {
  const [row] = projectLine([{ ...shipment, id: 1, status: "MENUNGGU_DITERIMA", receivedAt: null }], []);
  assert.equal(row.remainingQuantity, 0);
  assert.equal(row.waitingQuantity, 0);
  assert.equal(row.slaDeadlineAt, null);
});

test("the team shares one job; older attempts stay in history, not totals", () => {
  const record = { ...shipment, quantity: 2, capturedByName: "Admin", technicianNames: "A, B, A", status: "TERVERIFIKASI" };
  const records = [
    record, { ...record, status: "PENDING", quantity: 0 },
    { ...record, status: "DIBATALKAN" }, { ...record, status: "DITOLAK" },
    { ...record, branchId: 5, branchName: "Jonggat", technicianNames: "A", status: "PENDING", quantity: 1 },
  ];
  const { summary, leaderboard, rows } = technicianReport(records);
  assert.deepEqual(summary, { totalInstallations: 2, totalUnitsInstalled: 3, totalTechnicians: 3 });
  assert.deepEqual(leaderboard.map(t => t.totalUnits), [2, 2, 1]);
  assert.equal(rows.length, 5);
  assert.equal(technicianReport(records, " praya ").summary.totalUnitsInstalled, 2);
  assert.equal(technicianReport(records, "B").summary.totalTechnicians, 1);
});
