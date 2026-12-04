import type { Context, Next } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { SESSION_COOKIE, findSessionUser } from "../auth/session.ts";
import type { SessionUser } from "../auth/session.ts";
import { prepareCached } from "../db/client.ts";

export type Membership = { classId: string; className: string; role: "student" | "teacher" };

export type AppVariables = {
  db: DatabaseSync;
  sessionId: string | null;
  user: SessionUser | null;

  requestId: string;
};

const SESSION_COOKIE_RE = new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`);
const ADMIN_CLASSES_SQL =
  "SELECT id AS classId, name AS className, 'teacher' AS role FROM classes ORDER BY name";
const USER_MEMBERSHIPS_SQL = `SELECT m.class_id AS classId, c.name AS className, m.role
       FROM class_members m JOIN classes c ON c.id = m.class_id
       WHERE m.user_id = ?`;
const SINGLE_MEMBERSHIP_SQL = `SELECT m.class_id AS classId, c.name AS className, m.role
       FROM class_members m JOIN classes c ON c.id = m.class_id
       WHERE m.user_id = ? AND m.class_id = ?`;
const CLASS_BY_ID_SQL = "SELECT id, name FROM classes WHERE id = ?";

export function attachDb(db: DatabaseSync) {
  return async (c: Context<{ Variables: AppVariables }>, next: Next) => {
    c.set("db", db);
    await next();
  };
}

export function attachSession() {
  return async (c: Context<{ Variables: AppVariables }>, next: Next) => {
    const header = c.req.header("cookie");
    if (!header) {
      c.set("sessionId", null);
      c.set("user", null);
      await next();
      return;
    }
    const match = SESSION_COOKIE_RE.exec(header);
    const sessionId = match ? decodeURIComponent(match[1]) : null;
    c.set("sessionId", sessionId);
    c.set("user", sessionId ? findSessionUser(c.get("db"), sessionId) : null);
    await next();
  };
}

export function membershipsOf(db: DatabaseSync, user: SessionUser): Membership[] {
  if (user.role === "admin") {
    return prepareCached(db, ADMIN_CLASSES_SQL).all() as Membership[];
  }
  return prepareCached(db, USER_MEMBERSHIPS_SQL).all(user.id) as Membership[];
}

function membershipOf(db: DatabaseSync, userId: string, classId: string): Membership | null {
  const row = prepareCached(db, SINGLE_MEMBERSHIP_SQL).get(userId, classId) as
    Membership | undefined;
  return row ?? null;
}

export function jsonError(c: Context, status: number, error: string) {
  return c.json({ error }, status as 400);
}

export type GuardFailure = { error: string; status: 401 | 403 | 404 };

export function requireMembership(
  c: Context<{ Variables: AppVariables }>,
  role?: "teacher",
): { user: SessionUser; membership: Membership } | GuardFailure {
  const user = c.get("user");
  if (!user) return { error: "unauthenticated", status: 401 };
  const classId = c.req.param("classId");

  if (user.role === "admin") {
    const klass = classId
      ? (prepareCached(c.get("db"), CLASS_BY_ID_SQL).get(classId) as
          { id: string; name: string } | undefined)
      : undefined;
    if (!klass) return { error: "class-not-found", status: 404 };
    return { user, membership: { classId: klass.id, className: klass.name, role: "teacher" } };
  }

  const membership = classId ? membershipOf(c.get("db"), user.id, classId) : null;
  if (!membership) return { error: "not-a-member", status: 403 };
  if (role === "teacher" && (membership.role !== "teacher" || user.role !== "teacher")) {
    return { error: "teacher-required", status: 403 };
  }
  return { user, membership };
}

export function requireAdmin(
  c: Context<{ Variables: AppVariables }>,
): { user: SessionUser } | GuardFailure {
  const user = c.get("user");
  if (!user) return { error: "unauthenticated", status: 401 };
  if (user.role !== "admin") return { error: "admin-required", status: 403 };
  return { user };
}

export function requireStaff(
  c: Context<{ Variables: AppVariables }>,
): { user: SessionUser } | GuardFailure {
  const user = c.get("user");
  if (!user) return { error: "unauthenticated", status: 401 };
  if (user.role !== "teacher" && user.role !== "admin") {
    return { error: "teacher-required", status: 403 };
  }
  return { user };
}
