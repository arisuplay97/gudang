import { pgTable, text, serial, timestamp, integer, index } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { branchesTable } from "./branches";
import { departmentsTable } from "./departments";
import { usersTable } from "./users";

// Master ATK (Alat Tulis Kantor) — terpisah dari material pipa/aksesoris.
export const atkItemsTable = pgTable("atk_items", {
    id: serial("id").primaryKey(),
    code: text("code").notNull().unique(),
    name: text("name").notNull(),
    unit: text("unit").notNull().default("pcs"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Surat Penerimaan ATK — bukti serah terima ATK ke cabang / bidang.
export const atkReceiptsTable = pgTable("atk_receipts", {
    id: serial("id").primaryKey(),
    referenceNo: text("reference_no").notNull().unique(),
    branchId: integer("branch_id").references(() => branchesTable.id),
    departmentId: integer("department_id").references(() => departmentsTable.id),
    recipientName: text("recipient_name").notNull(),
    notes: text("notes"),
    createdBy: integer("created_by").references(() => usersTable.id),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
    index("idx_atk_receipt_branch").on(table.branchId),
    index("idx_atk_receipt_created").on(table.createdAt),
]);

export const atkReceiptItemsTable = pgTable("atk_receipt_items", {
    id: serial("id").primaryKey(),
    receiptId: integer("receipt_id").notNull().references(() => atkReceiptsTable.id),
    atkItemId: integer("atk_item_id").notNull().references(() => atkItemsTable.id),
    quantity: integer("quantity").notNull(),
}, (table) => [
    index("idx_atk_receipt_items_receipt").on(table.receiptId),
]);

export const insertAtkItemSchema = createInsertSchema(atkItemsTable).omit({ id: true, createdAt: true });
export type AtkItem = typeof atkItemsTable.$inferSelect;
export type AtkReceipt = typeof atkReceiptsTable.$inferSelect;
export type AtkReceiptItem = typeof atkReceiptItemsTable.$inferSelect;
export type InsertAtkItem = z.infer<typeof insertAtkItemSchema>;
