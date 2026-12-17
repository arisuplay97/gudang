// @ts-nocheck
import { Router, type IRouter } from "express";
import { eq, and, sql, desc, gte, lte } from "drizzle-orm";
import {
  db,
  branchStocksTable,
  branchStockMovementsTable,
  branchesTable,
  itemsTable,
  categoriesTable,
  unitsTable,
  usersTable,
  auditLogsTable,
} from "@workspace/db";
import { requireAuth, requireRole } from "../lib/auth";
import { rateLimit } from "../lib/security";
import { installationUsage, reservedForReturn, stockBalance } from "../lib/installation";

const router: IRouter = Router();

/**
 * Helper: Mencatat setiap mutasi stok cabang ke kartu stok (ledger)
 */
export async function recordBranchStockMovement(txOrDb: any, params: {
  branchId: number;
  itemId: number;
  movementType: string; // 'RECEIPT' | 'INSTALLATION' | 'RETURN' | 'REJECTION_ROLLBACK' | 'ADJUSTMENT' | 'INITIAL'
  direction: "in" | "out";
  quantity: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceType?: string;
  referenceId?: number;
  referenceNo?: string;
  userId?: number;
  notes?: string;
}) {
  try {
    await txOrDb.insert(branchStockMovementsTable).values({
      branchId: params.branchId,
      itemId: params.itemId,
      movementType: params.movementType,
      direction: params.direction,
      quantity: params.quantity,
      balanceBefore: params.balanceBefore,
      balanceAfter: params.balanceAfter,
      referenceType: params.referenceType || null,
      referenceId: params.referenceId || null,
      referenceNo: params.referenceNo || null,
      userId: params.userId || null,
      notes: params.notes || null,
    });
  } catch (err: any) {
    console.error("Gagal mencatat mutasi stok cabang:", err?.message || err);
  }
}

