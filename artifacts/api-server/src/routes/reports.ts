// @ts-nocheck
import { Router, type IRouter } from "express";
import { eq, desc, sql, and, gte, lt } from "drizzle-orm";
import {
  db,
  itemsTable,
  categoriesTable,
  unitsTable,
  stockInTable,
  stockOutTable,
  stockOutItemsTable,
  branchesTable,
  mutationsTable,
  auditLogsTable,
  usersTable,
  materialTrackingTable,
  installationAllocationsTable,
  installationEvidenceTable,
  branchStocksTable,
} from "@workspace/db";
import { GetStockReportQueryParams, GetTransactionReportQueryParams, ListAuditLogsQueryParams } from "@workspace/api-zod";
import { requireAuth, requireRole } from "../lib/auth";
import {
  activeEvidence, availableStock, evidenceNote, evidenceTime, installedUnits,
  reportedUnits, reservedForReturn, validEvidenceGps,
} from "../lib/installation";
import { technicianReport } from "../lib/installation-state";

const router: IRouter = Router();

router.use("/reports", requireAuth, (req, res, next) => {
  if (req.session.userRole === "CABANG" && !req.session.branchId) {
    res.status(403).json({ error: "Akun belum terhubung ke cabang." });
    return;
  }
  next();
});

router.get("/reports/stock", requireAuth, async (req, res): Promise<void> => {
  const qp = GetStockReportQueryParams.safeParse(req.query);
  const scoped = req.session.userRole === "CABANG";

  // Ambil data barang beserta agregasi total stok di seluruh cabang
  const rows = await db
    .select({
      itemId: itemsTable.id,
      itemCode: itemsTable.code,
      itemName: itemsTable.name,
      categoryName: categoriesTable.name,
      unitName: unitsTable.name,
      unitPrice: itemsTable.unitPrice,
      categoryId: itemsTable.categoryId,
    })
    .from(itemsTable)
    .leftJoin(categoriesTable, eq(itemsTable.categoryId, categoriesTable.id))
    .leftJoin(unitsTable, eq(itemsTable.unitId, unitsTable.id))
    .orderBy(itemsTable.name);

  const branchStocks = await db
    .select({
      itemId: branchStocksTable.itemId,
      totalStock: sql`sum(${branchStocksTable.quantity})`.mapWith(Number),
      availableQuantity: sql`sum(${availableStock})`.mapWith(Number),
      reservedForReturn: sql`sum(${reservedForReturn})`.mapWith(Number),
      minimumStock: sql`sum(${branchStocksTable.minimumStock})`.mapWith(Number),
    })
    .from(branchStocksTable)
    .where(scoped ? eq(branchStocksTable.branchId, req.session.branchId) : undefined)
    .groupBy(branchStocksTable.itemId);

  const stockMap = new Map(branchStocks.map(row => [row.itemId, row]));
  const term = String(req.query.search ?? "").trim().toLowerCase();
  let filtered = rows.filter(row => (!scoped || stockMap.has(row.itemId)) &&
    (!term || [row.itemCode, row.itemName, row.categoryName].some(text => text?.toLowerCase().includes(term))));
  if (qp.success && qp.data.categoryId) {
    filtered = filtered.filter(r => r.categoryId === qp.data.categoryId);
  }

  res.json(filtered.map(r => {
    const stock = stockMap.get(r.itemId);
    const curStock = stock?.totalStock ?? 0;
    const availableQuantity = stock?.availableQuantity ?? 0;
    const minimumStock = stock?.minimumStock ?? 0;
    const price = parseFloat(r.unitPrice || 0);
    return {
      itemId: r.itemId,
      itemCode: r.itemCode,
      itemName: r.itemName,
      categoryName: r.categoryName,
      unitName: r.unitName,
      currentStock: curStock,
      availableQuantity,
      reservedForReturn: stock?.reservedForReturn ?? 0,
      minimumStock,
      unitPrice: price,
      totalValue: curStock * price,
      status: availableQuantity <= 0 ? "habis" : availableQuantity <= minimumStock ? "menipis" : "aman",
    };
  }));
});

