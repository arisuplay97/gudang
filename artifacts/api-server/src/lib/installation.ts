import { and, eq, inArray, sql, type SQL } from "drizzle-orm";
import {
  db, materialTrackingTable as tracking, stockOutItemsTable as lines,
  installationAllocationsTable as allocations, installationEvidenceTable as evidence,
  stockOutTable as shipments, itemsTable as items, categoriesTable, branchesTable, usersTable,
  branchStocksTable as stocks, branchStockMovementsTable as movements,
  returnsTable, materialTrackingEventsTable as events,
} from "@workspace/db";
import { projectLine, WEEK_MS } from "./installation-state";

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];
export class OperationError extends Error {
  constructor(message: string, readonly status = 409) { super(message); }
}

export const installedUnits = sql<number>`coalesce(${allocations.installedQty}, ${allocations.quantity})`.mapWith(Number);
export const evidenceTime = sql<Date>`coalesce(${evidence.clientCaptureTime}, ${evidence.createdAt})`.mapWith(evidence.createdAt);
export const activeEvidence = inArray(evidence.status, ["PENDING", "TERVERIFIKASI"]);
const submission = sql`from ${events} ev where ev.tracking_id = ${evidence.trackingId}
  and ev.event_type = 'INSTALLATION_COMPLETED' and ev.metadata->>'evidenceId' = ${evidence.id}::text
  order by ev.id desc limit 1`;
export const evidenceNote = sql<string | null>`(select ev.metadata->>'locationNote' ${submission})`;
// A cancelled or rejected attempt must never inherit the quantity of a later submission.
export const reportedUnits = sql<number | null>`case when ${activeEvidence} then ${installedUnits}
  else (select (ev.metadata->>'installedQty')::integer ${submission}) end`;
export const validEvidenceGps = sql`(
  ${evidence.latitude} between -90 and 90 and ${evidence.longitude} between -180 and 180
  and (${evidence.latitude} <> 0 or ${evidence.longitude} <> 0)
)`;
export const installationMismatch = and(
  activeEvidence, validEvidenceGps, sql`${installedUnits} > 0`, eq(evidence.locationMismatch, true),
);

export const reservedForReturn = sql<number>`coalesce((
  select sum(a.quantity - a.installed_qty - a.returned_qty)
  from installation_allocations a
  join material_tracking t on t.id = a.tracking_id
  join stock_out_items l on l.id = t.transaction_item_id
  where t.branch_id = ${stocks}.branch_id and l.item_id = ${stocks}.item_id
    and a.status in ('MENUNGGU_VERIFIKASI','VERIFIED','TERVERIFIKASI')
    and a.quantity > a.installed_qty + a.returned_qty
), 0)`.mapWith(Number);

export const availableStock = sql<number>`greatest(0, ${stocks.quantity} - ${reservedForReturn})`.mapWith(Number);

export function returnScope(branchId: number) {
  return sql`exists (
    select 1 from ${movements}
    where ${movements.referenceType} = 'return' and ${movements.referenceId} = ${returnsTable.id}
      and ${movements.branchId} = ${branchId}
  )`;
}

export function stockBalance<T extends { quantity: number; reservedForReturn: number }>(stock: T) {
  return { ...stock, availableQuantity: Math.max(0, stock.quantity - stock.reservedForReturn) };
}

export function installationUsage(days: 7 | 30) {
  return sql<number>`coalesce((
    select sum(m.quantity) from branch_stock_movements m
    where m.branch_id = ${stocks}.branch_id and m.item_id = ${stocks}.item_id
      and m.movement_type = 'INSTALLATION'
      and m.movement_date >= now() - ${days} * interval '1 day'
      and not exists (
        select 1 from installation_evidence e where m.reference_type = 'evidence'
          and e.id = m.reference_id and e.status in ('DITOLAK', 'DIBATALKAN')
      )
  ), 0)`.mapWith(Number);
}

type Movement = Pick<typeof movements.$inferInsert,
  "branchId" | "itemId" | "movementType" | "direction" | "quantity" | "referenceType" |
  "referenceId" | "referenceNo" | "userId" | "notes">;

export async function moveStock(tx: Transaction, movement: Movement, reserve = 0) {
  const { branchId, itemId, quantity } = movement;
  let balanceAfter: number, balanceBefore: number;
  if (movement.direction === "in") {
    if (quantity === 0) return;
    const [stock] = await tx.insert(stocks).values({ branchId, itemId, quantity })
      .onConflictDoUpdate({
        target: [stocks.branchId, stocks.itemId],
        set: { quantity: sql`${stocks.quantity} + ${quantity}`, updatedAt: new Date() },
      }).returning({ quantity: stocks.quantity });
    balanceAfter = stock.quantity;
    balanceBefore = balanceAfter - quantity;
  } else {
    const [stock] = await tx.select().from(stocks)
      .where(and(eq(stocks.branchId, branchId), eq(stocks.itemId, itemId))).for("update");
    if (!stock) throw new OperationError("Stok cabang tidak ditemukan.");
    const [locked] = await tx.select({ quantity: reservedForReturn }).from(stocks).where(eq(stocks.id, stock.id));
    balanceBefore = stock.quantity;
    balanceAfter = balanceBefore - quantity;
    if (balanceAfter < locked.quantity + reserve) throw new OperationError("Stok tersedia tidak cukup. Selisih wajib retur tidak boleh dipakai.");
    if (quantity === 0) return;
    await tx.update(stocks).set({ quantity: balanceAfter }).where(eq(stocks.id, stock.id));
  }
  await tx.insert(movements).values({ ...movement, balanceBefore, balanceAfter });
}

