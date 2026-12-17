import { Router, type IRouter } from "express";
import { and, count, countDistinct, eq, sql } from "drizzle-orm";
import {
  db,
  branchStocksTable as stock,
  branchesTable as branches,
  categoriesTable as categories,
  installationAllocationsTable as allocations,
  installationEvidenceTable as evidence,
  itemsTable as items,
  materialTrackingTable as tracking,
  stockOutItemsTable as lines,
  stockOutTable as shipments,
} from "@workspace/db";
import { requireRole } from "../lib/auth";
import { activeEvidence, availableStock, installationMismatch, loadProgress, reservedForReturn } from "../lib/installation";
import { aggregateProgress } from "../lib/installation-state";

const router: IRouter = Router();

router.get("/dashboard/navigation", requireRole("ADMIN", "GUDANG", "CABANG", "SPI"), async (req, res) => {
  const branchId = req.session.userRole === "CABANG" ? req.session.branchId : undefined;
  if (req.session.userRole === "CABANG" && !branchId) {
    res.status(403).json({ error: "Akun belum terhubung ke cabang." });
    return;
  }
  const audit = ["ADMIN", "SPI"].includes(req.session.userRole!);
  const [totals] = await db.select({
    tracking: count(),
    inTransit: sql`count(*) filter (where ${tracking.status} = 'MENUNGGU_DITERIMA')`.mapWith(Number),
    stock: sql`(select count(distinct item_id) from ${stock} ${branchId ? sql`where branch_id = ${branchId}` : sql``})`.mapWith(Number),
    ...(["ADMIN", "GUDANG"].includes(req.session.userRole!) && {
      items: sql`(select count(*) from ${items})`.mapWith(Number),
      categories: sql`(select count(*) from ${categories})`.mapWith(Number),
      branches: sql`(select count(*) from ${branches})`.mapWith(Number),
    }),
    ...(audit && {
      pending: sql`(select count(*) from ${evidence} where status = 'PENDING')`.mapWith(Number),
    }),
  }).from(tracking).where(branchId ? eq(tracking.branchId, branchId) : undefined);
  if (!audit) {
    res.json(totals);
    return;
  }
  const progress = aggregateProgress(await loadProgress(db));
  res.json({
    ...totals,
    trackedUnits: progress.reduce((n, row) => n + row.total, 0),
    verified: progress.reduce((n, row) => n + (row.status === "TERVERIFIKASI" ? row.total : 0), 0),
  });
});

function optionalId(value: unknown) {
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value) || Number(value) > 2147483647) return null;
  return Number(value);
}

