import { Hono } from "hono";
import { jsonError, requireMembership, type AppVariables } from "../http/context.ts";
import { parseJsonColumn, prepareCached } from "../db/client.ts";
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

const STUDENTS_SORTED_SQL = `SELECT u.student_no AS studentNo, u.name, u.id AS userId
         FROM class_members m JOIN users u ON u.id = m.user_id
         WHERE m.class_id = ? AND m.role = 'student'
         ORDER BY u.student_no`;

const LATEST_MATRIX_SQL = `SELECT s.user_id AS userId, s.stage_index AS stageIndex, s.score, s.total, s.passed,
                s.id AS submissionId, s.submitted_at AS submittedAt, MAX(s.attempt_no) AS attemptNo
         FROM class_members m
         JOIN submissions s ON s.lab_id = ? AND s.user_id = m.user_id
         WHERE m.class_id = ? AND s.stage_index BETWEEN 1 AND ?
         GROUP BY s.lab_id, s.user_id, s.stage_index`;

const CLASS_PROJECTS_SQL = `SELECT p.user_id AS userId, p.current_stage AS currentStage, p.updated_at AS updatedAt
         FROM class_members m
         JOIN student_projects p ON p.user_id = m.user_id
         WHERE m.class_id = ? AND p.lab_id = ?`;

const STUDENTS_UNSORTED_SQL = `SELECT u.student_no AS studentNo, u.name, u.id AS userId
         FROM class_members m JOIN users u ON u.id = m.user_id
         WHERE m.class_id = ? AND m.role = 'student'`;

const LATEST_STUDY_SQL = `SELECT s.user_id AS userId, s.stage_index AS stageIndex,
                s.kc_evidence AS kcEvidence, MAX(s.attempt_no) AS attemptNo, s.passed,
                s.submitted_at AS submittedAt
         FROM class_members m
         JOIN submissions s ON s.lab_id = ? AND s.user_id = m.user_id
         WHERE m.class_id = ?
         GROUP BY s.lab_id, s.user_id, s.stage_index`;

const HINT_EVENTS_SQL = `SELECT h.user_id AS userId, h.stage_index AS stageIndex, h.level AS level,
                h.opened_at AS openedAt
         FROM hint_events h
         JOIN class_members m ON m.user_id = h.user_id AND m.class_id = ?
         WHERE h.lab_id = ?
         ORDER BY h.opened_at`;

const SUBMISSION_DETAIL_SQL = `SELECT s.id, s.stage_index AS stageIndex, s.score, s.total, s.passed,
                s.test_summary AS testSummary, s.submitted_at AS submittedAt,
                u.student_no AS studentNo, u.name
         FROM submissions s
         JOIN users u ON u.id = s.user_id
         JOIN class_members m ON m.user_id = s.user_id AND m.class_id = ?
         WHERE s.id = ?`;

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

    const students = prepareCached(db, STUDENTS_SORTED_SQL).all(classId) as {
      studentNo: string;
      name: string;
      userId: string;
    }[];

    const latest = prepareCached(db, LATEST_MATRIX_SQL).all(labId, classId, lab.stageCount) as {
      userId: string;
      stageIndex: number;
      score: number;
      total: number;
      passed: number;
      submissionId: string;
      submittedAt: string;
      attemptNo: number;
    }[];

    const projects = prepareCached(db, CLASS_PROJECTS_SQL).all(classId, labId) as {
      userId: string;
      currentStage: number;
      updatedAt: string;
    }[];

    const cellsByUser = new Map<string, Record<number, MatrixCell>>();
    const lastByUser = new Map<string, string>();
    for (const row of latest) {
      let cells = cellsByUser.get(row.userId);
      if (!cells) {
        cells = {};
        cellsByUser.set(row.userId, cells);
      }
      cells[row.stageIndex] = {
        stageIndex: row.stageIndex,
        score: row.score,
        total: row.total,
        passed: row.passed === 1,
        submissionId: row.submissionId,
        submittedAt: row.submittedAt,
        attempts: row.attemptNo,
      };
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

    const students = prepareCached(db, STUDENTS_UNSORTED_SQL).all(classId) as {
      studentNo: string;
      name: string;
      userId: string;
    }[];
    const byUser = new Map(students.map((student) => [student.userId, student]));

    const latest = prepareCached(db, LATEST_STUDY_SQL).all(labId, classId) as {
      userId: string;
      stageIndex: number;
      kcEvidence: string;
      attemptNo: number;
      passed: number;
      submittedAt: string;
    }[];

    const hintRows = prepareCached(db, HINT_EVENTS_SQL).all(classId, labId) as {
      userId: string;
      stageIndex: number;
      level: number;
      openedAt: string;
    }[];

    const judgedAt = new Map<string, string>();
    for (const row of latest) judgedAt.set(`${row.userId}:${row.stageIndex}`, row.submittedAt);

    const levelsByUserStage = new Map<string, Set<number>>();
    let hintTotal = 0;
    for (const row of hintRows) {
      hintTotal += 1;
      const key = `${row.userId}:${row.stageIndex}`;
      const cutoff = judgedAt.get(key);
      if (cutoff !== undefined && row.openedAt > cutoff) continue;
      let levels = levelsByUserStage.get(key);
      if (!levels) {
        levels = new Set<number>();
        levelsByUserStage.set(key, levels);
      }
      levels.add(row.level);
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

    const row = prepareCached(c.get("db"), SUBMISSION_DETAIL_SQL).get(
      auth.membership.classId,
      submissionId,
    ) as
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
