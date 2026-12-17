import { randomInt } from "node:crypto";
import { Router, type IRouter, type Request } from "express";
import { eq, and, or, ilike, sql, desc, gte, lt, inArray, type SQL } from "drizzle-orm";
import {
    db,
    atkItemsTable,
    atkReceiptsTable,
    atkReceiptItemsTable,
    branchesTable,
    departmentsTable,
    usersTable,
    auditLogsTable,
} from "@workspace/db";
import { requireRole } from "../lib/auth";

const router: IRouter = Router();
router.use("/atk", requireRole("ADMIN", "GUDANG"));

function positiveInt(value: unknown) {
    return (typeof value === "number" || typeof value === "string") &&
        /^[1-9]\d{0,9}$/.test(String(value)) && Number(value) <= 2147483647;
}

const dayMs = 86_400_000;
const localDate = sql`${atkReceiptsTable.createdAt} at time zone 'Asia/Makassar'`;

function receiptFilter({ from, to, destination, itemId }: Request["query"]) {
    const conditions: SQL[] = [];
    if (itemId !== undefined) {
        const ids = Array.isArray(itemId) ? itemId : [itemId];
        if (!ids.length || !ids.every(positiveInt)) return null;
        conditions.push(inArray(atkReceiptItemsTable.atkItemId, [...new Set(ids.map(Number))]));
    }
    if (destination !== undefined) {
        if (typeof destination !== "string") return null;
        const [type, id, extra] = destination.split(":");
        if (extra !== undefined || !positiveInt(id) || (type !== "branch" && type !== "department")) return null;
        conditions.push(eq(type === "branch" ? atkReceiptsTable.branchId : atkReceiptsTable.departmentId, Number(id)));
    }
    if (from === undefined && to === undefined) return { conditions, days: 0 };
    const valid = (date: unknown): date is string => typeof date === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(Date.parse(date)) &&
        new Date(date).toISOString().slice(0, 10) === date;
    if (!valid(from) || !valid(to)) return null;
    const days = (Date.parse(to) - Date.parse(from)) / dayMs + 1;
    if (days < 1 || days > 366) return null;
    conditions.push(gte(atkReceiptsTable.createdAt, new Date(`${from}T00:00:00+08:00`)),
        lt(atkReceiptsTable.createdAt, new Date(Date.parse(`${to}T00:00:00+08:00`) + dayMs)));
    return { conditions, days };
}

// ─── MASTER ATK ───
router.get("/atk/items", async (_req, res): Promise<void> => {
    const rows = await db.select().from(atkItemsTable).orderBy(atkItemsTable.name);
    res.json(rows);
});

router.post("/atk/items", async (req, res): Promise<void> => {
    const { name, unit = "pcs" } = req.body || {};
    if (typeof name !== "string" || !name.trim() || name.trim().length > 150 ||
        typeof unit !== "string" || !unit.trim() || unit.trim().length > 24) {
        res.status(400).json({ error: "Isi nama dan satuan ATK yang valid." });
        return;
    }
    const row = await db.transaction(async tx => {
        const [item] = await tx.insert(atkItemsTable).values({
            code: `ATK-${randomInt(10000000, 100000000)}`, name: name.trim(), unit: unit.trim().toLocaleLowerCase("id"),
        }).returning();
        await tx.insert(auditLogsTable).values({
            entityType: "atk_items", entityId: item.id, action: "create",
            description: `Tambah ATK ${item.name}`,
            userId: req.session.userId, username: req.session.username,
        });
        return item;
    });
    res.status(201).json(row);
});

router.delete("/atk/items/:id", async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!positiveInt(id)) { res.status(400).json({ error: "ID tidak valid" }); return; }
    const [{ count }] = await db.select({ count: sql<number>`count(*)` })
        .from(atkReceiptItemsTable).where(eq(atkReceiptItemsTable.atkItemId, id));
    if (Number(count) > 0) {
        res.status(409).json({ error: "ATK sudah dipakai di surat penerimaan — tidak bisa dihapus" });
        return;
    }
    await db.delete(atkItemsTable).where(eq(atkItemsTable.id, id));
    res.json({ ok: true });
});

