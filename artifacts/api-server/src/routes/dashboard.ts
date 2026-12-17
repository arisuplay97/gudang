// @ts-nocheck
import { Router, type IRouter } from "express";
import { eq, sql, gte, and, desc } from "drizzle-orm";
import {
  db, itemsTable, stockOutTable, auditLogsTable,
  materialTrackingTable, stockOutItemsTable, installationEvidenceTable, branchesTable,
  branchStocksTable, installationAllocationsTable,
} from "@workspace/db";
import { requireAuth, requireRole } from "../lib/auth";
import {
  activeEvidence, availableStock, evidenceTime, installedUnits, loadProgress,
  installationMismatch, reservedForReturn, stockBalance,
} from "../lib/installation";

const router: IRouter = Router();
const wita = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Makassar" });
const witaDay = (date: Date) => wita.format(date);
const isFinalized = (status?: string) =>
  !!status && ["finalized", "completed", "dikirim", "selesai", "approved"].includes(status.toLowerCase());
const scope = (req, column) => req.session.userRole === "CABANG" ? eq(column, req.session.branchId) : undefined;

router.use("/dashboard", requireAuth, (req, res, next) => {
  if (req.session.userRole === "CABANG" && !req.session.branchId) {
    res.status(403).json({ error: "Akun belum terhubung ke cabang." });
    return;
  }
  next();
});

// GET /dashboard/summary — Ringkasan dashboard pusat
router.get("/dashboard/summary", requireAuth, async (req, res): Promise<void> => {
  try {
    const allItems = await db.select({ trackingType: itemsTable.trackingType }).from(itemsTable)
      .where(req.session.userRole === "CABANG" ? sql`exists (select 1 from ${branchStocksTable}
        where ${branchStocksTable.itemId} = ${itemsTable.id} and ${branchStocksTable.branchId} = ${req.session.branchId})` : undefined);
    const totalItems = allItems.length;

    // Hitung total nilai & total unit aksesoris yang ada di seluruh cabang
    const branchStockData = await db
      .select({
        quantity: branchStocksTable.quantity,
        reservedForReturn,
        minimumStock: branchStocksTable.minimumStock,
        unitPrice: itemsTable.unitPrice,
      })
      .from(branchStocksTable)
      .innerJoin(itemsTable, eq(branchStocksTable.itemId, itemsTable.id))
      .where(scope(req, branchStocksTable.branchId));

    const inventoryValue = branchStockData.reduce((sum, i) => sum + (i.quantity * parseFloat(i.unitPrice || 0)), 0);
    const totalBranchStocks = branchStockData.reduce((sum, i) => sum + (i.quantity || 0), 0);
    const balances = branchStockData.map(stockBalance);

    const stockOutAll = await db.select({ transactionDate: stockOutTable.transactionDate, status: stockOutTable.status })
      .from(stockOutTable).where(scope(req, stockOutTable.destinationBranchId));
    const today = witaDay(new Date());
    const todayStockOut = stockOutAll.filter(r => witaDay(r.transactionDate) === today && isFinalized(r.status)).length;
    const pendingOut = stockOutAll.filter(r => r.status === "draft" || r.status === "DRAFT").length;

    const trackedItems = allItems.filter(i => i.trackingType === "TRACKED").length;
    const nonTrackedItems = totalItems - trackedItems;

    const units = await loadProgress(db, scope(req, materialTrackingTable.branchId));
    const pendingBranchAcceptance = units.reduce((n, u) => n + (u.receivedAt ? 0 : u.totalQuantity), 0);
    const needsAttentionCount = units.reduce((n, u) =>
      n + (u.slaStatus === "OVERDUE" ? u.waitingQuantity : u.rejectedQuantity), 0);
    const [{ installedThisMonth }] = await db.select({
      installedThisMonth: sql`coalesce(sum(${installedUnits}), 0)`.mapWith(Number),
    }).from(installationEvidenceTable)
      .innerJoin(installationAllocationsTable, eq(installationEvidenceTable.allocationId, installationAllocationsTable.id))
      .where(and(activeEvidence, scope(req, installationEvidenceTable.branchId),
        sql`date_trunc('month', ${evidenceTime} at time zone 'Asia/Makassar') = date_trunc('month', now() at time zone 'Asia/Makassar')`));

    res.json({
      totalItems,
      totalStockIn: 0,
      totalStockOut: stockOutAll.filter(r => isFinalized(r.status)).length,
      totalBranchStocks,
      availableQuantity: balances.reduce((n, i) => n + i.availableQuantity, 0),
      reservedForReturn: balances.reduce((n, i) => n + i.reservedForReturn, 0),
      lowStockCount: balances.filter(i => i.availableQuantity <= i.minimumStock).length,
      pendingTransactions: pendingOut,
      inventoryValue,
      todayStockIn: 0,
      todayStockOut,
      trackedItems,
      nonTrackedItems,
      pendingBranchAcceptance,
      installedThisMonth,
      needsAttentionCount,
    });
  } catch (err: any) {
    req.log?.error({ err: err }, "Request gagal");
    res.status(500).json({ error: "Gagal memuat ringkasan dashboard" });
  }
});

