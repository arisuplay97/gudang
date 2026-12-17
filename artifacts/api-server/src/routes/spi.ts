// @ts-nocheck
/**
 * SPI Verification & GIS API (Sections 14, 16, 17, 34, 35, 36)
 */
import { Router, type IRouter } from "express";
import { eq, and, sql, desc } from "drizzle-orm";
import {
    db,
    materialTrackingTable,
    materialTrackingEventsTable,
    materialVerificationsTable,
    installationAllocationsTable,
    installationEvidenceTable,
    stockOutTable,
    stockOutItemsTable,
    itemsTable,
    categoriesTable,
    branchesTable,
    usersTable,
} from "@workspace/db";
import { requireAuth, requireRole } from "../lib/auth";
import { safeEqual } from "../lib/security";
import { activeEvidence, evidenceNote, installationMismatch, installedUnits, loadProgress, lockLine, moveStock, OperationError, reportedUnits, syncPoint, validEvidenceGps } from "../lib/installation";
import { aggregateProgress, WEEK_MS } from "../lib/installation-state";

const router: IRouter = Router();

// Token feed QGIS hanya bisa dilihat ADMIN/SPI; nilainya berasal dari env server, bukan dari kode.
router.get("/gis/feed-token", requireAuth, requireRole("SPI", "ADMIN"), (_req, res): void => {
    const token = process.env.GIS_FEED_TOKEN;
    res.json({ configured: Boolean(token && token.length >= 16), token: token && token.length >= 16 ? token : null });
});

// ─── SPI DASHBOARD DATA (Section 32) ───
router.get("/spi/dashboard", requireAuth, requireRole("SPI", "ADMIN"), async (req, res): Promise<void> => {
    const units = await loadProgress(db);
    const progress = aggregateProgress(units);
    const statusMap: Record<string, number> = {};
    const byBranch = new Map<number, { branchId: number; branchName: string; total: number; verified: number; overdue: number }>();
    for (const row of progress) {
        statusMap[row.status] = (statusMap[row.status] ?? 0) + row.total;
        const branch = byBranch.get(row.branchId) ?? {
            branchId: row.branchId, branchName: row.branchName, total: 0, verified: 0, overdue: 0,
        };
        branch.total += row.total;
        branch.overdue += row.overdue;
        if (row.status === "TERVERIFIKASI") branch.verified += row.total;
        byBranch.set(row.branchId, branch);
    }

    // Location mismatch count
    const [mismatchResult] = await db.select({
        count: sql<number>`count(*)`
    }).from(installationEvidenceTable)
        .innerJoin(installationAllocationsTable, eq(installationAllocationsTable.id, installationEvidenceTable.allocationId))
        .where(installationMismatch);

    const lines = new Map<number, { installed: number; waiting: number }>();
    for (const unit of units) {
        const line = lines.get(unit.transactionItemId) ?? { installed: 0, waiting: 0 };
        line.installed += unit.installedQuantity;
        line.waiting += unit.waitingQuantity;
        lines.set(unit.transactionItemId, line);
    }
    const partialCount = [...lines.values()].filter(line => line.installed && line.waiting).length;

    res.json({
        cards: {
            totalTracked: Object.values(statusMap).reduce((a, b) => a + b, 0),
            menungguDiterima: statusMap["MENUNGGU_DITERIMA"] ?? 0,
            diterimaCabang: statusMap["DITERIMA_CABANG"] ?? 0,
            menungguPemasangan: statusMap["MENUNGGU_PEMASANGAN"] ?? 0,
            terpasangSebagian: partialCount,
            terpasang: progress.reduce((total, row) => total + row.installed, 0),
            menungguVerifikasi: statusMap["MENUNGGU_VERIFIKASI"] ?? 0,
            terverifikasi: statusMap["TERVERIFIKASI"] ?? 0,
            overdue: progress.reduce((total, row) => total + row.overdue, 0),
            locationMismatch: Number(mismatchResult?.count ?? 0),
        },
        branchPerformance: [...byBranch.values()],
    });
});