// ─── SURAT PENERIMAAN ATK ───
router.get("/atk/receipts", async (req, res): Promise<void> => {
    const page = Math.max(1, parseInt(req.query.page as string) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit as string) || 20));
    const offset = (page - 1) * limit;
    const { search, month } = req.query;

    const range = receiptFilter(req.query);
    if (!range) { res.status(400).json({ error: "Periode, barang, atau tujuan tidak valid." }); return; }
    const { conditions } = range;
    if (typeof search === "string" && search.trim()) {
        const phrase = `%${search.trim().slice(0, 150).replace(/[\\%_]/g, "\\$&")}%`;
        conditions.push(or(ilike(atkReceiptsTable.referenceNo, phrase), ilike(atkReceiptsTable.recipientName, phrase))!);
    }
    if (typeof month === "string" && /^\d{4}-\d{2}$/.test(month)) {
        conditions.push(sql`to_char(${localDate}, 'YYYY-MM') = ${month}`);
    }
    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const matchReceipt = eq(atkReceiptItemsTable.receiptId, atkReceiptsTable.id);
    const [{ count }] = await db.select({ count: sql<number>`count(distinct ${atkReceiptsTable.id})` })
        .from(atkReceiptsTable).innerJoin(atkReceiptItemsTable, matchReceipt).where(whereClause);

    const rows = await db
        .select({
            id: atkReceiptsTable.id,
            referenceNo: atkReceiptsTable.referenceNo,
            branchId: atkReceiptsTable.branchId,
            branchName: branchesTable.name,
            departmentId: atkReceiptsTable.departmentId,
            departmentName: departmentsTable.name,
            recipientName: atkReceiptsTable.recipientName,
            notes: atkReceiptsTable.notes,
            createdByName: usersTable.fullName,
            createdAt: atkReceiptsTable.createdAt,
            totalQty: sql`sum(${atkReceiptItemsTable.quantity})`.mapWith(Number),
            itemCount: sql`count(distinct ${atkReceiptItemsTable.atkItemId})`.mapWith(Number),
            lines: sql`json_agg(json_build_object(
                'itemName', ${atkItemsTable.name}, 'unit', ${atkItemsTable.unit},
                'quantity', ${atkReceiptItemsTable.quantity}
            ) order by ${atkReceiptItemsTable.id})`,
        })
        .from(atkReceiptsTable)
        .innerJoin(atkReceiptItemsTable, matchReceipt)
        .innerJoin(atkItemsTable, eq(atkItemsTable.id, atkReceiptItemsTable.atkItemId))
        .leftJoin(branchesTable, eq(atkReceiptsTable.branchId, branchesTable.id))
        .leftJoin(departmentsTable, eq(atkReceiptsTable.departmentId, departmentsTable.id))
        .leftJoin(usersTable, eq(atkReceiptsTable.createdBy, usersTable.id))
        .where(whereClause)
        .groupBy(atkReceiptsTable.id, branchesTable.id, departmentsTable.id, usersTable.id)
        .orderBy(desc(atkReceiptsTable.createdAt), desc(atkReceiptsTable.id))
        .limit(limit)
        .offset(offset);

    res.json({ data: rows, total: Number(count), page, limit });
});

router.get("/atk/receipts/:id", async (req, res): Promise<void> => {
    const id = Number(req.params.id);
    if (!positiveInt(id)) { res.status(400).json({ error: "ID tidak valid" }); return; }
    const [header] = await db
        .select({
            id: atkReceiptsTable.id,
            referenceNo: atkReceiptsTable.referenceNo,
            branchName: branchesTable.name,
            departmentName: departmentsTable.name,
            recipientName: atkReceiptsTable.recipientName,
            notes: atkReceiptsTable.notes,
            createdByName: usersTable.fullName,
            createdAt: atkReceiptsTable.createdAt,
        })
        .from(atkReceiptsTable)
        .leftJoin(branchesTable, eq(atkReceiptsTable.branchId, branchesTable.id))
        .leftJoin(departmentsTable, eq(atkReceiptsTable.departmentId, departmentsTable.id))
        .leftJoin(usersTable, eq(atkReceiptsTable.createdBy, usersTable.id))
        .where(eq(atkReceiptsTable.id, id));
    if (!header) { res.status(404).json({ error: "Surat penerimaan tidak ditemukan" }); return; }
    const items = await db
        .select({
            id: atkReceiptItemsTable.id,
            atkItemId: atkReceiptItemsTable.atkItemId,
            itemName: atkItemsTable.name,
            itemCode: atkItemsTable.code,
            unit: atkItemsTable.unit,
            quantity: atkReceiptItemsTable.quantity,
        })
        .from(atkReceiptItemsTable)
        .innerJoin(atkItemsTable, eq(atkReceiptItemsTable.atkItemId, atkItemsTable.id))
        .where(eq(atkReceiptItemsTable.receiptId, id)).orderBy(atkReceiptItemsTable.id);
    res.json({ ...header, items });
});