// GET /dashboard/recent-transactions
router.get("/dashboard/recent-transactions", requireAuth, async (req, res): Promise<void> => {
  try {
    const stockOut = await db
      .select({ id: stockOutTable.id, referenceNo: stockOutTable.referenceNo, status: stockOutTable.status, createdAt: stockOutTable.createdAt })
      .from(stockOutTable)
      .where(scope(req, stockOutTable.destinationBranchId))
      .orderBy(desc(stockOutTable.createdAt))
      .limit(10);

    const all = stockOut.map(r => ({
      id: r.id,
      referenceNo: r.referenceNo,
      type: "stock_out",
      status: r.status,
      description: `Pengeluaran / Distribusi - ${r.referenceNo}`,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
    }));

    res.json(all);
  } catch (err) {
    res.json([]);
  }
});

// GET /dashboard/low-stock — Stok tersedia di bawah atau sama dengan batas minimum
router.get("/dashboard/low-stock", requireAuth, async (req, res): Promise<void> => {
  try {
    const rows = await db
      .select({
        id: branchStocksTable.id,
        code: itemsTable.code,
        name: itemsTable.name,
        branchName: branchesTable.name,
        currentStock: branchStocksTable.quantity,
        availableQuantity: availableStock,
        reservedForReturn,
        minimumStock: branchStocksTable.minimumStock,
      })
      .from(branchStocksTable)
      .innerJoin(itemsTable, eq(branchStocksTable.itemId, itemsTable.id))
      .innerJoin(branchesTable, eq(branchStocksTable.branchId, branchesTable.id))
      .where(and(
        sql`${availableStock} <= ${branchStocksTable.minimumStock}`,
        scope(req, branchStocksTable.branchId),
      ))
      .orderBy(availableStock)
      .limit(20);

    res.json(rows);
  } catch (err) {
    res.json([]);
  }
});