// ─── LAPORAN AUDIT & VERIFIKASI SPI ───
router.get("/spi/reports/audit", requireAuth, requireRole("SPI", "ADMIN"), async (req, res): Promise<void> => {
    const { branchId, month, year, search, anomalyStatus, auditStatus } = req.query;

    const baseQuery = db
        .select({
            evidenceId: installationEvidenceTable.id,
            evidenceUuid: installationEvidenceTable.uuid,
            referenceNo: stockOutTable.referenceNo,
            branchName: branchesTable.name,
            branchId: branchesTable.id,
            latitude: installationEvidenceTable.latitude,
            longitude: installationEvidenceTable.longitude,
            detectedDistrict: installationEvidenceTable.detectedDistrict,
            targetDistrict: installationEvidenceTable.targetDistrict,
            isCrossDistrict: installationEvidenceTable.isCrossDistrict,
            validGps: validEvidenceGps,
            locationMismatch: installationEvidenceTable.locationMismatch,
            locationDeviationMeters: installationEvidenceTable.locationDeviationMeters,
            evidenceStatus: installationEvidenceTable.status, // PENDING | TERVERIFIKASI | DITOLAK
            createdAt: installationEvidenceTable.createdAt,
            
            itemName: itemsTable.name,
            quantity: reportedUnits,
            
            // From verification table
            verificationStatus: materialVerificationsTable.status,
            verificationNotes: materialVerificationsTable.notes,
            verifiedAt: materialVerificationsTable.verifiedAt,
            auditorName: usersTable.fullName,
        })
        .from(installationEvidenceTable)
        .innerJoin(materialTrackingTable, eq(installationEvidenceTable.trackingId, materialTrackingTable.id))
        .innerJoin(branchesTable, eq(installationEvidenceTable.branchId, branchesTable.id))
        .innerJoin(installationAllocationsTable, eq(installationEvidenceTable.allocationId, installationAllocationsTable.id))
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .innerJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        // Left join verifications, because some might be PENDING
        .leftJoin(materialVerificationsTable, eq(installationEvidenceTable.id, materialVerificationsTable.evidenceId))
        .leftJoin(usersTable, eq(materialVerificationsTable.verifiedBy, usersTable.id))
        .orderBy(desc(installationEvidenceTable.createdAt));

    const rows = await baseQuery;

    // Filter in-memory (cleaner for complex combined conditions)
    const filteredRows = rows.filter((row) => {
        // 1. Branch filter
        if (branchId && branchId !== "all" && String(row.branchId) !== String(branchId)) return false;
        
        const localDate = new Date(row.createdAt.getTime() + 8 * 3_600_000);
        if (month && month !== "all") {
            const m = localDate.getUTCMonth() + 1;
            if (m !== parseInt(String(month))) return false;
        }

        // 3. Year filter
        if (year && year !== "all") {
            const y = localDate.getUTCFullYear();
            if (y !== parseInt(String(year))) return false;
        }

        // 4. Search filter (Item Name or Reference No)
        if (search && String(search).trim() !== "") {
            const s = String(search).toLowerCase();
            const match = row.referenceNo.toLowerCase().includes(s) || row.itemName.toLowerCase().includes(s);
            if (!match) return false;
        }

        // 5. Audit Status filter
        if (auditStatus && auditStatus !== "all" && auditStatus !== row.evidenceStatus) return false;

        // 6. Anomaly Status filter
        if (anomalyStatus && anomalyStatus !== "all") {
            const isCross = row.validGps && row.isCrossDistrict;
            const isDeviation = row.validGps && row.locationMismatch;
            const isValid = row.validGps && !isCross && !isDeviation;

            if (anomalyStatus === "GPS_INVALID" && row.validGps) return false;
            if (anomalyStatus === "ZONA_VALID" && !isValid) return false;
            if (anomalyStatus === "LINTAS_WILAYAH" && !isCross) return false;
            if (anomalyStatus === "DEVIASI_TINGGI" && !isDeviation) return false;
            if (anomalyStatus === "ANOMALI" && isValid) return false; // Any anomaly
        }

        return true;
    });

    res.json({ data: filteredRows });
});

