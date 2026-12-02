import type { Hono } from "hono";
import type { DatabaseSync } from "node:sqlite";
import { newId, parseJsonColumn, withTransaction } from "../db/client.ts";
import { jsonError, type AppVariables } from "../http/context.ts";
import { readJsonObject } from "../http/validation.ts";
import {
  validateSheetSchema,
  type SheetSchema,
} from "../../src/features/task-sheets/domain/schema.ts";
import type { AnswerMap, QuestionGrading } from "../../src/features/task-sheets/domain/grade.ts";
import {
  assignmentMeta,
  assignmentOf,
  assignmentSchema,
  isLateSubmission,
  isoDate,
  isValidReviewScore,
  parseReview,
  recomputeFinal,
  teacherOnly,
  type AssignmentRow,
  type ResponseRow,
  type ReviewPatch,
} from "./taskAssignmentShared.ts";

export function listTeacherAssignments(db: DatabaseSync, classId: string) {
  const rows = db
    .prepare(
      `SELECT a.*,
         (SELECT COUNT(*) FROM class_members m WHERE m.class_id = a.class_id AND m.role='student') AS studentCount,
         (SELECT COUNT(*) FROM task_responses r WHERE r.assignment_id = a.id
           AND r.status IN ('submitted','reviewed')) AS submittedCount,
         (SELECT COUNT(*) FROM task_responses r WHERE r.assignment_id = a.id
           AND r.status = 'submitted') AS needsReviewCount
       FROM task_assignments a WHERE a.class_id = ? ORDER BY a.created_at DESC`,
    )
    .all(classId) as (AssignmentRow & {
    studentCount: number;
    submittedCount: number;
    needsReviewCount: number;
  })[];
  return rows.map((row) => ({
    ...assignmentMeta(row, assignmentSchema(row)),
    studentCount: row.studentCount,
    submittedCount: row.submittedCount,
    needsReviewCount: row.needsReviewCount,
  }));
}

