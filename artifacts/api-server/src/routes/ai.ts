// @ts-nocheck
import { Router, type IRouter } from "express";
import crypto from "crypto";
import net from "net";
import dns from "dns/promises";
import { requireAuth, requireRole } from "../lib/auth";
import { rateLimit } from "../lib/security";
import { and, eq, sql } from "drizzle-orm";
import {
  pool, db, branchStocksTable as stocks, returnsTable, installationEvidenceTable as evidence,
  installationAllocationsTable as allocations, materialTrackingTable as tracking, branchesTable, usersTable,
} from "@workspace/db";
import { activeEvidence, availableStock, installationMismatch, installedUnits, reservedForReturn, returnScope } from "../lib/installation";
import { technicianReport } from "../lib/installation-state";

const router: IRouter = Router();

/* ── AES-256-GCM Encryption / Decryption Utilities ── */
const ENCRYPTION_SECRET =
  process.env.ENCRYPTION_KEY ||
  process.env.SESSION_SECRET ||
  (process.env.NODE_ENV === "production" ? "" : "dev-only-ai-encryption-secret");
if (!ENCRYPTION_SECRET) {
  console.error("ENCRYPTION_KEY / SESSION_SECRET belum disetel: kunci API AI tidak dapat disimpan.");
}
const ENCRYPTION_KEY = crypto.createHash("sha256").update(ENCRYPTION_SECRET).digest();

/**
 * Encrypts sensitive text using AES-256-GCM.
 * Output format: enc:v1:<iv_hex>:<auth_tag_hex>:<cipher_hex>
 */
