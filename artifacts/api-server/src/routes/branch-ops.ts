// @ts-nocheck
/**
 * Branch Operations API — QR receipt, installation allocations, evidence submission.
 *
 * Blueprint Sections: 9 (Cabang), 12 (Allocation), 13 (Evidence→Allocation),
 * 26 (Idempotency), 27 (Race Condition)
 */
import { Router, type IRouter } from "express";
import { eq, and, sql, desc, or, inArray, isNull } from "drizzle-orm";
import crypto from "crypto";
import {
    db,
    stockOutTable,
    stockOutItemsTable,
    itemsTable,
    materialTrackingTable,
    materialReceiptsTable,
    materialTrackingEventsTable,
    installationAllocationsTable,
    installationEvidenceTable,
    branchesTable,
    usersTable,
    warehousesTable,
} from "@workspace/db";
import { requireAuth, requireRole } from "../lib/auth";
import { auditCrossDistrictEvidence } from "../lib/geo-districts";
import {
    availableLines, installationDeadline, loadProgress, lockLine, moveStock,
    OperationError, receiptFields, syncPoint, type Transaction,
} from "../lib/installation";

const router: IRouter = Router();

const MISMATCH_THRESHOLD_METERS = 100; // configurable
const validUuid = (id: unknown) => typeof id === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(id);

router.use("/branch", requireAuth, (req, res, next) => {
    if (req.session.userRole === "CABANG" && !req.session.branchId) {
        res.status(403).json({ error: "Akun belum terhubung ke cabang." });
        return;
    }
    next();
});

async function lockShipment(tx: Transaction, id: number, branchId: number) {
    const [shipment] = await tx.select().from(stockOutTable).where(eq(stockOutTable.id, id)).for("update");
    if (!shipment || shipment.destinationBranchId !== branchId || shipment.status !== "DIKIRIM") {
        throw new OperationError("Surat jalan tidak aktif atau cabang tujuan tidak sesuai.");
    }
    const [receipt] = await tx.select({ id: materialReceiptsTable.id }).from(materialReceiptsTable)
        .where(eq(materialReceiptsTable.transactionId, id));
    if (receipt) throw new OperationError("Surat jalan sudah diterima.");
    return shipment;
}

function receiptSummary(units: { txItemId: number; receivedAt: Date | null }[], items: { id: number; quantity: number }[]) {
    const counts = new Map<number, number>();
    for (const u of units) counts.set(u.txItemId, (counts.get(u.txItemId) || 0) + 1);
    const quantities = new Map(items.map(item => [item.id, item.quantity]));
    let totalUnits = 0, receivedUnits = 0;
    for (const u of units) {
        const quantity = counts.get(u.txItemId) === 1 ? quantities.get(u.txItemId) ?? 1 : 1;
        totalUnits += quantity;
        if (u.receivedAt) receivedUnits += quantity;
    }
    const pendingUnits = totalUnits - receivedUnits;
    const isFullyReceived = totalUnits > 0 && pendingUnits === 0;
    return { totalUnits, receivedUnits, pendingUnits, isFullyReceived,
        receiptStatus: isFullyReceived ? "COMPLETED" : receivedUnits > 0 ? "PARTIAL" : "PENDING" };
}

// ─── LIST INCOMING SHIPMENTS FOR BRANCH ───
router.get("/branch/shipments", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    let branchId = req.session.branchId;
    if (!branchId && req.session.userRole === "ADMIN") {
        if (req.query.branchId) branchId = parseInt(req.query.branchId as string);
    }

    const conditions: any[] = [
        eq(stockOutTable.status, "DIKIRIM")
    ];
    if (branchId) {
        conditions.push(eq(stockOutTable.destinationBranchId, branchId));
    }

    const shipments = await db
        .select({
            id: stockOutTable.id,
            referenceNo: stockOutTable.referenceNo,
            destinationBranchId: stockOutTable.destinationBranchId,
            destinationBranchName: branchesTable.name,
            warehouseId: stockOutTable.warehouseId,
            warehouseName: warehousesTable.name,
            qrToken: stockOutTable.qrToken,
            notes: stockOutTable.notes,
            transactionDate: stockOutTable.transactionDate,
            releasedAt: stockOutTable.releasedAt,
            createdAt: stockOutTable.createdAt,
        })
        .from(stockOutTable)
        .leftJoin(branchesTable, eq(stockOutTable.destinationBranchId, branchesTable.id))
        .leftJoin(warehousesTable, eq(stockOutTable.warehouseId, warehousesTable.id))
        .where(and(...conditions))
        .orderBy(desc(stockOutTable.createdAt));

    const result = await Promise.all(shipments.map(async (s) => {
        const itemsSummary = await db
            .select({
                id: stockOutItemsTable.id,
                itemId: stockOutItemsTable.itemId,
                itemName: itemsTable.name,
                itemCode: itemsTable.code,
                quantity: stockOutItemsTable.quantity,
            })
            .from(stockOutItemsTable)
            .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
            .where(eq(stockOutItemsTable.stockOutId, s.id));

        const trackingUnits = await db
            .select({
                trackingId: materialTrackingTable.id,
                trackingUuid: materialTrackingTable.uuid,
                status: materialTrackingTable.status,
                slaStartAt: materialTrackingTable.receivedAt,
                slaDeadlineAt: installationDeadline,
                receivedAt: materialTrackingTable.receivedAt,
                receivedBy: materialTrackingTable.receivedBy,
                receivedByName: usersTable.fullName,
                itemId: itemsTable.id,
                itemName: itemsTable.name,
                itemCode: itemsTable.code,
                txItemId: stockOutItemsTable.id,
            })
            .from(materialTrackingTable)
            .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
            .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
            .leftJoin(usersTable, eq(materialTrackingTable.receivedBy, usersTable.id))
            .where(eq(stockOutItemsTable.stockOutId, s.id))
            .orderBy(materialTrackingTable.id);

        return {
            ...s,
            items: itemsSummary,
            ...receiptSummary(trackingUnits, itemsSummary),
            units: trackingUnits,
        };
    }));

    res.json({ data: result });
});

