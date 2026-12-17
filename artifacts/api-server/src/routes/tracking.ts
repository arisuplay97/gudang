// @ts-nocheck
import { Router, type IRouter } from "express";
import { eq, and, or, ilike, sql, desc, inArray } from "drizzle-orm";
import {
    db,
    materialTrackingTable,
    materialTrackingEventsTable,
    stockOutTable,
    stockOutItemsTable,
    itemsTable,
    branchesTable,
    installationAllocationsTable,
    installationEvidenceTable,
    materialVerificationsTable,
    materialReceiptsTable,
    usersTable,
} from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { loadProgress } from "../lib/installation";

const router: IRouter = Router();

// ─── LIST TRACKING ───
router.get("/tracking", requireAuth, async (req, res): Promise<void> => {
    const { status, branchId, search, page: pageStr, limit: limitStr } = req.query;
    const page = Math.max(1, parseInt(pageStr as string) || 1);
    const limit = Math.min(1000, Math.max(1, parseInt(limitStr as string) || 100));
    const offset = (page - 1) * limit;

    const conditions: any[] = [];
    if (branchId) conditions.push(eq(materialTrackingTable.branchId, parseInt(branchId as string)));

    // Filter by branch for CABANG users
    if (req.session.userRole === "CABANG") {
        if (!req.session.branchId) { res.status(403).json({ error: "Akun belum terhubung ke cabang." }); return; }
        conditions.push(eq(materialTrackingTable.branchId, req.session.branchId));
    }

    if (search && String(search).trim()) {
        const s = `%${String(search).trim()}%`;
        conditions.push(or(
            ilike(itemsTable.name, s),
            ilike(itemsTable.code, s),
            ilike(stockOutTable.referenceNo, s)
        ));
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    // Project the entire shipment line before filtering by status or splitting pages.
    const units = (await loadProgress(db, whereClause))
        .filter(row => !status || row.status === status)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
    const total = units.length;
    res.json({ data: units.slice(offset, offset + limit), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
});

// ─── GET TRACKING DETAIL (Material Journey — Section 33) ───
router.get("/tracking/:uuid", requireAuth, async (req, res): Promise<void> => {
    try {
        const trackingUuid = req.params.uuid;
        const isNumeric = /^\d+$/.test(trackingUuid);

        const [tracking] = await db
            .select({
                id: materialTrackingTable.id,
                uuid: materialTrackingTable.uuid,
                transactionItemId: materialTrackingTable.transactionItemId,
                branchId: materialTrackingTable.branchId,
                status: materialTrackingTable.status,
                slaStartAt: materialTrackingTable.slaStartAt,
                slaDeadlineAt: materialTrackingTable.slaDeadlineAt,
                receivedAt: materialTrackingTable.receivedAt,
                receivedBy: materialTrackingTable.receivedBy,
                receivedByName: usersTable.fullName,
                receivedByUsername: usersTable.username,
                installedAt: materialTrackingTable.installedAt,
                installedBy: materialTrackingTable.installedBy,
                installedByName: sql<string | null>`(SELECT full_name FROM users WHERE id = ${materialTrackingTable.installedBy})`,
                installedByUsername: sql<string | null>`(SELECT username FROM users WHERE id = ${materialTrackingTable.installedBy})`,
                verifiedAt: materialTrackingTable.verifiedAt,
                verifiedBy: materialTrackingTable.verifiedBy,
                verifiedByName: sql<string | null>`(SELECT full_name FROM users WHERE id = ${materialTrackingTable.verifiedBy})`,
                verifiedByUsername: sql<string | null>`(SELECT username FROM users WHERE id = ${materialTrackingTable.verifiedBy})`,
                createdAt: materialTrackingTable.createdAt,
                updatedAt: materialTrackingTable.updatedAt,
            })
            .from(materialTrackingTable)
            .leftJoin(usersTable, eq(materialTrackingTable.receivedBy, usersTable.id))
            .where(isNumeric ? eq(materialTrackingTable.id, parseInt(trackingUuid, 10)) : eq(materialTrackingTable.uuid, trackingUuid));

        if (!tracking) { res.status(404).json({ error: "Tracking tidak ditemukan" }); return; }
        if (req.session.userRole === "CABANG" && tracking.branchId !== req.session.branchId) {
            res.status(403).json({ error: "Material ini bukan milik cabang Anda" });
            return;
        }

        // Get transaction item details safely
        let txItem = null;
        if (tracking.transactionItemId) {
            const [foundTx] = await db
                .select({
                    stockOutId: stockOutItemsTable.stockOutId,
                    quantity: stockOutItemsTable.quantity,
                    itemName: itemsTable.name,
                    itemCode: itemsTable.code,
                    trackingType: itemsTable.trackingType,
                    unit: itemsTable.unitId,
                    referenceNo: stockOutTable.referenceNo,
                    transactionUuid: stockOutTable.uuid,
                    transactionDate: stockOutTable.transactionDate,
                    releasedAt: stockOutTable.releasedAt,
                    notes: stockOutTable.notes,
                    warehouseName: sql<string>`(SELECT name FROM warehouses WHERE id = ${stockOutTable.warehouseId})`,
                    createdByName: sql<string | null>`(SELECT full_name FROM users WHERE id = ${stockOutTable.createdBy})`,
                    createdByUsername: sql<string | null>`(SELECT username FROM users WHERE id = ${stockOutTable.createdBy})`,
                })
                .from(stockOutItemsTable)
                .leftJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
                .leftJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
                .where(eq(stockOutItemsTable.id, tracking.transactionItemId));
            txItem = foundTx;
        }

        // Fallback: If receivedByName is null but transaction had a material_receipts record
        if (!tracking.receivedByName && txItem?.stockOutId) {
            const [receipt] = await db
                .select({
                    receivedAt: materialReceiptsTable.receivedAt,
                    receivedBy: materialReceiptsTable.receivedBy,
                    receivedByName: usersTable.fullName,
                    receivedByUsername: usersTable.username,
                })
                .from(materialReceiptsTable)
                .leftJoin(usersTable, eq(materialReceiptsTable.receivedBy, usersTable.id))
                .where(and(
                    eq(materialReceiptsTable.transactionId, txItem.stockOutId),
                    eq(materialReceiptsTable.branchId, tracking.branchId)
                ));
            if (receipt) {
                tracking.receivedAt = tracking.receivedAt || receipt.receivedAt;
                tracking.receivedBy = tracking.receivedBy || receipt.receivedBy;
                tracking.receivedByName = receipt.receivedByName;
                tracking.receivedByUsername = receipt.receivedByUsername;
            }
        }

        // Get branch
        const [branch] = await db.select().from(branchesTable).where(eq(branchesTable.id, tracking.branchId));

        const progress = (await loadProgress(db, eq(materialTrackingTable.transactionItemId, tracking.transactionItemId)))
            .find(u => u.id === tracking.id);
        if (!progress) { res.status(404).json({ error: "Pelacakan tidak ditemukan." }); return; }
        Object.assign(tracking, progress);

        const allocations = await db.select().from(installationAllocationsTable)
            .where(inArray(installationAllocationsTable.id, progress.allocationIds))
            .orderBy(installationAllocationsTable.id);

        // Get evidence for each allocation
        const allocationsWithEvidence = await Promise.all(allocations.map(async (alloc) => {
            const evidence = await db
                .select({
                    id: installationEvidenceTable.id,
                    uuid: installationEvidenceTable.uuid,
                    allocationId: installationEvidenceTable.allocationId,
                    trackingId: installationEvidenceTable.trackingId,
                    photoUrl: installationEvidenceTable.photoUrl,
                    originalPhotoUrl: installationEvidenceTable.originalPhotoUrl,
                    photoBeforeUrl: installationEvidenceTable.photoBeforeUrl,
                    photoAfterUrl: installationEvidenceTable.photoAfterUrl,
                    latitude: installationEvidenceTable.latitude,
                    longitude: installationEvidenceTable.longitude,
                    gpsAccuracy: installationEvidenceTable.gpsAccuracy,
                    clientCaptureTime: installationEvidenceTable.clientCaptureTime,
                    serverReceivedAt: installationEvidenceTable.serverReceivedAt,
                    capturedBy: installationEvidenceTable.capturedBy,
                    capturedByName: sql<string | null>`(SELECT full_name FROM users WHERE id = ${installationEvidenceTable.capturedBy})`,
                    capturedByUsername: sql<string | null>`(SELECT username FROM users WHERE id = ${installationEvidenceTable.capturedBy})`,
                    technicianNames: installationEvidenceTable.technicianNames,
                    status: installationEvidenceTable.status,
                    rejectionReason: installationEvidenceTable.rejectionReason,
                    locationMismatch: installationEvidenceTable.locationMismatch,
                    createdAt: installationEvidenceTable.createdAt,
                })
                .from(installationEvidenceTable)
                .where(eq(installationEvidenceTable.allocationId, alloc.id))
                .orderBy(desc(installationEvidenceTable.createdAt));

            const verifications = await db
                .select({
                    id: materialVerificationsTable.id,
                    uuid: materialVerificationsTable.uuid,
                    trackingId: materialVerificationsTable.trackingId,
                    evidenceId: materialVerificationsTable.evidenceId,
                    verifiedBy: materialVerificationsTable.verifiedBy,
                    verifiedByName: sql<string | null>`(SELECT full_name FROM users WHERE id = ${materialVerificationsTable.verifiedBy})`,
                    verifiedByUsername: sql<string | null>`(SELECT username FROM users WHERE id = ${materialVerificationsTable.verifiedBy})`,
                    verifiedAt: materialVerificationsTable.verifiedAt,
                    status: materialVerificationsTable.status,
                    notes: materialVerificationsTable.notes,
                })
                .from(materialVerificationsTable)
                .where(inArray(materialVerificationsTable.evidenceId, evidence.map(e => e.id)))
                .orderBy(desc(materialVerificationsTable.verifiedAt));

            return { ...alloc, evidence, verifications };
        }));

        // Fallbacks for installer and verifier from evidence / verifications
        const allEvidences = allocationsWithEvidence.flatMap((a) => a.evidence || [])
            .filter(e => ["PENDING", "TERVERIFIKASI"].includes(e.status));
        const techName = allEvidences.map((e) => e.technicianNames).find(Boolean) ||
            allEvidences.map((e) => e.capturedByName || e.capturedByUsername).find(Boolean);
        if (techName) {
            tracking.technicianNames = techName;
            if (!tracking.installedByName) {
                tracking.installedByName = techName;
            }
        }
        const instTime = allEvidences.map((e) => e.clientCaptureTime || e.createdAt).find(Boolean);
        if (instTime && !tracking.installedAt) {
            tracking.installedAt = instTime;
        }

        const allVerifications = allocationsWithEvidence.flatMap((a) => a.verifications || [])
            .filter(v => v.status === "TERVERIFIKASI");
        if (tracking.status === "TERVERIFIKASI" && allVerifications.length > 0) {
            const lastVer = allVerifications[0];
            if (!tracking.verifiedByName) {
                tracking.verifiedByName = lastVer.verifiedByName;
                tracking.verifiedByUsername = lastVer.verifiedByUsername;
            }
            if (!tracking.verifiedAt) {
                tracking.verifiedAt = lastVer.verifiedAt;
            }
            tracking.verificationNotes = lastVer.notes;
        }

        // Get events timeline with user actor info
        const events = await db
            .select({
                id: materialTrackingEventsTable.id,
                trackingId: materialTrackingEventsTable.trackingId,
                eventType: materialTrackingEventsTable.eventType,
                userId: materialTrackingEventsTable.userId,
                userName: usersTable.fullName,
                username: usersTable.username,
                eventTime: materialTrackingEventsTable.eventTime,
                metadata: materialTrackingEventsTable.metadata,
            })
            .from(materialTrackingEventsTable)
            .leftJoin(usersTable, eq(materialTrackingEventsTable.userId, usersTable.id))
            .where(eq(materialTrackingEventsTable.trackingId, tracking.id))
            .orderBy(materialTrackingEventsTable.eventTime);

        res.json({
            tracking,
            item: txItem,
            transactionItem: txItem,
            branch,
            allocations: allocationsWithEvidence,
            events,
            summary: {
                totalQuantity: progress.totalQuantity,
                installedQuantity: progress.installedQuantity,
                remainingQuantity: progress.remainingQuantity,
                waitingQuantity: progress.waitingQuantity,
                returnQuantity: progress.returnQuantity,
                isPartial: progress.isPartial,
            },
        });
    } catch (err: any) {
        console.error("Error fetching tracking detail:", err);
        res.status(500).json({ error: "Gagal memuat detail pelacakan" });
    }
});

// ─── GET TRACKING EVENTS (Audit/Timeline) ───
router.get("/tracking/:uuid/events", requireAuth, async (req, res): Promise<void> => {
    const [tracking] = await db.select().from(materialTrackingTable)
        .where(eq(materialTrackingTable.uuid, req.params.uuid));
    if (!tracking) { res.status(404).json({ error: "Tracking tidak ditemukan" }); return; }
    if (req.session.userRole === "CABANG" && tracking.branchId !== req.session.branchId) {
        res.status(403).json({ error: "Material ini bukan milik cabang Anda" });
        return;
    }

    const events = await db
        .select({
            id: materialTrackingEventsTable.id,
            trackingId: materialTrackingEventsTable.trackingId,
            eventType: materialTrackingEventsTable.eventType,
            userId: materialTrackingEventsTable.userId,
            userName: usersTable.fullName,
            username: usersTable.username,
            eventTime: materialTrackingEventsTable.eventTime,
            metadata: materialTrackingEventsTable.metadata,
        })
        .from(materialTrackingEventsTable)
        .leftJoin(usersTable, eq(materialTrackingEventsTable.userId, usersTable.id))
        .where(eq(materialTrackingEventsTable.trackingId, tracking.id))
        .orderBy(materialTrackingEventsTable.eventTime);

    res.json({ data: events });
});

export default router;
