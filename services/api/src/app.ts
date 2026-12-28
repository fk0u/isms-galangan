import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import fs from "node:fs";
import { registerRelations } from "./routes/relations.js";
import { DOCS_CSP, registerApiDocs } from "./routes/apiDocs.js";
import path from "node:path";
import { createRequire } from "node:module";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import { loadEnv } from "./env.js";
import { fail, ok, registerErrorHandler } from "./envelope.js";
import { createRateLimiter, getClientIp, getWriteRateKey, isSeedImportRequest } from "./rateLimit.js";
import { branchOfUser, bumpTokenVersion, comparePassword, hashPassword, requireAuth, SEED_ACCOUNTS, signToken } from "./auth.js";
import { getAuditErrorCount, requestIp, writeAudit } from "./audit.js";
import { exec, q } from "./db.js";
import { requireManageUsers } from "./rbac.js";
import { permissionsFor } from "./policy.js";
import { moduleAccessFor } from "./moduleAccess.js";
import { registerRbacRoutes } from "./routes/rbac.js";
import { registerInvoiceConfigRoutes } from "./routes/invoiceConfig.js";
import { registerClosingRoutes } from "./routes/closing.js";
import { COLLECTIONS, registerCrud } from "./routes/crud.js";
import { registerAuditRoutes } from "./routes/audit.js";
import { registerFileRoutes } from "./routes/files.js";
import { registerOcrRoutes } from "./routes/ocr.js";
import { registerWbsRoutes } from "./routes/wbs.js";
import { registerAdminRoutes } from "./routes/admin.js";
import { registerUserRoutes } from "./routes/users.js";
import { registerPdfRoutes } from "./routes/pdf.js";
import { registerBoqDocRoutes } from "./routes/boqDocs.js";
import { registerMaterialRequestRoutes } from "./routes/materialRequests.js";
import { registerServiceApprovalRoutes } from "./routes/serviceApproval.js";
import { registerPoFulfillmentRoutes } from "./routes/poFulfillment.js";
import { registerDemoSwitchRoutes } from "./routes/demoSwitch.js";
import { registerInventoryIssueRoutes } from "./routes/inventoryIssue.js";
import { registerInventoryAdditionalRoutes } from "./routes/inventoryAdditional.js";
import { registerPublicLeaveRoutes } from "./routes/publicLeave.js";
import { registerAttendanceIngestRoutes } from "./routes/attendanceIngest.js";
import { registerAdmsRoutes } from "./routes/adms.js";
import { registerFkwebRoutes } from "./routes/fkweb.js";
import { registerAttendanceDeviceRoutes } from "./routes/attendanceDevices.js";
import { registerReadModelRoutes } from "./routes/readModels.js";
import { registerEventRoutes } from "./routes/events.js";
import { registerChangeOrderRoutes } from "./routes/changeOrders.js";

const LoginSchema = z.object({
  username: z.string().min(1),
  // Max only (no min beyond 1): caps bcrypt input to prevent CPU-DoS via huge payloads.
  password: z.string().min(1).max(72),
});

interface UserRow {
  id: string;
  username: string;
  pass_hash: string;
  name: string;
  role: string;
  email: string;
  is_active: number | null;
  employee_id?: string | null;
  token_version?: number | null;
}

const LOGIN_LIMIT = 20;
const LOGIN_WINDOW_MS = 60_000;
const WRITE_LIMIT = 300;
const WRITE_WINDOW_MS = 60_000;

const loginLimiter = createRateLimiter(LOGIN_LIMIT, LOGIN_WINDOW_MS);
const writeLimiter = createRateLimiter(WRITE_LIMIT, WRITE_WINDOW_MS);

const WRITE_METHODS = new Set(["POST", "PATCH", "PUT", "DELETE"]);

// Seeded demo accounts cannot log in unless explicitly allowed
// (ALLOW_SEED_LOGIN=true). Minimal guard: match the 4 seed usernames.
const SEED_USERNAMES = new Set(SEED_ACCOUNTS.map((a) => a.username.toLowerCase()));

function isSeedLoginDisabled(): boolean {
  const raw = (process.env.ALLOW_SEED_LOGIN ?? "").toLowerCase().trim();
  return raw !== "true" && raw !== "1";
}

let dummyHashPromise: Promise<string> | null = null;
function dummyHash(): Promise<string> {
  dummyHashPromise ??= hashPassword(randomUUID());
  return dummyHashPromise;
}

function denyRateLimited(reply: FastifyReply, retryAfterSec: number, message: string): unknown {
  reply.header("Retry-After", String(retryAfterSec));
  return reply.status(429).send(fail(message, "RATE_LIMITED"));
}