// ─── GET DETAIL SHIPMENT (BY QR TOKEN, REF NO, OR ID) ───
router.get("/branch/shipment/:tokenOrId", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    const param = req.params.tokenOrId;
    const isNum = /^\d+$/.test(param) && Number(param) <= 2147483647;

    const [shipment] = await db
        .select({
            id: stockOutTable.id,
            referenceNo: stockOutTable.referenceNo,
            destinationBranchId: stockOutTable.destinationBranchId,
            destinationBranchName: branchesTable.name,
            warehouseId: stockOutTable.warehouseId,
            warehouseName: warehousesTable.name,
            qrToken: stockOutTable.qrToken,
            notes: stockOutTable.notes,
            transactionDate: stockOutTable.transactionDate,
            releasedAt: stockOutTable.releasedAt,
            createdAt: stockOutTable.createdAt,
        })
        .from(stockOutTable)
        .leftJoin(branchesTable, eq(stockOutTable.destinationBranchId, branchesTable.id))
        .leftJoin(warehousesTable, eq(stockOutTable.warehouseId, warehousesTable.id))
        .where(
            or(
                eq(stockOutTable.qrToken, param),
                eq(stockOutTable.referenceNo, param),
                ...(isNum ? [eq(stockOutTable.id, parseInt(param))] : [])
            )
        );

    if (!shipment) {
        res.status(404).json({ error: "Pengiriman tidak ditemukan" });
        return;
    }
    if (req.session.userRole === "CABANG" && shipment.destinationBranchId !== req.session.branchId) {
        res.status(403).json({ error: "Pengiriman ini bukan untuk cabang Anda" });
        return;
    }

    const trackingUnits = await db
        .select({
            trackingId: materialTrackingTable.id,
            trackingUuid: materialTrackingTable.uuid,
            status: materialTrackingTable.status,
            slaStartAt: materialTrackingTable.receivedAt,
            slaDeadlineAt: installationDeadline,
            receivedAt: materialTrackingTable.receivedAt,
            receivedBy: materialTrackingTable.receivedBy,
            receivedByName: usersTable.fullName,
            itemId: itemsTable.id,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
            txItemId: stockOutItemsTable.id,
        })
        .from(materialTrackingTable)
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .leftJoin(usersTable, eq(materialTrackingTable.receivedBy, usersTable.id))
        .where(eq(stockOutItemsTable.stockOutId, shipment.id))
        .orderBy(materialTrackingTable.id);

    const itemsSummary = await db
        .select({
            id: stockOutItemsTable.id,
            itemId: stockOutItemsTable.itemId,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
            quantity: stockOutItemsTable.quantity,
        })
        .from(stockOutItemsTable)
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .where(eq(stockOutItemsTable.stockOutId, shipment.id));

    res.json({
        shipment,
        items: itemsSummary,
        ...receiptSummary(trackingUnits, itemsSummary),
        units: trackingUnits,
    });
});

// ─── RECEIVE SINGLE UNIT VIA SCAN (ENFORCES NO-RESCAN) ───
router.post("/branch/receive-unit", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    const { trackingId, trackingUuid } = req.body;
    if (trackingId ? !/^[1-9]\d*$/.test(String(trackingId)) || Number(trackingId)>2147483647 : !validUuid(trackingUuid)) {
        res.status(400).json({ error: "ID atau UUID unit tracking wajib diisi" });
        return;
    }

    const condition = trackingId
        ? eq(materialTrackingTable.id, parseInt(String(trackingId)))
        : eq(materialTrackingTable.uuid, String(trackingUuid));

    const [tracking] = await db
        .select({
            id: materialTrackingTable.id,
            uuid: materialTrackingTable.uuid,
            status: materialTrackingTable.status,
            receivedAt: materialTrackingTable.receivedAt,
            branchId: materialTrackingTable.branchId,
            transactionItemId: materialTrackingTable.transactionItemId,
            stockOutId: stockOutItemsTable.stockOutId,
            itemId: stockOutItemsTable.itemId,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
        })
        .from(materialTrackingTable)
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .where(condition);

    if (!tracking) {
        res.status(404).json({ error: "Unit material tidak ditemukan" });
        return;
    }

    // Check branch access (ADMIN can act for destination branch)
    const userBranchId = req.session.userRole === "ADMIN" ? tracking.branchId : req.session.branchId;
    if (!userBranchId || (req.session.userRole !== "ADMIN" && tracking.branchId !== userBranchId)) {
        res.status(403).json({ error: "Cabang Anda tidak sesuai dengan tujuan pengiriman material ini" });
        return;
    }

    // Check if ALREADY received (Prevent Re-Scanning!)
    if (tracking.status !== "MENUNGGU_DITERIMA" || tracking.receivedAt) {
        res.status(400).json({
            error: `Unit material "${tracking.itemName}" sudah diterima sebelumnya dan tidak dapat di-scan ulang!`,
            alreadyReceived: true,
            unit: tracking,
        });
        return;
    }

    const result = await db.transaction(async (tx) => {
        const shipment = await lockShipment(tx, tracking.stockOutId, userBranchId);
        await lockLine(tx, tracking.transactionItemId);
        const now = new Date();
        const [received] = await tx.update(materialTrackingTable)
            .set(receiptFields(now, req.session.userId))
            .where(and(eq(materialTrackingTable.id, tracking.id),
                eq(materialTrackingTable.status, "MENUNGGU_DITERIMA"), isNull(materialTrackingTable.receivedAt)))
            .returning({ id: materialTrackingTable.id });
        if (!received) throw new OperationError("Unit ini sudah diterima.");

        await tx.insert(materialTrackingEventsTable).values({
            trackingId: tracking.id,
            eventType: "BRANCH_RECEIVED",
            userId: req.session.userId,
            metadata: { trackingUuid: tracking.uuid, itemId: tracking.itemId, itemName: tracking.itemName },
        });

        // Count remaining units for this shipment
        const allUnits = await tx
            .select({
                id: materialTrackingTable.id,
                status: materialTrackingTable.status,
                lineId: stockOutItemsTable.id,
                receivedAt: materialTrackingTable.receivedAt,
                quantity: stockOutItemsTable.quantity,
            })
            .from(materialTrackingTable)
            .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
            .where(eq(stockOutItemsTable.stockOutId, tracking.stockOutId));

        const siblings = allUnits.filter(u => u.lineId === tracking.transactionItemId);
        const quantity = siblings.length === 1 ? siblings[0].quantity : 1;
        if (siblings.every(u => u.status !== "MENUNGGU_DITERIMA")) {
            await tx.update(stockOutItemsTable).set({ receivedAt: now, receivedBy: req.session.userId })
                .where(eq(stockOutItemsTable.id, tracking.transactionItemId));
        }
        const { totalUnits, receivedUnits } = receiptSummary(
            allUnits.map(u => ({ txItemId: u.lineId, receivedAt: u.receivedAt })),
            allUnits.map(u => ({ id: u.lineId, quantity: u.quantity })),
        );
        const remainingUnits = totalUnits - receivedUnits;

        // If all units now received, record in materialReceiptsTable
        if (remainingUnits === 0) {
            await tx.insert(materialReceiptsTable).values({
                transactionId: tracking.stockOutId,
                qrToken: shipment.qrToken || `TX-${tracking.stockOutId}`,
                receivedAt: now,
                receivedBy: req.session.userId!,
                branchId: userBranchId,
            });
        }

        await moveStock(tx, {
            branchId: userBranchId,
            itemId: tracking.itemId,
            movementType: "RECEIPT",
            direction: "in",
            quantity,
            referenceType: "stock_out",
            referenceId: tracking.stockOutId,
            referenceNo: tracking.uuid,
            userId: req.session.userId,
            notes: `Penerimaan fisik unit material ${tracking.itemName} (${tracking.uuid})`,
        });

        return {
            message: `Unit "${tracking.itemName}" berhasil diterima di cabang!`,
            unit: { ...tracking, ...receiptFields(now, req.session.userId), quantity },
            totalUnits,
            receivedUnits,
            remainingUnits,
            isFullyReceived: remainingUnits === 0,
        };
    });
    res.json(result);
});