router.get("/reports/transactions", requireRole("ADMIN", "GUDANG", "SPI"), async (req, res): Promise<void> => {
  const qp = GetTransactionReportQueryParams.safeParse(req.query);

  const stockInRows = await db
    .select({
      id: stockInTable.id,
      referenceNo: stockInTable.referenceNo,
      status: stockInTable.status,
      transactionDate: stockInTable.transactionDate,
      createdByName: usersTable.fullName,
    })
    .from(stockInTable)
    .leftJoin(usersTable, eq(stockInTable.createdBy, usersTable.id));

  const stockOutRows = await db
    .select({
      id: stockOutTable.id,
      referenceNo: stockOutTable.referenceNo,
      status: stockOutTable.status,
      transactionDate: stockOutTable.transactionDate,
      createdByName: usersTable.fullName,
    })
    .from(stockOutTable)
    .leftJoin(usersTable, eq(stockOutTable.createdBy, usersTable.id));

  const allRows = [
    ...stockInRows.map(r => ({ ...r, type: "stock_in", totalItems: 1 })),
    ...stockOutRows.map(r => ({ ...r, type: "stock_out", totalItems: 1 })),
  ].sort((a, b) => b.transactionDate.getTime() - a.transactionDate.getTime());

  let filtered = allRows;
  if (qp.success) {
    if (qp.data.type) filtered = filtered.filter(r => r.type === qp.data.type);
    if (qp.data.startDate) filtered = filtered.filter(r => r.transactionDate >= new Date(qp.data.startDate!));
    if (qp.data.endDate) filtered = filtered.filter(r => r.transactionDate <= new Date(qp.data.endDate!));
  }

  res.json(filtered.map(r => ({
    id: r.id,
    referenceNo: r.referenceNo,
    type: r.type,
    status: r.status,
    totalItems: r.totalItems,
    transactionDate: r.transactionDate.toISOString(),
    createdByName: r.createdByName,
  })));
});

router.get("/reports/inventory-value", requireAuth, async (req, res): Promise<void> => {
  const branchStocks = await db
    .select({
      itemId: branchStocksTable.itemId,
      quantity: branchStocksTable.quantity,
      unitPrice: itemsTable.unitPrice,
      categoryName: categoriesTable.name,
    })
    .from(branchStocksTable)
    .innerJoin(itemsTable, eq(branchStocksTable.itemId, itemsTable.id))
    .leftJoin(categoriesTable, eq(itemsTable.categoryId, categoriesTable.id))
    .where(req.session.userRole === "CABANG" ? eq(branchStocksTable.branchId, req.session.branchId) : undefined);

  const totalItems = branchStocks.length;
  const totalValue = branchStocks.reduce((sum, i) => sum + (i.quantity * parseFloat(i.unitPrice || 0)), 0);

  const byCategory: Record<string, { itemCount: number; totalValue: number }> = {};
  for (const item of branchStocks) {
    const cat = item.categoryName ?? "Tanpa Kategori";
    if (!byCategory[cat]) byCategory[cat] = { itemCount: 0, totalValue: 0 };
    byCategory[cat].itemCount += item.quantity;
    byCategory[cat].totalValue += item.quantity * parseFloat(item.unitPrice || 0);
  }

  res.json({
    totalItems,
    totalValue,
    byCategory: Object.entries(byCategory).map(([categoryName, data]) => ({ categoryName, ...data })),
  });
});