function evidenceQuery(withPhotos = false) {
    return db
        .select({
            evidenceId: installationEvidenceTable.id,
            evidenceUuid: installationEvidenceTable.uuid,
            status: installationEvidenceTable.status,
            ...(withPhotos && {
                photoUrl: installationEvidenceTable.photoUrl,
                photoBeforeUrl: installationEvidenceTable.photoBeforeUrl,
                photoAfterUrl: installationEvidenceTable.photoAfterUrl,
            }),
            photoChecksum: installationEvidenceTable.photoChecksum,
            photoBeforeChecksum: installationEvidenceTable.photoBeforeChecksum,
            latitude: installationEvidenceTable.latitude,
            longitude: installationEvidenceTable.longitude,
            gpsAccuracy: installationEvidenceTable.gpsAccuracy,
            clientCaptureTime: installationEvidenceTable.clientCaptureTime,
            technicianNames: installationEvidenceTable.technicianNames,
            locationNote: evidenceNote,
            locationMismatch: installationEvidenceTable.locationMismatch,
            locationDeviationMeters: installationEvidenceTable.locationDeviationMeters,
            detectedDistrict: installationEvidenceTable.detectedDistrict,
            targetDistrict: installationEvidenceTable.targetDistrict,
            isCrossDistrict: installationEvidenceTable.isCrossDistrict,
            crossDistrictNotes: installationEvidenceTable.crossDistrictNotes,
            allocationQuantity: installationAllocationsTable.quantity,
            installedQty: reportedUnits,
            plannedLatitude: installationAllocationsTable.plannedLatitude,
            plannedLongitude: installationAllocationsTable.plannedLongitude,
            trackingUuid: materialTrackingTable.uuid,
            trackingStatus: materialTrackingTable.status,
            branchName: branchesTable.name,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
            referenceNo: stockOutTable.referenceNo,
            createdAt: installationEvidenceTable.createdAt,
        })
        .from(installationEvidenceTable)
        .innerJoin(installationAllocationsTable, eq(installationEvidenceTable.allocationId, installationAllocationsTable.id))
        .innerJoin(materialTrackingTable, eq(installationEvidenceTable.trackingId, materialTrackingTable.id))
        .innerJoin(branchesTable, eq(installationEvidenceTable.branchId, branchesTable.id))
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .innerJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id));
}

// ─── LIST PENDING VERIFICATIONS ───
router.get("/spi/pending", requireAuth, requireRole("SPI", "ADMIN"), async (req, res): Promise<void> => {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const offset = (page - 1) * limit;

    const [{ count }] = await db.select({ count: sql<number>`count(*)` })
        .from(installationEvidenceTable)
        .where(eq(installationEvidenceTable.status, "PENDING"));

    const rows = await evidenceQuery()
        .where(eq(installationEvidenceTable.status, "PENDING"))
        .orderBy(installationEvidenceTable.createdAt, installationEvidenceTable.id)
        .limit(limit)
        .offset(offset);

    res.json({ data: rows, pagination: { page, limit, total: Number(count), totalPages: Math.ceil(Number(count) / limit) } });
});

// ─── GET SINGLE EVIDENCE DETAIL WITH PHOTOS ───
router.get("/spi/evidence/:evidenceUuid", requireAuth, requireRole("SPI", "ADMIN"), async (req, res): Promise<void> => {
    if (!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(req.params.evidenceUuid)) {
        res.status(400).json({ error: "ID bukti tidak valid." }); return;
    }
    const [evidence] = await evidenceQuery(true)
        .where(eq(installationEvidenceTable.uuid, req.params.evidenceUuid));

    if (!evidence) {
        res.status(404).json({ error: "Evidence tidak ditemukan" });
        return;
    }

    res.json({ data: evidence });
});