// ─── DASHBOARD STATS FOR CABANG ───
router.get("/branch/dashboard-stats", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    let branchId = req.session.branchId;
    if (!branchId && req.session.userRole === "ADMIN") {
        if (req.query.branchId) branchId = parseInt(req.query.branchId as string);
    }

    let branchName = "Semua Cabang";
    if (branchId) {
        const [b] = await db.select().from(branchesTable).where(eq(branchesTable.id, branchId));
        if (b) branchName = b.name;
    }

    const trkConditions: any[] = [];
    if (branchId) trkConditions.push(eq(materialTrackingTable.branchId, branchId));
    const whereTrk = trkConditions.length > 0 ? and(...trkConditions) : undefined;

    const allTracking = await loadProgress(db, and(whereTrk, eq(stockOutTable.status, "DIKIRIM")));
    const pendingUnits = allTracking.reduce((n, t) => n + (t.receivedAt ? 0 : t.totalQuantity), 0);
    const receivedUnits = allTracking.reduce((n, t) => n + t.waitingQuantity, 0);
    const installedUnits = allTracking.reduce((n, t) => n + t.installedQuantity, 0);
    const verifiedUnits = allTracking.reduce((n, t) => n + t.verifiedQuantity, 0);

    const soConditions: any[] = [eq(stockOutTable.status, "DIKIRIM")];
    if (branchId) soConditions.push(eq(stockOutTable.destinationBranchId, branchId));

    const activeShipments = await db
        .select({ id: stockOutTable.id })
        .from(stockOutTable)
        .where(and(...soConditions));

    res.json({
        branchId,
        branchName,
        activeShipmentsCount: activeShipments.length,
        pendingUnitsCount: pendingUnits,
        receivedUnitsCount: receivedUnits,
        installedUnitsCount: installedUnits,
        verifiedUnitsCount: verifiedUnits,
    });
});

