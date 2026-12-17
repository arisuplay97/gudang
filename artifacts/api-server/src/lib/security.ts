// @ts-nocheck
import crypto from "crypto";
import { type Request, type Response, type NextFunction } from "express";
import { pool } from "@workspace/db";

const isProd = process.env.NODE_ENV === "production";

/* ── Session secret ── */
export function resolveSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 16) return secret;
  if (isProd) {
    console.error(
      "SESSION_SECRET belum disetel (minimal 16 karakter). Memakai secret acak sementara; semua sesi akan hilang setiap server restart.",
    );
    return crypto.randomBytes(48).toString("hex");
  }
  return secret || "dev-only-session-secret";
}

/* ── Origin allow-list (CORS + CSRF) ── */
const extraOrigins = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

export function isAllowedOrigin(origin: string | undefined, req: Request): boolean {
  if (!origin) return true;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  const requestHost = String(req.headers["x-forwarded-host"] ?? req.headers.host ?? "").split(",")[0].trim();
  if (requestHost && url.host === requestHost) return true;
  if (extraOrigins.includes(url.origin)) return true;
  if (!isProd && ["localhost", "127.0.0.1"].includes(url.hostname)) return true;
  return false;
}

export function corsOptionsDelegate(req: Request, callback: (err: Error | null, options?: any) => void): void {
  const origin = req.headers.origin as string | undefined;
  callback(null, { origin: Boolean(origin) && isAllowedOrigin(origin, req), credentials: true });
}

/** Tolak request yang mengubah data bila datang dari origin lain (CSRF). */
export function csrfOriginGuard(req: Request, res: Response, next: NextFunction): void {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const origin = req.headers.origin as string | undefined;
  if (origin && !isAllowedOrigin(origin, req)) {
    res.status(403).json({ error: "Origin tidak diizinkan" });
    return;
  }
  const site = req.headers["sec-fetch-site"];
  if (!origin && site === "cross-site") {
    res.status(403).json({ error: "Origin tidak diizinkan" });
    return;
  }
  next();
}

export function securityHeaders(_req: Request, res: Response, next: NextFunction): void {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Cache-Control", "no-store");
  if (isProd) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
}

/* ── Rate limiter berbasis PostgreSQL (aman untuk serverless) ── */
export function clientIp(req: Request): string {
  return String(req.ip || req.socket?.remoteAddress || "unknown");
}

type Bucket = { hits: number; retryAfterSec: number };

export async function rateLimitPeek(key: string): Promise<Bucket> {
  const { rows } = await pool.query(
    `SELECT hits, GREATEST(0, CEIL(EXTRACT(EPOCH FROM (reset_at - NOW()))))::int AS retry
       FROM rate_limits WHERE key = $1 AND reset_at > NOW()`,
    [key],
  );
  return { hits: rows[0]?.hits ?? 0, retryAfterSec: rows[0]?.retry ?? 0 };
}

export async function rateLimitHit(key: string, windowSec: number): Promise<Bucket> {
  const { rows } = await pool.query(
    `INSERT INTO rate_limits (key, hits, reset_at)
     VALUES ($1, 1, NOW() + make_interval(secs => $2))
     ON CONFLICT (key) DO UPDATE SET
       hits = CASE WHEN rate_limits.reset_at <= NOW() THEN 1 ELSE rate_limits.hits + 1 END,
       reset_at = CASE WHEN rate_limits.reset_at <= NOW() THEN NOW() + make_interval(secs => $2) ELSE rate_limits.reset_at END
     RETURNING hits, GREATEST(0, CEIL(EXTRACT(EPOCH FROM (reset_at - NOW()))))::int AS retry`,
    [key, windowSec],
  );
  if (Math.random() < 0.02) {
    pool.query(`DELETE FROM rate_limits WHERE reset_at < NOW() - INTERVAL '1 day'`).catch(() => {});
  }
  return { hits: rows[0].hits, retryAfterSec: rows[0].retry };
}

export async function rateLimitReset(key: string): Promise<void> {
  await pool.query(`DELETE FROM rate_limits WHERE key = $1`, [key]);
}

/** Middleware pembatas umum: `max` request per `windowSec` untuk tiap kunci. */
export function rateLimit(opts: { name: string; max: number; windowSec: number; by?: (req: Request) => string }) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const id = opts.by ? opts.by(req) : clientIp(req);
      const bucket = await rateLimitHit(`${opts.name}:${id}`, opts.windowSec);
      if (bucket.hits > opts.max) {
        res.setHeader("Retry-After", String(bucket.retryAfterSec));
        res.status(429).json({ error: "Terlalu banyak permintaan. Coba lagi beberapa saat." });
        return;
      }
    } catch (err) {
      console.error("Rate limit error:", err?.message || err);
    }
    next();
  };
}

/** Hapus semua sesi milik seorang user (dipakai saat nonaktif, ganti role, ganti password). */
export async function destroyUserSessions(userId: number, exceptSid?: string): Promise<void> {
  await pool.query(
    `DELETE FROM "session" WHERE (sess->>'userId')::int = $1 AND sid <> $2`,
    [userId, exceptSid ?? ""],
  );
}

export function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
