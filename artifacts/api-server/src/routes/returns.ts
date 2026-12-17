// @ts-nocheck
import { Router, type IRouter } from "express";
import { eq, and, desc, sql } from "drizzle-orm";
import { db, returnsTable, returnItemsTable, itemsTable, auditLogsTable, branchStocksTable, installationAllocationsTable, materialTrackingTable, stockOutItemsTable } from "@workspace/db";
import { requireAuth, requireRole } from "../lib/auth";
import { recordBranchStockMovement } from "./branch-stocks";

const router: IRouter = Router();

// GET /returns — list semua retur
router.get("/returns", requireAuth, async (_req, res): Promise<void> => {
  const rows = await db.select().from(returnsTable).orderBy(desc(returnsTable.createdAt));
  res.json(rows.map(r => ({
    ...r,
    transactionDate: r.transactionDate instanceof Date ? r.transactionDate.toISOString() : r.transactionDate,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
  })));
});

// GET /returns/:id — detail retur dengan items
router.get("/returns/:id", requireAuth, async (req, res): Promise<void> => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "ID tidak valid" }); return; }

  const [retur] = await db.select().from(returnsTable).where(eq(returnsTable.id, id));
  if (!retur) { res.status(404).json({ error: "Retur tidak ditemukan" }); return; }

  const items = await db
    .select({
      id: returnItemsTable.id,
      itemId: returnItemsTable.itemId,
      itemName: itemsTable.name,
      itemCode: itemsTable.code,
      quantity: returnItemsTable.quantity,
      condition: returnItemsTable.condition,
      unitPrice: returnItemsTable.unitPrice,
      serialNumber: returnItemsTable.serialNumber,
      notes: returnItemsTable.notes,
    })
    .from(returnItemsTable)
    .leftJoin(itemsTable, eq(returnItemsTable.itemId, itemsTable.id))
    .where(eq(returnItemsTable.returnId, id));

  res.json({
    ...retur,
    transactionDate: retur.transactionDate instanceof Date ? retur.transactionDate.toISOString() : retur.transactionDate,
    createdAt: retur.createdAt instanceof Date ? retur.createdAt.toISOString() : retur.createdAt,
    items: items.map(i => ({ ...i, unitPrice: i.unitPrice ? parseFloat(i.unitPrice) : 0 })),
  });
});

