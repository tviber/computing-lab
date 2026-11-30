import { Hono } from "hono";
import { jsonError, requireMembership, type AppVariables } from "../http/context.ts";
import { parseJsonColumn } from "../db/client.ts";
import { isLabOpenToClass, labInfo } from "../labs.ts";
import { allKnowledge, parseKcEvidence } from "../knowledge.ts";
import { masteryOf } from "../../src/shared/lab/knowledge.ts";

type MatrixCell = {
  stageIndex: number;
  score: number;
  total: number;
  passed: boolean;
  submissionId: string;
  submittedAt: string;
  /** 1-based ordinal: a pass on attempt 4 is weaker evidence than attempt 1. */
  attempts: number;
};

export type MatrixRow = {
  userId: string;
  studentNo: string;
  name: string;
  currentStage: number;
  cells: Record<number, MatrixCell>;
  lastActiveAt: string | null;
};

const DEFAULT_LAB_ID = "calculator";

export function dashboardRoutes() {
  const app = new Hono<{ Variables: AppVariables }>();

  app.get("/", (c) => {
    const auth = requireMembership(c, "teacher");
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const labId = c.req.query("lab") ?? DEFAULT_LAB_ID;
    const lab = labInfo(labId);
    if (!lab) return jsonError(c, 404, "unknown-lab");
    const db = c.get("db");
    if (auth.user.role !== "admin" && !isLabOpenToClass(db, labId, auth.membership.classId)) {
      return jsonError(c, 403, "lab-not-available");
    }
    const classId = auth.membership.classId;

    const students = db
      .prepare(
        `SELECT u.student_no AS studentNo, u.name, u.id AS userId
         FROM class_members m JOIN users u ON u.id = m.user_id
         WHERE m.class_id = ? AND m.role = 'student'
         ORDER BY u.student_no`,
      )
      .all(classId) as { studentNo: string; name: string; userId: string }[];

    const latest = db
      .prepare(
        `SELECT s.user_id AS userId, s.stage_index AS stageIndex, s.score, s.total, s.passed,
                s.id AS submissionId, s.submitted_at AS submittedAt, s.attempt_no AS attemptNo
         FROM submissions s
         JOIN class_members m ON m.user_id = s.user_id AND m.class_id = ?
         WHERE s.lab_id = ? AND s.stage_index BETWEEN 1 AND ?
           AND s.attempt_no = (
             SELECT MAX(x.attempt_no) FROM submissions x
             WHERE x.user_id = s.user_id AND x.stage_index = s.stage_index AND x.lab_id = s.lab_id
           )`,
      )
      .all(classId, labId, lab.stageCount) as {
      userId: string;
      stageIndex: number;
      score: number;
      total: number;
      passed: number;
      submissionId: string;
      submittedAt: string;
      attemptNo: number;
    }[];

    const projects = db
      .prepare(
        `SELECT p.user_id AS userId, p.current_stage AS currentStage, p.updated_at AS updatedAt
         FROM student_projects p
         JOIN class_members m ON m.user_id = p.user_id AND m.class_id = ?
         WHERE p.lab_id = ?`,
      )
      .all(classId, labId) as { userId: string; currentStage: number; updatedAt: string }[];

    const cellsByUser = new Map<string, Record<number, MatrixCell>>();
    const lastByUser = new Map<string, string>();
    for (const row of latest) {
      const cells = cellsByUser.get(row.userId) ?? {};
      cells[row.stageIndex] = {
        stageIndex: row.stageIndex,
        score: row.score,
        total: row.total,
        passed: row.passed === 1,
        submissionId: row.submissionId,
        submittedAt: row.submittedAt,
        attempts: row.attemptNo,
      };
      cellsByUser.set(row.userId, cells);
      const prev = lastByUser.get(row.userId);
      if (!prev || row.submittedAt > prev) lastByUser.set(row.userId, row.submittedAt);
    }

    const stageByUser = new Map<string, number>();
    for (const row of projects) {
      stageByUser.set(row.userId, row.currentStage);
      const prev = lastByUser.get(row.userId);
      if (!prev || row.updatedAt > prev) lastByUser.set(row.userId, row.updatedAt);
    }

    const rows: MatrixRow[] = students.map((s) => ({
      userId: s.userId,
      studentNo: s.studentNo,
      name: s.name,
      currentStage: stageByUser.get(s.userId) ?? 1,
      cells: cellsByUser.get(s.userId) ?? {},
      lastActiveAt: lastByUser.get(s.userId) ?? null,
    }));

    return c.json({ classId, className: auth.membership.className, labId, rows });
  });

  /**
   * Knowledge-component report: group the class by the concept they are stuck
   * on, not by whether they passed. A stage pass on attempt 6 with three hints
   * is exactly the case the matrix cannot show.
   */
  app.get("/study", (c) => {
    const auth = requireMembership(c, "teacher");
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const labId = c.req.query("lab") ?? DEFAULT_LAB_ID;
    const lab = labInfo(labId);
    if (!lab) return jsonError(c, 404, "unknown-lab");
    const db = c.get("db");
    if (auth.user.role !== "admin" && !isLabOpenToClass(db, labId, auth.membership.classId)) {
      return jsonError(c, 403, "lab-not-available");
    }
    const classId = auth.membership.classId;

    const students = db
      .prepare(
        `SELECT u.student_no AS studentNo, u.name, u.id AS userId
         FROM class_members m JOIN users u ON u.id = m.user_id
         WHERE m.class_id = ? AND m.role = 'student'`,
      )
      .all(classId) as { studentNo: string; name: string; userId: string }[];
    const byUser = new Map(students.map((student) => [student.userId, student]));

    const latest = db
      .prepare(
        `SELECT s.user_id AS userId, s.stage_index AS stageIndex,
                s.kc_evidence AS kcEvidence, s.attempt_no AS attemptNo, s.passed,
                s.submitted_at AS submittedAt
         FROM submissions s
         JOIN class_members m ON m.user_id = s.user_id AND m.class_id = ?
         WHERE s.lab_id = ?
           AND s.attempt_no = (
             SELECT MAX(x.attempt_no) FROM submissions x
             WHERE x.user_id = s.user_id AND x.stage_index = s.stage_index AND x.lab_id = s.lab_id
           )`,
      )
      .all(classId, labId) as {
      userId: string;
      stageIndex: number;
      kcEvidence: string;
      attemptNo: number;
      passed: number;
      submittedAt: string;
    }[];

    const hintRows = db
      .prepare(
        `SELECT h.user_id AS userId, h.stage_index AS stageIndex, h.level AS level,
                h.opened_at AS openedAt
         FROM hint_events h
         JOIN class_members m ON m.user_id = h.user_id AND m.class_id = ?
         WHERE h.lab_id = ?
         ORDER BY h.opened_at`,
      )
      .all(classId, labId) as {
      userId: string;
      stageIndex: number;
      level: number;
      openedAt: string;
    }[];

    const judgedAt = new Map<string, string>();
    for (const row of latest) judgedAt.set(`${row.userId}:${row.stageIndex}`, row.submittedAt);

    /**
     * Mastery counts distinct hint levels, not opens: re-reading one hint is not
     * the same help-seeking as opening three. It also only counts hints opened
     * before the submission being judged — reading them back after passing is
     * review, and counting it would rewrite a "掌握" into a "勉强通过".
     */
    const levelsByUserStage = new Map<string, Set<number>>();
    let hintTotal = 0;
    for (const row of hintRows) {
      hintTotal += 1;
      const key = `${row.userId}:${row.stageIndex}`;
      const cutoff = judgedAt.get(key);
      if (cutoff !== undefined && row.openedAt > cutoff) continue;
      const levels = levelsByUserStage.get(key) ?? new Set<number>();
      levels.add(row.level);
      levelsByUserStage.set(key, levels);
    }

    type StudyStudent = {
      userId: string;
      studentNo: string;
      name: string;
      status: string;
      detail?: string;
      attempts: number;
      hints: number;
      mastery: string;
    };

    const buckets = new Map<
      string,
      {
        kc: string;
        label: string;
        stageIndex: number;
        gaps: StudyStudent[];
        shaky: StudyStudent[];
        mastered: number;
      }
    >();

    for (const claim of allKnowledge(labId)) {
      for (const kc of claim.kcs) {
        buckets.set(`${claim.stageIndex}:${kc.id}`, {
          kc: kc.id,
          label: kc.label,
          stageIndex: claim.stageIndex,
          gaps: [],
          shaky: [],
          mastered: 0,
        });
      }
    }

    for (const row of latest) {
      const evidence = parseKcEvidence(parseJsonColumn(row.kcEvidence, []));
      if (evidence.length === 0) continue;
      const student = byUser.get(row.userId);
      if (!student) continue;
      const key = `${row.userId}:${row.stageIndex}`;
      const hints = levelsByUserStage.get(key)?.size ?? 0;
      const mastery = masteryOf(evidence, { attempts: row.attemptNo, hintsOpened: hints });
      for (const item of evidence) {
        const bucket = buckets.get(`${row.stageIndex}:${item.kc}`);
        if (!bucket) continue;
        const entry: StudyStudent = {
          userId: row.userId,
          studentNo: student.studentNo,
          name: student.name,
          status: item.status,
          ...(item.detail ? { detail: item.detail } : {}),
          attempts: row.attemptNo,
          hints,
          mastery,
        };
        if (item.status !== "demonstrated") {
          bucket.gaps.push(entry);
        } else if (mastery === "shaky") {
          // Passed, but only after repeated attempts or several hints: this is
          // neither a gap nor solid mastery, so it gets its own list instead
          // of being folded into `mastered` and disappearing.
          bucket.shaky.push(entry);
        } else {
          bucket.mastered += 1;
        }
      }
    }

    const byStudentNo = (left: StudyStudent, right: StudyStudent) =>
      left.studentNo.localeCompare(right.studentNo);

    const kcs = [...buckets.values()]
      .filter((bucket) => bucket.gaps.length + bucket.shaky.length + bucket.mastered > 0)
      .sort(
        (left, right) =>
          right.gaps.length - left.gaps.length || right.shaky.length - left.shaky.length,
      )
      .map((bucket) => ({
        ...bucket,
        gaps: bucket.gaps.sort(byStudentNo),
        shaky: bucket.shaky.sort(byStudentNo),
      }));

    return c.json({
      classId,
      labId,
      students: students.length,
      hintTotal,
      kcs,
    });
  });

  app.get("/submissions/:submissionId", (c) => {
    const auth = requireMembership(c, "teacher");
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const submissionId = c.req.param("submissionId");
    if (!submissionId) return jsonError(c, 400, "invalid-submission");

    const row = c
      .get("db")
      .prepare(
        `SELECT s.id, s.stage_index AS stageIndex, s.score, s.total, s.passed,
                s.test_summary AS testSummary, s.submitted_at AS submittedAt,
                u.student_no AS studentNo, u.name
         FROM submissions s
         JOIN users u ON u.id = s.user_id
         JOIN class_members m ON m.user_id = s.user_id AND m.class_id = ?
         WHERE s.id = ?`,
      )
      .get(auth.membership.classId, submissionId) as
      | {
          id: string;
          stageIndex: number;
          score: number;
          total: number;
          passed: number;
          testSummary: string;
          submittedAt: string;
          studentNo: string;
          name: string;
        }
      | undefined;
    if (!row) return jsonError(c, 404, "not-found");
    return c.json({
      ...row,
      passed: row.passed === 1,
      testSummary: parseJsonColumn(row.testSummary, null),
    });
  });

  return app;
}