// GET /dashboard/stock-movement (7 or 30 days)
router.get("/dashboard/stock-movement", requireAuth, async (req, res): Promise<void> => {
  try {
    const daysParam = parseInt(req.query.days as string, 10);
    const days = daysParam === 30 ? 30 : 7;
    const today = Date.parse(`${witaDay(new Date())}T00:00:00+08:00`);
    const startDate = new Date(today - (days - 1) * 86_400_000);

    const allStockOut = await db
      .select({
        id: stockOutTable.id,
        transactionDate: stockOutTable.transactionDate,
        status: stockOutTable.status,
        quantity: sql<number>`COALESCE((SELECT SUM(quantity) FROM stock_out_items WHERE stock_out_id = ${stockOutTable.id}), 0)`
      })
      .from(stockOutTable)
      .where(and(gte(stockOutTable.transactionDate, startDate), scope(req, stockOutTable.destinationBranchId)));
    const byDate = new Map<string, { count: number; quantity: number }>();
    for (const row of allStockOut) {
      if (!isFinalized(row.status)) continue;
      const day = witaDay(row.transactionDate);
      const group = byDate.get(day) ?? { count: 0, quantity: 0 };
      group.count++;
      group.quantity += Number(row.quantity);
      byDate.set(day, group);
    }

    const result: { date: string; label: string; dayName: string; stockOut: number; quantity: number }[] = [];
    let totalStockOut = 0;
    let totalQuantity = 0;
    let peakQuantity = 0;
    let peakDate = "";

    for (let i = days - 1; i >= 0; i--) {
      const d = new Date(today - i * 86_400_000);
      const dateStr = witaDay(d);
      const dayLabel = d.toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", day: "numeric", month: "short" });
      const dayName = d.toLocaleDateString("id-ID", { timeZone: "Asia/Makassar", weekday: "short" });
      const { count: outCount, quantity: outQty } = byDate.get(dateStr) ?? { count: 0, quantity: 0 };

      totalStockOut += outCount;
      totalQuantity += outQty;
      if (outQty > peakQuantity) {
        peakQuantity = outQty;
        peakDate = dayLabel;
      }

      result.push({
        date: dateStr,
        label: dayLabel,
        dayName,
        stockOut: outCount,
        quantity: outQty,
      });
    }

    res.json({
      days,
      chartData: result,
      summary: {
        totalTransactions: totalStockOut,
        totalQuantity,
        avgPerDay: Number((totalQuantity / days).toFixed(1)),
        peakDate: peakDate || "-",
        peakQuantity,
      }
    });
  } catch (err: any) {
    req.log?.error({ err: err }, "Request gagal");
    res.status(500).json({ error: "Terjadi kesalahan pada server." });
  }
});

// GET /dashboard/branch-installation-ranking
router.get("/dashboard/branch-installation-ranking", requireAuth, async (req, res): Promise<void> => {
  try {
    const branches = await db.select().from(branchesTable).where(scope(req, branchesTable.id)).orderBy(branchesTable.id);
    const trackings = await loadProgress(db, scope(req, materialTrackingTable.branchId));
    const groups = new Map<number, typeof trackings>();
    for (const row of trackings) {
      if (!groups.has(row.branchId)) groups.set(row.branchId, []);
      groups.get(row.branchId)!.push(row);
    }

    const rankings = branches.map((branch) => {
      const rows = groups.get(branch.id) ?? [];
      const sum = (field: "totalQuantity" | "installedQuantity" | "onTime" | "timedQuantity" | "installationMs") =>
        rows.reduce((total, row) => total + row[field], 0);
      const totalAssigned = sum("totalQuantity");
      const totalInstalled = sum("installedQuantity");
      const onTimeCount = sum("onTime");
      const durationCount = sum("timedQuantity");
      const totalDurationHours = sum("installationMs") / 3_600_000;
      const lateCount = durationCount - onTimeCount;
      const onTimeRate = durationCount > 0 ? Math.round((onTimeCount / durationCount) * 100) : 0;
      const avgDurationHours = durationCount > 0 ? Number((totalDurationHours / durationCount).toFixed(1)) : null;

      let avgDurationText = "—";
      if (avgDurationHours !== null) {
        if (avgDurationHours < 1) {
          avgDurationText = `${Math.round(avgDurationHours * 60)} mnt`;
        } else if (avgDurationHours < 24) {
          avgDurationText = `${avgDurationHours} jam`;
        } else {
          const days = (avgDurationHours / 24).toFixed(1);
          avgDurationText = `${days} hari`;
        }
      }

      // Score for ranking
      let score = 0;
      if (totalInstalled > 0) {
        score = onTimeRate * 10 - (avgDurationHours != null ? Math.min(avgDurationHours, 168) : 50);
      }

      return {
        branchId: branch.id,
        branchName: branch.name,
        branchCode: branch.code,
        totalAssigned,
        totalInstalled,
        onTimeCount,
        lateCount,
        onTimeRate,
        avgDurationHours,
        avgDurationText,
        score,
      };
    });

    // Sort by performance: installed branches first, then higher score
    rankings.sort((a, b) => {
      if ((b.totalInstalled > 0) !== (a.totalInstalled > 0)) {
        return b.totalInstalled > 0 ? 1 : -1;
      }
      return b.score - a.score;
    });

    const rankedWithPosition = rankings.map((r, index) => ({
      ...r,
      rank: index + 1,
    }));

    res.json({
      data: rankedWithPosition,
      summary: {
        totalBranches: branches.length,
        activeBranches: rankedWithPosition.filter(r => r.totalInstalled > 0).length,
        avgOnTimeRate: Math.round(
          rankedWithPosition.filter(r => r.totalInstalled > 0).reduce((acc, r) => acc + r.onTimeRate, 0) /
          Math.max(1, rankedWithPosition.filter(r => r.totalInstalled > 0).length)
        ),
      }
    });
  } catch (err: any) {
    req.log?.error({ err: err }, "Request gagal");
    res.status(500).json({ error: "Terjadi kesalahan pada server." });
  }
});