// ─── SCAN QR / RECEIVE MATERIALS PER SURAT JALAN / BPB (Section 9.1) ───
router.post("/branch/receive", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    const { qrToken, idempotencyKey } = req.body;
    if (!qrToken) { res.status(400).json({ error: "QR token atau nomor Surat Jalan wajib diisi" }); return; }

    const cleanToken = String(qrToken).trim();
    const isNum = /^\d+$/.test(cleanToken) && Number(cleanToken) <= 2147483647;

    // Find transaction by QR token, referenceNo, QR-referenceNo, or ID
    const [transaction] = await db.select().from(stockOutTable)
        .where(or(
            eq(stockOutTable.qrToken, cleanToken),
            eq(stockOutTable.referenceNo, cleanToken),
            eq(stockOutTable.referenceNo, cleanToken.replace(/^QR-/, "")),
            ...(isNum ? [eq(stockOutTable.id, parseInt(cleanToken))] : [])
        ));

    if (!transaction) {
        res.status(404).json({ error: `Surat Jalan / BPB dengan kode "${cleanToken}" tidak ditemukan` });
        return;
    }

    // Validate branch matches (ADMIN can act for destination branch)
    const userBranchId = req.session.userRole === "ADMIN" ? transaction.destinationBranchId : req.session.branchId;
    if (!userBranchId || (req.session.userRole !== "ADMIN" && transaction.destinationBranchId !== userBranchId)) {
        res.status(403).json({ error: "Cabang Anda tidak sesuai dengan tujuan pengiriman Surat Jalan ini" });
        return;
    }

    // Check if already received
    const [existingReceipt] = await db.select().from(materialReceiptsTable)
        .where(and(
            eq(materialReceiptsTable.transactionId, transaction.id),
            eq(materialReceiptsTable.branchId, userBranchId)
        ));
    if (existingReceipt) {
        res.status(400).json({
            error: `Surat Jalan ${transaction.referenceNo} sudah pernah diterima sebelumnya!`,
            alreadyReceived: true,
            receipt: existingReceipt,
        });
        return;
    }

    const result = await db.transaction(async (tx) => {
        await lockShipment(tx, transaction.id, userBranchId);
        const now = new Date();
        // Create receipt record
        const [receipt] = await tx.insert(materialReceiptsTable).values({
            transactionId: transaction.id,
            qrToken: transaction.qrToken || cleanToken,
            receivedAt: now,
            receivedBy: req.session.userId!,
            branchId: userBranchId,
            idempotencyKey: idempotencyKey ?? null,
        }).returning();

        // Update items table receivedAt & receivedBy
        await tx.update(stockOutItemsTable).set({
            receivedAt: now,
            receivedBy: req.session.userId,
        }).where(and(eq(stockOutItemsTable.stockOutId, transaction.id), isNull(stockOutItemsTable.receivedAt)));

        // Update all material tracking records for this transaction to DITERIMA_CABANG
        const trackedItems = await tx.select({
            trackingId: materialTrackingTable.id,
            trackingUuid: materialTrackingTable.uuid,
            lineId: stockOutItemsTable.id,
            status: materialTrackingTable.status,
            itemId: stockOutItemsTable.itemId,
            itemName: itemsTable.name,
        }).from(materialTrackingTable)
            .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
            .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
            .where(eq(stockOutItemsTable.stockOutId, transaction.id));

        const alreadyReceived = new Map<number, number>();
        const pending = trackedItems.filter(item => {
            if (item.status === "MENUNGGU_DITERIMA") return true;
            alreadyReceived.set(item.lineId, (alreadyReceived.get(item.lineId) || 0) + 1);
            return false;
        });
        if (pending.length) {
            await tx.update(materialTrackingTable).set(receiptFields(now, req.session.userId))
                .where(inArray(materialTrackingTable.id, pending.map(item => item.trackingId)));

            await tx.insert(materialTrackingEventsTable).values(pending.map(item => ({
                trackingId: item.trackingId,
                eventType: "BRANCH_RECEIVED",
                userId: req.session.userId,
                metadata: { receiptId: receipt.id, qrToken: cleanToken, itemName: item.itemName },
            })));
        }

        // Fetch items breakdown with quantities
        const lines = await tx.select({
            id: stockOutItemsTable.id,
            itemId: stockOutItemsTable.itemId,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
            quantity: stockOutItemsTable.quantity,
        })
        .from(stockOutItemsTable)
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .where(eq(stockOutItemsTable.stockOutId, transaction.id))
        .orderBy(stockOutItemsTable.itemId);

        const items = lines.map(line => ({
            ...line, quantity: line.quantity - (alreadyReceived.get(line.id) || 0),
        })).filter(line => line.quantity > 0 && (!alreadyReceived.has(line.id) || pending.some(p => p.lineId === line.id)));
        const totalQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 0), 0);
        if (!totalQty) throw new OperationError("Tidak ada sisa unit untuk diterima.");

        // Update branch stocks for all received items
        for (const itm of items) {
            const qty = Number(itm.quantity) || 0;
            if (qty > 0) {
                await moveStock(tx, {
                    branchId: userBranchId,
                    itemId: itm.itemId,
                    movementType: "RECEIPT",
                    direction: "in",
                    quantity: qty,
                    referenceType: "stock_out",
                    referenceId: transaction.id,
                    referenceNo: transaction.referenceNo,
                    userId: req.session.userId,
                    notes: `Penerimaan Surat Jalan ${transaction.referenceNo} (${itm.itemName})`,
                });
            }
        }

        return {
            message: `Seluruh material pada Surat Jalan ${transaction.referenceNo} (${totalQty} unit) berhasil diterima di cabang!`,
            receipt,
            referenceNo: transaction.referenceNo,
            totalItems: items.length,
            totalQuantity: totalQty,
            items,
        };
    });
    res.json(result);
});

router.get("/branch/installation-options", requireRole("CABANG", "ADMIN"), async (req, res) => {
    const scope = req.session.userRole === "CABANG" ? eq(materialTrackingTable.branchId, req.session.branchId) : undefined;
    const units = await loadProgress(db, and(scope, eq(stockOutTable.status, "DIKIRIM")));
    res.json({ data: availableLines(units) });
});

// ─── CREATE INSTALLATION ALLOCATION (Section 12) ───
router.post("/branch/allocations", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    const { trackingUuid, quantity, plannedLatitude, plannedLongitude } = req.body;
    const resolvedQty = Number(quantity);
    if (!validUuid(trackingUuid) || !Number.isSafeInteger(resolvedQty) || resolvedQty <= 0 || !["number", "string"].includes(typeof quantity)) {
        res.status(400).json({ error: "Pilih kiriman dan isi jumlah unit yang valid." }); return;
    }
    const plannedLat = plannedLatitude == null || plannedLatitude === "" ? null : Number(plannedLatitude);
    const plannedLon = plannedLongitude == null || plannedLongitude === "" ? null : Number(plannedLongitude);
    if (
        (plannedLat === null) !== (plannedLon === null) ||
        (plannedLat === 0 && plannedLon === 0) ||
        (plannedLat !== null && (!Number.isFinite(plannedLat) || Math.abs(plannedLat) > 90)) ||
        (plannedLon !== null && (!Number.isFinite(plannedLon) || Math.abs(plannedLon) > 180))
    ) {
        res.status(400).json({ error: "Koordinat rencana pemasangan tidak valid" }); return;
    }

    const [tracking] = await db.select().from(materialTrackingTable)
        .where(eq(materialTrackingTable.uuid, trackingUuid));
    if (!tracking) { res.status(404).json({ error: "Tracking tidak ditemukan" }); return; }

    // Check branch access (ADMIN allowed)
    if (req.session.userRole !== "ADMIN" && tracking.branchId !== req.session.branchId) {
        res.status(403).json({ error: "Forbidden" }); return;
    }

    const result = await db.transaction(async (tx) => {
        await lockLine(tx, tracking.transactionItemId);
        const units = await loadProgress(tx, and(
            eq(materialTrackingTable.transactionItemId, tracking.transactionItemId),
            eq(stockOutTable.status, "DIKIRIM"),
        ));
        if (!units.some(u => u.id === tracking.id && u.branchId === tracking.branchId && u.remainingQuantity > 0)) {
            throw new OperationError("Unit belum diterima atau sudah dialokasikan.", 400);
        }
        const available = units.reduce((sum, u) => sum + u.remainingQuantity, 0);
        if (resolvedQty > available) throw new OperationError(`Sisa kiriman yang dapat dialokasikan: ${available} unit.`, 400);

        const [allocation] = await tx.insert(installationAllocationsTable).values({
            trackingId: tracking.id,
            quantity: resolvedQty,
            plannedLatitude: plannedLat !== null ? String(plannedLat) : null,
            plannedLongitude: plannedLon !== null ? String(plannedLon) : null,
            createdBy: req.session.userId,
        }).returning();
        const members = await syncPoint(tx, tracking.transactionItemId, allocation.id, "allocate", req.session.userId);
        await tx.insert(materialTrackingEventsTable).values(members.map(trackingId => ({
            trackingId,
            eventType: "ALLOCATION_CREATED",
            userId: req.session.userId,
            metadata: { allocationId: allocation.id, quantity: resolvedQty, plannedLatitude, plannedLongitude },
        })));
        return allocation;
    });
    res.status(201).json(result);
});

