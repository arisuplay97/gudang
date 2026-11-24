// @ts-nocheck
import bcrypt from "bcryptjs";
import { type Request, type Response, type NextFunction } from "express";

declare module "express-session" {
  interface SessionData {
    userId: number;
    userRole: string; // GUDANG | CABANG | SPI | ADMIN
    username: string;
    branchId?: number | null;
  }
}

export const BCRYPT_COST = 12;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 72; // batas efektif bcrypt

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_COST);
}

export function needsRehash(hash: string): boolean {
  try {
    return bcrypt.getRounds(hash) < BCRYPT_COST;
  } catch {
    return true;
  }
}

/** Mengembalikan pesan error bila password tidak memenuhi kebijakan, atau null bila valid. */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string") return "Password wajib diisi.";
  if (password.length < PASSWORD_MIN_LENGTH) return `Password minimal ${PASSWORD_MIN_LENGTH} karakter.`;
  if (Buffer.byteLength(password, "utf8") > PASSWORD_MAX_LENGTH) return `Password maksimal ${PASSWORD_MAX_LENGTH} karakter.`;
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return "Password harus mengandung huruf dan angka.";
  return null;
}

export async function comparePassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  if (!req.session.userId) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}

export function requireRole(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.session.userId) {
      res.status(401).json({ error: "Unauthorized" });
      return;
    }
    const currentRole = (req.session.userRole ?? "").toUpperCase();
    const allowedRoles = roles.map(r => r.toUpperCase());
    if (!allowedRoles.includes(currentRole)) {
      res.status(403).json({ error: "Forbidden" });
      return;
    }
    next();
  };
}
