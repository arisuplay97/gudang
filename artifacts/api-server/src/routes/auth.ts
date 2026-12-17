// @ts-nocheck
import { Router, type IRouter } from "express";
import { eq, sql } from "drizzle-orm";
import { db, usersTable, branchesTable } from "@workspace/db";
import { LoginBody } from "@workspace/api-zod";
import { hashPassword, comparePassword, needsRehash, requireAuth } from "../lib/auth";
import { clientIp, rateLimitHit, rateLimitPeek, rateLimitReset } from "../lib/security";

const router: IRouter = Router();

const LOGIN_WINDOW_SEC = 15 * 60;
const MAX_FAILS_PER_USER_IP = 5;
const MAX_FAILS_PER_USER = 20;
const MAX_FAILS_PER_IP = 50;
// Hash tiruan agar waktu respons sama saat username tidak terdaftar (anti enumerasi user).
const DUMMY_HASH = "$2b$12$rWeLvvuhTh2kqReHz3yoheRWiKDvok6s8zkrU6wdo8M79E1gCK1Yq";

function tooManyAttempts(res, retryAfterSec: number): void {
  const minutes = Math.max(1, Math.ceil(retryAfterSec / 60));
  res.setHeader("Retry-After", String(retryAfterSec));
  res.status(429).json({
    error: `Terlalu banyak percobaan login. Coba lagi dalam ${minutes} menit.`,
    retryAfterSeconds: retryAfterSec,
  });
}

router.post("/auth/login", async (req, res): Promise<void> => {
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success || parsed.data.username.length > 100 || parsed.data.password.length > 200) {
    res.status(400).json({ error: "Username dan password wajib diisi" });
    return;
  }

  const username = parsed.data.username.trim().toLowerCase();
  const { password } = parsed.data;
  const ip = clientIp(req);
  const keys = {
    userIp: `login:user-ip:${username}:${ip}`,
    user: `login:user:${username}`,
    ip: `login:ip:${ip}`,
  };

  const [byUserIp, byUser, byIp] = await Promise.all([
    rateLimitPeek(keys.userIp),
    rateLimitPeek(keys.user),
    rateLimitPeek(keys.ip),
  ]);
  if (byUserIp.hits >= MAX_FAILS_PER_USER_IP) return tooManyAttempts(res, byUserIp.retryAfterSec);
  if (byUser.hits >= MAX_FAILS_PER_USER) return tooManyAttempts(res, byUser.retryAfterSec);
  if (byIp.hits >= MAX_FAILS_PER_IP) return tooManyAttempts(res, byIp.retryAfterSec);

  const [user] = await db.select().from(usersTable).where(sql`LOWER(${usersTable.username}) = ${username}`);
  const valid = await comparePassword(password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !user.isActive || !valid) {
    const [hit] = await Promise.all([
      rateLimitHit(keys.userIp, LOGIN_WINDOW_SEC),
      rateLimitHit(keys.user, LOGIN_WINDOW_SEC),
      rateLimitHit(keys.ip, LOGIN_WINDOW_SEC),
    ]);
    req.log?.warn({ username, ip }, "Login gagal");
    if (hit.hits >= MAX_FAILS_PER_USER_IP) return tooManyAttempts(res, hit.retryAfterSec);
    res.status(401).json({
      error: "Username atau password salah",
      attemptsLeft: MAX_FAILS_PER_USER_IP - hit.hits,
    });
    return;
  }

  await rateLimitReset(keys.userIp);
  if (needsRehash(user.passwordHash)) {
    await db.update(usersTable).set({ passwordHash: await hashPassword(password) }).where(eq(usersTable.id, user.id));
  }

  // Buat ID sesi baru saat login untuk mencegah session fixation.
  req.session.regenerate((regenErr) => {
    if (regenErr) {
      req.log?.error({ err: regenErr }, "Session regenerate error");
      res.status(500).json({ error: "Gagal membuat sesi" });
      return;
    }
    req.session.userId = user.id;
    req.session.userRole = user.role;
    req.session.username = user.username;
    req.session.branchId = user.branchId;

    req.session.save(async (err) => {
      if (err) {
        req.log?.error({ err }, "Session save error");
        res.status(500).json({ error: "Gagal menyimpan sesi" });
        return;
      }
      let branchName = null;
      if (user.branchId) {
        const [b] = await db.select().from(branchesTable).where(eq(branchesTable.id, user.branchId));
        branchName = b?.name ?? null;
      }
      res.json({
        user: {
          id: user.id,
          username: user.username,
          fullName: user.fullName,
          email: user.email,
          role: user.role,
          branchId: user.branchId,
          branchName: branchName,
          isActive: user.isActive,
          createdAt: user.createdAt.toISOString(),
        },
        message: "Login berhasil",
      });
    });
  });
});

router.post("/auth/logout", (req, res): void => {
  req.session.destroy(() => {
    res.clearCookie("sigaplek.sid");
    res.json({ message: "Logout berhasil" });
  });
});

router.get("/auth/me", requireAuth, async (req, res): Promise<void> => {
  const [user] = await db.select().from(usersTable).where(eq(usersTable.id, req.session.userId!));
  if (!user || !user.isActive) {
    req.session.destroy(() => {
      res.clearCookie("sigaplek.sid");
      res.status(401).json({ error: "Unauthorized" });
    });
    return;
  }
  let branchName = null;
  if (user.branchId) {
    const [b] = await db.select().from(branchesTable).where(eq(branchesTable.id, user.branchId));
    branchName = b?.name ?? null;
  }
  res.json({
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    branchId: user.branchId,
    branchName: branchName,
    isActive: user.isActive,
    createdAt: user.createdAt.toISOString(),
  });
});

export default router;