export function encryptSecret(plainText: string): string {
  if (!plainText || typeof plainText !== "string") return "";
  if (!ENCRYPTION_SECRET) throw new Error("ENCRYPTION_KEY belum disetel di server");
  const iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv("aes-256-gcm", ENCRYPTION_KEY, iv);
  let encrypted = cipher.update(plainText, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");
  return `enc:v1:${iv.toString("hex")}:${authTag}:${encrypted}`;
}

/**
 * Decrypts AES-256-GCM ciphertext.
 * Gracefully handles legacy plain text for backward compatibility.
 */
export function decryptSecret(cipherText: string): string {
  if (!cipherText || typeof cipherText !== "string") return "";
  if (!ENCRYPTION_SECRET) return "";
  if (!cipherText.startsWith("enc:v1:")) {
    // Legacy plain text fallback
    return cipherText;
  }
  try {
    const parts = cipherText.split(":");
    if (parts.length !== 5) return "";
    const [, , ivHex, authTagHex, encryptedHex] = parts;
    const iv = Buffer.from(ivHex, "hex");
    const authTag = Buffer.from(authTagHex, "hex");
    const decipher = crypto.createDecipheriv("aes-256-gcm", ENCRYPTION_KEY, iv);
    decipher.setAuthTag(authTag);
    let decrypted = decipher.update(encryptedHex, "hex", "utf8");
    decrypted += decipher.final("utf8");
    return decrypted;
  } catch (err) {
    console.error("Gagal mendekripsi secret AI:", err?.message || err);
    return "";
  }
}

// Ensure system_settings table exists
async function ensureSettingsTable() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS system_settings (
        key VARCHAR(100) PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
        updated_by INTEGER
      );
    `);
  } catch (err) {
    console.error("ensureSettingsTable error:", err?.message || err);
  }
}
async function readAiSettings() {
  try {
    const result = await pool.query("SELECT value, updated_at, updated_by FROM system_settings WHERE key = 'ai_config'");
    return result.rows[0];
  } catch (err: any) {
    if (err.code === "42P01") return undefined;
    throw err;
  }
}

function maskKey(key: string): string {
  return key.length > 8 ? `${key.slice(0, 4)}••••••••${key.slice(-4)}` : "••••••••";
}

function isPrivateAddress(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 || a === 10 || a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = ip.toLowerCase();
  if (v6.startsWith("::ffff:")) return isPrivateAddress(v6.slice(7));
  return v6 === "::" || v6 === "::1" || v6.startsWith("fc") || v6.startsWith("fd") || v6.startsWith("fe8") || v6.startsWith("fe9") || v6.startsWith("fea") || v6.startsWith("feb");
}

/**
 * Validasi tujuan request keluar (anti SSRF). Host yang dikonfigurasi ADMIN dipercaya
 * (mis. Ollama lokal); host lain wajib HTTPS dan tidak boleh mengarah ke jaringan internal.
 */
async function assertSafeUpstream(rawUrl: string, trustedOrigin?: string): Promise<URL> {
  let url: URL;
  try {
    url = new URL(String(rawUrl));
  } catch {
    throw new UpstreamError(400, "URL endpoint AI tidak valid.");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new UpstreamError(400, "URL endpoint AI tidak valid.");
  }
  if (trustedOrigin && url.origin === trustedOrigin) return url;
  if (url.protocol !== "https:") throw new UpstreamError(400, "Endpoint AI harus memakai HTTPS.");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = net.isIP(host) ? [{ address: host }] : await dns.lookup(host, { all: true }).catch(() => []);
  if (addresses.length === 0 || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UpstreamError(400, "Endpoint AI tidak diizinkan.");
  }
  return url;
}

class UpstreamError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function originOf(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}

const UPSTREAM_TIMEOUT_MS = 60_000;
const aiLimiter = rateLimit({ name: "ai", max: 30, windowSec: 60, by: (req) => String(req.session.userId) });

function resolveEndpoint(baseUrl?: string, provider?: string): string {
  if (provider === "gemini") return "";
  if (provider === "claude" && !baseUrl?.trim()) return "https://api.anthropic.com/v1/messages";
  if (provider === "deepseek" && !baseUrl?.trim()) return "https://api.deepseek.com/v1/chat/completions";
  if (provider === "ollama" && !baseUrl?.trim()) return "http://localhost:11434/v1/chat/completions";

  let clean = (baseUrl || "").trim().replace(/\/+$/, "");
  if (!clean) {
    return "https://api.openai.com/v1/chat/completions";
  }
  if (clean.endsWith("/chat/completions")) {
    return clean;
  }
  if (clean.endsWith("/v1") || clean.endsWith("/v1beta")) {
    return `${clean}/chat/completions`;
  }
  return `${clean}/v1/chat/completions`;
}

/**
 * GET /ai/config & /api/ai/config
 * Retrieves system-wide AI configuration from PostgreSQL system_settings.
 * Only the settings editor creates the table. Reads also work before the first save.
 */
router.get(["/ai/config", "/api/ai/config"], requireAuth, async (req, res): Promise<void> => {
  try {
    const settings = await readAiSettings();
    const rawConfig = settings?.value;
    if (!rawConfig) {
      res.json({ config: null });
      return;
    }

    const isAdmin = (req.session.userRole || "").toUpperCase() === "ADMIN";
    const plainApiKey = decryptSecret(rawConfig.apiKey);
    // Kunci API tidak pernah dikirim utuh ke browser, termasuk untuk ADMIN.
    const config = {
      ...rawConfig,
      apiKey: plainApiKey ? maskKey(plainApiKey) : "",
      hasApiKey: Boolean(plainApiKey),
      customBaseUrl: isAdmin ? rawConfig.customBaseUrl : "",
    };

    res.json({
      config,
      updatedAt: settings.updated_at,
      updatedBy: settings.updated_by,
    });
  } catch (err: any) {
    console.error("Failed to fetch AI config:", err);
    res.status(500).json({ error: "Gagal memuat konfigurasi AI dari server." });
  }
});

/**
 * POST /ai/config & /api/ai/config
 * Saves system-wide AI configuration into database with AES-256-GCM encryption at-rest.
 * RESTRICTED: Admin only.
 */
router.post(["/ai/config", "/api/ai/config"], requireAuth, requireRole("ADMIN"), async (req, res): Promise<void> => {
  try {
    await ensureSettingsTable();
    const { provider, model, apiKey, customBaseUrl, customProviderName, temperature } = req.body;
    if (!provider || !model) {
      res.status(400).json({ error: "Provider dan Model wajib diisi." });
      return;
    }
    if (customBaseUrl && String(customBaseUrl).trim()) {
      const parsedBase = originOf(String(customBaseUrl).trim());
      if (!parsedBase || !/^https?:/.test(parsedBase)) {
        res.status(400).json({ error: "Base URL harus berupa alamat http(s) yang valid." });
        return;
      }
    }

    // Check existing config to preserve key if masked or unchanged
    const existingRes = await pool.query("SELECT value FROM system_settings WHERE key = 'ai_config'");
    const existing = existingRes.rows[0]?.value || {};

    let finalEncryptedKey = existing.apiKey || "";

    if (typeof apiKey === "string" && apiKey.trim().length > 0) {
      if (!apiKey.includes("••••")) {
        // New API key provided -> encrypt with AES-256-GCM before saving to database
        finalEncryptedKey = encryptSecret(apiKey.trim());
      }
      // If contains ••••, keep existing encrypted key untouched
    } else if (apiKey === "") {
      finalEncryptedKey = "";
    }

    const newConfig = {
      provider: String(provider).trim(),
      model: String(model).trim(),
      apiKey: finalEncryptedKey, // Stored as AES-256-GCM ciphertext in PostgreSQL
      customBaseUrl: customBaseUrl ? String(customBaseUrl).trim() : "",
      customProviderName: customProviderName ? String(customProviderName).trim() : "",
      temperature: typeof temperature === "number" ? temperature : 0.3,
    };

    await pool.query(
      `INSERT INTO system_settings (key, value, updated_at, updated_by)
       VALUES ('ai_config', $1, NOW(), $2)
       ON CONFLICT (key) DO UPDATE
       SET value = EXCLUDED.value,
           updated_at = NOW(),
           updated_by = EXCLUDED.updated_by`,
      [JSON.stringify(newConfig), req.session.userId]
    );

    res.json({
      success: true,
      message: "Konfigurasi AI berhasil disimpan di database server dan terenkripsi AES-256-GCM.",
      config: {
        ...newConfig,
        apiKey: finalEncryptedKey ? maskKey(decryptSecret(finalEncryptedKey)) : "",
        hasApiKey: !!finalEncryptedKey,
      },
    });
  } catch (err: any) {
    console.error("Failed to save encrypted AI config:", err);
    res.status(500).json({ error: "Gagal menyimpan konfigurasi AI ke database." });
  }
});

/**
 * POST /ai/chat & /api/ai/chat
 * Server-side AI completion using centrally configured, encrypted AI key.
 * Available to authenticated users without requiring client to hold raw API keys.
 */
/**
 * Konteks data TIARA dirakit di server dengan kueri READ-ONLY saja.
 * TIARA tidak pernah menerima kemampuan menulis: tidak ada function/tool-calling,
 * tidak ada mutasi DB; AI hanya membaca ringkasan data ini lalu menjawab teks.
 */
export async function buildServerContext(role: string, branchId: number | null): Promise<string> {
  const branch = role === "CABANG" ? branchId : null;
  if (role === "CABANG" && !branch) return "Akun belum terhubung ke cabang. Data cabang tidak tersedia.";
  const branchFilter = branch ? sql`and mt.branch_id = ${branch}` : sql``;
  try {
    const [records, stockByBranch, obligations, recentTx, returRecent] = await Promise.all([
      db.select({
        branchId: evidence.branchId, branchName: branchesTable.name, status: evidence.status,
        technicianNames: evidence.technicianNames, capturedByName: usersTable.fullName,
        quantity: installedUnits, mismatch: installationMismatch,
      }).from(evidence)
        .innerJoin(allocations, eq(allocations.id, evidence.allocationId))
        .innerJoin(tracking, and(eq(tracking.id, evidence.trackingId), eq(evidence.branchId, tracking.branchId)))
        .innerJoin(branchesTable, eq(branchesTable.id, evidence.branchId))
        .leftJoin(usersTable, eq(usersTable.id, evidence.capturedBy))
        .where(and(activeEvidence, branch ? eq(evidence.branchId, branch) : undefined)),
      db.execute(sql`SELECT b.name AS cabang, sum(${stocks.quantity}) AS fisik,
          sum(${reservedForReturn}) AS cadangan, sum(${availableStock}) AS tersedia
          FROM ${stocks} JOIN branches b ON b.id = ${stocks.branchId}
          ${branch ? sql`where b.id = ${branch}` : sql``} GROUP BY b.id ORDER BY b.name`),
      db.execute(sql`SELECT ia.quantity - COALESCE(ia.installed_qty, ia.quantity) - ia.returned_qty AS sisa,
               ia.return_due_at
          FROM installation_allocations ia
          JOIN material_tracking mt ON mt.id = ia.tracking_id
          WHERE ia.status='VERIFIED'
            AND ia.quantity - COALESCE(ia.installed_qty, ia.quantity) - ia.returned_qty > 0 ${branchFilter}`),
      db.execute(sql`SELECT reference_no, status FROM stock_out
          ${branch ? sql`where destination_branch_id = ${branch}` : sql``} ORDER BY created_at DESC LIMIT 5`),
      db.execute(sql`SELECT reference_no FROM ${returnsTable}
          ${branch ? sql`where ${returnScope(branch)}` : sql``} ORDER BY created_at DESC LIMIT 5`),
    ]);

    const nowMs = Date.now();
    let returLewat = 0, returAktif = 0;
    for (const r of obligations.rows) {
      returAktif += Number(r.sisa);
      if (r.return_due_at && new Date(r.return_due_at).getTime() < nowMs) returLewat += Number(r.sisa);
    }
    const { summary, leaderboard } = technicianReport(records);
    const pending = records.filter(r => r.status === "PENDING").length;
    const verified = records.reduce((n, r) => n + (r.status === "TERVERIFIKASI" ? r.quantity : 0), 0);
    const mismatch = records.filter(r => r.mismatch).length;
    return [
      "[RINGKASAN DATA SISTEM (read-only, dirakit server)]",
      `Terpasang: ${summary.totalUnitsInstalled} unit di ${summary.totalInstallations} titik, termasuk ${verified} unit terverifikasi SPI. Bukti menunggu verifikasi: ${pending}; Titik deviasi GIS: ${mismatch}.`,
      `Stok per cabang: ${stockByBranch.rows.map(r => `${r.cabang}: fisik ${r.fisik}, cadangan retur ${r.cadangan}, tersedia untuk dipasang ${r.tersedia}`).join("; ") || "belum ada data"}.`,
      `Selisih pemasangan wajib dikembalikan ke gudang dalam 7 hari setelah verifikasi SPI: ${returAktif} unit belum dikembalikan, ${returLewat} unit telat.`,
      `Teknisi teratas (jangan jumlahkan pekerjaan tim): ${leaderboard.slice(0, 5).map(r => `${r.name} (${r.branchName}): ${r.totalUnits} unit, ${r.count} titik, ${r.verifiedCount} titik terverifikasi`).join("; ") || "belum ada data"}.`,
      `Distribusi terbaru: ${recentTx.rows.map(r => `${r.reference_no} (${r.status})`).join(", ") || "-"}.`,
      `Retur terbaru: ${returRecent.rows.map(r => r.reference_no).join(", ") || "-"}.`,
      "Pasang dalam 7 hari sejak diterima cabang. Cadangan retur termasuk selisih yang menunggu verifikasi SPI dan tidak boleh dipakai untuk pemasangan baru.",
    ].join("\n");
  } catch (err: any) {
    console.error("buildServerContext error:", err?.message);
    return "";
  }
}

router.post(["/ai/chat", "/api/ai/chat"], requireAuth, aiLimiter, async (req, res): Promise<void> => {
  try {
    const { prompt, context, system } = req.body;
    if (!prompt || typeof prompt !== "string") {
      res.status(400).json({ error: "Prompt pengguna wajib diisi." });
      return;
    }
    if (prompt.length > 8_000 || String(context ?? "").length > 60_000 || String(system ?? "").length > 8_000) {
      res.status(413).json({ error: "Pesan terlalu panjang." });
      return;
    }

    // Konteks data selalu dirakit server (read-only). Konteks kiriman browser tidak dipercaya
    // sebagai sumber data, hanya disambung sebagai tambahan jika ada.
    const serverContext = await buildServerContext(
      String(req.session.userRole || "").toUpperCase(),
      req.session.branchId ? Number(req.session.branchId) : null,
    );
    const mergedContext = serverContext + (context ? `\n\n[ konteks tambahan dari pengguna ]\n${context}` : "");

    // Retrieve active AI config from system_settings
    const config = (await readAiSettings())?.value;

    if (!config) {
      res.status(400).json({ error: "Konfigurasi AI belum disetel oleh Administrator pada sistem." });
      return;
    }

    // Decrypt the API key in memory
    const apiKey = decryptSecret(config.apiKey);

    if (!apiKey && config.provider !== "ollama" && !(config.provider === "custom" && config.customBaseUrl)) {
      res.status(400).json({ error: "Kunci API belum diisi atau gagal didekripsi." });
      return;
    }

    const { provider, model, customBaseUrl, temperature } = config;
    const actionLinks = [
      { label: "Inspeksi Peta GIS", href: "/spi/gis", icon: "map" },
      { label: "Verifikasi Berkas SPI", href: "/spi/verifikasi", icon: "audit" },
    ];

    if (provider === "gemini") {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [
              {
                role: "user",
                parts: [
                  {
                    text: `${system || "Anda adalah TIARA AI, Asisten Ahli Audit, Distribusi & Pengawasan Lapangan."}\n\nKonteks Data Lapangan:\n${mergedContext}\n\nPertanyaan Pengguna: ${prompt}`,
                  },
                ],
              },
            ],
            generationConfig: {
              temperature: temperature ?? 0.3,
              maxOutputTokens: 1500,
            },
          }),
        }
      );

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `Google Gemini HTTP ${response.status}`);
      }

      const data = await response.json();
      const content = data?.candidates?.[0]?.content?.parts?.[0]?.text || "Tidak ada respon teks dari model.";
      res.json({ content, actionLinks, isLocalEngine: false });
      return;
    }

    if (provider === "claude" && !customBaseUrl) {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          system: `${system || "Anda adalah TIARA AI, Asisten Ahli Audit, Distribusi & Pengawasan Lapangan."}\n\nKonteks Data Lapangan:\n${mergedContext}`,
          messages: [{ role: "user", content: prompt }],
        }),
      });

      if (!response.ok) {
        const errData = await response.json().catch(() => ({}));
        throw new Error(errData?.error?.message || `Anthropic Claude HTTP ${response.status}`);
      }

      const data = await response.json();
      const content = data?.content?.[0]?.text || "Tidak ada respon teks dari model.";
      res.json({ content, actionLinks, isLocalEngine: false });
      return;
    }

    // OpenAI, DeepSeek, Ollama, Custom OpenAI-Compatible
    const endpoint = resolveEndpoint(customBaseUrl, provider);
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers["Authorization"] = `Bearer ${apiKey}`;
    }

    // Endpoint ini disetel ADMIN, jadi origin-nya dipercaya; redirect ditolak agar kunci API tidak ikut terbawa.
    await assertSafeUpstream(endpoint, originOf(endpoint));
    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      body: JSON.stringify({
        model,
        messages: [
          {
            role: "system",
            content: `${system || "Anda adalah TIARA AI, Asisten Ahli Audit, Distribusi & Pengawasan Lapangan."}\n\nKonteks Data Lapangan:\n${mergedContext}`,
          },
          { role: "user", content: prompt },
        ],
        temperature: temperature ?? 0.3,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(errData?.error?.message || errData?.message || `HTTP ${response.status}`);
    }

    const data = await response.json();
    const content = data?.choices?.[0]?.message?.content || "Tidak ada respon teks dari model.";
    res.json({ content, actionLinks, isLocalEngine: false });
  } catch (err: any) {
    if (err instanceof UpstreamError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("AI Completion Error:", err?.message || err);
    res.status(502).json({ error: "Gagal menghasilkan jawaban dari model AI. Periksa konfigurasi AI di server." });
  }
});

/**
 * POST /ai/proxy-chat & /api/ai/proxy-chat (legacy/custom direct messages proxy)
 */
router.post(["/ai/proxy-chat", "/api/ai/proxy-chat"], requireAuth, aiLimiter, async (req, res): Promise<void> => {
  try {
    const { endpoint, model, messages, temperature } = req.body;
    let { apiKey } = req.body;
    if (!endpoint || !model || !Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: "Parameter wajib tidak lengkap (endpoint, model, messages)" });
      return;
    }
    if (messages.length > 50 || JSON.stringify(messages).length > 100_000 || String(model).length > 200) {
      res.status(413).json({ error: "Pesan terlalu panjang." });
      return;
    }

    const configRes = await pool.query("SELECT value FROM system_settings WHERE key = 'ai_config'");
    const config = configRes.rows[0]?.value;
    const configuredOrigin = config ? originOf(resolveEndpoint(config.customBaseUrl, config.provider)) : undefined;

    const target = await assertSafeUpstream(endpoint, configuredOrigin);

    // Kunci API milik server hanya dikirim ke endpoint yang disetel ADMIN, tidak ke URL kiriman klien.
    const clientKey = typeof apiKey === "string" && apiKey.trim() && !apiKey.includes("••••") ? apiKey.trim() : "";
    apiKey = clientKey;
    if (!clientKey && config?.apiKey && configuredOrigin && target.origin === configuredOrigin) {
      apiKey = decryptSecret(config.apiKey);
    }

    const headers: Record<string, string> = {
      "Content-Type": "application/json",
    };
    if (apiKey) {
      headers["Authorization"] = `Bearer ${apiKey}`;
    }

    const upstreamRes = await fetch(target, {
      method: "POST",
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      body: JSON.stringify({
        model: String(model),
        messages: messages.map((m: any) => ({ role: String(m?.role ?? "user"), content: String(m?.content ?? "") })),
        temperature: typeof temperature === "number" ? temperature : 0.3,
      }),
    });

    const data = await upstreamRes.json().catch(() => ({}));
    if (!upstreamRes.ok) {
      const upstreamMessage = data?.error?.message || data?.message;
      res.status(502).json({
        error: typeof upstreamMessage === "string" ? upstreamMessage.slice(0, 300) : `Penyedia AI menolak permintaan (HTTP ${upstreamRes.status})`,
      });
      return;
    }

    res.json({ choices: [{ message: { content: data?.choices?.[0]?.message?.content ?? "" } }] });
  } catch (err: any) {
    if (err instanceof UpstreamError) {
      res.status(err.status).json({ error: err.message });
      return;
    }
    console.error("AI Proxy Error:", err?.message || err);
    res.status(502).json({ error: "Gagal menghubungi endpoint AI dari server." });
  }
});

export default router;