// ─── VERIFY EVIDENCE (Section 34, 35) ───
router.post("/spi/verify/:evidenceUuid", requireAuth, requireRole("SPI", "ADMIN"), async (req, res): Promise<void> => {
    const { status, notes } = req.body; // TERVERIFIKASI | DITOLAK
    if (!["TERVERIFIKASI", "DITOLAK"].includes(status)) {
        res.status(400).json({ error: "Status harus TERVERIFIKASI atau DITOLAK" }); return;
    }
    if (status === "DITOLAK" && (typeof notes !== "string" || !notes.trim())) {
        res.status(400).json({ error: "Alasan penolakan wajib diisi" }); return;
    }

    const [evidence] = await db.select({
        id: installationEvidenceTable.id, trackingId: installationEvidenceTable.trackingId,
        allocationId: installationEvidenceTable.allocationId, status: installationEvidenceTable.status,
        latitude: installationEvidenceTable.latitude, longitude: installationEvidenceTable.longitude, validGps: validEvidenceGps,
        hasPhotos: sql`coalesce(${installationEvidenceTable.photoBeforeUrl}, '') <> ''
            and coalesce(nullif(${installationEvidenceTable.photoAfterUrl}, ''), ${installationEvidenceTable.photoUrl}, '') <> ''`,
    }).from(installationEvidenceTable)
        .where(eq(installationEvidenceTable.uuid, req.params.evidenceUuid));
    if (!evidence) { res.status(404).json({ error: "Evidence tidak ditemukan" }); return; }
    if (evidence.status !== "PENDING") { res.status(400).json({ error: "Evidence sudah diverifikasi/ditolak" }); return; }
    if (status === "TERVERIFIKASI" && !evidence.validGps) {
        res.status(400).json({ error: "GPS bukti tidak valid. Minta cabang mengirim ulang bukti." }); return;
    }
    if (status === "TERVERIFIKASI" && !evidence.hasPhotos) {
        res.status(400).json({ error: "Foto sebelum dan sesudah belum lengkap. Minta cabang mengirim ulang bukti." }); return;
    }

    const [tracking] = await db.select().from(materialTrackingTable)
        .where(eq(materialTrackingTable.id, evidence.trackingId));
    if (!tracking) { res.status(404).json({ error: "Tracking tidak ditemukan" }); return; }

    await db.transaction(async (tx) => {
        await lockLine(tx, tracking.transactionItemId);
        const [processed] = await tx.update(installationEvidenceTable).set({
            status,
            rejectionReason: status === "DITOLAK" ? notes : null,
        }).where(and(eq(installationEvidenceTable.id, evidence.id), eq(installationEvidenceTable.status, "PENDING")))
            .returning({ id: installationEvidenceTable.id });
        if (!processed) throw new OperationError("Bukti sudah dibatalkan atau diproses SPI. Muat ulang antrean.");

        // Create verification record
        const [verification] = await tx.insert(materialVerificationsTable).values({
            trackingId: tracking.id,
            evidenceId: evidence.id,
            verifiedBy: req.session.userId!,
            status,
            notes: notes ?? null,
            // Snapshot of verified location (Section 35)
            verifiedLatitude: status === "TERVERIFIKASI" ? evidence.latitude : null,
            verifiedLongitude: status === "TERVERIFIKASI" ? evidence.longitude : null,
        }).returning();

        // Update tracking status
        if (status === "TERVERIFIKASI") {
            // Update allocation status; selisih yang tidak terpasang menjadi kewajiban retur
            // ke gudang dengan SLA 7 hari — tidak boleh menjadi stok cabang.
            const [allocRow] = await tx.select({
                quantity: installationAllocationsTable.quantity,
                installedQty: installationAllocationsTable.installedQty,
                returnedQty: installationAllocationsTable.returnedQty,
            }).from(installationAllocationsTable)
                .where(eq(installationAllocationsTable.id, evidence.allocationId));
            const effectiveInstalled = allocRow?.installedQty ?? allocRow?.quantity ?? 0;
            const returnObligation = Math.max(0, (allocRow?.quantity ?? 0) - effectiveInstalled - (allocRow?.returnedQty ?? 0));
            const returnDue = new Date(verification.verifiedAt.getTime() + WEEK_MS);
            await tx.update(installationAllocationsTable).set({
                status: "VERIFIED",
                returnDueAt: returnObligation > 0 ? returnDue : null,
            }).where(eq(installationAllocationsTable.id, evidence.allocationId));

            if (returnObligation > 0) {
                await tx.insert(materialTrackingEventsTable).values({
                    trackingId: tracking.id,
                    eventType: "RETURN_OBLIGATION_CREATED",
                    userId: req.session.userId,
                    metadata: {
                        allocationId: evidence.allocationId,
                        quantity: allocRow?.quantity ?? 0,
                        installedQty: effectiveInstalled,
                        returnObligationQty: returnObligation,
                        returnDueAt: returnDue.toISOString(),
                        slaDays: 7,
                    },
                });
            }
        } else {
            // Baca jumlah terpasang SEBELUM alokasi direset; kalau dibaca setelahnya,
            // installedQty sudah null dan rollback salah mengembalikan seluruh quantity.
            const [allocItem] = await tx
                .select({
                    itemId: stockOutItemsTable.itemId,
                    quantity: installationAllocationsTable.quantity,
                    installedQty: installationAllocationsTable.installedQty,
                })
                .from(installationAllocationsTable)
                .innerJoin(materialTrackingTable, eq(installationAllocationsTable.trackingId, materialTrackingTable.id))
                .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
                .where(eq(installationAllocationsTable.id, evidence.allocationId));

            await tx.update(installationAllocationsTable).set({
                status: "REJECTED",
                installedQty: null,
                returnDueAt: null,
                overdueNotifiedAt: null,
            }).where(eq(installationAllocationsTable.id, evidence.allocationId));

            if (allocItem && allocItem.itemId) {
                // Rollback hanya unit yang dilaporkan terpasang; selisihnya tidak pernah keluar dari stok.
                const qtyRollback = Number(allocItem.installedQty ?? allocItem.quantity);
                await moveStock(tx, {
                    branchId: tracking.branchId,
                    itemId: allocItem.itemId,
                    movementType: "REJECTION_ROLLBACK",
                    direction: "in",
                    quantity: qtyRollback,
                    referenceType: "verification",
                    referenceId: verification.id,
                    referenceNo: tracking.uuid,
                    userId: req.session.userId,
                    notes: `Rollback stok cabang akibat verifikasi pemasangan ditolak SPI (${notes || "Tidak memenuhi standar"})`,
                });
            }
        }

        const members = await syncPoint(tx, tracking.transactionItemId, evidence.allocationId,
            status === "TERVERIFIKASI" ? "verify" : "reject", req.session.userId, verification.verifiedAt);
        await tx.insert(materialTrackingEventsTable).values(members.map(trackingId => ({
            trackingId,
            eventType: status === "TERVERIFIKASI" ? "VERIFIED" : "REJECTED",
            userId: req.session.userId,
            metadata: {
                evidenceId: evidence.id,
                allocationId: evidence.allocationId,
                verificationId: verification.id,
                notes,
            },
        })));
    });

    res.json({ message: status === "TERVERIFIKASI" ? "Evidence terverifikasi" : "Evidence ditolak" });
});