// ── GET /reports/technicians (Laporan Produktivitas & Audit per Teknisi) ──
router.get("/reports/technicians", requireAuth, async (req, res): Promise<void> => {
  try {
    const { branchId, startDate, endDate, search } = req.query;
    const summaryOnly = req.query.summaryOnly === "true";

    const conditions: any[] = [];
    if (summaryOnly) conditions.push(activeEvidence, sql`${installedUnits} > 0`);
    if (req.session.userRole === "CABANG") {
      conditions.push(eq(installationEvidenceTable.branchId, req.session.branchId));
    }
    if (branchId && branchId !== "all") {
      if (!/^[1-9]\d*$/.test(String(branchId)) || Number(branchId) > 2147483647) {
        res.status(400).json({ error: "Cabang tidak valid." }); return;
      }
      conditions.push(eq(installationEvidenceTable.branchId, Number(branchId)));
    }
    for (const [day, end] of [[startDate, false], [endDate, true]] as const) {
      if (!day) continue;
      const at = Date.parse(`${day}T00:00:00+08:00`);
      if (typeof day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(at)
        || new Date(at + 8 * 3_600_000).toISOString().slice(0, 10) !== day) {
        res.status(400).json({ error: "Tanggal laporan tidak valid." }); return;
      }
      conditions.push(end ? lt(evidenceTime, new Date(at + 86_400_000)) : gte(evidenceTime, new Date(at)));
    }
    if (startDate && endDate && startDate > endDate) {
      res.status(400).json({ error: "Tanggal akhir mendahului tanggal awal." }); return;
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const records = await db
      .select({
        id: installationEvidenceTable.id,
        uuid: installationEvidenceTable.uuid,
        allocationId: installationEvidenceTable.allocationId,
        trackingId: installationEvidenceTable.trackingId,
        branchId: installationEvidenceTable.branchId,
        branchName: branchesTable.name,
        capturedBy: installationEvidenceTable.capturedBy,
        capturedByName: usersTable.fullName,
        technicianNames: installationEvidenceTable.technicianNames,
        technicianIds: installationEvidenceTable.technicianIds,
        latitude: installationEvidenceTable.latitude,
        longitude: installationEvidenceTable.longitude,
        status: installationEvidenceTable.status,
        createdAt: installationEvidenceTable.createdAt,
        clientCaptureTime: installationEvidenceTable.clientCaptureTime,
        itemName: itemsTable.name,
        itemCode: itemsTable.code,
        quantity: summaryOnly ? installedUnits : reportedUnits,
        referenceNo: stockOutTable.referenceNo,
      })
      .from(installationEvidenceTable)
      .leftJoin(branchesTable, eq(installationEvidenceTable.branchId, branchesTable.id))
      .leftJoin(usersTable, eq(installationEvidenceTable.capturedBy, usersTable.id))
      .innerJoin(installationAllocationsTable, eq(installationEvidenceTable.allocationId, installationAllocationsTable.id))
      .innerJoin(materialTrackingTable, and(
        eq(installationEvidenceTable.trackingId, materialTrackingTable.id),
        eq(installationEvidenceTable.branchId, materialTrackingTable.branchId),
      ))
      .leftJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
      .leftJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
      .leftJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
      .where(whereClause)
      .orderBy(desc(evidenceTime));

    const { summary, leaderboard, rows } = technicianReport(records, String(search ?? ""));
    res.json({
      summary,
      leaderboard,
      records: summaryOnly ? [] : rows.map(r => ({
        ...r,
        createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
        clientCaptureTime: r.clientCaptureTime instanceof Date ? r.clientCaptureTime.toISOString() : r.clientCaptureTime,
      })),
    });
  } catch (err: any) {
    req.log?.error({ err: err }, "Request gagal");
    res.status(500).json({ error: "Gagal mengambil data laporan teknisi" });
  }
});

router.get("/audit-logs", requireAuth, requireRole("ADMIN", "SPI"), async (req, res): Promise<void> => {
  const qp = ListAuditLogsQueryParams.safeParse(req.query);
  const rows = await db
    .select({
      id: auditLogsTable.id,
      entityType: auditLogsTable.entityType,
      entityId: auditLogsTable.entityId,
      action: auditLogsTable.action,
      description: auditLogsTable.description,
      userId: auditLogsTable.userId,
      userName: usersTable.fullName,
      createdAt: auditLogsTable.createdAt,
    })
    .from(auditLogsTable)
    .leftJoin(usersTable, eq(auditLogsTable.userId, usersTable.id))
    .orderBy(auditLogsTable.createdAt);

  let filtered = rows;
  if (qp.success) {
    if (qp.data.entityType) filtered = filtered.filter(r => r.entityType === qp.data.entityType);
    if (qp.data.userId) filtered = filtered.filter(r => r.userId === qp.data.userId);
  }

  const limit = qp.success && qp.data.limit ? qp.data.limit : 200;
  res.json(filtered.slice(-limit).reverse().map(r => ({
    ...r,
    createdAt: r.createdAt.toISOString(),
  })));
});

const reportDate = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Makassar", day: "2-digit", month: "2-digit", year: "numeric",
});

