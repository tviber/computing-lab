import type { Context } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { newId, parseJsonColumn } from "../db/client.ts";
import {
  requireMembership,
  type AppVariables,
  type GuardFailure,
  type Membership,
} from "../http/context.ts";
import type { SessionUser } from "../auth/session.ts";
import type { SheetSchema } from "../../src/features/task-sheets/domain/schema.ts";
import type { QuestionGrading } from "../../src/features/task-sheets/domain/grade.ts";

export type AssignmentRow = {
  id: string;
  sheet_id: string | null;
  class_id: string;
  assigned_by: string;
  title: string;
  schema_json: string;
  due_at: string | null;
  archived: number;
  created_at: string;
};

export type ResponseRow = {
  id: string;
  assignment_id: string;
  user_id: string;
  answers_json: string;
  auto_score: number | null;
  auto_total: number | null;
  grading_json: string | null;
  review_json: string | null;
  reviewed_by: string | null;
  reviewed_at: string | null;
  final_score: number | null;
  final_total: number | null;
  status: "in_progress" | "submitted" | "reviewed" | "returned";
  submitted_at: string | null;
  updated_at: string;
};

export type ReviewPatch = {
  questions: Record<string, { score?: number; comment?: string }>;
  comment?: string;
};

export type Auth = { user: SessionUser; membership: Membership };
type TeacherAuth = Auth & { membership: Membership & { role: "teacher" } };

export function teacherOnly(c: Context<{ Variables: AppVariables }>): TeacherAuth | GuardFailure {
  const auth = requireMembership(c, "teacher");
  if ("error" in auth) return auth;
  return auth as TeacherAuth;
}

export function studentOnly(c: Context<{ Variables: AppVariables }>): Auth | GuardFailure {
  const auth = requireMembership(c);
  if ("error" in auth) return auth;
  // Admins get a synthesized teacher membership, so this also excludes admins —
  // consistent with the lab rule that staff accounts never produce answers.
  if (auth.membership.role !== "student") return { error: "student-required", status: 403 };
  return auth;
}

export function assignmentOf(db: DatabaseSync, classId: string, id: string) {
  return db
    .prepare("SELECT * FROM task_assignments WHERE id = ? AND class_id = ?")
    .get(id, classId) as AssignmentRow | undefined;
}

export function responseOf(db: DatabaseSync, assignmentId: string, userId: string) {
  return db
    .prepare("SELECT * FROM task_responses WHERE assignment_id = ? AND user_id = ?")
    .get(assignmentId, userId) as ResponseRow | undefined;
}

export function getOrCreateResponse(db: DatabaseSync, assignmentId: string, userId: string) {
  // INSERT OR IGNORE + re-select: atomic under UNIQUE (assignment_id,
  // user_id), so a repeat write can never crash on a duplicate key.
  db.prepare(
    "INSERT OR IGNORE INTO task_responses (id, assignment_id, user_id) VALUES (?, ?, ?)",
  ).run(newId(), assignmentId, userId);
  return responseOf(db, assignmentId, userId)!;
}

/** Corrupt schema_json degrades to an empty sheet rather than a 500. */
const EMPTY_SCHEMA: SheetSchema = { version: 1, questions: [] };
export const assignmentSchema = (row: { schema_json: string }): SheetSchema =>
  parseJsonColumn<SheetSchema>(row.schema_json, EMPTY_SCHEMA);

export function parseReview(raw: string | null): ReviewPatch {
  if (!raw) return { questions: {} };
  try {
    const parsed = JSON.parse(raw) as ReviewPatch;
    return { questions: parsed.questions ?? {}, comment: parsed.comment };
  } catch {
    return { questions: {} };
  }
}

/** Recompute final_score/final_total from grading + review overrides. */
export function recomputeFinal(
  schema: SheetSchema,
  grading: Record<string, QuestionGrading>,
  review: ReviewPatch,
) {
  let score = 0;
  let total = 0;
  let allShortReviewed = true;
  for (const q of schema.questions) {
    const g = grading[q.id];
    const max = q.type === "short" ? q.maxScore : q.score;
    total += max;
    const override = review.questions[q.id]?.score;
    if (typeof override === "number") {
      score += Math.max(0, Math.min(override, max));
      continue;
    }
    if (q.type === "short") {
      allShortReviewed = false;
      continue;
    }
    score += g?.score ?? 0;
  }
  return {
    finalScore: Math.round(score * 100) / 100,
    finalTotal: total,
    allShortReviewed,
  };
}

const ISO_DATE_WITH_TIMEZONE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export function isoDate(value: unknown): value is string {
  return (
    typeof value === "string" &&
    ISO_DATE_WITH_TIMEZONE.test(value) &&
    !Number.isNaN(Date.parse(value))
  );
}

/** Compare instants, not formatted timestamps: dueAt may carry a UTC offset. */
export function isLateSubmission(submittedAt: string | null, dueAt: string | null): boolean {
  if (submittedAt === null || dueAt === null) return false;
  const submitted = Date.parse(submittedAt);
  const due = Date.parse(dueAt);
  return Number.isFinite(submitted) && Number.isFinite(due) && submitted > due;
}

export function isValidReviewScore(score: unknown, max: number): score is number {
  return typeof score === "number" && Number.isFinite(score) && score >= 0 && score <= max;
}

export function assignmentMeta(row: AssignmentRow, schema: SheetSchema) {
  return {
    id: row.id,
    sheetId: row.sheet_id,
    classId: row.class_id,
    assignedBy: row.assigned_by,
    title: row.title,
    dueAt: row.due_at,
    archived: row.archived === 1,
    createdAt: row.created_at,
    questionCount: schema.questions.length,
  };
}