// ─── GIS ENDPOINT — VERIFIED EVIDENCE ONLY (Section 16, 36) ───
router.get("/gis/material-locations", async (req, res, next): Promise<void> => {
    // Akses: sesi login (SPI/ADMIN, atau CABANG terbatas cabangnya sendiri), atau klien QGIS desktop dengan token rahasia dari env GIS_FEED_TOKEN.
    const feedToken = process.env.GIS_FEED_TOKEN;
    const suppliedToken = String(req.headers["x-gis-token"] ?? req.query.token ?? "");
    const isQgisAccess = Boolean(feedToken && feedToken.length >= 16 && suppliedToken && safeEqual(suppliedToken, feedToken));

    let branchScope: number | null = null;
    if (!isQgisAccess) {
        if (!req.session?.userId) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }
        const role = String(req.session.userRole ?? "").toUpperCase();
        if (role === "CABANG" && req.session.branchId) {
            // Operator cabang (PWA) hanya menerima titik pemasangan cabangnya sendiri.
            branchScope = Number(req.session.branchId);
        } else if (!["SPI", "ADMIN"].includes(role)) {
            res.status(403).json({ error: "Forbidden" });
            return;
        }
    }

    // The field map also shows the branch's own pending submissions. QGIS stays verified-only.
    const branchMap = !isQgisAccess && req.query.view === "branch" &&
        (branchScope !== null || req.session.userRole === "ADMIN");
    const compact = branchMap || req.query.view === "map";
    const locations = await db
        .select({
            evidenceId: installationEvidenceTable.id,
            evidenceUuid: installationEvidenceTable.uuid,
            status: installationEvidenceTable.status,
            allocationId: installationAllocationsTable.id,
            ...(!compact && {
                photoUrl: installationEvidenceTable.photoUrl,
                photoBeforeUrl: installationEvidenceTable.photoBeforeUrl,
                photoAfterUrl: installationEvidenceTable.photoAfterUrl,
            }),
            latitude: installationEvidenceTable.latitude,
            longitude: installationEvidenceTable.longitude,
            gpsAccuracy: installationEvidenceTable.gpsAccuracy,
            allocationQuantity: installedUnits,
            plannedLatitude: installationAllocationsTable.plannedLatitude,
            plannedLongitude: installationAllocationsTable.plannedLongitude,
            itemName: itemsTable.name,
            itemCode: itemsTable.code,
            referenceNo: stockOutTable.referenceNo,
            branchId: branchesTable.id,
            branchName: branchesTable.name,
            verifiedAt: materialVerificationsTable.verifiedAt,
            verifiedLatitude: materialVerificationsTable.verifiedLatitude,
            verifiedLongitude: materialVerificationsTable.verifiedLongitude,
            locationMismatch: installationEvidenceTable.locationMismatch,
            locationDeviationMeters: installationEvidenceTable.locationDeviationMeters,
            detectedDistrict: installationEvidenceTable.detectedDistrict,
            targetDistrict: installationEvidenceTable.targetDistrict,
            isCrossDistrict: installationEvidenceTable.isCrossDistrict,
            crossDistrictNotes: installationEvidenceTable.crossDistrictNotes,
            categoryName: categoriesTable.name,
            technicianNames: installationEvidenceTable.technicianNames,
            capturedByName: usersTable.fullName,
            clientCaptureTime: installationEvidenceTable.clientCaptureTime,
            evidenceCreatedAt: installationEvidenceTable.createdAt,
        })
        .from(installationEvidenceTable)
        .innerJoin(installationAllocationsTable, eq(installationEvidenceTable.allocationId, installationAllocationsTable.id))
        .innerJoin(materialTrackingTable, eq(installationEvidenceTable.trackingId, materialTrackingTable.id))
        .innerJoin(branchesTable, eq(materialTrackingTable.branchId, branchesTable.id))
        .innerJoin(stockOutItemsTable, eq(materialTrackingTable.transactionItemId, stockOutItemsTable.id))
        .innerJoin(itemsTable, eq(stockOutItemsTable.itemId, itemsTable.id))
        .innerJoin(stockOutTable, eq(stockOutItemsTable.stockOutId, stockOutTable.id))
        .leftJoin(categoriesTable, eq(itemsTable.categoryId, categoriesTable.id))
        .leftJoin(usersTable, eq(installationEvidenceTable.capturedBy, usersTable.id))
        .leftJoin(materialVerificationsTable, and(
            eq(materialVerificationsTable.evidenceId, installationEvidenceTable.id),
            eq(materialVerificationsTable.status, "TERVERIFIKASI")
        ))
        .where(and(
            branchMap ? activeEvidence : eq(installationEvidenceTable.status, "TERVERIFIKASI"),
            eq(installationEvidenceTable.branchId, materialTrackingTable.branchId),
            branchScope === null ? undefined : eq(materialTrackingTable.branchId, branchScope),
            validEvidenceGps,
            sql`${installedUnits} > 0`,
        ));

    // Convert to GeoJSON FeatureCollection
    const features = locations.map(loc => ({
        type: "Feature" as const,
        geometry: {
            type: "Point" as const,
            coordinates: [parseFloat(String(loc.longitude)), parseFloat(String(loc.latitude))],
        },
        properties: {
            evidenceId: loc.evidenceId,
            evidenceUuid: loc.evidenceUuid,
            ...(compact && { allocationId: loc.allocationId }),
            status: loc.status,
            photoUrl: loc.photoUrl,
            photoBeforeUrl: loc.photoBeforeUrl,
            photoAfterUrl: loc.photoAfterUrl,
            itemName: loc.itemName,
            itemCode: loc.itemCode,
            categoryName: loc.categoryName,
            quantity: loc.allocationQuantity,
            referenceNo: loc.referenceNo,
            branchId: loc.branchId,
            branchName: loc.branchName,
            verifiedAt: loc.verifiedAt,
            installedAt: loc.clientCaptureTime || loc.evidenceCreatedAt,
            clientCaptureTime: loc.clientCaptureTime,
            technicianNames: loc.technicianNames,
            capturedByName: loc.capturedByName,
            gpsAccuracy: loc.gpsAccuracy ? parseFloat(String(loc.gpsAccuracy)) : null,
            locationMismatch: Boolean(loc.locationMismatch),
            deviationMeters: loc.locationDeviationMeters ? parseFloat(String(loc.locationDeviationMeters)) : null,
            detectedDistrict: loc.detectedDistrict,
            targetDistrict: loc.targetDistrict,
            isCrossDistrict: Boolean(loc.isCrossDistrict),
            crossDistrictNotes: loc.crossDistrictNotes,
            plannedCoordinates: (loc.plannedLongitude && loc.plannedLatitude)
                ? [parseFloat(String(loc.plannedLongitude)), parseFloat(String(loc.plannedLatitude))] as [number, number]
                : null,
        },
    }));

    res.json({
        type: "FeatureCollection",
        features,
    });
});

export default router;