router.post("/atk/receipts", async (req, res): Promise<void> => {
    const { branchId, departmentId, recipientName, notes, items } = req.body || {};
    if (typeof recipientName !== "string" || !recipientName.trim() || recipientName.trim().length > 150 ||
        (notes != null && (typeof notes !== "string" || notes.length > 500))) {
        res.status(400).json({ error: "Nama penerima wajib diisi (maks. 150 karakter), catatan maks. 500 karakter." });
        return;
    }
    if ((branchId == null) === (departmentId == null) || !positiveInt(branchId ?? departmentId)) {
        res.status(400).json({ error: "Pilih cabang atau bidang penerima" });
        return;
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 200) {
        res.status(400).json({ error: "Masukkan 1–200 jenis ATK." });
        return;
    }
    for (const it of items) {
        if (!positiveInt(it?.atkItemId) || !positiveInt(it?.quantity)) {
            res.status(400).json({ error: "Item atau jumlah tidak valid" });
            return;
        }
    }

    const ids = items.map(it => Number(it.atkItemId));
    if (new Set(ids).size !== ids.length) {
        res.status(400).json({ error: "Gabungkan jumlah untuk jenis ATK yang sama." });
        return;
    }
    const receipt = await db.transaction(async tx => {
        const destination = branchId ? branchesTable : departmentsTable;
        const [target] = await tx.select({ id: destination.id }).from(destination)
            .where(eq(destination.id, Number(branchId ?? departmentId))).for("key share");
        const available = await tx.select({ id: atkItemsTable.id }).from(atkItemsTable)
            .where(inArray(atkItemsTable.id, ids)).for("key share");
        if (!target || available.length !== ids.length) return null;
        const date = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Makassar" }).replaceAll("-", "");
        const [header] = await tx.insert(atkReceiptsTable).values({
            referenceNo: `SP-ATK-${date}-${randomInt(100000, 1000000)}`,
            branchId: branchId ? target.id : null, departmentId: departmentId ? target.id : null,
            recipientName: recipientName.trim(), notes: notes?.trim() || null, createdBy: req.session.userId,
        }).returning({ id: atkReceiptsTable.id, referenceNo: atkReceiptsTable.referenceNo });
        await tx.insert(atkReceiptItemsTable).values(items.map(it => ({
            receiptId: header.id, atkItemId: Number(it.atkItemId), quantity: Number(it.quantity),
        })));
        await tx.insert(auditLogsTable).values({
            entityType: "atk_receipts", entityId: header.id, action: "create",
            description: `Surat penerimaan ATK ${header.referenceNo}`,
            userId: req.session.userId, username: req.session.username,
        });
        return header;
    });
    if (!receipt) { res.status(400).json({ error: "Penerima atau jenis ATK tidak ditemukan." }); return; }
    res.status(201).json(receipt);
});