// GET /dashboard/stock-health
async function stockHealth(req) {
  const [counts] = await db.select({
    aman: sql`count(*) filter (where ${availableStock} > ${branchStocksTable.minimumStock})`.mapWith(Number),
    menipis: sql`count(*) filter (where ${availableStock} between 1 and ${branchStocksTable.minimumStock})`.mapWith(Number),
    habis: sql`count(*) filter (where ${availableStock} = 0)`.mapWith(Number),
  }).from(branchStocksTable).where(scope(req, branchStocksTable.branchId));
  return counts;
}
router.get("/dashboard/stock-health", requireAuth, async (req, res): Promise<void> => {
  res.json({ ...await stockHealth(req), kritis: 0, overstock: 0 });
});

// GET /dashboard/aging
router.get("/dashboard/aging", requireAuth, async (_req, res): Promise<void> => {
  res.json({ "0-30": 0, "31-90": 0, "91-180": 0, "181-365": 0, ">365": 0 });
});

// GET /dashboard/exceptions
router.get("/dashboard/exceptions", requireAuth, async (req, res): Promise<void> => {
  try {
    const [units, stock, [evidence]] = await Promise.all([
      loadProgress(db, scope(req, materialTrackingTable.branchId)),
      stockHealth(req),
      db.select({
        locationMismatch: sql`count(*) filter (where ${installationMismatch})`.mapWith(Number),
        evidenceRejected: sql`count(*) filter (where ${installationEvidenceTable.status} = 'DITOLAK')`.mapWith(Number),
        waitingVerification: sql`count(*) filter (where ${installationEvidenceTable.status} = 'PENDING')`.mapWith(Number),
      }).from(installationEvidenceTable)
        .innerJoin(installationAllocationsTable, eq(installationAllocationsTable.id, installationEvidenceTable.allocationId))
        .where(scope(req, installationEvidenceTable.branchId)),
    ]);

    // Selisih pemasangan yang wajib diretur ke gudang (SLA 7 hari sejak verifikasi)
    const obligationRows = await db.select({
      qty: sql<number>`${installationAllocationsTable.quantity} - COALESCE(${installationAllocationsTable.installedQty}, ${installationAllocationsTable.quantity}) - ${installationAllocationsTable.returnedQty}`,
      dueAt: installationAllocationsTable.returnDueAt,
    })
      .from(installationAllocationsTable)
      .innerJoin(materialTrackingTable, eq(materialTrackingTable.id, installationAllocationsTable.trackingId))
      .where(and(
        scope(req, materialTrackingTable.branchId),
        eq(installationAllocationsTable.status, "VERIFIED"),
        sql`${installationAllocationsTable.quantity} - COALESCE(${installationAllocationsTable.installedQty}, ${installationAllocationsTable.quantity}) - ${installationAllocationsTable.returnedQty} > 0`,
      ));
    const nowMs = Date.now();
    let returnObligationUnits = 0;
    let returnOverdueUnits = 0;
    for (const o of obligationRows) {
      returnObligationUnits += Number(o.qty);
      if (o.dueAt && new Date(o.dueAt as any).getTime() < nowMs) returnOverdueUnits += Number(o.qty);
    }

    res.json({
      overdue: units.reduce((n, u) => n + (u.slaStatus === "OVERDUE" ? u.waitingQuantity : 0), 0),
      ...evidence,
      stockCritical: stock.menipis,
      stockEmpty: stock.habis,
      returnObligationUnits,
      returnOverdueUnits,
    });
  } catch (err) {
    req.log?.error({ err }, "Ringkasan tindak lanjut gagal");
    res.status(500).json({ error: "Gagal memuat ringkasan tindak lanjut." });
  }
});

