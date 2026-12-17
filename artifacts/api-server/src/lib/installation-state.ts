export const WEEK_MS = 7 * 86_400_000;

type Unit = {
  id: number;
  transactionItemId: number;
  quantity: number;
  receivedAt: Date | null;
  status: string;
};

type Point = {
  id: number;
  trackingId: number;
  quantity: number;
  installedQty: number | null;
  returnedQty: number;
  status: string;
  evidenceStatus: string | null;
  capturedAt: Date | null;
};

export function deadlineStatus(deadline: Date | null, pending: number, now = Date.now()) {
  if (!deadline || !pending) return null;
  const hours = (deadline.getTime() - now) / 3_600_000;
  return hours < 0 ? "OVERDUE" : hours <= 24 ? "KRITIS" : hours <= 48 ? "WARNING" : "NORMAL";
}

// Older shipments have one tracking row per line; new ones have one QR per unit.
// A point owns its scanned QR first, then the earliest free QRs on that same line.
export function projectLine<T extends Unit>(rows: T[], points: Point[]) {
  const units = rows.map(row => {
    const totalQuantity = rows.length === 1 ? row.quantity : 1;
    return {
      ...row,
      quantity: totalQuantity,
      totalQuantity,
      remainingQuantity: row.receivedAt ? totalQuantity : 0,
      allocatedQuantity: 0,
      installedQuantity: 0,
      verifiedQuantity: 0,
      verifiedReturns: 0,
      waitingQuantity: row.receivedAt ? totalQuantity : 0,
      returnQuantity: 0,
      returnedQuantity: 0,
      onTime: 0,
      verifiedOnTime: 0,
      installationMs: 0,
      timedQuantity: 0,
      rejectedQuantity: 0,
      pendingPoints: 0,
      allocationIds: [] as number[],
      slaStartAt: row.receivedAt,
      slaDeadlineAt: row.receivedAt ? new Date(row.receivedAt.getTime() + WEEK_MS) : null,
    };
  });
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const free = units.filter(unit => unit.receivedAt).sort((a, b) =>
    a.receivedAt!.getTime() - b.receivedAt!.getTime() || a.id - b.id);
  let next = 0;
  for (const point of [...points].sort((a, b) => a.id - b.id)) {
    const owner = byId.get(point.trackingId);
    if (!owner?.receivedAt) continue;
    const verified = point.evidenceStatus === "TERVERIFIKASI";
    const submitted = verified || point.evidenceStatus === "PENDING";
    let remaining = point.quantity;
    let installed = submitted ? (point.installedQty ?? point.quantity) : 0;
    let returned = verified ? point.returnedQty : 0;
    while (remaining > 0) {
      while (free[next]?.remainingQuantity === 0) next++;
      const unit = owner.remainingQuantity > 0 ? owner : free[next];
      if (!unit) break;
      const take = Math.min(remaining, unit.remainingQuantity);
      unit.allocationIds.push(point.id);
      unit.allocatedQuantity += take;
      unit.remainingQuantity -= take;
      if (submitted) {
        const actual = Math.min(take, installed);
        unit.installedQuantity += actual;
        const receivedBack = Math.min(take - actual, returned);
        unit.returnedQuantity += receivedBack;
        unit.returnQuantity += take - actual - receivedBack;
        returned -= receivedBack;
        unit.waitingQuantity -= take;
        if (verified) {
          unit.verifiedQuantity += actual;
          unit.verifiedReturns += take - actual;
        } else unit.pendingPoints++;
        if (point.capturedAt && unit.receivedAt && unit.slaDeadlineAt) {
          unit.installationMs += actual * Math.max(0, point.capturedAt.getTime() - unit.receivedAt.getTime());
          unit.timedQuantity += actual;
          if (point.capturedAt <= unit.slaDeadlineAt) {
            unit.onTime += actual;
            if (verified) unit.verifiedOnTime += actual;
          }
        }
        installed -= actual;
      } else if (point.status === "REJECTED" || point.status === "DITOLAK") {
        unit.rejectedQuantity += take;
      }
      remaining -= take;
    }
  }
  return units.map(unit => {
    if (unit.receivedAt) {
      if (unit.waitingQuantity) unit.status = unit.allocatedQuantity ? "MENUNGGU_PEMASANGAN" : "DITERIMA_CABANG";
      else unit.status = unit.pendingPoints ? "MENUNGGU_VERIFIKASI" : "TERVERIFIKASI";
    }
    return {
      ...unit,
      isPartial: unit.installedQuantity > 0 && unit.installedQuantity < unit.totalQuantity,
      slaStatus: deadlineStatus(unit.slaDeadlineAt, unit.waitingQuantity),
    };
  });
}