// GET /branch-stocks — Mengambil sisa stok aksesoris per cabang beserta ambang batas minimum
router.get("/branch-stocks", requireAuth, async (req, res): Promise<void> => {
  try {
    let branchId = req.query.branchId ? parseInt(req.query.branchId as string) : null;
    
    // Jika user adalah role CABANG dan tidak ada filter admin, batasi ke cabangnya sendiri
    if (req.session.userRole === "CABANG") {
      if (!req.session.branchId) { res.status(403).json({ error: "Akun belum terhubung ke cabang." }); return; }
      branchId = req.session.branchId;
    }

    const conditions = [];
    if (branchId) {
      conditions.push(eq(branchStocksTable.branchId, branchId));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const rows = await db
      .select({
        id: branchStocksTable.id,
        branchId: branchStocksTable.branchId,
        branchName: branchesTable.name,
        itemId: branchStocksTable.itemId,
        itemCode: itemsTable.code,
        itemName: itemsTable.name,
        categoryName: categoriesTable.name,
        unitName: unitsTable.name,
        quantity: branchStocksTable.quantity,
        reservedForReturn,
        minimumStock: sql<number>`COALESCE(${branchStocksTable.minimumStock}, 5)`,
        maximumStock: sql<number>`COALESCE(${branchStocksTable.maximumStock}, 100)`,
        usage30d: installationUsage(30),
        usage7d: installationUsage(7),
        updatedAt: branchStocksTable.updatedAt,
      })
      .from(branchStocksTable)
      .innerJoin(branchesTable, eq(branchStocksTable.branchId, branchesTable.id))
      .innerJoin(itemsTable, eq(branchStocksTable.itemId, itemsTable.id))
      .leftJoin(categoriesTable, eq(itemsTable.categoryId, categoriesTable.id))
      .leftJoin(unitsTable, eq(itemsTable.unitId, unitsTable.id))
      .where(whereClause)
      .orderBy(branchesTable.name, itemsTable.name);

    const enrichedRows = rows.map((r) => {
      const balance = stockBalance(r);
      return {
        ...balance,
        dailyBurnRate: Math.round((r.usage30d / 30) * 100) / 100,
        runoutDays: r.usage30d > 0 ? Math.round(balance.availableQuantity * 30 / r.usage30d) : null,
      };
    });

    res.json({ data: enrichedRows });
  } catch (error: any) {
    req.log?.error({ err: error }, "Request gagal");
    res.status(500).json({ error: "Gagal mengambil data stok cabang" });
  }
});

// GET /branch-stocks/quick-scan — Cek cepat via scan QR Label Rak / Bin Card
// Halaman scan QR label rak memang publik, jadi dibatasi per IP dan tanpa login hanya
// mengembalikan identitas material + posisi stok (tanpa analitik dan riwayat mutasi).
router.get("/branch-stocks/quick-scan", rateLimit({ name: "quick-scan", max: 30, windowSec: 60 }), async (req, res): Promise<void> => {
  try {
    const code = req.query.code ? String(req.query.code).trim().slice(0, 100) : "";
    const parsedBranchId = req.query.branchId ? parseInt(req.query.branchId as string) : NaN;
    const scoped = req.session?.userRole === "CABANG";
    if (scoped && !req.session.branchId) {
      res.status(403).json({ error: "Akun belum terhubung ke cabang." });
      return;
    }
    const branchId = scoped ? req.session.branchId : Number.isInteger(parsedBranchId) ? parsedBranchId : null;
    if (scoped && parsedBranchId && parsedBranchId !== branchId) {
      res.status(403).json({ error: "Label QR ini milik cabang lain." });
      return;
    }
    const isLoggedIn = Boolean(req.session?.userId);

    if (!code) {
      res.status(400).json({ error: "Kode material diperlukan" });
      return;
    }

    // Cari item berdasarkan kode
    const [item] = await db
      .select({
        id: itemsTable.id,
        code: itemsTable.code,
        name: itemsTable.name,
        categoryName: categoriesTable.name,
        unitName: unitsTable.name,
      })
      .from(itemsTable)
      .leftJoin(categoriesTable, eq(itemsTable.categoryId, categoriesTable.id))
      .leftJoin(unitsTable, eq(itemsTable.unitId, unitsTable.id))
      .where(sql`LOWER(${itemsTable.code}) = LOWER(${code})`);

    if (!item) {
      res.status(404).json({ error: "Material tidak ditemukan" });
      return;
    }

    // Ambil data stok cabang
    const stocks = await db
      .select({
        id: branchStocksTable.id,
        branchId: branchStocksTable.branchId,
        branchName: branchesTable.name,
        quantity: branchStocksTable.quantity,
        reservedForReturn,
        ...(isLoggedIn && { usage: installationUsage(30) }),
        minimumStock: sql<number>`COALESCE(${branchStocksTable.minimumStock}, 5)`,
        maximumStock: sql<number>`COALESCE(${branchStocksTable.maximumStock}, 100)`,
        updatedAt: branchStocksTable.updatedAt,
      })
      .from(branchStocksTable)
      .innerJoin(branchesTable, eq(branchStocksTable.branchId, branchesTable.id))
      .where(
        branchId
          ? and(eq(branchStocksTable.itemId, item.id), eq(branchStocksTable.branchId, branchId))
          : eq(branchStocksTable.itemId, item.id)
      ).limit(2);

    if (stocks.length > 1) {
      res.status(400).json({ error: "Barang ada di beberapa cabang. Pindai label rak yang memuat cabang." });
      return;
    }
    const currentStock = stocks[0] ? stockBalance(stocks[0]) : null;

    let usage30d = 0;
    let dailyBurnRate = 0;
    let runoutDays: number | null = null;
    let recentMovements: any[] = [];

    if (currentStock && isLoggedIn) {
      usage30d = currentStock.usage ?? 0;
      dailyBurnRate = Math.round((usage30d / 30) * 100) / 100;
      runoutDays = usage30d > 0 ? Math.round(currentStock.availableQuantity * 30 / usage30d) : null;

      recentMovements = await db
        .select({
          id: branchStockMovementsTable.id,
          movementType: branchStockMovementsTable.movementType,
          direction: branchStockMovementsTable.direction,
          quantity: branchStockMovementsTable.quantity,
          movementDate: branchStockMovementsTable.movementDate,
          referenceNo: branchStockMovementsTable.referenceNo,
          notes: branchStockMovementsTable.notes,
        })
        .from(branchStockMovementsTable)
        .where(
          and(
            eq(branchStockMovementsTable.branchId, currentStock.branchId),
            eq(branchStockMovementsTable.itemId, item.id)
          )
        )
        .orderBy(desc(branchStockMovementsTable.movementDate))
        .limit(3);
    }

    res.json({
      item,
      stock: currentStock ? { ...currentStock, usage: undefined } : null,
      analytics: {
        usage30d,
        dailyBurnRate,
        runoutDays,
      },
      recentMovements,
    });
  } catch (error: any) {
    req.log?.error({ err: error }, "Request gagal");
    res.status(500).json({ error: "Gagal memindai data material" });
  }
});

// GET /branch-stocks/summary — Ringkasan stok cabang untuk dashboard
router.get("/branch-stocks/summary", requireAuth, async (req, res): Promise<void> => {
  try {
    let userBranchId = req.query.branchId ? parseInt(req.query.branchId as string) : null;
    if (req.session.userRole === "CABANG") {
      if (!req.session.branchId) { res.status(403).json({ error: "Akun belum terhubung ke cabang." }); return; }
      userBranchId = req.session.branchId;
    }

    const allBranches = await db
      .select({ id: branchesTable.id, name: branchesTable.name })
      .from(branchesTable)
      .where(and(eq(branchesTable.status, "active"), userBranchId ? eq(branchesTable.id, userBranchId) : undefined))
      .orderBy(branchesTable.name);

    const stockRows = await db
      .select({
        branchId: branchStocksTable.branchId,
        branchName: branchesTable.name,
        itemId: branchStocksTable.itemId,
        itemCode: itemsTable.code,
        itemName: itemsTable.name,
        categoryName: categoriesTable.name,
        unitName: unitsTable.name,
        quantity: branchStocksTable.quantity,
        reservedForReturn,
        minimumStock: branchStocksTable.minimumStock,
      })
      .from(branchStocksTable)
      .innerJoin(branchesTable, eq(branchStocksTable.branchId, branchesTable.id))
      .innerJoin(itemsTable, eq(branchStocksTable.itemId, itemsTable.id))
      .leftJoin(categoriesTable, eq(itemsTable.categoryId, categoriesTable.id))
      .leftJoin(unitsTable, eq(itemsTable.unitId, unitsTable.id))
      .where(and(eq(branchesTable.status, "active"), userBranchId ? eq(branchStocksTable.branchId, userBranchId) : undefined))
      .orderBy(branchesTable.name, itemsTable.name);

    const branchSummaries = allBranches
      .map(branch => {
        const branchItems = stockRows.filter(s => s.branchId === branch.id).map(stockBalance);
        const totalQuantity = branchItems.reduce((acc, curr) => acc + (curr.quantity || 0), 0);
        const lowStockCount = branchItems.filter(s => s.availableQuantity <= (s.minimumStock ?? 5)).length;
        return {
          branchId: branch.id,
          branchName: branch.name,
          itemCount: branchItems.length,
          totalQuantity,
          availableQuantity: branchItems.reduce((n, s) => n + s.availableQuantity, 0),
          reservedForReturn: branchItems.reduce((n, s) => n + s.reservedForReturn, 0),
          lowStockCount,
          items: branchItems,
        };
      });

    const totalSystemQuantity = stockRows.reduce((acc, curr) => acc + (curr.quantity || 0), 0);

    res.json({
      totalBranches: allBranches.length,
      totalQuantityAllBranches: totalSystemQuantity,
      availableQuantity: branchSummaries.reduce((n, s) => n + s.availableQuantity, 0),
      reservedForReturn: branchSummaries.reduce((n, s) => n + s.reservedForReturn, 0),
      branchSummaries,
    });
  } catch (error: any) {
    req.log?.error({ err: error }, "Request gagal");
    res.status(500).json({ error: "Gagal mengambil ringkasan stok cabang" });
  }
});

// PATCH /branch-stocks/:id/threshold — Update ambang batas minimum/safety stock per barang cabang
router.patch("/branch-stocks/:id/threshold", requireAuth, requireRole("ADMIN", "GUDANG", "CABANG"), async (req, res): Promise<void> => {
  try {
    const stockId = parseInt(req.params.id);
    const { minimumStock, maximumStock } = req.body;

    if (minimumStock === undefined || minimumStock === null || isNaN(parseInt(minimumStock)) || parseInt(minimumStock) < 0) {
      res.status(400).json({ error: "Nilai minimum stock harus berupa angka bulat positif" });
      return;
    }

    const [current] = await db
      .select({
        id: branchStocksTable.id,
        branchId: branchStocksTable.branchId,
        itemId: branchStocksTable.itemId,
        quantity: branchStocksTable.quantity,
        minimumStock: branchStocksTable.minimumStock,
        branchName: branchesTable.name,
        itemName: itemsTable.name,
      })
      .from(branchStocksTable)
      .innerJoin(branchesTable, eq(branchStocksTable.branchId, branchesTable.id))
      .innerJoin(itemsTable, eq(branchStocksTable.itemId, itemsTable.id))
      .where(eq(branchStocksTable.id, stockId));

    if (!current) {
      res.status(404).json({ error: "Data stok cabang tidak ditemukan" });
      return;
    }

    // Role check: Cabang hanya boleh ubah cabangnya sendiri, Admin/Gudang bebas
    if (req.session.userRole === "CABANG" && req.session.branchId !== current.branchId) {
      res.status(403).json({ error: "Anda tidak berhak mengubah ambang batas stok cabang lain" });
      return;
    }

    const minVal = parseInt(minimumStock);
    const maxVal = maximumStock ? parseInt(maximumStock) : undefined;

    const [updated] = await db
      .update(branchStocksTable)
      .set({
        minimumStock: minVal,
        ...(maxVal !== undefined ? { maximumStock: maxVal } : {}),
        updatedAt: new Date(),
      })
      .where(eq(branchStocksTable.id, stockId))
      .returning();

    // Audit log
    await db.insert(auditLogsTable).values({
      entityType: "branch_stock",
      entityId: stockId,
      action: "update_threshold",
      description: `Ambang batas minimum ${current.itemName} di ${current.branchName} diubah dari ${current.minimumStock} ke ${minVal}`,
      userId: req.session.userId,
      username: req.session.username,
    });

    res.json({
      message: `Batas minimum stok untuk "${current.itemName}" di ${current.branchName} berhasil diperbarui menjadi ${minVal} unit.`,
      data: updated,
    });
  } catch (error: any) {
    req.log?.error({ err: error }, "Request gagal");
    res.status(500).json({ error: "Gagal memperbarui batas minimum stok cabang" });
  }
});

// GET /branch-stocks/:branchId/:itemId/ledger — Mengambil kartu riwayat mutasi (ledger) stok barang cabang
router.get("/branch-stocks/:branchId/:itemId/ledger", requireAuth, async (req, res): Promise<void> => {
  try {
    const branchId = parseInt(req.params.branchId);
    const itemId = parseInt(req.params.itemId);

    if (isNaN(branchId) || isNaN(itemId)) {
      res.status(400).json({ error: "branchId dan itemId harus valid" });
      return;
    }

    // Check branch access if role is CABANG
    if (req.session.userRole === "CABANG" && req.session.branchId !== branchId) {
      res.status(403).json({ error: "Anda hanya berhak melihat kartu stok cabang Anda sendiri" });
      return;
    }

    // Get current stock & metadata
    const [stockRow] = await db
      .select({
        id: branchStocksTable.id,
        branchId: branchStocksTable.branchId,
        branchName: branchesTable.name,
        itemId: branchStocksTable.itemId,
        itemCode: itemsTable.code,
        itemName: itemsTable.name,
        categoryName: categoriesTable.name,
        unitName: unitsTable.name,
        quantity: branchStocksTable.quantity,
        reservedForReturn,
        minimumStock: branchStocksTable.minimumStock,
        updatedAt: branchStocksTable.updatedAt,
      })
      .from(branchStocksTable)
      .innerJoin(branchesTable, eq(branchStocksTable.branchId, branchesTable.id))
      .innerJoin(itemsTable, eq(branchStocksTable.itemId, itemsTable.id))
      .leftJoin(categoriesTable, eq(itemsTable.categoryId, categoriesTable.id))
      .leftJoin(unitsTable, eq(itemsTable.unitId, unitsTable.id))
      .where(and(
        eq(branchStocksTable.branchId, branchId),
        eq(branchStocksTable.itemId, itemId)
      ));

    // Get movements from branchStockMovementsTable
    const conditions = [
      eq(branchStockMovementsTable.branchId, branchId),
      eq(branchStockMovementsTable.itemId, itemId),
    ];

    if (req.query.startDate) {
      conditions.push(gte(branchStockMovementsTable.movementDate, new Date(req.query.startDate as string)));
    }
    if (req.query.endDate) {
      conditions.push(lte(branchStockMovementsTable.movementDate, new Date(req.query.endDate as string)));
    }

    const movements = await db
      .select({
        id: branchStockMovementsTable.id,
        movementDate: branchStockMovementsTable.movementDate,
        movementType: branchStockMovementsTable.movementType,
        direction: branchStockMovementsTable.direction,
        quantity: branchStockMovementsTable.quantity,
        balanceBefore: branchStockMovementsTable.balanceBefore,
        balanceAfter: branchStockMovementsTable.balanceAfter,
        referenceType: branchStockMovementsTable.referenceType,
        referenceId: branchStockMovementsTable.referenceId,
        referenceNo: branchStockMovementsTable.referenceNo,
        notes: branchStockMovementsTable.notes,
        userId: branchStockMovementsTable.userId,
        userName: usersTable.fullName,
        createdAt: branchStockMovementsTable.createdAt,
      })
      .from(branchStockMovementsTable)
      .leftJoin(usersTable, eq(branchStockMovementsTable.userId, usersTable.id))
      .where(and(...conditions))
      .orderBy(desc(branchStockMovementsTable.movementDate), desc(branchStockMovementsTable.id));

    // Calculate in/out totals
    const totalIn = movements.filter(m => m.direction === "in").reduce((acc, m) => acc + (m.quantity || 0), 0);
    const totalOut = movements.filter(m => m.direction === "out").reduce((acc, m) => acc + (m.quantity || 0), 0);

    res.json({
      stockInfo: stockRow ? stockBalance(stockRow) : null,
      summary: {
        currentBalance: stockRow ? stockRow.quantity : 0,
        totalIn,
        totalOut,
        movementCount: movements.length,
      },
      movements,
    });
  } catch (error: any) {
    req.log?.error({ err: error }, "Request gagal");
    res.status(500).json({ error: "Gagal mengambil data kartu stok cabang" });
  }
});

export default router;
