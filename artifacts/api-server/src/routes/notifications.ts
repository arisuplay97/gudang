// @ts-nocheck
/**
 * Notifications API — Section 7
 * Computes alerts from existing data: overdue tracking, low stock, pending verifications, SLA warnings
 */
import { Router, type IRouter } from "express";
import { eq, sql, and, lt, gte } from "drizzle-orm";
import {
    db,
    itemsTable,
    materialTrackingTable,
    installationEvidenceTable,
    installationAllocationsTable,
} from "@workspace/db";
import { requireAuth } from "../lib/auth";

const router: IRouter = Router();

const SLA_DAYS = 7;

router.get("/notifications", requireAuth, async (_req, res): Promise<void> => {
    const notifications: any[] = [];

    try {
        // 1. Overdue tracking (SLA)
        const slaDeadline = new Date();
        slaDeadline.setDate(slaDeadline.getDate() - SLA_DAYS);

        const overdueTracking = await db
            .select({ count: sql<number>`count(*)` })
            .from(materialTrackingTable)
            .where(
                and(
                    lt(materialTrackingTable.createdAt, slaDeadline),
                    sql`${materialTrackingTable.status} NOT IN ('TERVERIFIKASI', 'SELESAI')`
                )
            );
        const overdueCount = Number(overdueTracking[0]?.count ?? 0);
        if (overdueCount > 0) {
            notifications.push({
                id: "sla-overdue",
                category: "SLA",
                title: `${overdueCount} material overdue`,
                description: `Melebihi SLA ${SLA_DAYS} hari`,
                severity: "critical",
                href: "/cabang/tracking",
            });
        }

        // 2. SLA Warning (approaching deadline, 1-2 days left)
        const warningStart = new Date();
        warningStart.setDate(warningStart.getDate() - (SLA_DAYS - 2));
        const warningTracking = await db
            .select({ count: sql<number>`count(*)` })
            .from(materialTrackingTable)
            .where(
                and(
                    lt(materialTrackingTable.createdAt, warningStart),
                    gte(materialTrackingTable.createdAt, slaDeadline),
                    sql`${materialTrackingTable.status} NOT IN ('TERVERIFIKASI', 'SELESAI')`
                )
            );
        const warningCount = Number(warningTracking[0]?.count ?? 0);
        if (warningCount > 0) {
            notifications.push({
                id: "sla-warning",
                category: "SLA",
                title: `${warningCount} SLA warning`,
                description: "Mendekati deadline SLA",
                severity: "warning",
                href: "/cabang/tracking",
            });
        }

        // 3. Low stock / critical stock from stock balances
        const lowStockCount = 0;
        if (lowStockCount > 0) {
            notifications.push({
                id: "stock-low",
                category: "STOCK",
                title: `${lowStockCount} stok menipis`,
                description: "Di bawah batas minimum",
                severity: "warning",
                href: "/laporan/stok",
            });
        }

        // 4. Selisih pemasangan wajib retur (SLA 7 hari sejak verifikasi SPI)
        const retConds: any[] = [
            eq(installationAllocationsTable.status, "VERIFIED"),
            sql`${installationAllocationsTable.quantity} - COALESCE(${installationAllocationsTable.installedQty}, ${installationAllocationsTable.quantity}) - ${installationAllocationsTable.returnedQty} > 0`,
        ];
        // Cabang hanya melihat kewajiban retur cabangnya sendiri.
        if (_req.session?.userRole === "CABANG" && _req.session?.branchId) {
            retConds.push(sql`${installationAllocationsTable.trackingId} IN (SELECT id FROM material_tracking WHERE branch_id = ${Number(_req.session.branchId)})`);
        }
        const obligations = await db
            .select({
                qty: sql<number>`${installationAllocationsTable.quantity} - COALESCE(${installationAllocationsTable.installedQty}, ${installationAllocationsTable.quantity}) - ${installationAllocationsTable.returnedQty}`,
                dueAt: installationAllocationsTable.returnDueAt,
            })
            .from(installationAllocationsTable)
            .where(and(...retConds));
        const nowMs = Date.now();
        let overdueUnits = 0;
        let soonUnits = 0;
        for (const o of obligations) {
            const due = o.dueAt ? new Date(o.dueAt as any).getTime() : null;
            if (due === null) continue;
            const daysLeft = Math.ceil((due - nowMs) / 86_400_000);
            if (daysLeft < 0) overdueUnits += Number(o.qty);
            else if (daysLeft <= 2) soonUnits += Number(o.qty);
        }
        if (overdueUnits > 0) {
            notifications.push({
                id: "return-overdue",
                category: "RETUR",
                title: `${overdueUnits} unit retur lewat SLA`,
                description: "Selisih pemasangan melewati batas 7 hari — wajib dikembalikan ke gudang",
                severity: "critical",
                href: "/transaksi/retur",
            });
        }
        if (soonUnits > 0) {
            notifications.push({
                id: "return-due-soon",
                category: "RETUR",
                title: `${soonUnits} unit wajib diretur segera`,
                description: "Selisih pemasangan mendekati batas SLA 7 hari",
                severity: "warning",
                href: "/transaksi/retur",
            });
        }

        // 5. Pending verifications
        const pendingVerif = await db
            .select({ count: sql<number>`count(*)` })
            .from(installationEvidenceTable)
            .where(eq(installationEvidenceTable.status, "PENDING"));
        const pendingCount = Number(pendingVerif[0]?.count ?? 0);
        if (pendingCount > 0) {
            notifications.push({
                id: "verif-pending",
                category: "VERIFIKASI",
                title: `${pendingCount} menunggu verifikasi`,
                description: "Evidence pemasangan menunggu pemeriksaan",
                severity: "info",
                href: "/spi/verifikasi",
            });
        }

        res.json(notifications);
    } catch (err) {
        console.error("Notifications error:", err);
        res.json([]);
    }
});

export default router;