router.get("/atk/recap", async (req, res): Promise<void> => {
    const range = receiptFilter(req.query);
    if (!range?.days) { res.status(400).json({ error: "Pilih periode hingga 366 hari, barang, dan tujuan yang valid." }); return; }
    const interval = range.days === 1 ? "hour" : range.days > 62 ? "month" : "day";
    const bucket = interval === "hour" ? "HH24" : interval === "month" ? "YYYY-MM" : "YYYY-MM-DD";
    const filtered = req.query.itemId !== undefined;
    // Count each receipt once per group, even when the same letter lists multiple items.
    const { rows } = await db.execute<{
        period: string | null; itemCode: string | null; itemName: string | null; unit: string | null;
        destination: string | null; receiver: string | null; kind: string | null;
        receipt: number | null; referenceNo: string | null; createdAt: Date | null; recipientName: string | null;
        totalQty: number; receiptCount: number;
    }>(sql`
        with lines as (
            select ${atkReceiptsTable.id} as receipt, to_char(${localDate}, ${bucket}) as period,
                ${atkReceiptsTable.referenceNo} as "referenceNo", ${atkReceiptsTable.createdAt} as "createdAt",
                ${atkReceiptsTable.recipientName} as "recipientName",
                ${atkItemsTable.code} as "itemCode", ${atkItemsTable.name} as "itemName", ${atkItemsTable.unit} as unit,
                case when ${atkReceiptsTable.branchId} is not null then 'branch:' || ${atkReceiptsTable.branchId}
                    else 'department:' || ${atkReceiptsTable.departmentId} end as destination,
                coalesce(${branchesTable.name}, ${departmentsTable.name}) as receiver,
                case when ${atkReceiptsTable.branchId} is not null then 'Cabang' else 'Bidang' end as kind,
                ${atkReceiptItemsTable.quantity} as quantity
            from ${atkReceiptsTable}
            join ${atkReceiptItemsTable} on ${atkReceiptItemsTable.receiptId} = ${atkReceiptsTable.id}
            join ${atkItemsTable} on ${atkItemsTable.id} = ${atkReceiptItemsTable.atkItemId}
            left join ${branchesTable} on ${branchesTable.id} = ${atkReceiptsTable.branchId}
            left join ${departmentsTable} on ${departmentsTable.id} = ${atkReceiptsTable.departmentId}
            where ${and(...range.conditions)}
        )
        select period, "itemCode", "itemName", unit, destination, receiver, kind,
            ${filtered ? sql`receipt, "referenceNo", "createdAt", "recipientName",` : sql``}
            coalesce(sum(quantity), 0)::float8 as "totalQty", count(distinct receipt)::int as "receiptCount"
        from lines group by grouping sets (
            (), (period), (period, unit), ("itemCode", "itemName", unit), (destination, receiver, kind),
            (destination, receiver, kind, "itemCode", "itemName", unit)
            ${filtered ? sql`, (receipt, "referenceNo", "createdAt", "recipientName", period, destination, receiver, kind, "itemCode", "itemName", unit)` : sql``}
        ) order by ${filtered ? sql`"createdAt", receipt,` : sql``} "totalQty" desc, "itemName", receiver
    `);
    const total = rows.find(r => !r.period && !r.itemCode && !r.destination)!;
    res.json({
        interval, totalQty: total.totalQty, receiptCount: total.receiptCount,
        timeline: rows.filter(r => r.period && !r.unit)
            .map(({ period, receiptCount, totalQty }) => ({ period, receiptCount, totalQty }))
            .sort((a, b) => a.period!.localeCompare(b.period!)),
        periodUnits: rows.filter(r => r.period && r.unit && !r.receipt).map(({ period, unit, totalQty }) =>
            ({ period, unit, totalQty })),
        items: rows.filter(r => r.itemCode && !r.destination)
            .map(({ itemCode, itemName, unit, totalQty, receiptCount }) => ({ itemCode, itemName, unit, totalQty, receiptCount })),
        receivers: rows.filter(r => r.destination && !r.itemCode)
            .map(({ destination, receiver, kind, totalQty, receiptCount }) => ({ destination, receiver, kind, totalQty, receiptCount }))
            .sort((a, b) => b.receiptCount - a.receiptCount || a.receiver!.localeCompare(b.receiver!, "id")),
        breakdown: rows.filter(r => r.itemCode && r.destination && !r.receipt)
            .map(({ destination, receiver, kind, itemCode, itemName, unit, totalQty, receiptCount }) =>
                ({ destination, receiver, kind, itemCode, itemName, unit, totalQty, receiptCount })),
        receiptLines: filtered ? rows.filter(r => r.receipt).map(r => ({
            id: r.receipt, referenceNo: r.referenceNo, createdAt: r.createdAt, recipientName: r.recipientName,
            destination: r.destination, period: r.period, receiver: r.receiver, kind: r.kind,
            itemCode: r.itemCode, itemName: r.itemName, unit: r.unit, quantity: r.totalQty,
        })) : undefined,
    });
});

