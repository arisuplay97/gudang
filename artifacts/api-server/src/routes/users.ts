// @ts-nocheck
import { Router, type IRouter } from "express";
import { eq, and, or } from "drizzle-orm";
import { db, usersTable, branchesTable, auditLogsTable } from "@workspace/db";
import { GetUserParams, UpdateUserParams, DeleteUserParams } from "@workspace/api-zod";
import { requireAuth, requireRole, hashPassword, comparePassword, validatePassword } from "../lib/auth";
import { destroyUserSessions, rateLimit } from "../lib/security";

const VALID_ROLES = ["ADMIN", "GUDANG", "CABANG", "SPI", "TEKNISI"];
const USERNAME_PATTERN = /^[a-z0-9._-]{3,50}$/;
const BRANCH_ROLES = ["CABANG", "TEKNISI"];

const router: IRouter = Router();

function formatUser(user: any) {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email ?? null,
    role: (user.role ?? "GUDANG").toUpperCase(),
    branchId: user.branchId ?? null,
    branchName: user.branchName ?? null,
    isActive: Boolean(user.isActive),
    createdAt: user.createdAt instanceof Date ? user.createdAt.toISOString() : String(user.createdAt || new Date().toISOString()),
  };
}

// ── GET /users (List all users with branch name) ──
router.get("/users", requireAuth, requireRole("ADMIN"), async (req, res): Promise<void> => {
  const users = await db
    .select({
      id: usersTable.id,
      username: usersTable.username,
      fullName: usersTable.fullName,
      email: usersTable.email,
      role: usersTable.role,
      branchId: usersTable.branchId,
      branchName: branchesTable.name,
      isActive: usersTable.isActive,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .leftJoin(branchesTable, eq(usersTable.branchId, branchesTable.id))
    .orderBy(usersTable.fullName);

  res.json(users.map(formatUser));
});

// ── GET /users/technicians (Dropdown list for installation assignment) ──
router.get("/users/technicians", requireAuth, async (req, res): Promise<void> => {
  const branchId = req.query.branchId ? parseInt(req.query.branchId as string) : req.session.branchId;
  const conditions = [eq(usersTable.isActive, true)];
  if (branchId && req.session.userRole !== "ADMIN") {
    conditions.push(or(eq(usersTable.branchId, branchId), eq(usersTable.role, "TEKNISI")));
  }
  
  const technicians = await db
    .select({
      id: usersTable.id,
      fullName: usersTable.fullName,
      username: usersTable.username,
      role: usersTable.role,
      branchId: usersTable.branchId,
      branchName: branchesTable.name,
    })
    .from(usersTable)
    .leftJoin(branchesTable, eq(usersTable.branchId, branchesTable.id))
    .where(and(...conditions))
    .orderBy(usersTable.fullName);

  res.json(technicians);
});

// ── POST /users (Create new user) ──
router.post("/users", requireAuth, requireRole("ADMIN"), async (req, res): Promise<void> => {
  const { username, password, fullName, email, role, branchId, isActive } = req.body;

  if (!username || !password || !fullName) {
    res.status(400).json({ error: "Username, password, dan nama lengkap wajib diisi." });
    return;
  }

  const cleanUsername = String(username).trim().toLowerCase();
  if (!USERNAME_PATTERN.test(cleanUsername)) {
    res.status(400).json({ error: "Username 3-50 karakter: huruf kecil, angka, titik, strip, atau garis bawah." });
    return;
  }
  const passwordError = validatePassword(password);
  if (passwordError) {
    res.status(400).json({ error: passwordError });
    return;
  }
  const normalizedRole = String(role || "GUDANG").toUpperCase();
  if (!VALID_ROLES.includes(normalizedRole)) {
    res.status(400).json({ error: "Role tidak valid." });
    return;
  }

  const existing = await db.select().from(usersTable).where(eq(usersTable.username, cleanUsername));
  if (existing.length > 0) {
    res.status(400).json({ error: "Username sudah digunakan." });
    return;
  }

  const passwordHash = await hashPassword(password);

  const [user] = await db.insert(usersTable).values({
    username: cleanUsername,
    fullName: String(fullName).trim(),
    email: email ? String(email).trim() : null,
    role: normalizedRole,
    branchId: (["CABANG", "TEKNISI"].includes(normalizedRole)) && branchId ? Number(branchId) : (branchId ? Number(branchId) : null),
    passwordHash,
    isActive: isActive !== false,
  }).returning();

  await db.insert(auditLogsTable).values({
    entityType: "user",
    entityId: user.id,
    action: "create",
    description: `User ${user.username} (${user.role}) dibuat`,
    userId: req.session.userId,
  });

  res.status(201).json(formatUser(user));
});

// ── GET /users/:id (Detail user) ──
router.get("/users/:id", requireAuth, requireRole("ADMIN"), async (req, res): Promise<void> => {
  const params = GetUserParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const [user] = await db
    .select({
      id: usersTable.id,
      username: usersTable.username,
      fullName: usersTable.fullName,
      email: usersTable.email,
      role: usersTable.role,
      branchId: usersTable.branchId,
      branchName: branchesTable.name,
      isActive: usersTable.isActive,
      createdAt: usersTable.createdAt,
    })
    .from(usersTable)
    .leftJoin(branchesTable, eq(usersTable.branchId, branchesTable.id))
    .where(eq(usersTable.id, params.data.id));

  if (!user) {
    res.status(404).json({ error: "User tidak ditemukan" });
    return;
  }
  res.json(formatUser(user));
});

// ── PATCH /users/:id (Update user by admin) ──
router.patch("/users/:id", requireAuth, requireRole("ADMIN"), async (req, res): Promise<void> => {
  const params = UpdateUserParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  const { fullName, email, role, branchId, isActive, password } = req.body;
  const updateData: Record<string, unknown> = {};
  const isSelf = Number(params.data.id) === Number(req.session.userId);

  if (role !== undefined && !VALID_ROLES.includes(String(role).toUpperCase())) {
    res.status(400).json({ error: "Role tidak valid." });
    return;
  }
  if (isSelf && ((role !== undefined && String(role).toUpperCase() !== "ADMIN") || isActive === false)) {
    res.status(400).json({ error: "Tidak dapat menurunkan role atau menonaktifkan akun yang sedang Anda gunakan." });
    return;
  }

  if (fullName !== undefined) updateData.fullName = String(fullName).trim();
  if (email !== undefined) updateData.email = email ? String(email).trim() : null;
  if (role !== undefined) {
    const normalizedRole = String(role).toUpperCase();
    updateData.role = normalizedRole;
    if (BRANCH_ROLES.includes(normalizedRole)) {
      updateData.branchId = branchId ? Number(branchId) : null;
    } else {
      updateData.branchId = null;
    }
  } else if (branchId !== undefined) {
    updateData.branchId = branchId ? Number(branchId) : null;
  }
  if (isActive !== undefined) updateData.isActive = Boolean(isActive);
  if (password && String(password).length > 0) {
    const passwordError = validatePassword(password);
    if (passwordError) {
      res.status(400).json({ error: passwordError });
      return;
    }
    updateData.passwordHash = await hashPassword(String(password));
  }
  if (Object.keys(updateData).length === 0) {
    res.status(400).json({ error: "Tidak ada data yang diubah." });
    return;
  }

  const [user] = await db.update(usersTable).set(updateData).where(eq(usersTable.id, params.data.id)).returning();
  if (!user) {
    res.status(404).json({ error: "User tidak ditemukan" });
    return;
  }

  // Sesi lama memuat role/cabang lama, jadi paksa login ulang saat hak akses atau password berubah.
  if (!isSelf && (updateData.role !== undefined || updateData.branchId !== undefined || updateData.isActive !== undefined || updateData.passwordHash)) {
    await destroyUserSessions(user.id);
  }

  await db.insert(auditLogsTable).values({
    entityType: "user",
    entityId: user.id,
    action: "update",
    description: `Data user ${user.username} diperbarui`,
    userId: req.session.userId,
  });

  res.json(formatUser(user));
});

// ── DELETE /users/:id (Delete user) ──
router.delete("/users/:id", requireAuth, requireRole("ADMIN"), async (req, res): Promise<void> => {
  const params = DeleteUserParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }

  if (Number(params.data.id) === Number(req.session.userId)) {
    res.status(400).json({ error: "Tidak dapat menghapus akun yang sedang Anda gunakan." });
    return;
  }

  try {
    const [deleted] = await db.delete(usersTable).where(eq(usersTable.id, params.data.id)).returning();
    if (!deleted) {
      res.status(404).json({ error: "User tidak ditemukan" });
      return;
    }
    await destroyUserSessions(deleted.id);
    await db.insert(auditLogsTable).values({
      entityType: "user",
      entityId: deleted.id,
      action: "delete",
      description: `User ${deleted.username} dihapus`,
      userId: req.session.userId,
    });
  } catch (err: any) {
    if (err?.code === "23503" || err?.cause?.code === "23503") {
      res.status(409).json({ error: "User sudah memiliki riwayat transaksi sehingga tidak dapat dihapus. Nonaktifkan akun ini sebagai gantinya." });
      return;
    }
    throw err;
  }
  res.sendStatus(204);
});

// ── PATCH /users/profile/me (Current user update self profile) ──
router.patch("/users/profile/me", requireAuth, async (req, res): Promise<void> => {
  const userId = req.session.userId;
  const { fullName, email } = req.body;

  if (!fullName || typeof fullName !== "string" || !fullName.trim()) {
    res.status(400).json({ error: "Nama lengkap wajib diisi." });
    return;
  }

  const [updated] = await db
    .update(usersTable)
    .set({
      fullName: fullName.trim().slice(0, 150),
      email: email ? String(email).trim().slice(0, 150) : null,
    })
    .where(eq(usersTable.id, userId))
    .returning();

  res.json(formatUser(updated));
});

// ── POST /users/change-password/me (Current user change password) ──
router.post("/users/change-password/me", requireAuth, rateLimit({ name: "change-password", max: 10, windowSec: 15 * 60, by: (req) => String(req.session.userId) }), async (req, res): Promise<void> => {
  const userId = req.session.userId;
  const { oldPassword, newPassword } = req.body;

  if (!oldPassword || !newPassword) {
    res.status(400).json({ error: "Password lama dan password baru wajib diisi." });
    return;
  }
  const passwordError = validatePassword(newPassword);
  if (passwordError) {
    res.status(400).json({ error: passwordError });
    return;
  }
  if (typeof oldPassword !== "string" || oldPassword === newPassword) {
    res.status(400).json({ error: "Password baru harus berbeda dari password lama." });
    return;
  }

  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, userId));
  if (!user) {
    res.status(404).json({ error: "User tidak ditemukan." });
    return;
  }

  const valid = await comparePassword(oldPassword, user.passwordHash);
  if (!valid) {
    res.status(400).json({ error: "Password lama yang Anda masukkan salah." });
    return;
  }

  const passwordHash = await hashPassword(newPassword);
  await db.update(usersTable).set({ passwordHash }).where(eq(usersTable.id, userId));
  await destroyUserSessions(userId, req.sessionID);
  await db.insert(auditLogsTable).values({
    entityType: "user",
    entityId: userId,
    action: "update",
    description: `User ${user.username} mengganti password`,
    userId,
  });

  res.json({ success: true, message: "Password berhasil diperbarui." });
});

export default router;