export function registerTeacherTaskAssignments(app: Hono<{ Variables: AppVariables }>) {
  // Assign a sheet to this class. The snapshot freezes grading data at assign
  // time — later template edits never reach this assignment.
  app.post("/", async (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const body = await readJsonObject(c);
    if (!body) return jsonError(c, 400, "invalid-body");
    const { sheetId, title, dueAt } = body;
    if (typeof sheetId !== "string") return jsonError(c, 400, "invalid-sheet");

    const db = c.get("db");
    const sheet = db.prepare("SELECT * FROM task_sheets WHERE id = ?").get(sheetId) as
      { id: string; owner_user_id: string; title: string; schema_json: string } | undefined;
    // v1 rule: only the owner (or admin) may assign a sheet. Future sharing
    // grants assign-rights without weakening this check's ownership semantics.
    if (!sheet || (sheet.owner_user_id !== auth.user.id && auth.user.role !== "admin")) {
      return jsonError(c, 404, "sheet-not-found");
    }
    // Assigning freezes the snapshot, so the stored draft must be complete:
    // re-validate strictly here rather than trusting the sheet row.
    const sheetSchema = parseJsonColumn<SheetSchema | null>(sheet.schema_json, null);
    const strict = sheetSchema
      ? validateSheetSchema(sheetSchema)
      : ({ ok: false, error: "invalid-schema" } as const);
    if (!strict.ok) return jsonError(c, 400, "sheet-incomplete");
    const schema = strict.schema;
    if (schema.questions.length === 0) return jsonError(c, 400, "sheet-empty");
    const finalTitle =
      typeof title === "string" && title.trim() !== "" ? title.trim().slice(0, 120) : sheet.title;
    if (dueAt !== undefined && dueAt !== null && !isoDate(dueAt)) {
      return jsonError(c, 400, "invalid-due-at");
    }
    const id = newId();
    db.prepare(
      `INSERT INTO task_assignments (id, sheet_id, class_id, assigned_by, title, schema_json, due_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      sheetId,
      auth.membership.classId,
      auth.user.id,
      finalTitle,
      sheet.schema_json,
      typeof dueAt === "string" ? dueAt : null,
    );
    return c.json({ assignment: assignmentOf(db, auth.membership.classId, id) }, 201);
  });

  // Teacher: update title/due date/archive. Schema is editable only while no
  // response rows exist — after that, re-assign the sheet instead.
  app.patch("/:id", async (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row) return jsonError(c, 404, "assignment-not-found");
    const body = await readJsonObject(c);
    if (!body) return jsonError(c, 400, "invalid-body");
    const patch = body;

    let title = row.title;
    let dueAt = row.due_at;
    let archived = row.archived;
    let schemaJson = row.schema_json;

    if (patch.title !== undefined) {
      if (
        typeof patch.title !== "string" ||
        patch.title.trim() === "" ||
        patch.title.length > 120
      ) {
        return jsonError(c, 400, "invalid-title");
      }
      title = patch.title.trim();
    }
    if (patch.dueAt !== undefined) {
      if (patch.dueAt !== null && !isoDate(patch.dueAt)) return jsonError(c, 400, "invalid-due-at");
      dueAt = patch.dueAt as string | null;
    }
    if (patch.archived !== undefined) archived = patch.archived === true ? 1 : 0;
    if (patch.schema !== undefined) {
      const { count } = db
        .prepare("SELECT COUNT(*) AS count FROM task_responses WHERE assignment_id = ?")
        .get(row.id) as { count: number };
      if (count > 0) return jsonError(c, 409, "assignment-has-responses");
      const validated = validateSheetSchema(patch.schema);
      if (!validated.ok) return jsonError(c, 400, validated.error);
      if (validated.schema.questions.length === 0) return jsonError(c, 400, "sheet-empty");
      schemaJson = JSON.stringify(validated.schema);
    }

    db.prepare(
      "UPDATE task_assignments SET title = ?, due_at = ?, archived = ?, schema_json = ? WHERE id = ?",
    ).run(title, dueAt, archived, schemaJson, row.id);
    return c.json({ assignment: assignmentOf(db, auth.membership.classId, row.id) });
  });

  // Delete is only allowed before any response exists; afterwards archive it.
  app.delete("/:id", (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row) return jsonError(c, 404, "assignment-not-found");
    const { count } = db
      .prepare("SELECT COUNT(*) AS count FROM task_responses WHERE assignment_id = ?")
      .get(row.id) as { count: number };
    if (count > 0) return jsonError(c, 409, "assignment-has-responses");
    db.prepare("DELETE FROM task_assignments WHERE id = ?").run(row.id);
    return c.json({ deleted: row.id });
  });

  // Teacher: per-student rows for the dashboard matrix.
  app.get("/:id/responses", (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row) return jsonError(c, 404, "assignment-not-found");
    const rows = db
      .prepare(
        `SELECT u.id AS userId, u.student_no AS studentNo, u.name,
                r.id AS responseId, r.status, r.auto_score AS autoScore, r.auto_total AS autoTotal,
                r.final_score AS finalScore, r.final_total AS finalTotal,
                r.submitted_at AS submittedAt, r.updated_at AS updatedAt
         FROM class_members m
         JOIN users u ON u.id = m.user_id
         LEFT JOIN task_responses r ON r.assignment_id = ? AND r.user_id = u.id
         WHERE m.class_id = ? AND m.role = 'student'
         ORDER BY u.student_no`,
      )
      .all(row.id, auth.membership.classId) as {
      userId: string;
      studentNo: string;
      name: string;
      responseId: string | null;
      status: string | null;
      autoScore: number | null;
      autoTotal: number | null;
      finalScore: number | null;
      finalTotal: number | null;
      submittedAt: string | null;
      updatedAt: string | null;
    }[];
    return c.json({
      assignment: assignmentMeta(row, assignmentSchema(row)),
      schema: assignmentSchema(row),
      rows: rows.map((r) => ({
        ...r,
        status: r.status ?? "not_started",
        late: isLateSubmission(r.submittedAt, row.due_at),
      })),
    });
  });

  // Teacher: full response detail — full schema with answers, full grading.
  app.get("/:id/responses/:responseId", (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row) return jsonError(c, 404, "assignment-not-found");
    const resp = db
      .prepare(
        `SELECT r.*, u.student_no AS studentNo, u.name
         FROM task_responses r JOIN users u ON u.id = r.user_id
         WHERE r.id = ? AND r.assignment_id = ?`,
      )
      .get(c.req.param("responseId"), row.id) as
      | (ResponseRow & {
          studentNo: string;
          name: string;
        })
      | undefined;
    if (!resp) return jsonError(c, 404, "response-not-found");
    return c.json({
      assignment: assignmentMeta(row, assignmentSchema(row)),
      schema: assignmentSchema(row),
      response: {
        id: resp.id,
        userId: resp.user_id,
        studentNo: resp.studentNo,
        name: resp.name,
        status: resp.status,
        answers: parseJsonColumn<AnswerMap>(resp.answers_json, {}),
        autoScore: resp.auto_score,
        autoTotal: resp.auto_total,
        grading: resp.grading_json
          ? parseJsonColumn<Record<string, QuestionGrading>>(resp.grading_json, {})
          : null,
        review: parseReview(resp.review_json),
        reviewedBy: resp.reviewed_by,
        reviewedAt: resp.reviewed_at,
        finalScore: resp.final_score,
        finalTotal: resp.final_total,
        submittedAt: resp.submitted_at,
      },
    });
  });

  // Teacher: per-question review. Any question's score may be overridden
  // (teachers can re-mark auto-graded items); short answers get their score.
  app.patch("/:id/responses/:responseId/review", async (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row) return jsonError(c, 404, "assignment-not-found");
    const exists = db
      .prepare("SELECT id FROM task_responses WHERE id = ? AND assignment_id = ?")
      .get(c.req.param("responseId"), row.id);
    if (!exists) return jsonError(c, 404, "response-not-found");
    const body = await readJsonObject(c);
    if (!body) return jsonError(c, 400, "invalid-body");
    const patch = body;
    const schema = assignmentSchema(row);
    const requested: ReviewPatch = { questions: {} };
    let commentProvided = false;

    if (patch.questions && typeof patch.questions === "object") {
      for (const [qid, entry] of Object.entries(patch.questions)) {
        const q = schema.questions.find((x) => x.id === qid);
        if (!q || !entry || typeof entry !== "object") continue;
        const next: { score?: number; comment?: string } = {};
        if (entry.score !== undefined) {
          const max = q.type === "short" ? q.maxScore : q.score;
          if (!isValidReviewScore(entry.score, max)) {
            return jsonError(c, 400, "invalid-review-score");
          }
          next.score = entry.score;
        }
        if (entry.comment !== undefined) {
          next.comment =
            typeof entry.comment === "string" ? entry.comment.slice(0, 2000) : undefined;
        }
        requested.questions[qid] = next;
      }
    }
    if (patch.comment !== undefined) {
      commentProvided = true;
      requested.comment =
        typeof patch.comment === "string" ? patch.comment.slice(0, 2000) : undefined;
    }

    type ReviewOutcome =
      | { kind: "not-found" }
      | { kind: "not-submitted" }
      | { kind: "ok"; finalScore: number; finalTotal: number };

    // A return may land while the review body is being parsed. Re-read the
    // row and write inside one transaction so a stale target cannot revive a
    // returned submission.
    const outcome = withTransaction(db, (): ReviewOutcome => {
      const target = db
        .prepare("SELECT * FROM task_responses WHERE id = ? AND assignment_id = ?")
        .get(c.req.param("responseId"), row.id) as ResponseRow | undefined;
      if (!target) return { kind: "not-found" };
      if (target.status !== "submitted" && target.status !== "reviewed") {
        return { kind: "not-submitted" };
      }
      const grading = parseJsonColumn<Record<string, QuestionGrading>>(target.grading_json, {});
      const review = parseReview(target.review_json);
      for (const [qid, entry] of Object.entries(requested.questions)) {
        review.questions[qid] = { ...(review.questions[qid] ?? {}), ...entry };
      }
      if (commentProvided) review.comment = requested.comment;
      const { finalScore, finalTotal } = recomputeFinal(schema, grading, review);
      db.prepare(
        `UPDATE task_responses
         SET review_json = ?, status = 'reviewed', reviewed_by = ?, reviewed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'),
             final_score = ?, final_total = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?`,
      ).run(JSON.stringify(review), auth.user.id, finalScore, finalTotal, target.id);
      return { kind: "ok", finalScore, finalTotal };
    });
    if (outcome.kind === "not-found") return jsonError(c, 404, "response-not-found");
    if (outcome.kind === "not-submitted") return jsonError(c, 409, "response-not-submitted");
    const { finalScore, finalTotal } = outcome;
    return c.json({ ok: true, finalScore, finalTotal });
  });

  // Teacher: return a submission for rework — student edits and resubmits.
  app.post("/:id/responses/:responseId/return", (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row) return jsonError(c, 404, "assignment-not-found");
    const target = db
      .prepare("SELECT * FROM task_responses WHERE id = ? AND assignment_id = ?")
      .get(c.req.param("responseId"), row.id) as ResponseRow | undefined;
    if (!target) return jsonError(c, 404, "response-not-found");
    if (target.status !== "submitted" && target.status !== "reviewed") {
      return jsonError(c, 409, "response-not-submitted");
    }
    db.prepare(
      `UPDATE task_responses SET status = 'returned',
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    ).run(target.id);
    return c.json({ ok: true });
  });

  // Teacher: per-question statistics — correct rates, option distribution,
  // common wrong fill answers. Powers the 题目统计 strip in the dashboard.
  app.get("/:id/stats", (c) => {
    const auth = teacherOnly(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const row = assignmentOf(db, auth.membership.classId, c.req.param("id"));
    if (!row) return jsonError(c, 404, "assignment-not-found");
    const schema = assignmentSchema(row);
    const responses = db
      .prepare(
        `SELECT grading_json, review_json, status FROM task_responses
         WHERE assignment_id = ? AND status IN ('submitted','reviewed')`,
      )
      .all(row.id) as { grading_json: string | null; review_json: string | null; status: string }[];

    const stats = schema.questions.map((q) => {
      if (q.type === "fill") {
        const perBlank: Record<string, { correct: number; wrong: Record<string, number> }> = {};
        for (const b of q.blanks) perBlank[b.id] = { correct: 0, wrong: {} };
        for (const r of responses) {
          const g = r.grading_json
            ? parseJsonColumn<Record<string, QuestionGrading>>(r.grading_json, {})
            : null;
          const fq = g?.[q.id];
          if (!fq || fq.type !== "fill") continue;
          for (const b of q.blanks) {
            const entry = fq.blanks[b.id];
            if (!entry) continue;
            if (entry.correct) perBlank[b.id].correct += 1;
            else if (entry.answer.trim() !== "") {
              const key = entry.answer.trim();
              perBlank[b.id].wrong[key] = (perBlank[b.id].wrong[key] ?? 0) + 1;
            }
          }
        }
        return {
          questionId: q.id,
          type: "fill",
          blanks: Object.entries(perBlank).map(([blankId, s]) => ({
            blankId,
            correctRate: responses.length === 0 ? 0 : s.correct / responses.length,
            topWrong: Object.entries(s.wrong)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([answer, count]) => ({ answer, count })),
          })),
        };
      }
      if (q.type === "choice") {
        let correct = 0;
        const optionCounts: Record<string, number> = {};
        for (const o of q.options) optionCounts[o.id] = 0;
        for (const r of responses) {
          const g = r.grading_json
            ? parseJsonColumn<Record<string, QuestionGrading>>(r.grading_json, {})
            : null;
          const cq = g?.[q.id];
          if (!cq || cq.type !== "choice") continue;
          if (cq.correct) correct += 1;
          for (const id of cq.selected) if (id in optionCounts) optionCounts[id] += 1;
        }
        return {
          questionId: q.id,
          type: "choice",
          correctRate: responses.length === 0 ? 0 : correct / responses.length,
          optionCounts,
        };
      }
      let reviewed = 0;
      let scoreSum = 0;
      for (const r of responses) {
        const review = parseReview(r.review_json);
        const s = review.questions[q.id]?.score;
        if (typeof s === "number") {
          reviewed += 1;
          scoreSum += s;
        }
      }
      return {
        questionId: q.id,
        type: "short",
        reviewedCount: reviewed,
        averageScore: reviewed === 0 ? null : Math.round((scoreSum / reviewed) * 100) / 100,
      };
    });

    return c.json({ submittedCount: responses.length, stats });
  });
}
