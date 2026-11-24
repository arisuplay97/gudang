// @ts-nocheck
import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import session from "express-session";
import connectPgSimple from "connect-pg-simple";
import router from "./routes/index";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";
import { corsOptionsDelegate, csrfOriginGuard, resolveSessionSecret, securityHeaders } from "./lib/security";

const PgSession = connectPgSimple(session);

// Ensure DB columns exist for Before & After evidence, Cross-District Anti-Fraud, Stock Out Items, and System Settings
pool.query(`
  CREATE TABLE IF NOT EXISTS system_settings (
    key VARCHAR(100) PRIMARY KEY,
    value JSONB NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
    updated_by INTEGER
  );
  ALTER TABLE installation_evidence ADD COLUMN IF NOT EXISTS photo_before_url TEXT;
  ALTER TABLE installation_evidence ADD COLUMN IF NOT EXISTS photo_after_url TEXT;
  ALTER TABLE installation_evidence ADD COLUMN IF NOT EXISTS photo_before_checksum TEXT;
  ALTER TABLE installation_evidence ADD COLUMN IF NOT EXISTS detected_district TEXT;
  ALTER TABLE installation_evidence ADD COLUMN IF NOT EXISTS target_district TEXT;
  ALTER TABLE installation_evidence ADD COLUMN IF NOT EXISTS is_cross_district BOOLEAN DEFAULT FALSE;
  ALTER TABLE installation_evidence ADD COLUMN IF NOT EXISTS cross_district_notes TEXT;
  ALTER TABLE stock_out_items ADD COLUMN IF NOT EXISTS received_at TIMESTAMP WITH TIME ZONE;
  ALTER TABLE stock_out_items ADD COLUMN IF NOT EXISTS received_by INTEGER;
  ALTER TABLE branch_stocks ADD COLUMN IF NOT EXISTS minimum_stock INTEGER NOT NULL DEFAULT 5;
  ALTER TABLE branch_stocks ADD COLUMN IF NOT EXISTS maximum_stock INTEGER DEFAULT 100;
  CREATE TABLE IF NOT EXISTS branch_stock_movements (
    id SERIAL PRIMARY KEY,
    branch_id INTEGER NOT NULL REFERENCES branches(id),
    item_id INTEGER NOT NULL REFERENCES items(id),
    movement_date TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW(),
    movement_type VARCHAR(50) NOT NULL,
    direction VARCHAR(10) NOT NULL,
    quantity INTEGER NOT NULL,
    balance_before INTEGER NOT NULL DEFAULT 0,
    balance_after INTEGER NOT NULL DEFAULT 0,
    reference_type VARCHAR(50),
    reference_id INTEGER,
    reference_no VARCHAR(100),
    user_id INTEGER REFERENCES users(id),
    notes TEXT,
    created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT NOW()
  );
  CREATE INDEX IF NOT EXISTS idx_bsm_branch_item ON branch_stock_movements(branch_id, item_id);
  CREATE INDEX IF NOT EXISTS idx_bsm_date ON branch_stock_movements(movement_date);
  CREATE TABLE IF NOT EXISTS "session" (
    "sid" varchar NOT NULL COLLATE "default" PRIMARY KEY,
    "sess" json NOT NULL,
    "expire" timestamp(6) NOT NULL
  );
  CREATE INDEX IF NOT EXISTS "IDX_session_expire" ON "session" ("expire");
  CREATE TABLE IF NOT EXISTS rate_limits (
    key TEXT PRIMARY KEY,
    hits INTEGER NOT NULL DEFAULT 0,
    reset_at TIMESTAMP WITH TIME ZONE NOT NULL
  );
`).catch(err => console.error("Auto migration warning:", err?.message || err));

const app = express() as any;
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(securityHeaders);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req: any) {
        return {
          id: req.id,
          method: req.method,
          url: req.url?.split("?")[0],
        };
      },
      res(res: any) {
        return {
          statusCode: res.statusCode,
        };
      },
    },
  }),
);

app.use(cors(corsOptionsDelegate));
app.use(csrfOriginGuard);
app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

app.use(
  session({
    // Tabel "session" dibuat oleh migrasi di atas; createTableIfMissing gagal di hasil bundle
    // karena connect-pg-simple mencari table.sql di samping file bundle.
    store: new PgSession({ pool, tableName: "session" }),
    name: "sigaplek.sid",
    secret: resolveSessionSecret(),
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 8 * 60 * 60 * 1000,
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
    },
  }),
);

app.use("/api", router);

app.use("/api", (_req: express.Request, res: express.Response) => {
  res.status(404).json({ error: "Endpoint tidak ditemukan" });
});

app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = Number(err?.status || err?.statusCode) || 500;
  if (status >= 500) {
    // Detail error (pesan driver, kode PG, stack) hanya dicatat di log server.
    logger.error({ err, path: req.path }, "Unhandled error");
    res.status(500).json({ error: "Terjadi kesalahan pada server. Silakan coba lagi." });
    return;
  }
  const message = err?.type === "entity.too.large" ? "Ukuran data terlalu besar" : status === 400 ? "Format permintaan tidak valid" : "Permintaan ditolak";
  res.status(status).json({ error: message });
});

export default app;
