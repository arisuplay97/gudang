// @ts-nocheck
/**
 * Notifications API — Section 7
 * Computes alerts from existing data: overdue tracking, low stock, pending verifications, SLA warnings
 */
import { Router, type IRouter } from "express";
import { eq, sql, and } from "drizzle-orm";
import {
    db,
    materialTrackingTable,
    installationEvidenceTable,
    installationAllocationsTable,
} from "@workspace/db";
import { requireAuth } from "../lib/auth";
import { loadProgress } from "../lib/installation";

const router: IRouter = Router();

router.get("/notifications", requireAuth, async (req, res): Promise<void> => {
    const notifications: any[] = [];

    try {
        const { userRole, branchId } = req.session;
        const isBranch = userRole === "CABANG";
        if (isBranch && !branchId) {
            res.json([]);
            return;
        }
        const units = await loadProgress(db, isBranch ? eq(materialTrackingTable.branchId, branchId) : undefined);
        const timing = { overdue: 0, soon: 0, waiting: 0 };
        for (const unit of units) {
            if (unit.slaStatus === "OVERDUE") timing.overdue += unit.waitingQuantity;
            else if (unit.slaStatus === "WARNING" || unit.slaStatus === "KRITIS") timing.soon += unit.waitingQuantity;
            else timing.waiting += unit.waitingQuantity;
        }
        if (isBranch && timing.waiting > 0) {
            notifications.push({
                id: "installation-waiting", category: "Batas waktu",
                title: `${timing.waiting} unit belum dipasang`,
                description: "Wajib dipasang dalam 7 hari sejak diterima cabang.",
                severity: "info", href: "/cabang/pemasangan",
            });
        }
        if (timing.overdue > 0) {
            notifications.push({
                id: "sla-overdue",
                category: "Batas waktu",
                title: `${timing.overdue} unit terlambat dipasang`,
                description: isBranch ? "Segera pasang dan kirim bukti. Sudah lebih dari 7 hari sejak diterima." : "Pelacakan belum selesai saat batas waktu terlewati.",
                severity: "critical",
                href: isBranch ? "/cabang/pemasangan" : "/cabang/tracking",
            });
        }

        if (timing.soon > 0) {
            notifications.push({
                id: "sla-warning",
                category: "Batas waktu",
                title: `${timing.soon} unit mendekati batas pemasangan`,
                description: isBranch ? "Sisa waktu pemasangan paling lama 2 hari." : "Batas pelacakan tersisa paling lama 2 hari.",
                severity: "warning",
                href: isBranch ? "/cabang/pemasangan" : "/cabang/tracking",
            });
        }

        // 4. Selisih pemasangan wajib retur (SLA 7 hari sejak verifikasi SPI)
        const retConds: any[] = [
            eq(installationAllocationsTable.status, "VERIFIED"),
            sql`${installationAllocationsTable.quantity} - COALESCE(${installationAllocationsTable.installedQty}, ${installationAllocationsTable.quantity}) - ${installationAllocationsTable.returnedQty} > 0`,
        ];
        // Cabang hanya melihat kewajiban retur cabangnya sendiri.
        if (isBranch) {
            retConds.push(sql`${installationAllocationsTable.trackingId} IN (SELECT id FROM material_tracking WHERE branch_id = ${branchId})`);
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
        let remainingUnits = 0;
        for (const o of obligations) {
            const due = o.dueAt ? new Date(o.dueAt as any).getTime() : null;
            if (due === null) { remainingUnits += Number(o.qty); continue; }
            const daysLeft = Math.ceil((due - nowMs) / 86_400_000);
            if (due < nowMs) overdueUnits += Number(o.qty);
            else if (daysLeft <= 2) soonUnits += Number(o.qty);
            else remainingUnits += Number(o.qty);
        }
        if (isBranch && remainingUnits > 0) {
            notifications.push({
                id: "return-waiting", category: "RETUR",
                title: `${remainingUnits} unit wajib diretur`,
                description: "Kembalikan ke gudang dalam 7 hari setelah verifikasi SPI.",
                severity: "info", href: "/transaksi/retur",
            });
        }
        if (overdueUnits > 0) {
            notifications.push({
                id: "return-overdue",
                category: "RETUR",
                title: `${overdueUnits} unit terlambat dikembalikan`,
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
                description: "Kembalikan sisa material ke gudang dalam 2 hari atau kurang.",
                severity: "warning",
                href: "/transaksi/retur",
            });
        }

        if (userRole !== "ADMIN" && userRole !== "SPI") {
            res.json(notifications);
            return;
        }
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
                description: "Bukti pemasangan menunggu pemeriksaan SPI.",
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
