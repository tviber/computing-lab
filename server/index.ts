import { Hono } from "hono";
import type { Context, Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { requestId } from "hono/request-id";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { DatabaseSync } from "node:sqlite";
import { normalizeBasePath } from "../src/shared/basePath.ts";
import { getDb } from "./db/client.ts";
import { sweepExpiredSessions } from "./auth/session.ts";
import { attachDb, attachSession, jsonError, type AppVariables } from "./http/context.ts";
import { authRoutes } from "./routes/auth.ts";
import { adminRoutes } from "./routes/admin.ts";
import { classMemberRoutes } from "./routes/classMembers.ts";
import { dashboardRoutes } from "./routes/dashboard.ts";
import { LAB_ROUTES } from "./routes/labRegistry.ts";
import { taskSheetRoutes } from "./routes/taskSheets.ts";
import { taskAssignmentRoutes } from "./routes/taskAssignments.ts";
import { labsRoutes } from "./routes/labs.ts";
import { teacherRoutes } from "./routes/teacher.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const distRoot = resolve(here, "../dist-classroom");

const basePath = normalizeBasePath(process.env.VITE_BASE_PATH ?? process.env.BASE_PATH);

const BODY_LIMIT_BYTES = 2 * 1024 * 1024;

function stripBasePath(path: string): string {
  if (basePath === "/") return path;
  if (path === basePath) return "/";
  return path.startsWith(`${basePath}/`) ? path.slice(basePath.length) || "/" : path;
}

function accessLog() {
  return async (c: Context<{ Variables: AppVariables }>, next: Next) => {
    const start = performance.now();
    try {
      await next();
    } finally {
      const ms = Math.round(performance.now() - start);
      const rid = c.get("requestId") ?? "-";
      console.log(`[api] ${rid} ${c.req.method} ${c.req.path} ${c.res.status} ${ms}ms`);
    }
  };
}

export function createApp(db: DatabaseSync) {
  const app = new Hono<{ Variables: AppVariables }>();

  app.use(
    "/api/*",
    requestId(),
    accessLog(),
    bodyLimit({
      maxSize: BODY_LIMIT_BYTES,
      onError: (c) => jsonError(c, 413, "payload-too-large"),
    }),
    attachDb(db),
    attachSession(),
  );

  app.get("/api/health", (c) => c.json({ ok: true }));
  app.route("/api/auth", authRoutes());
  app.route("/api/admin", adminRoutes());
  for (const [labId, createRoutes] of Object.entries(LAB_ROUTES)) {
    app.route(`/api/classes/:classId/labs/${labId}`, createRoutes());
  }
  app.route("/api/labs", labsRoutes());
  app.route("/api/teacher", teacherRoutes());
  app.route("/api/classes/:classId/dashboard", dashboardRoutes());
  app.route("/api/classes/:classId/members", classMemberRoutes());
  app.route("/api/task-sheets", taskSheetRoutes());
  app.route("/api/classes/:classId/task-assignments", taskAssignmentRoutes());

  app.notFound((c) => c.json({ error: "not-found" }, 404));
  app.onError((err, c) => {
    console.error(`[api] ${c.get("requestId") ?? "-"}`, err);
    return c.json({ error: "internal-error" }, 500);
  });
  return app;
}

export function createServerApp(db: DatabaseSync) {
  const app = createApp(db);

  if (existsSync(distRoot)) {
    const indexPath = resolve(distRoot, "index.html");
    const cachedIndexHtml = existsSync(indexPath) ? readFileSync(indexPath, "utf8") : null;

    app.use("/*", serveStatic({ root: distRoot, rewriteRequestPath: stripBasePath }));

    app.get("/*", (c, next) => {
      const path = stripBasePath(c.req.path);
      if (path.includes(".") || cachedIndexHtml === null) return next();
      return c.html(cachedIndexHtml);
    });
  }
  return app;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.LAB_PORT ?? 8788);
  const host = process.env.LAB_HOST ?? "0.0.0.0";
  const db = getDb();

  sweepExpiredSessions(db);
  setInterval(
    () => {
      try {
        sweepExpiredSessions(db);
      } catch (err) {
        console.error("[api] session sweep failed:", err);
      }
    },
    24 * 60 * 60 * 1000,
  ).unref();
  serve({ fetch: createServerApp(db).fetch, port, hostname: host }, (info) => {
    console.log(`[lab-server] listening on http://${host}:${info.port}`);
    console.log(`[lab-server] db: ${process.env.LAB_DB_PATH ?? "data/lab.db"}`);
  });
}