// ─── SUBMIT INSTALLATION EVIDENCE (Section 9.2, 9.3, 10, 13) ───
// Supports DUAL PHOTOS: Before & After installation
router.post("/branch/evidence", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    const {
        allocationId, photoBase64, photoBeforeBase64, latitude, longitude, gpsAccuracy,
        clientCaptureTime, idempotencyKey, technicianNames, technicianIds, locationNote
    } = req.body;

    if (!Number.isSafeInteger(allocationId) || allocationId <= 0 || allocationId > 2147483647 || !photoBase64 || !photoBeforeBase64 ||
        [latitude, longitude].some(value => !["string", "number"].includes(typeof value) || !String(value).trim())) {
        res.status(400).json({ error: "Alokasi, foto sebelum, foto sesudah, dan koordinat GPS wajib diisi." }); return;
    }
    // Foto hanya boleh berupa gambar base64 (bukan URL luar / teks lain) dengan ukuran wajar.
    if (!isEvidencePhoto(photoBase64) || !isEvidencePhoto(photoBeforeBase64)) {
        res.status(400).json({ error: "Foto bukti harus berupa gambar JPG, PNG, atau WebP dengan ukuran maksimal 3 MB" }); return;
    }
    if (photoBase64 === photoBeforeBase64) {
        res.status(400).json({ error: "Foto sebelum dan sesudah harus berbeda. Ambil ulang foto sesudah pemasangan." }); return;
    }
    const latNum = Number(latitude);
    const lonNum = Number(longitude);
    if (!Number.isFinite(latNum) || !Number.isFinite(lonNum) || Math.abs(latNum) > 90 || Math.abs(lonNum) > 180 || (!latNum && !lonNum)) {
        res.status(400).json({ error: "Koordinat GPS tidak valid" }); return;
    }
    const accuracyNum = gpsAccuracy == null || gpsAccuracy === "" ? null : Number(gpsAccuracy);
    if (accuracyNum !== null && (!Number.isFinite(accuracyNum) || accuracyNum < 0 || accuracyNum > 100_000)) {
        res.status(400).json({ error: "Akurasi GPS tidak valid" }); return;
    }
    // Get allocation
    const [allocation] = await db.select().from(installationAllocationsTable)
        .where(eq(installationAllocationsTable.id, parseInt(String(allocationId))));
    if (!allocation) { res.status(404).json({ error: "Alokasi tidak ditemukan" }); return; }

    // Get tracking
    const [tracking] = await db.select().from(materialTrackingTable)
        .where(eq(materialTrackingTable.id, allocation.trackingId));
    if (!tracking) { res.status(404).json({ error: "Tracking tidak ditemukan" }); return; }

    // Check branch access (ADMIN allowed). User tanpa cabang tidak boleh lolos pemeriksaan ini.
    if (req.session.userRole !== "ADMIN" && tracking.branchId !== req.session.branchId) {
        res.status(403).json({ error: "Forbidden" }); return;
    }

    // A device clock outside the receipt/submission window cannot establish an earlier installation.
    const parsedCapture = typeof clientCaptureTime === "string" ? new Date(clientCaptureTime) : null;
    const captureTime = parsedCapture && tracking.receivedAt && parsedCapture >= tracking.receivedAt && parsedCapture.getTime() <= Date.now()
        ? parsedCapture : null;

    // Jumlah yang benar-benar terpasang wajib dilaporkan; selisihnya menjadi kewajiban retur
    // ke gudang (bukan stok cabang) dengan SLA 7 hari setelah verifikasi SPI.
    const installedQtyNum = Number(req.body.installedQty);
    if (!["string", "number"].includes(typeof req.body.installedQty) || !String(req.body.installedQty).trim() ||
        !Number.isInteger(installedQtyNum) || installedQtyNum < 0 || installedQtyNum > allocation.quantity) {
        res.status(400).json({
            error: `Jumlah terpasang wajib diisi (0 sampai ${allocation.quantity}). Selisih yang tidak terpasang wajib diretur ke gudang.`,
        });
        return;
    }

    // Calculate checksums (Section 25)
    const photoChecksum = crypto.createHash("sha256").update(photoBase64).digest("hex");
    const photoBeforeChecksum = crypto.createHash("sha256").update(photoBeforeBase64).digest("hex");

    // Location mismatch calculation (Section 15)
    let locationMismatch = false;
    let locationDeviationMeters = null;
    if (allocation.plannedLatitude && allocation.plannedLongitude) {
        const lat1 = parseFloat(String(allocation.plannedLatitude));
        const lon1 = parseFloat(String(allocation.plannedLongitude));
        locationDeviationMeters = haversineDistance(lat1, lon1, latNum, lonNum);
        locationMismatch = locationDeviationMeters > MISMATCH_THRESHOLD_METERS;
    }

    // Get Branch Name for Cross-District Verification
    const [branchRow] = await db.select({ name: branchesTable.name })
        .from(branchesTable)
        .where(eq(branchesTable.id, tracking.branchId));
    const branchName = branchRow?.name || "Cabang";

    // Anti-Fraud: Silent Cross-District Detection (Kecamatan)
    const districtAudit = auditCrossDistrictEvidence(
        branchName,
        latNum,
        lonNum
    );

    const result = await db.transaction(async (tx) => {
        await lockLine(tx, tracking.transactionItemId);
        const fields = {
            id: installationEvidenceTable.id, uuid: installationEvidenceTable.uuid,
            status: installationEvidenceTable.status, allocationId: installationEvidenceTable.allocationId,
            locationMismatch: installationEvidenceTable.locationMismatch, attemptNumber: installationEvidenceTable.attemptNumber,
        };
        const prior = await tx.select({
            ...fields, idempotencyKey: installationEvidenceTable.idempotencyKey, capturedBy: installationEvidenceTable.capturedBy,
        }).from(installationEvidenceTable).where(eq(installationEvidenceTable.allocationId, allocation.id));
        const repeated = idempotencyKey && prior.find(p => p.idempotencyKey === idempotencyKey);
        if (repeated && repeated.capturedBy === req.session.userId && ["PENDING", "TERVERIFIKASI"].includes(repeated.status)) {
            const { capturedBy, idempotencyKey: key, ...evidence } = repeated;
            return { code: 200, evidence };
        }
        const [current] = await tx.select().from(installationAllocationsTable).where(eq(installationAllocationsTable.id, allocation.id));
        if (!current || !["PENDING", "REJECTED", "DITOLAK"].includes(current.status) || repeated ||
            prior.some(p => ["PENDING", "TERVERIFIKASI"].includes(p.status))) {
            throw new OperationError("Bukti untuk titik pemasangan ini sudah diproses. Muat ulang data.");
        }
        const attemptNumber = prior.length + 1;
        const [evidence] = await tx.insert(installationEvidenceTable).values({
        allocationId: allocation.id,
        trackingId: tracking.id,
        attemptNumber,
        photoUrl: photoBase64, // backward compatible
        originalPhotoUrl: photoBase64,
        photoChecksum,
        photoBeforeUrl: photoBeforeBase64 || null,
        photoAfterUrl: photoBase64,
        photoBeforeChecksum,
        latitude: String(latNum),
        longitude: String(lonNum),
        gpsAccuracy: accuracyNum !== null ? String(accuracyNum) : null,
        clientCaptureTime: captureTime,
        capturedBy: req.session.userId!,
        branchId: tracking.branchId,
        technicianNames: technicianNames ? String(technicianNames).slice(0, 300) : null,
        technicianIds: technicianIds ? String(technicianIds).slice(0, 200) : null,
        locationMismatch,
        locationDeviationMeters: locationDeviationMeters !== null ? String(locationDeviationMeters) : null,
        mismatchThresholdMeters: String(MISMATCH_THRESHOLD_METERS),
        detectedDistrict: districtAudit.detectedDistrict,
        targetDistrict: districtAudit.targetDistrict,
        isCrossDistrict: districtAudit.isCrossDistrict,
        crossDistrictNotes: districtAudit.notes,
        idempotencyKey: idempotencyKey ?? null,
        }).returning(fields);

        const [line] = await tx.select().from(stockOutItemsTable).where(eq(stockOutItemsTable.id, tracking.transactionItemId));
        await moveStock(tx, {
            branchId: tracking.branchId,
            itemId: line.itemId,
            movementType: "INSTALLATION",
            direction: "out",
            quantity: installedQtyNum,
            referenceType: "evidence",
            referenceId: evidence.id,
            referenceNo: tracking.uuid,
            userId: req.session.userId,
            notes: `Pemasangan material unit ${tracking.uuid} oleh teknisi ${technicianNames ? String(technicianNames).slice(0, 300) : "-"}`,
        }, allocation.quantity - installedQtyNum);
        await tx.update(installationAllocationsTable)
            .set({ status: "MENUNGGU_VERIFIKASI", installedQty: installedQtyNum })
            .where(eq(installationAllocationsTable.id, allocation.id));
        const members = await syncPoint(tx, tracking.transactionItemId, allocation.id, "submit", req.session.userId, captureTime ?? new Date());
        await tx.insert(materialTrackingEventsTable).values(members.map(trackingId => ({
        trackingId,
        eventType: "INSTALLATION_COMPLETED",
        userId: req.session.userId,
        metadata: {
            evidenceId: evidence.id,
            allocationId: allocation.id,
            installedQty: installedQtyNum,
            returnObligationQty: allocation.quantity - installedQtyNum,
            latitude: latNum,
            longitude: lonNum,
            locationNote: locationNote ? String(locationNote).slice(0, 300) : null,
            locationMismatch,
            locationDeviationMeters,
            isCrossDistrict: districtAudit.isCrossDistrict,
            detectedDistrict: districtAudit.detectedDistrict,
            targetDistrict: districtAudit.targetDistrict,
        },
        })));

    if (locationMismatch) {
        await tx.insert(materialTrackingEventsTable).values({
            trackingId: tracking.id,
            eventType: "LOCATION_MISMATCH_FLAGGED",
            userId: req.session.userId,
            metadata: { deviationMeters: locationDeviationMeters, threshold: MISMATCH_THRESHOLD_METERS },
        });
    }

    if (districtAudit.isCrossDistrict) {
        await tx.insert(materialTrackingEventsTable).values({
            trackingId: tracking.id,
            eventType: "CROSS_DISTRICT_ANOMALY_DETECTED",
            userId: req.session.userId,
            metadata: {
                detectedDistrict: districtAudit.detectedDistrict,
                targetDistrict: districtAudit.targetDistrict,
                distanceToTargetKm: districtAudit.distanceToTargetKm,
                notes: districtAudit.notes,
            },
        });
    }

        return { code: 201, evidence };
    });
    res.status(result.code).json(result.evidence);
});