type Progress = ReturnType<typeof projectLine>[number] & {
  branchId: number;
  branchName: string;
  itemId: number;
  itemCode: string;
  itemName: string;
  category: string | null;
};

// A legacy QR may include units at different stages; only actual installations count as installed.
export function aggregateProgress(rows: Progress[]) {
  const groups = new Map<string, Pick<Progress, "branchId" | "branchName" | "itemId" | "itemCode" | "itemName" | "category"> & {
    status: string; total: number; installed: number; onTime: number;
    lateInstallation: number; overdue: number; nextDeadline: Date | null;
  }>();
  for (const row of rows) {
    const { branchId, branchName, itemId, itemName, itemCode, category } = row;
    const add = (status: string, total: number, installed = 0, waiting = false) => {
      if (!total) return;
      const key = `${branchId}:${itemId}:${status}`;
      const group = groups.get(key) ?? {
        branchId, branchName, itemId, itemName, itemCode, category, status,
        total: 0, installed: 0, onTime: 0, lateInstallation: 0, overdue: 0, nextDeadline: null,
      };
      group.total += total;
      group.installed += installed;
      if (waiting && row.slaDeadlineAt) {
        if (!group.nextDeadline || row.slaDeadlineAt < group.nextDeadline) group.nextDeadline = row.slaDeadlineAt;
        if (row.slaStatus === "OVERDUE") {
          group.lateInstallation += total;
          group.overdue += total;
        }
      }
      groups.set(key, group);
      return group;
    };
    if (!row.receivedAt) {
      add(row.status, row.totalQuantity);
      continue;
    }
    add("DITERIMA_CABANG", row.remainingQuantity, 0, true);
    add("MENUNGGU_PEMASANGAN", row.waitingQuantity - row.remainingQuantity, 0, true);
    const verified = row.verifiedQuantity + row.verifiedReturns;
    const pending = row.totalQuantity - row.waitingQuantity - verified;
    const checked = add("TERVERIFIKASI", verified, row.verifiedQuantity);
    const queue = add("MENUNGGU_VERIFIKASI", pending, row.installedQuantity - row.verifiedQuantity);
    if (checked) checked.onTime += row.verifiedOnTime;
    if (queue) queue.onTime += row.onTime - row.verifiedOnTime;
  }
  return [...groups.values()].sort((a, b) => a.branchName.localeCompare(b.branchName) || a.itemName.localeCompare(b.itemName));
}

type TechnicianRecord = {
  branchId: number;
  branchName: string | null;
  technicianNames: string | null;
  capturedByName: string | null;
  quantity: number | null;
  status: string;
};

export function technicianReport<T extends TechnicianRecord>(records: T[], search = "") {
  const term = search.trim().toLowerCase();
  const leaderboard = new Map<string, {
    name: string; branchName: string; count: number; totalUnits: number; verifiedCount: number;
  }>();
  const rows: T[] = [];
  let totalInstallations = 0, totalUnitsInstalled = 0;
  for (const row of records) {
    const names = new Set((row.technicianNames || "").split(",").map(n => n.trim()).filter(Boolean));
    if (!names.size) names.add(row.capturedByName?.trim() || "Teknisi Lapangan");
    const matching = !term || row.branchName?.toLowerCase().includes(term)
      ? [...names] : [...names].filter(name => name.toLowerCase().includes(term));
    if (!matching.length) continue;
    rows.push(row);
    const quantity = Number(row.quantity);
    if (!["PENDING", "TERVERIFIKASI"].includes(row.status) || !(quantity > 0)) continue;
    // Count a shared job once overall, and once for each participating technician.
    totalInstallations++;
    totalUnitsInstalled += quantity;
    for (const name of matching) {
      const key = `${row.branchId}:${name}`;
      const entry = leaderboard.get(key) ?? {
        name, branchName: row.branchName || "-", count: 0, totalUnits: 0, verifiedCount: 0,
      };
      entry.count++;
      entry.totalUnits += quantity;
      if (row.status === "TERVERIFIKASI") entry.verifiedCount++;
      leaderboard.set(key, entry);
    }
  }
  return {
    summary: { totalInstallations, totalUnitsInstalled, totalTechnicians: leaderboard.size },
    leaderboard: [...leaderboard.values()].sort((a, b) => b.totalUnits - a.totalUnits ||
      b.count - a.count || a.name.localeCompare(b.name, "id") || a.branchName.localeCompare(b.branchName, "id")),
    rows,
  };
}