// One active proof per installation point, regardless of how many QRs it covers.
router.get("/reports/pemasangan-aksesoris", requireAuth, async (req, res): Promise<void> => {
  const { branchId, month, year, search } = req.query;
  const conditions = [activeEvidence, sql`${installedUnits} > 0`];
  if (req.session.userRole === "CABANG") {
    conditions.push(eq(installationEvidenceTable.branchId, req.session.branchId));
  }
  if (branchId && branchId !== "all") {
    conditions.push(/^[1-9]\d*$/.test(String(branchId)) && Number(branchId) <= 2147483647
      ? eq(installationEvidenceTable.branchId, Number(branchId))
      : eq(branchesTable.name, String(branchId)));
  }
  if ((month && month !== "all" && !/^(0?[1-9]|1[0-2])$/.test(String(month))) ||
      (year && year !== "all" && !/^\d{4}$/.test(String(year)))) {
    res.status(400).json({ error: "Periode pemasangan tidak valid." }); return;
  }
  const localDate = sql`(${evidenceTime} at time zone 'Asia/Makassar')`;
  if (month && month !== "all") conditions.push(sql`extract(month from ${localDate}) = ${Number(month)}`);
  if (year && year !== "all") conditions.push(sql`extract(year from ${localDate}) = ${Number(year)}`);
  const rows = await db
    .select({
      id: installationEvidenceTable.allocationId,
      status: installationEvidenceTable.status,
      installedAt: evidenceTime,
      location: evidenceNote,
      validGps: validEvidenceGps,
      latitude: installationEvidenceTable.latitude,
      longitude: installationEvidenceTable.longitude,
      technicianNames: installationEvidenceTable.technicianNames,
      capturedByName: usersTable.fullName,
      receivedAt: materialTrackingTable.receivedAt,
      branchId: materialTrackingTable.branchId,
      branchName: branchesTable.name,
      referenceNo: stockOutTable.referenceNo,
      stockOutNotes: stockOutTable.notes,
      itemName: itemsTable.name,
      unitName: unitsTable.name,
      quantity: installedUnits,
    })
    .from(installationEvidenceTable)
    .innerJoin(installationAllocationsTable, eq(installationAllocationsTable.id, installationEvidenceTable.allocationId))
    .innerJoin(materialTrackingTable, and(
      eq(materialTrackingTable.id, installationEvidenceTable.trackingId),
      eq(materialTrackingTable.branchId, installationEvidenceTable.branchId),
    ))
    .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
    .innerJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
    .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
    .leftJoin(unitsTable, eq(itemsTable.unitId, unitsTable.id))
    .leftJoin(branchesTable, eq(materialTrackingTable.branchId, branchesTable.id))
    .leftJoin(usersTable, eq(installationEvidenceTable.capturedBy, usersTable.id))
    .where(and(...conditions))
    .orderBy(desc(evidenceTime), desc(installationEvidenceTable.id));

  const term = String(search ?? "").trim().toLowerCase();
  const data = rows.filter(r => !term ||
    [r.location, r.stockOutNotes, r.itemName, r.technicianNames || r.capturedByName, r.referenceNo, r.branchName]
      .some(text => text?.toLowerCase().includes(term))
  ).map((r, i) => ({
    no: i + 1,
    id: r.id,
    referenceNo: r.referenceNo,
    tanggalAmbil: r.receivedAt ? reportDate.format(r.receivedAt) : "-",
    tanggalTerpasang: reportDate.format(r.installedAt),
    lokasiTerpasang: r.location || `Titik #${r.id}`,
    titikKoordinat: r.validGps ? `${r.latitude}, ${r.longitude}` : "-",
    petugas: (r.technicianNames || r.capturedByName || "-").split(",").map(name => name.trim()).filter(Boolean),
    branchId: r.branchId,
    branchName: r.branchName,
    keterangan: [r.referenceNo, r.status === "PENDING" ? "Menunggu SPI" : "Terverifikasi SPI", r.stockOutNotes].filter(Boolean).join(" · "),
    items: [{ namaAksesoris: r.itemName, jumlah: r.quantity, satuan: r.unitName || "unit" }],
  }));
  res.json({ data });
});

export default router;
