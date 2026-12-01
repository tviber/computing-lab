import type { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { parseJsonColumn, withTransaction } from "../db/client.ts";
import { jsonError, type AppVariables } from "../http/context.ts";
import { readJsonObject } from "../http/validation.ts";
import { publicSchema } from "../../src/features/task-sheets/domain/schema.ts";
import {
  autoGrade,
  publicGrading,
  sanitizeAnswers,
  validateAnswers,
  type AnswerMap,
} from "../../src/features/task-sheets/domain/grade.ts";
import {
  assignmentMeta,
  assignmentOf,
  assignmentSchema,
  getOrCreateResponse,
  parseReview,
  recomputeFinal,
  responseOf,
  studentOnly,
} from "./taskAssignmentShared.ts";

export function listStudentAssignments(db: DatabaseSync, userId: string, classId: string) {
  const rows = db
    .prepare(
      `SELECT a.id, a.title, a.due_at, a.created_at, a.schema_json,
              r.status AS responseStatus, r.final_score AS finalScore, r.final_total AS finalTotal,
              r.submitted_at AS submittedAt
       FROM task_assignments a
       LEFT JOIN task_responses r ON r.assignment_id = a.id AND r.user_id = ?
       WHERE a.class_id = ? AND a.archived = 0
       ORDER BY a.created_at DESC`,
    )
    .all(userId, classId) as {
    id: string;
    title: string;
    due_at: string | null;
    created_at: string;
    schema_json: string;
    responseStatus: string | null;
    finalScore: number | null;
    finalTotal: number | null;
    submittedAt: string | null;
  }[];
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    dueAt: row.due_at,
    createdAt: row.created_at,
    questionCount: assignmentSchema(row).questions.length,
    status: row.responseStatus ?? "not_started",
    finalScore: row.finalScore,
    finalTotal: row.finalTotal,
    submittedAt: row.submittedAt,
  }));
}

export function registerStudentTaskAssignments(app: Hono<{ Variables: AppVariables }>) {
  // Student: my response view — public (answer-free) schema plus own answers,
  // grading (also answer-free), and review comments once available.
  app.get("/:id/response", (c) => {
    const auth = studentOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row || row.archived === 1) return jsonError(c, 404, "assignment-not-found");
    const schema = assignmentSchema(row);
    const response = responseOf(db, row.id, auth.user.id);
    return c.json({
      assignment: assignmentMeta(row, schema),
      schema: publicSchema(schema),
      response: response
        ? {
            id: response.id,
            status: response.status,
            answers: parseJsonColumn<AnswerMap>(response.answers_json, {}),
            autoScore: response.auto_score,
            autoTotal: response.auto_total,
            grading: response.grading_json
              ? publicGrading(parseJsonColumn(response.grading_json, {}))
              : null,
            review: response.status === "reviewed" ? parseReview(response.review_json) : null,
            finalScore: response.final_score,
            finalTotal: response.final_total,
            submittedAt: response.submitted_at,
          }
        : { status: "not_started", answers: {} },
    });
  });

  // Student: autosave draft answers.
  app.put("/:id/response", async (c) => {
    const auth = studentOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row || row.archived === 1) return jsonError(c, 404, "assignment-not-found");
    const schema = assignmentSchema(row);
    const body = await readJsonObject(c);
    const answers = sanitizeAnswers(schema, body?.answers);
    // Re-read inside the transaction: a submit may finish while the body is
    // still being parsed, and this autosave must not reopen that response.
    const outcome = withTransaction(db, (): "locked" | "saved" => {
      const existing = responseOf(db, row.id, auth.user.id);
      if (existing && (existing.status === "submitted" || existing.status === "reviewed")) {
        return "locked";
      }
      const resp = existing ?? getOrCreateResponse(db, row.id, auth.user.id);
      db.prepare(
        `UPDATE task_responses SET answers_json = ?, status = 'in_progress',
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      ).run(JSON.stringify(answers), resp.id);
      return "saved";
    });
    if (outcome === "locked") return jsonError(c, 409, "response-locked");
    return c.json({ ok: true, savedAt: new Date().toISOString() });
  });

  // Student: submit — authoritative grading happens here, never on the client.
  app.post("/:id/response/submit", (c) => {
    const auth = studentOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row || row.archived === 1) return jsonError(c, 404, "assignment-not-found");
    const schema = assignmentSchema(row);
    type SubmitOutcome =
      | { kind: "locked" }
      | { kind: "invalid"; error: string }
      | {
          kind: "ok";
          autoScore: number;
          autoTotal: number;
          grading: ReturnType<typeof publicGrading>;
          finalScore: number;
          finalTotal: number;
        };

    const outcome = withTransaction(db, (): SubmitOutcome => {
      const current = responseOf(db, row.id, auth.user.id);
      if (current && (current.status === "submitted" || current.status === "reviewed")) {
        return { kind: "locked" };
      }
      const answers = parseJsonColumn<AnswerMap>(current?.answers_json ?? null, {});
      const invalid = validateAnswers(schema, answers);
      if (invalid) return { kind: "invalid", error: invalid };

      const resp = current ?? getOrCreateResponse(db, row.id, auth.user.id);
      const graded = autoGrade(schema, answers);
      const review = parseReview(null);
      const { finalScore, finalTotal } = recomputeFinal(schema, graded.perQuestion, review);
      const grading = publicGrading(graded.perQuestion);
      db.prepare(
        `UPDATE task_responses
         SET status = 'submitted', submitted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
             auto_score = ?, auto_total = ?, grading_json = ?, review_json = NULL,
             reviewed_by = NULL, reviewed_at = NULL, final_score = ?, final_total = ?,
             updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      ).run(
        graded.autoScore,
        graded.autoTotal,
        JSON.stringify(graded.perQuestion),
        finalScore,
        finalTotal,
        resp.id,
      );
      return {
        kind: "ok",
        autoScore: graded.autoScore,
        autoTotal: graded.autoTotal,
        grading,
        finalScore,
        finalTotal,
      };
    });
    if (outcome.kind === "locked") return jsonError(c, 409, "response-locked");
    if (outcome.kind === "invalid") return jsonError(c, 400, outcome.error);
    return c.json({
      ok: true,
      autoScore: outcome.autoScore,
      autoTotal: outcome.autoTotal,
      grading: outcome.grading,
      finalScore: outcome.finalScore,
      finalTotal: outcome.finalTotal,
    });
  });
}