router.get("/branch/evidence/:uuid/photos", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    const branch = req.session.userRole === "CABANG" ? req.session.branchId : undefined;
    if (req.session.userRole === "CABANG" && !branch) {
        res.status(403).json({ error: "Akun belum terhubung ke cabang." }); return;
    }
    if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(req.params.uuid)) {
        res.status(400).json({ error: "ID bukti tidak valid." }); return;
    }
    const [photos] = await db.select({
        before: installationEvidenceTable.photoBeforeUrl,
        after: sql`coalesce(${installationEvidenceTable.photoAfterUrl}, ${installationEvidenceTable.photoUrl})`,
    }).from(installationEvidenceTable).where(and(
        eq(installationEvidenceTable.uuid, req.params.uuid),
        branch ? eq(installationEvidenceTable.branchId, branch) : undefined,
        or(eq(installationEvidenceTable.status, "PENDING"), eq(installationEvidenceTable.status, "TERVERIFIKASI")),
    ));
    if (!photos) { res.status(404).json({ error: "Bukti tidak ditemukan." }); return; }
    res.json(photos);
});

// ─── BATALKAN BUKTI (kirim ulang saat salah input) ───
// Hanya boleh selagi status bukti masih PENDING (menunggu verifikasi SPI). Setelah
// diverifikasi/ditolak, data tidak bisa diubah lagi — bukti lama tetap tercatat
// sebagai DIBATALKAN untuk jejak audit.
router.post("/branch/evidence/:uuid/cancel", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    const uuid = String(req.params.uuid || "");
    if (!validUuid(uuid)) { res.status(400).json({ error: "ID bukti tidak valid." }); return; }
    const [evidence] = await db.select({
        id: installationEvidenceTable.id, status: installationEvidenceTable.status,
        allocationId: installationEvidenceTable.allocationId, branchId: installationEvidenceTable.branchId,
    }).from(installationEvidenceTable)
        .where(eq(installationEvidenceTable.uuid, uuid));
    if (!evidence) { res.status(404).json({ error: "Bukti tidak ditemukan" }); return; }
    if (evidence.status !== "PENDING") {
        res.status(409).json({ error: "Bukti sudah diproses SPI dan tidak bisa dibatalkan" }); return;
    }
    if (req.session.userRole !== "ADMIN" && evidence.branchId !== req.session.branchId) {
        res.status(403).json({ error: "Forbidden" }); return;
    }

    const [allocation] = await db.select().from(installationAllocationsTable)
        .where(eq(installationAllocationsTable.id, evidence.allocationId));
    if (!allocation) { res.status(404).json({ error: "Alokasi tidak ditemukan" }); return; }
    const installedQtyNum = allocation.installedQty ?? allocation.quantity;

    const [tracking] = await db.select().from(materialTrackingTable)
        .where(eq(materialTrackingTable.id, allocation.trackingId));
    if (!tracking) { res.status(404).json({ error: "Tracking tidak ditemukan" }); return; }

    await db.transaction(async (tx) => {
        await lockLine(tx, tracking.transactionItemId);
        const [cancelled] = await tx.update(installationEvidenceTable)
            .set({ status: "DIBATALKAN" })
            .where(and(eq(installationEvidenceTable.id, evidence.id), eq(installationEvidenceTable.status, "PENDING")))
            .returning({ id: installationEvidenceTable.id });
        if (!cancelled) throw new OperationError("Bukti sudah diproses dan tidak bisa dibatalkan.");

        await tx.update(installationAllocationsTable)
            .set({ status: "PENDING", installedQty: null })
            .where(eq(installationAllocationsTable.id, allocation.id));

        const [line] = await tx.select().from(stockOutItemsTable).where(eq(stockOutItemsTable.id, tracking.transactionItemId));
        await moveStock(tx, {
            branchId: tracking.branchId,
            itemId: line.itemId,
            movementType: "EVIDENCE_CANCEL",
            direction: "in",
            quantity: installedQtyNum,
            referenceType: "evidence",
            referenceId: evidence.id,
            referenceNo: tracking.uuid,
            userId: req.session.userId,
            notes: "Bukti pemasangan dibatalkan oleh cabang untuk dikirim ulang",
        });
        const members = await syncPoint(tx, tracking.transactionItemId, allocation.id, "cancel", req.session.userId);
        await tx.insert(materialTrackingEventsTable).values(members.map(trackingId => ({
            trackingId,
            eventType: "EVIDENCE_CANCELLED",
            userId: req.session.userId,
            metadata: { evidenceId: evidence.id, allocationId: allocation.id, cancelledInstalledQty: installedQtyNum },
        })));
    });

    res.json({ message: "Bukti dibatalkan. Silakan kirim ulang dengan data yang benar." });
});