// POST /returns — buat retur baru
router.post("/returns", requireAuth, requireRole("ADMIN", "GUDANG", "CABANG"), async (req, res): Promise<void> => {
  const { warehouseId, notes, transactionDate, items } = req.body;
  if (!Array.isArray(items) || !items.length || items.length > 200) {
    res.status(400).json({ error: "Items harus diisi" });
    return;
  }
  // Jumlah harus bilangan bulat positif; nilai negatif akan menambah stok cabang secara tidak sah.
  const invalidItem = items.some(
    (i: any) => !Number.isInteger(i?.itemId) || !Number.isInteger(i?.quantity) || i.quantity < 1 || i.quantity > 1_000_000,
  );
  if (invalidItem) {
    res.status(400).json({ error: "Material dan jumlah retur tidak valid" });
    return;
  }

  // Validasi item yang melunasi selisih alokasi (wajib retur) sebelum apa pun ditulis.
  const allocIds = items.map((i: any) => i.allocationId).filter((v: any) => v != null);
  const allocationById = new Map<number, any>();
  if (allocIds.length) {
    for (const aid of allocIds) {
      const id = parseInt(String(aid));
      if (!Number.isInteger(id)) {
        res.status(400).json({ error: "allocationId tidak valid" });
        return;
      }
      const [row] = await db
        .select({
          id: installationAllocationsTable.id,
          quantity: installationAllocationsTable.quantity,
          installedQty: installationAllocationsTable.installedQty,
          returnedQty: installationAllocationsTable.returnedQty,
          status: installationAllocationsTable.status,
          branchId: materialTrackingTable.branchId,
          itemId: stockOutItemsTable.itemId,
        })
        .from(installationAllocationsTable)
        .innerJoin(materialTrackingTable, eq(installationAllocationsTable.trackingId, materialTrackingTable.id))
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .where(eq(installationAllocationsTable.id, id));
      if (!row) { res.status(404).json({ error: `Alokasi ${id} tidak ditemukan` }); return; }
      if (row.status !== "VERIFIED") {
        res.status(400).json({ error: "Selisih baru wajib diretur setelah pemasangan terverifikasi SPI" });
        return;
      }
      if (req.session.userRole === "CABANG" && row.branchId !== req.session.branchId) {
        res.status(403).json({ error: "Forbidden" });
        return;
      }
      allocationById.set(id, row);
    }
    for (const item of items) {
      if (item.allocationId == null) continue;
      const row = allocationById.get(parseInt(String(item.allocationId)));
      if (row.itemId !== item.itemId) {
        res.status(400).json({ error: "Material retur tidak sesuai dengan material alokasi" });
        return;
      }
      const outstanding = row.quantity - (row.installedQty ?? row.quantity) - row.returnedQty;
      if (outstanding <= 0) {
        res.status(400).json({ error: "Selisih alokasi ini sudah lunas" });
        return;
      }
      if (item.quantity > outstanding) {
        res.status(400).json({ error: `Jumlah retur melebihi selisih wajib retur (sisa ${outstanding} unit)` });
        return;
      }
    }
  }

  const refNo = `RET-${Date.now().toString().slice(-8)}`;

  const [retur] = await db.insert(returnsTable).values({
    referenceNo: refNo,
    // Retur ke supplier sudah ditiadakan; semua retur berasal dari lapangan.
    type: "from_field",
    warehouseId: warehouseId ?? null,
    notes: notes ?? null,
    createdBy: req.session.userId,
    transactionDate: new Date(transactionDate ?? Date.now()),
  }).returning();

  for (const item of items) {
    await db.insert(returnItemsTable).values({
      returnId: retur.id,
      itemId: item.itemId,
      quantity: item.quantity,
      condition: item.condition ?? "good",
      unitPrice: item.unitPrice ? String(item.unitPrice) : "0",
      serialNumber: item.serialNumber ?? null,
      notes: item.notes ?? null,
      allocationId: item.allocationId != null ? parseInt(String(item.allocationId)) : null,
    });

    // Selisih alokasi yang diretur ditandai lunas sebagian/penuh supaya tidak bisa diretur dua kali.
    if (item.allocationId != null) {
      await db
        .update(installationAllocationsTable)
        .set({ returnedQty: sql`${installationAllocationsTable.returnedQty} + ${item.quantity}` })
        .where(eq(installationAllocationsTable.id, parseInt(String(item.allocationId))));
    }

    // Jika retur dikirim dari cabang ke pusat, kurangi stok cabang yang bersangkutan
    // User cabang hanya boleh meretur dari cabangnya sendiri; branchId dari body hanya dipakai ADMIN/GUDANG.
    const returnBranchId = req.session.userRole === "CABANG" ? req.session.branchId : (req.body.branchId || req.session.branchId);
    if (returnBranchId) {
      const bId = parseInt(returnBranchId);
      const [existingStock] = await db.select().from(branchStocksTable)
        .where(and(
          eq(branchStocksTable.branchId, bId),
          eq(branchStocksTable.itemId, item.itemId)
        ));
      const balanceBefore = existingStock ? Number(existingStock.quantity) : 0;
      const balanceAfter = Math.max(0, balanceBefore - item.quantity);

      await db.update(branchStocksTable)
        .set({
          quantity: sql`GREATEST(0, ${branchStocksTable.quantity} - ${item.quantity})`,
          updatedAt: new Date(),
        })
        .where(and(
          eq(branchStocksTable.branchId, bId),
          eq(branchStocksTable.itemId, item.itemId)
        ));

      await recordBranchStockMovement(db, {
        branchId: bId,
        itemId: item.itemId,
        movementType: "RETURN",
        direction: "out",
        quantity: item.quantity,
        balanceBefore,
        balanceAfter,
        referenceType: "return",
        referenceId: retur.id,
        referenceNo: refNo,
        userId: req.session.userId,
        notes: `Retur barang cabang ke gudang pusat (${refNo}) - Kondisi: ${item.condition ?? "good"}`,
      });
    }
  }

  await db.insert(auditLogsTable).values({
    entityType: "return",
    entityId: retur.id,
    action: "create",
    description: `Retur ${refNo} dibuat`,
    userId: req.session.userId,
    username: req.session.username,
  });

  res.status(201).json({ id: retur.id, referenceNo: refNo });
});

export default router;