// Contract: bump together with package.json "version". FE is minor-tolerant
// (blocks sync on major mismatch only).
const MIN_WEB_VERSION = "0.2.0";

function getApiVersion(): string {
  try {
    const require = createRequire(import.meta.url);
    const pkg = require("../package.json") as { version?: unknown };
    if (typeof pkg.version === "string" && pkg.version.trim() !== "") return pkg.version.trim();
  } catch {
    /* abaikan — fallback di bawah */
  }
  return "0.2.0";
}



export function buildApp(): FastifyInstance {
  const env = loadEnv();
  // Structured logs to stdout (default pino). Secrets are redacted before
  // they reach the log stream: auth headers, passwords/hashes, any
  // *token* fields, and MYSQL_URL. See README "Logging".
  const app = Fastify({
    logger: process.env.DISABLE_FASTIFY_LOGGER === "1" ? false : {
      level: env.nodeEnv === "production" ? "info" : "debug",
      redact: {
        paths: [
          "req.headers.authorization",
          'req.headers["x-setup-token"]',
          "req.body.password",
          "req.body.oldPassword",
          "req.body.newPassword",
          "req.body.pass_hash",
          "req.body.token",
          "req.body.accessToken",
          "req.body.refreshToken",
          "req.body.setupToken",
          "req.body.MYSQL_URL",
          "req.body.mysqlUrl",
          "*.password",
          "*.pass_hash",
          "*.MYSQL_URL",
        ],
        censor: "[Redacted]",
      },
    },
    // Accept client-supplied correlation id; echoed back in onSend below.
    requestIdHeader: "x-request-id",
  });

  // CORS allowlist: env.webOrigins (daftar eksplisit, tanpa fallback "*").
  // Origin request dicocokkan terhadap allowlist; kredensial tidak dipakai (JWT header).
  const allowedOrigins: string[] = env.webOrigins;

  function resolveCorsOrigin(req: { headers: { origin?: unknown } }): string | undefined {
    const origin = req.headers.origin;
    if (typeof origin === "string" && allowedOrigins.includes(origin)) return origin;
    return undefined;
  }

  app.addHook("onSend", async (req, reply) => {
    reply.header("Vary", "Origin");
    reply.header("Access-Control-Expose-Headers", "X-Request-Id, Retry-After");
    /* Audit T26: header keamanan juga dikirim API sendiri (bukan hanya nginx),
       supaya tetap ada bila API diakses langsung. CSP ketat aman karena API
       hanya mengirim JSON/berkas, bukan halaman. */
    reply.header("X-Content-Type-Options", "nosniff");
    reply.header("X-Frame-Options", "SAMEORIGIN");
    reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
    reply.header("Strict-Transport-Security", "max-age=31536000");
    // Halaman Swagger UI (/api/docs) butuh skrip & gaya dari CDN; rute lain tetap ketat.
    reply.header("Content-Security-Policy", req.url === "/api/docs" || req.url.startsWith("/api/docs?") ? DOCS_CSP : "default-src 'none'; frame-ancestors 'self'");
    const origin = resolveCorsOrigin(req);
    if (origin) reply.header("Access-Control-Allow-Origin", origin);
    // Correlation id: echo inbound X-Request-Id (or generated req.id).
    try {
      reply.header("X-Request-Id", String(req.id));
    } catch {
      /* abaikan */
    }
    return undefined;
  });

  app.options("*", async (req, reply) => {
    const origin = resolveCorsOrigin(req);
    if (origin) reply.header("Access-Control-Allow-Origin", origin);
    reply.header("Vary", "Origin");
    reply.header("Access-Control-Allow-Methods", "GET,POST,PUT,PATCH,DELETE,OPTIONS");
    reply.header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Request-Id, X-Setup-Token");
    reply.header("Access-Control-Expose-Headers", "X-Request-Id, Retry-After");
    reply.header("Access-Control-Max-Age", "86400");
    return reply.status(204).send();
  });

  registerErrorHandler(app);

  app.get("/health", async () => {
    let db: "ok" | "error" = "ok";
    try {
      await q("SELECT 1 AS ok");
    } catch {
      db = "error";
    }
    const uploadsRaw = process.env.UPLOADS_DIR ?? "./data/uploads";
    const uploadsRoot = path.isAbsolute(uploadsRaw) ? uploadsRaw : path.resolve(process.cwd(), uploadsRaw);
    let uploadsWritable = false;
    try {
      fs.mkdirSync(uploadsRoot, { recursive: true });
      fs.accessSync(uploadsRoot, fs.constants.W_OK);
      uploadsWritable = true;
    } catch {
      uploadsWritable = false;
    }
    const degraded = db !== "ok" || !uploadsWritable;
    return ok({
      status: degraded ? "degraded" : "ok",
      auditErrors: getAuditErrorCount(),
      db,
      uploads: { writable: uploadsWritable },
      uptimeSec: Math.floor(process.uptime()),
      // Audit T27: dialek DB & versi tidak dibuka di endpoint publik (versi kontrak ada di /api/version).
    });
  });

  // Contract version for FE sync gating (minor-tolerant: FE blocks on major mismatch only).
  app.get("/api/version", async () => ok({ api: getApiVersion(), minWeb: MIN_WEB_VERSION }));

  // Pembatas ringan untuk semua rute tulis (300/mnt per identitas user, lihat
  // getWriteRateKey) + header Retry-After saat 429.
  app.addHook("onRequest", async (req, reply) => {
    if (!WRITE_METHODS.has(req.method)) return undefined;
    if (process.env.SEED_IMPORT === "1") return undefined;
    if (isSeedImportRequest(req)) return undefined;
    const check = writeLimiter(getWriteRateKey(req));
    if (!check.allowed) {
      return denyRateLimited(reply, check.retryAfterSec, "Too many requests, try again later");
    }
    return undefined;
  });

  app.post("/api/auth/login", async (req, reply) => {
    const check = loginLimiter(getClientIp(req));
    if (!check.allowed) {
      return denyRateLimited(reply, check.retryAfterSec, "Too many login attempts, try again later");
    }
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send(fail("Validation failed", "VALIDATION_ERROR"));
    }
    const { username, password } = parsed.data;
    let rows = await q<UserRow>(
      "SELECT id, username, pass_hash, name, role, email, is_active, employee_id, token_version FROM users WHERE LOWER(username) = LOWER(?) OR LOWER(email) = LOWER(?)",
      [username, username],
    );
    if (rows.length === 0) {
      // Login via NIK karyawan: cocokkan employees.data.username → akun tertaut.
      try {
        const emps = await q<{ id: string; data: unknown }>("SELECT id, data FROM employees");
        const match = emps.find((e) => {
          try {
            const d = typeof e.data === "string" ? (JSON.parse(e.data) as Record<string, unknown>) : (e.data as Record<string, unknown>);
            return String(d?.username ?? "") === username;
          } catch {
            return false;
          }
        });
        if (match) {
          rows = await q<UserRow>("SELECT id, username, pass_hash, name, role, email, is_active, employee_id, token_version FROM users WHERE employee_id = ?", [
            match.id,
          ]);
        }
      } catch {
        // abaikan — lanjut ke 401 di bawah
      }
    }
    const user = rows[0];
    /* Audit T20: username tak dikenal tetap menjalankan satu perbandingan hash,
       supaya waktu respons tidak membocorkan akun mana yang ada. */
    const hashToCheck = user ? user.pass_hash : await dummyHash();
    const passwordOk = await comparePassword(password, hashToCheck);
    if (!user || !passwordOk) {
      await writeAudit({
        actor: username,
        action: "auth.login_failed",
        table: "users",
        rowId: user?.id ?? "",
        diff: { username },
        ip: requestIp(req),
      });
      return reply.status(401).send(fail("Invalid credentials", "UNAUTHORIZED"));
    }
    if (isSeedLoginDisabled() && SEED_USERNAMES.has(username.toLowerCase())) {
      await writeAudit({
        actor: username,
        action: "auth.seed_login_blocked",
        table: "users",
        rowId: user?.id ?? "",
        diff: { username },
        ip: requestIp(req),
      });
      return reply.status(403).send(fail("Akun demo dinonaktifkan", "FORBIDDEN"));
    }
    if ((user.is_active ?? 1) === 0) {
      return reply.status(403).send(fail("Akun dinonaktifkan. Hubungi administrator.", "FORBIDDEN"));
    }
    await writeAudit({
      actor: user.username,
      action: "auth.login_success",
      table: "users",
      rowId: user.id,
      diff: { username: user.username },
      ip: requestIp(req),
    });
    /* Cabang user ikut di-token supaya route PDF bisa menegakkan batas tanpa
       query ulang, dan klien tidak bisa memperbesar haknya sendiri karena
       claim ini sudah ditandatangani. */
    const branch = await branchOfUser(user);
    const token = signToken({
      id: user.id,
      username: user.username,
      role: user.role,
      branch,
      v: user.token_version ?? 0,
    });
    // Sesi realtime: 1 baris aktif per user (last writer wins).
    try {
      const now = new Date().toISOString();
      const ua = String(req.headers["user-agent"] ?? "").slice(0, 256);
      await exec("DELETE FROM sessions WHERE user_id = ?", [user.id]);
      await exec(
        "INSERT INTO sessions (id, user_id, username, role, login_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [randomUUID(), user.id, user.username, user.role, now, now, requestIp(req), ua],
      );
    } catch {
      // tabel sessions belum ada (DB lama) — login tetap jalan
    }
    const modules = await moduleAccessFor(user.role);
    const permissions = permissionsFor(user.role, modules);
    return ok({
      token,
      permissions,
      modules,
      user: {
        id: user.id,
        username: user.username,
        name: user.name,
        role: user.role,
        branch,
        email: user.email,
        employeeId: typeof user.employee_id === "string" ? user.employee_id : null,
      },
    });
  });

  app.get("/api/auth/me", { preHandler: [requireAuth] }, async (req) => {
    const modules = await moduleAccessFor(req.user?.role);
    const permissions = permissionsFor(req.user?.role, modules);
    return ok({ user: req.user, permissions, modules, ip: requestIp(req) });
  });

  // Heartbeat sesi (FE: tiap 60 dtk saat JWT ada). Upsert baris user.
  app.post("/api/auth/heartbeat", { preHandler: [requireAuth] }, async (req) => {
    try {
      const now = new Date().toISOString();
      const ua = String(req.headers["user-agent"] ?? "").slice(0, 256);
      const rows = await q<{ id: string }>("SELECT id FROM sessions WHERE user_id = ?", [req.user?.id ?? ""]);
      if (rows.length === 0) {
        await exec(
          "INSERT INTO sessions (id, user_id, username, role, login_at, last_seen_at, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
          [randomUUID(), req.user?.id ?? "", req.user?.username ?? "", req.user?.role ?? "", now, now, requestIp(req), ua],
        );
      } else {
        await exec("UPDATE sessions SET last_seen_at = ?, ip = ?, user_agent = ? WHERE user_id = ?", [
          now,
          requestIp(req),
          ua,
          req.user?.id ?? "",
        ]);
      }
    } catch {
      // abaikan — presence best-effort
    }
    return ok({ seen: true });
  });

  // Logout eksplisit: hapus baris sesi & cabut token pengguna (bump token_version).
  app.delete("/api/auth/logout", { preHandler: [requireAuth] }, async (req) => {
    if (req.user?.id) {
      await bumpTokenVersion(req.user.id);
    }
    try {
      await exec("DELETE FROM sessions WHERE user_id = ?", [req.user?.id ?? ""]);
    } catch {
      // abaikan
    }
    return ok({ loggedOut: true });
  });

  // Daftar sesi (kelola users): FE panel Sesi di Peran & Akses.
  app.get("/api/auth/sessions", { preHandler: [requireAuth, requireManageUsers()] }, async () => {
    let rows: unknown[] = [];
    try {
      rows = await q("SELECT id, user_id, username, role, login_at, last_seen_at, ip, user_agent FROM sessions ORDER BY last_seen_at DESC");
    } catch {
      rows = [];
    }
    return ok({ sessions: rows });
  });

  for (const table of COLLECTIONS) registerCrud(app, table);
  registerRelations(app);
  registerApiDocs(app);
  registerAuditRoutes(app);
  registerFileRoutes(app);
  registerOcrRoutes(app);
  registerWbsRoutes(app);
  registerAdminRoutes(app);
  registerUserRoutes(app);
  registerRbacRoutes(app);
  registerInvoiceConfigRoutes(app);
  registerClosingRoutes(app);
  registerPdfRoutes(app);
  registerBoqDocRoutes(app);
  registerMaterialRequestRoutes(app);
  registerServiceApprovalRoutes(app);
  registerPoFulfillmentRoutes(app);
  registerDemoSwitchRoutes(app);
  registerInventoryIssueRoutes(app);
  registerInventoryAdditionalRoutes(app);
  registerChangeOrderRoutes(app);
  registerEventRoutes(app);
  registerPublicLeaveRoutes(app);
  registerAttendanceIngestRoutes(app);
  registerAdmsRoutes(app);
  registerFkwebRoutes(app);
  registerAttendanceDeviceRoutes(app);
  registerReadModelRoutes(app);

  app.setNotFoundHandler((_req, reply) => {
    return reply.status(404).send(fail("Not found", "NOT_FOUND"));
  });

  return app;
}