// ─── STATISTIK ───
router.get("/atk/stats", async (_req, res): Promise<void> => {
    const currentMonth = sql`date_trunc('month', now() at time zone 'Asia/Makassar')`;

    const [monthRow] = await db.select({
        totalQty: sql<number>`coalesce(sum(${atkReceiptItemsTable.quantity}),0)`,
        receiptCount: sql<number>`count(distinct ${atkReceiptItemsTable.receiptId})`,
        itemCount: sql`count(distinct ${atkReceiptItemsTable.atkItemId})`.mapWith(Number),
    })
        .from(atkReceiptItemsTable)
        .innerJoin(atkReceiptsTable, eq(atkReceiptItemsTable.receiptId, atkReceiptsTable.id))
        .where(sql`date_trunc('month', ${localDate}) = ${currentMonth}`);

    const ranking = db
        .select({
            itemCode: atkItemsTable.code,
            itemName: atkItemsTable.name,
            unit: atkItemsTable.unit,
            totalQty: sql`sum(${atkReceiptItemsTable.quantity})`.mapWith(Number).as("total_qty"),
            rank: sql`row_number() over (partition by ${atkItemsTable.unit}
                order by sum(${atkReceiptItemsTable.quantity}) desc, ${atkItemsTable.name}, ${atkItemsTable.id})`.as("position"),
        })
        .from(atkReceiptItemsTable)
        .innerJoin(atkItemsTable, eq(atkReceiptItemsTable.atkItemId, atkItemsTable.id))
        .groupBy(atkItemsTable.id)
        .as("ranking");
    const topItems = await db.select({
        itemCode: ranking.itemCode, itemName: ranking.itemName, unit: ranking.unit, totalQty: ranking.totalQty,
    }).from(ranking).where(sql`${ranking.rank} <= 8`).orderBy(desc(ranking.totalQty), ranking.itemName);

    const topReceivers = await db
        .select({
            destination: sql<string>`case when ${atkReceiptsTable.branchId} is not null then 'branch:' || ${atkReceiptsTable.branchId}
                else 'department:' || ${atkReceiptsTable.departmentId} end`,
            receiver: sql<string>`coalesce(${branchesTable.name}, ${departmentsTable.name})`,
            kind: sql<string>`case when ${atkReceiptsTable.branchId} is not null then 'Cabang' else 'Bidang' end`,
            itemCount: sql`count(distinct ${atkReceiptItemsTable.atkItemId})`.mapWith(Number),
            receiptCount: sql<number>`count(distinct ${atkReceiptsTable.id})`,
        })
        .from(atkReceiptItemsTable)
        .innerJoin(atkReceiptsTable, eq(atkReceiptItemsTable.receiptId, atkReceiptsTable.id))
        .leftJoin(branchesTable, eq(atkReceiptsTable.branchId, branchesTable.id))
        .leftJoin(departmentsTable, eq(atkReceiptsTable.departmentId, departmentsTable.id))
        .groupBy(branchesTable.name, departmentsTable.name, atkReceiptsTable.branchId, atkReceiptsTable.departmentId)
        .orderBy(desc(sql`count(distinct ${atkReceiptsTable.id})`), branchesTable.name, departmentsTable.name)
        .limit(8);

    // Tren 6 bulan terakhir
    const trend = await db
        .select({
            month: sql<string>`to_char(${localDate}, 'YYYY-MM')`,
            totalQty: sql<number>`coalesce(sum(${atkReceiptItemsTable.quantity}),0)`,
        })
        .from(atkReceiptItemsTable)
        .innerJoin(atkReceiptsTable, eq(atkReceiptItemsTable.receiptId, atkReceiptsTable.id))
        .where(sql`${localDate} >= ${currentMonth} - interval '5 months' and ${localDate} <= now() at time zone 'Asia/Makassar'`)
        .groupBy(sql`to_char(${localDate}, 'YYYY-MM')`)
        .orderBy(sql`to_char(${localDate}, 'YYYY-MM')`);

    res.json({
        thisMonth: { totalQty: Number(monthRow.totalQty), receiptCount: Number(monthRow.receiptCount), itemCount: monthRow.itemCount },
        topItems,
        topReceivers: topReceivers.map(r => ({ ...r, receiptCount: Number(r.receiptCount) })),
        trend: trend.map(r => ({ ...r, totalQty: Number(r.totalQty) })),
    });
});

export default router;