router.get("/dashboard/analytics", requireRole("ADMIN", "GUDANG", "CABANG", "SPI"), async (req, res) => {
  const { days = "all" } = req.query;
  const categoryId = optionalId(req.query.categoryId);
  const selectedBranch = optionalId(req.query.branchId);
  if (categoryId === null || selectedBranch === null || typeof days !== "string" || !["all", "7", "30", "90"].includes(days)) {
    res.status(400).json({ error: "Filter dashboard tidak valid." });
    return;
  }

  const isBranch = req.session.userRole === "CABANG";
  if (isBranch && !req.session.branchId) {
    res.status(403).json({ error: "Akun belum terhubung ke cabang." });
    return;
  }
  const branchId = isBranch ? req.session.branchId : selectedBranch;
  const category = categoryId ? eq(items.categoryId, categoryId) : undefined;
  const period = days === "all" ? undefined : sql`
    ${shipments.transactionDate} >= (
      (now() AT TIME ZONE 'Asia/Makassar')::date - ${Number(days) - 1}::int
    )::timestamp AT TIME ZONE 'Asia/Makassar' AND ${shipments.transactionDate} <= now()`;
  const sent = sql`lower(${shipments.status}) IN ('dikirim', 'finalized', 'completed', 'selesai', 'approved')`;
  const distributionFilter = and(sent, period, category, branchId ? eq(shipments.destinationBranchId, branchId) : undefined);
  const trackingFilter = and(sent, period, category, branchId ? eq(tracking.branchId, branchId) : undefined);

  // Satu baris surat jalan dapat memiliki banyak pelacakan dan bukti. Agregasikan terpisah.
  const [[documents], outgoing, progress, [inventory], [audit], [returns]] = await Promise.all([
    db.select({ total: countDistinct(shipments.id) })
      .from(shipments)
      .innerJoin(lines, eq(lines.stockOutId, shipments.id))
      .innerJoin(items, eq(items.id, lines.itemId))
      .where(distributionFilter),

    db.select({
      itemId: items.id,
      itemCode: items.code,
      itemName: items.name,
      category: categories.name,
      quantity: sql`sum(${lines.quantity})`.mapWith(Number),
      value: isBranch ? sql`null` : sql`sum(${lines.quantity} * ${lines.unitPrice})`.mapWith(Number),
      documents: countDistinct(shipments.id),
    }).from(lines)
      .innerJoin(shipments, eq(shipments.id, lines.stockOutId))
      .innerJoin(items, eq(items.id, lines.itemId))
      .leftJoin(categories, eq(categories.id, items.categoryId))
      .where(distributionFilter)
      .groupBy(items.id, categories.name)
      .orderBy(sql`sum(${lines.quantity}) desc`, items.name),

    loadProgress(db, trackingFilter).then(aggregateProgress),

    db.select({
      units: sql`coalesce(sum(${availableStock}), 0)`.mapWith(Number),
      physical: sql`coalesce(sum(${stock.quantity}), 0)`.mapWith(Number),
      reservedForReturn: sql`coalesce(sum(${reservedForReturn}), 0)`.mapWith(Number),
      items: countDistinct(stock.itemId),
      locations: count(),
      low: sql`count(*) filter (where ${availableStock} <= ${stock.minimumStock})`.mapWith(Number),
    }).from(stock)
      .innerJoin(items, eq(items.id, stock.itemId))
      .where(and(category, branchId ? eq(stock.branchId, branchId) : undefined)),

    db.select({
      pending: sql`count(*) filter (where ${evidence.status} = 'PENDING')`.mapWith(Number),
      mismatch: sql`count(*) filter (where ${installationMismatch})`.mapWith(Number),
      pendingMismatch: sql`count(*) filter (where ${installationMismatch} and ${evidence.status} = 'PENDING')`.mapWith(Number),
    }).from(evidence)
      .innerJoin(allocations, eq(allocations.id, evidence.allocationId))
      .innerJoin(tracking, eq(tracking.id, evidence.trackingId))
      .innerJoin(lines, eq(lines.id, tracking.transactionItemId))
      .innerJoin(shipments, eq(shipments.id, lines.stockOutId))
      .innerJoin(items, eq(items.id, lines.itemId))
      .where(and(trackingFilter, activeEvidence, eq(evidence.branchId, tracking.branchId))),

    db.select({
      units: sql`coalesce(sum(${allocations.quantity} - ${allocations.installedQty} - ${allocations.returnedQty}), 0)`.mapWith(Number),
      due: sql`min(${allocations.returnDueAt})`,
    }).from(allocations)
      .innerJoin(tracking, eq(tracking.id, allocations.trackingId))
      .innerJoin(lines, eq(lines.id, tracking.transactionItemId))
      .innerJoin(shipments, eq(shipments.id, lines.stockOutId))
      .innerJoin(items, eq(items.id, lines.itemId))
      .where(and(
        trackingFilter,
        eq(allocations.status, "VERIFIED"),
        sql`${allocations.quantity} > ${allocations.installedQty} + ${allocations.returnedQty}`,
      )),
  ]);

  res.json({ documents: documents.total, outgoing, progress, inventory, audit, returns });
});

export default router;