// ─── RETURN OBLIGATIONS (selisih alokasi yang tidak terpasang wajib diretur ke gudang) ───
// Aturan: unit yang dialokasikan tetapi tidak terpasang TIDAK boleh menjadi stok cabang;
// wajib diretur dalam SLA 7 hari sejak verifikasi SPI.
router.get("/branch/return-obligations", requireAuth, requireRole("CABANG", "ADMIN", "SPI", "GUDANG"), async (req, res): Promise<void> => {
    const conditions: any[] = [
        eq(installationAllocationsTable.status, "VERIFIED"),
        sql`${installationAllocationsTable.quantity} - COALESCE(${installationAllocationsTable.installedQty}, ${installationAllocationsTable.quantity}) - ${installationAllocationsTable.returnedQty} > 0`,
    ];
    if (req.session.userRole === "CABANG" && req.session.branchId) {
        conditions.push(eq(materialTrackingTable.branchId, Number(req.session.branchId)));
    }
    const rows = await db
        .select({
            allocationId: installationAllocationsTable.id,
            allocationUuid: installationAllocationsTable.uuid,
            quantity: installationAllocationsTable.quantity,
            installedQty: installationAllocationsTable.installedQty,
            returnedQty: installationAllocationsTable.returnedQty,
            returnDueAt: installationAllocationsTable.returnDueAt,
            unitPrice: itemsTable.unitPrice,
            trackingUuid: materialTrackingTable.uuid,
            branchId: materialTrackingTable.branchId,
            branchName: branchesTable.name,
            itemId: stockOutItemsTable.itemId,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
            referenceNo: stockOutTable.referenceNo,
        })
        .from(installationAllocationsTable)
        .innerJoin(materialTrackingTable, eq(installationAllocationsTable.trackingId, materialTrackingTable.id))
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .innerJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
        .innerJoin(branchesTable, eq(materialTrackingTable.branchId, branchesTable.id))
        .where(and(...conditions))
        .orderBy(installationAllocationsTable.returnDueAt);

    const now = Date.now();
    res.json(rows.map((r) => {
        const outstanding = r.quantity - (r.installedQty ?? r.quantity) - r.returnedQty;
        const dueAt = r.returnDueAt instanceof Date ? r.returnDueAt : (r.returnDueAt ? new Date(r.returnDueAt) : null);
        const remaining = dueAt ? (dueAt.getTime() - now) / 86_400_000 : null;
        const daysLeft = remaining === null ? null : remaining < 0 ? Math.floor(remaining) : Math.ceil(remaining);
        return {
            ...r,
            returnDueAt: dueAt ? dueAt.toISOString() : null,
            outstandingQty: outstanding,
            daysLeft,
            overdue: daysLeft !== null && daysLeft < 0,
        };
    }));
});

