// @ts-nocheck
import { Router, type IRouter } from "express";
import { randomUUID } from "node:crypto";
import { eq, and, desc, sql } from "drizzle-orm";
import { db, returnsTable, returnItemsTable, itemsTable, auditLogsTable, installationAllocationsTable, materialTrackingTable, stockOutItemsTable } from "@workspace/db";
import { requireAuth, requireRole } from "../lib/auth";
import { moveStock, OperationError, returnScope } from "../lib/installation";

const router: IRouter = Router();

router.use("/returns", requireAuth, (req, res, next) => {
  if (req.session.userRole === "CABANG" && !req.session.branchId) {
    res.status(403).json({ error: "Akun belum terhubung ke cabang." });
    return;
  }
  next();
});

router.get("/returns", async (req, res): Promise<void> => {
  const scope = req.session.userRole === "CABANG" ? returnScope(req.session.branchId) : undefined;
  const rows = await db.select().from(returnsTable).where(scope).orderBy(desc(returnsTable.createdAt));
  res.json(rows.map(r => ({
    ...r,
    transactionDate: r.transactionDate instanceof Date ? r.transactionDate.toISOString() : r.transactionDate,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
  })));
});

// GET /returns/:id — detail retur dengan items
router.get("/returns/:id", async (req, res): Promise<void> => {
  const id = parseInt(req.params.id);
  if (isNaN(id)) { res.status(400).json({ error: "ID tidak valid" }); return; }

  const scope = req.session.userRole === "CABANG" ? returnScope(req.session.branchId) : undefined;
  const [retur] = await db.select().from(returnsTable).where(and(eq(returnsTable.id, id), scope));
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
router.post("/returns", requireRole("ADMIN", "GUDANG", "CABANG"), async (req, res): Promise<void> => {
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
  let branchId = req.session.userRole === "CABANG" ? req.session.branchId : Number(req.body.branchId || req.session.branchId) || null;
  if (allocIds.length) {
    for (const aid of allocIds) {
      const id = Number(aid);
      if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) {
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
      if (branchId && row.branchId !== branchId) {
        res.status(400).json({ error: "Cabang asal retur tidak sesuai dengan alokasi." }); return;
      }
      branchId = row.branchId;
      allocationById.set(id, row);
    }
    for (const item of items) {
      if (item.allocationId == null) continue;
      const row = allocationById.get(Number(item.allocationId));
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

  const refNo = `RET-${randomUUID().slice(0, 8).toUpperCase()}`;
  const retur = await db.transaction(async tx => {
    const [header] = await tx.insert(returnsTable).values({
      referenceNo: refNo, type: "from_field", warehouseId: warehouseId ?? null,
      notes: notes ?? null, createdBy: req.session.userId,
      transactionDate: new Date(transactionDate ?? Date.now()),
    }).returning();
    for (const item of [...items].sort((a, b) => a.itemId - b.itemId || (a.allocationId || 0) - (b.allocationId || 0))) {
      const allocationId = item.allocationId == null ? null : Number(item.allocationId);
      if (allocationId !== null) {
        const [updated] = await tx.update(installationAllocationsTable)
          .set({ returnedQty: sql`${installationAllocationsTable.returnedQty} + ${item.quantity}` })
          .where(and(
            eq(installationAllocationsTable.id, allocationId),
            eq(installationAllocationsTable.status, "VERIFIED"),
            sql`${installationAllocationsTable.quantity} - ${installationAllocationsTable.installedQty} - ${installationAllocationsTable.returnedQty} >= ${item.quantity}`,
          )).returning({ id: installationAllocationsTable.id });
        if (!updated) throw new OperationError("Jumlah melebihi sisa wajib retur. Muat ulang daftar retur.");
      }
      await tx.insert(returnItemsTable).values({
        returnId: header.id, itemId: item.itemId, quantity: item.quantity, allocationId,
        condition: item.condition ?? "good", unitPrice: item.unitPrice ? String(item.unitPrice) : "0",
        serialNumber: item.serialNumber ?? null, notes: item.notes ?? null,
      });
      if (branchId) {
        await moveStock(tx, {
          branchId, itemId: item.itemId, movementType: "RETURN", direction: "out",
          quantity: item.quantity, referenceType: "return", referenceId: header.id,
          referenceNo: refNo, userId: req.session.userId,
          notes: `Retur barang cabang ke gudang pusat (${refNo}) - Kondisi: ${item.condition ?? "good"}`,
        });
      }
    }
    await tx.insert(auditLogsTable).values({
      entityType: "return", entityId: header.id, action: "create",
      description: `Retur ${refNo} dibuat`, userId: req.session.userId, username: req.session.username,
    });
    return header;
  });

  res.status(201).json({ id: retur.id, referenceNo: refNo });
});

export default router;