export const installationDeadline = sql<Date | null>`${tracking.receivedAt} + interval '168 hours'`;
export function receiptFields(receivedAt: Date, receivedBy: number) {
  return {
    status: "DITERIMA_CABANG", receivedAt, receivedBy,
    slaStartAt: receivedAt, slaDeadlineAt: new Date(receivedAt.getTime() + WEEK_MS),
  };
}

export async function lockLine(tx: Transaction, id: number) {
  await tx.select({ id: lines.id }).from(lines).where(eq(lines.id, id)).for("update");
}

// One query, including all siblings of a QR. Never join photo data or cancelled attempts.
export async function loadProgress(executor: Transaction | typeof db, filter?: SQL) {
  const rows = await executor.select({
    unit: {
      id: tracking.id, uuid: tracking.uuid, transactionItemId: lines.id, quantity: lines.quantity,
      branchId: tracking.branchId, branchName: branchesTable.name,
      status: tracking.status, receivedAt: tracking.receivedAt, installedAt: tracking.installedAt,
      receivedBy: tracking.receivedBy, receivedByName: usersTable.fullName, receivedByUsername: usersTable.username,
      verifiedAt: tracking.verifiedAt, createdAt: tracking.createdAt,
      referenceNo: shipments.referenceNo, transactionDate: shipments.transactionDate, releasedAt: shipments.releasedAt,
      itemId: items.id, itemName: items.name, itemCode: items.code, category: categoriesTable.name,
    },
    point: {
      id: allocations.id, trackingId: allocations.trackingId, quantity: allocations.quantity,
      status: allocations.status, installedQty: allocations.installedQty, returnedQty: allocations.returnedQty,
    },
    evidenceStatus: evidence.status, capture: evidence.clientCaptureTime, submitted: evidence.createdAt,
  }).from(tracking)
    .innerJoin(lines, eq(lines.id, tracking.transactionItemId))
    .innerJoin(shipments, eq(shipments.id, lines.stockOutId))
    .innerJoin(items, eq(items.id, lines.itemId))
    .innerJoin(branchesTable, eq(branchesTable.id, tracking.branchId))
    .leftJoin(usersTable, eq(usersTable.id, tracking.receivedBy))
    .leftJoin(categoriesTable, eq(categoriesTable.id, items.categoryId))
    .leftJoin(allocations, eq(allocations.trackingId, tracking.id))
    .leftJoin(evidence, and(eq(evidence.allocationId, allocations.id), eq(evidence.branchId, tracking.branchId), activeEvidence))
    .where(filter)
    .orderBy(tracking.id, allocations.id, evidence.id);
  type Row = typeof rows[number];
  const groups = new Map<number, Row[]>();
  for (const row of rows) {
    const id = row.unit.transactionItemId;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(row);
  }
  return [...groups.values()].flatMap(group => {
    const units = new Map(group.map(row => [row.unit.id, row.unit]));
    const points = new Map(group.filter(row => row.point).map(row => [row.point!.id, {
      ...row.point!, evidenceStatus: row.evidenceStatus,
      capturedAt: row.capture ?? row.submitted,
    }]));
    return projectLine([...units.values()], [...points.values()]);
  });
}

export function availableLines(units: Awaited<ReturnType<typeof loadProgress>>) {
  const lines = new Map<number, typeof units>();
  for (const unit of units) {
    if (!lines.has(unit.transactionItemId)) lines.set(unit.transactionItemId, []);
    lines.get(unit.transactionItemId)!.push(unit);
  }
  return [...lines.values()].flatMap(group => {
    const ready = group.filter(unit => unit.remainingQuantity > 0)
      .sort((a, b) => a.receivedAt!.getTime() - b.receivedAt!.getTime() || a.id - b.id);
    if (!ready.length) return [];
    const sum = (field: "remainingQuantity" | "totalQuantity" | "installedQuantity") =>
      group.reduce((n, unit) => n + unit[field], 0);
    return [{
      ...ready[0], remainingQuantity: sum("remainingQuantity"),
      totalQuantity: sum("totalQuantity"), installedQuantity: sum("installedQuantity"),
    }];
  }).sort((a, b) => a.receivedAt!.getTime() - b.receivedAt!.getTime());
}

export async function syncPoint(tx: Transaction, lineId: number, allocationId: number,
  action: "allocate" | "submit" | "cancel" | "verify" | "reject", userId: number, at = new Date()) {
  const units = await loadProgress(tx, eq(tracking.transactionItemId, lineId));
  const members = units.filter(row => row.allocationIds.includes(allocationId));
  if (!members.length) throw new OperationError("Alokasi tidak sesuai dengan penerimaan");
  const groups = new Map<string, number[]>();
  for (const member of members) {
    if (!groups.has(member.status)) groups.set(member.status, []);
    groups.get(member.status)!.push(member.id);
  }
  for (const [status, ids] of groups) {
    await tx.update(tracking).set({
      status,
      ...(action === "submit" && { installedAt: at, installedBy: userId }),
      ...((action === "cancel" || action === "reject") && {
        installedAt: sql`(select max(coalesce(e.client_capture_time, e.created_at))
          from installation_evidence e where e.tracking_id = ${tracking}.id and e.status in ('PENDING','TERVERIFIKASI'))`,
        installedBy: sql`(select e.captured_by from installation_evidence e
          where e.tracking_id = ${tracking}.id and e.status in ('PENDING','TERVERIFIKASI')
          order by coalesce(e.client_capture_time, e.created_at) desc, e.id desc limit 1)`,
      }),
      verifiedAt: status === "TERVERIFIKASI" ? at : null,
      verifiedBy: status === "TERVERIFIKASI" ? userId : null,
    }).where(inArray(tracking.id, ids));
  }
  return members.map(row => row.id);
}