// ─── LIST MY ALLOCATIONS (for CABANG) ───
router.get("/branch/my-allocations", requireAuth, requireRole("CABANG", "ADMIN"), async (req, res): Promise<void> => {
    let branchId = req.session.branchId;
    if (!branchId && req.session.userRole === "ADMIN") {
        if (req.query.branchId) branchId = parseInt(req.query.branchId as string);
    }

    const latestEvidence = db.selectDistinctOn([installationEvidenceTable.allocationId], {
        allocationId: installationEvidenceTable.allocationId,
        uuid: installationEvidenceTable.uuid,
        status: installationEvidenceTable.status,
        rejectionReason: installationEvidenceTable.rejectionReason,
        capturedAt: sql<Date>`coalesce(${installationEvidenceTable.clientCaptureTime}, ${installationEvidenceTable.createdAt})`.as("captured_at"),
    }).from(installationEvidenceTable)
        .orderBy(installationEvidenceTable.allocationId, desc(installationEvidenceTable.id))
        .as("latest_evidence");

    const rows = await db
        .select({
            allocationId: installationAllocationsTable.id,
            allocationUuid: installationAllocationsTable.uuid,
            quantity: installationAllocationsTable.quantity,
            installedQty: installationAllocationsTable.installedQty,
            returnedQty: installationAllocationsTable.returnedQty,
            transactionItemId: materialTrackingTable.transactionItemId,
            installedAt: sql<Date | null>`case when ${latestEvidence.status} in ('PENDING', 'TERVERIFIKASI') then ${latestEvidence.capturedAt} end`,
            pendingEvidenceUuid: sql<string | null>`case when ${latestEvidence.status} = 'PENDING' then ${latestEvidence.uuid} end`,
            verifiedEvidenceUuid: sql<string | null>`case when ${latestEvidence.status} = 'TERVERIFIKASI' then ${latestEvidence.uuid} end`,
            evidenceCancelled: sql<boolean>`coalesce(${latestEvidence.status} = 'DIBATALKAN', false)`,
            rejectionReason: latestEvidence.rejectionReason,
            locationNote: sql<string | null>`(
                SELECT ev.metadata->>'locationNote' FROM ${materialTrackingEventsTable} ev
                WHERE ev.tracking_id = ${installationAllocationsTable.trackingId}
                  AND ev.event_type = 'INSTALLATION_COMPLETED'
                  AND ev.metadata->>'allocationId' = ${installationAllocationsTable.id}::text
                ORDER BY ev.id DESC LIMIT 1
            )`,
            plannedLatitude: installationAllocationsTable.plannedLatitude,
            plannedLongitude: installationAllocationsTable.plannedLongitude,
            // Alokasi yang buktinya sudah terkirim tidak boleh tampil lagi sebagai "perlu foto"
            // (termasuk data lama yang status alokasinya masih PENDING).
            status: sql<string>`CASE WHEN ${latestEvidence.status} = 'TERVERIFIKASI' OR ${installationAllocationsTable.status} IN ('TERVERIFIKASI', 'VERIFIED') THEN 'VERIFIED'
              WHEN ${latestEvidence.status} = 'PENDING' THEN 'MENUNGGU_VERIFIKASI'
              WHEN ${installationAllocationsTable.status} = 'DITOLAK' THEN 'REJECTED'
              ELSE ${installationAllocationsTable.status} END`,
            createdAt: installationAllocationsTable.createdAt,
            trackingId: materialTrackingTable.id,
            trackingUuid: materialTrackingTable.uuid,
            trackingStatus: materialTrackingTable.status,
            branchId: materialTrackingTable.branchId,
            branchName: branchesTable.name,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
            referenceNo: stockOutTable.referenceNo,
        })
        .from(installationAllocationsTable)
        .leftJoin(latestEvidence, eq(latestEvidence.allocationId, installationAllocationsTable.id))
        .innerJoin(materialTrackingTable, eq(installationAllocationsTable.trackingId, materialTrackingTable.id))
        .innerJoin(branchesTable, eq(materialTrackingTable.branchId, branchesTable.id))
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .innerJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
        .where(branchId ? eq(materialTrackingTable.branchId, branchId) : undefined)
        .orderBy(desc(installationAllocationsTable.createdAt), desc(installationAllocationsTable.id));

    res.json({ data: rows });
});

/**
 * Haversine distance in meters between two lat/lon points
 */
const EVIDENCE_PHOTO_RE = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const EVIDENCE_PHOTO_MAX_CHARS = 4_200_000; // ±3 MB setelah di-decode

function isEvidencePhoto(value: unknown): value is string {
    return typeof value === "string" && value.length <= EVIDENCE_PHOTO_MAX_CHARS && EVIDENCE_PHOTO_RE.test(value);
}

function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
    const R = 6371000; // Earth radius in meters
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
}

export default router;
