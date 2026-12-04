import type { DatabaseSync } from "node:sqlite";
import { newId, prepareCached } from "../db/client.ts";

export const SESSION_COOKIE = "lab_session";
const SESSION_TTL_MS = 14 * 24 * 60 * 60 * 1000;

export type AccountRole = "admin" | "teacher" | "user";

export type SessionUser = {
  id: string;
  studentNo: string;
  name: string;
  role: AccountRole;
};

const INSERT_SESSION_SQL = "INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)";
const FIND_SESSION_SQL = `SELECT u.id, u.student_no AS studentNo, u.name, u.role
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.id = ? AND s.expires_at > ?`;
const DELETE_SESSION_SQL = "DELETE FROM sessions WHERE id = ?";
const DELETE_OTHER_SESSIONS_SQL = "DELETE FROM sessions WHERE user_id = ? AND id != ?";
const SWEEP_EXPIRED_SQL = "DELETE FROM sessions WHERE expires_at <= ?";

export function createSession(db: DatabaseSync, userId: string): { id: string; expiresAt: Date } {
  const id = newId();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  prepareCached(db, INSERT_SESSION_SQL).run(id, userId, expiresAt.toISOString());
  return { id, expiresAt };
}

export function findSessionUser(db: DatabaseSync, sessionId: string): SessionUser | null {
  const row = prepareCached(db, FIND_SESSION_SQL).get(sessionId, new Date().toISOString()) as
    SessionUser | undefined;
  return row ?? null;
}

export function destroySession(db: DatabaseSync, sessionId: string): void {
  prepareCached(db, DELETE_SESSION_SQL).run(sessionId);
}

export function destroyOtherSessions(
  db: DatabaseSync,
  userId: string,
  keepSessionId: string,
): number {
  return Number(prepareCached(db, DELETE_OTHER_SESSIONS_SQL).run(userId, keepSessionId).changes);
}

export function sweepExpiredSessions(db: DatabaseSync): number {
  return Number(prepareCached(db, SWEEP_EXPIRED_SQL).run(new Date().toISOString()).changes);
}

const secureFlag = (secure: boolean) => (secure ? "; Secure" : "");

export function sessionCookieValue(sessionId: string, expiresAt: Date, secure = false): string {
  return `${SESSION_COOKIE}=${sessionId}; Path=/; HttpOnly; SameSite=Lax${secureFlag(secure)}; Expires=${expiresAt.toUTCString()}`;
}

export function clearedSessionCookie(secure = false): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax${secureFlag(secure)}; Expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}