// GET /dashboard/top-outgoing
router.get("/dashboard/top-outgoing", requireAuth, async (req, res): Promise<void> => {
  try {
    const rows = await db
      .select({
        itemId: stockOutItemsTable.itemId,
        itemName: itemsTable.name,
        totalQty: sql<number>`CAST(SUM(${stockOutItemsTable.quantity}) AS INTEGER)`,
      })
      .from(stockOutItemsTable)
      .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
      .innerJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
      .where(and(sql`${stockOutTable.status} IN ('finalized', 'DIKIRIM')`, scope(req, stockOutTable.destinationBranchId)))
      .groupBy(stockOutItemsTable.itemId, itemsTable.name)
      .orderBy(sql`SUM(${stockOutItemsTable.quantity}) DESC`)
      .limit(5);

    res.json(rows);
  } catch (err) {
    res.json([]);
  }
});

// GET /dashboard/activity
router.get("/dashboard/activity", requireRole("ADMIN", "SPI"), async (_req, res): Promise<void> => {
  try {
    const logs = await db
      .select({
        id: auditLogsTable.id,
        action: auditLogsTable.action,
        description: auditLogsTable.description,
        createdAt: auditLogsTable.createdAt,
      })
      .from(auditLogsTable)
      .orderBy(desc(auditLogsTable.createdAt))
      .limit(10);

    res.json(logs.map(l => ({
      id: l.id,
      action: l.action,
      entity: l.description,
      createdAt: l.createdAt.toISOString(),
    })));
  } catch (err) {
    res.json([]);
  }
});

// GET /dashboard/top-branches
router.get("/dashboard/top-branches", requireAuth, async (req, res): Promise<void> => {
  try {
    const rows = await db
      .select({
        branchId: branchesTable.id,
        branchName: branchesTable.name,
        totalQty: sql<number>`COALESCE(CAST(SUM(${stockOutItemsTable.quantity}) AS INTEGER), 0)`,
        itemCount: sql<number>`COALESCE(CAST(COUNT(DISTINCT ${stockOutItemsTable.itemId}) AS INTEGER), 0)`,
      })
      .from(branchesTable)
      .leftJoin(stockOutTable, and(eq(branchesTable.id, stockOutTable.destinationBranchId), sql`${stockOutTable.status} IN ('finalized', 'DIKIRIM')`))
      .leftJoin(stockOutItemsTable, eq(stockOutTable.id, stockOutItemsTable.stockOutId))
      .where(scope(req, branchesTable.id))
      .groupBy(branchesTable.id, branchesTable.name)
      .orderBy(sql`COALESCE(SUM(${stockOutItemsTable.quantity}), 0) DESC`)
      .limit(5);

    res.json(rows.filter(r => r.totalQty > 0));
  } catch (err) {
    res.json([]);
  }
});

export default router;
