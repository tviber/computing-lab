// @vitest-environment node
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { openMemoryDb } from "../db/client.ts";
import { attachDb, attachSession, type AppVariables } from "../http/context.ts";
import { insertSubmission } from "../judge/pipeline.ts";
import { judgeEvidence, parseKcEvidence } from "../knowledge.ts";
import { recordHint } from "../study.ts";
import { dashboardRoutes } from "./dashboard.ts";
import { decodingRoutes } from "./decoding.ts";

const CLASS_ID = "c1";

function setup() {
  const db = openMemoryDb();
  db.prepare("INSERT INTO classes (id, name, invite_code) VALUES (?, ?, ?)").run(
    CLASS_ID,
    "一班",
    "CLASS26",
  );
  const seed = (id: string, studentNo: string, name: string, role: "teacher" | "user") => {
    db.prepare(
      "INSERT INTO users (id, student_no, name, password_hash, role) VALUES (?, ?, ?, 'x', ?)",
    ).run(id, studentNo, name, role);
    db.prepare("INSERT INTO class_members (id, class_id, user_id, role) VALUES (?, ?, ?, ?)").run(
      `${id}-m`,
      CLASS_ID,
      id,
      role === "teacher" ? "teacher" : "student",
    );
  };
  seed("teacher", "T1", "王老师", "teacher");
  seed("s1", "20260101", "张三", "user");
  seed("s2", "20260102", "李四", "user");

  const session = (userId: string) => {
    db.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").run(
      `sess-${userId}`,
      userId,
      new Date(Date.now() + 3600_000).toISOString(),
    );
    return `lab_session=sess-${userId}`;
  };

  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", attachDb(db), attachSession());
  app.route("/api/classes/:classId/labs/decoding", decodingRoutes());
  app.route("/api/classes/:classId/dashboard", dashboardRoutes());

  return {
    db,
    app,
    teacherCookie: session("teacher"),
    s1Cookie: session("s1"),
    s2Cookie: session("s2"),
  };
}

function call(
  app: Hono<{ Variables: AppVariables }>,
  method: string,
  path: string,
  body?: unknown,
  cookie?: string,
) {
  return app.fetch(
    new Request(`http://lab.test${path}`, {
      method,
      headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

function projectFor(db: ReturnType<typeof openMemoryDb>, userId: string, labId: string) {
  const id = `proj-${userId}-${labId}`;
  db.prepare(
    "INSERT INTO student_projects (id, user_id, class_id, lab_id) VALUES (?, ?, ?, ?)",
  ).run(id, userId, CLASS_ID, labId);
  return id;
}

/**
 * Pin a project's event time so "hint before submission" is a fact of the test
 * rather than a race with the millisecond clock.
 */
function backdate(
  db: ReturnType<typeof openMemoryDb>,
  table: "submissions" | "hint_events",
  projectId: string,
  iso: string,
) {
  const column = table === "submissions" ? "submitted_at" : "opened_at";
  db.prepare(`UPDATE ${table} SET ${column} = ? WHERE project_id = ?`).run(iso, projectId);
}

type StudyResponse = {
  hintTotal: number;
  kcs: {
    kc: string;
    stageIndex: number;
    mastered: number;
    gaps: StudyStudentRow[];
    shaky: StudyStudentRow[];
  }[];
};

type StudyStudentRow = {
  name: string;
  status: string;
  detail?: string;
  attempts: number;
  hints: number;
  mastery: string;
};

describe("study record", () => {
  let ctx: ReturnType<typeof setup>;

  beforeEach(() => {
    ctx = setup();
  });

  it("records hint opens and reports them in the project payload", async () => {
    const path = `/api/classes/${CLASS_ID}/labs/decoding`;
    const first = await call(
      ctx.app,
      "POST",
      `${path}/hint`,
      { stageIndex: 1, level: 1 },
      ctx.s1Cookie,
    );
    expect(first.status).toBe(200);
    expect(await first.json()).toEqual({ recorded: true, hintsOpened: 1 });

    // Re-reading the same hint is another event, but still one hint asked for.
    const reopen = await call(
      ctx.app,
      "POST",
      `${path}/hint`,
      { stageIndex: 1, level: 1 },
      ctx.s1Cookie,
    );
    expect(await reopen.json()).toEqual({ recorded: true, hintsOpened: 1 });

    await call(ctx.app, "POST", `${path}/hint`, { stageIndex: 1, level: 2 }, ctx.s1Cookie);
    const project = await call(ctx.app, "GET", `${path}/project`, undefined, ctx.s1Cookie);
    const payload = (await project.json()) as {
      hintsByStage: Record<string, number>;
      attemptsByStage: Record<string, number>;
    };
    expect(payload.hintsByStage).toEqual({ 1: 2 });
    expect(payload.attemptsByStage).toEqual({});
  });

  it("rejects a hint level outside the supported range", async () => {
    const response = await call(
      ctx.app,
      "POST",
      `/api/classes/${CLASS_ID}/labs/decoding/hint`,
      { stageIndex: 1, level: 13 },
      ctx.s1Cookie,
    );
    expect(response.status).toBe(400);
  });

  it("rejects a hint open for a stage the lab does not have", async () => {
    const response = await call(
      ctx.app,
      "POST",
      `/api/classes/${CLASS_ID}/labs/decoding/hint`,
      { stageIndex: 99, level: 1 },
      ctx.s1Cookie,
    );
    expect(response.status).toBe(400);
  });

  it("numbers attempts and stores the KC evidence of each submission", () => {
    const projectId = projectFor(ctx.db, "s1", "logistic-regression");
    const judgment = {
      passed: false,
      testSummary: {
        parts: [
          { id: "calibration", ok: false, detail: "4 / 6 条分对" },
          { id: "prior", ok: true, detail: "空短信 32%" },
        ],
      },
    };
    const insert = () =>
      insertSubmission(ctx.db, {
        projectId,
        userId: "s1",
        labId: "logistic-regression",
        stageIndex: 2,
        snapshot: {},
        score: 1,
        total: 2,
        passed: false,
        testSummary: judgment.testSummary,
        evidence: judgeEvidence("logistic-regression", 2, judgment),
      });

    insert();
    insert();

    const rows = ctx.db
      .prepare(
        "SELECT attempt_no AS attemptNo, kc_evidence AS kcEvidence FROM submissions ORDER BY attempt_no",
      )
      .all() as { attemptNo: number; kcEvidence: string }[];
    expect(rows.map((row) => row.attemptNo)).toEqual([1, 2]);
    const evidence = parseKcEvidence(JSON.parse(rows[1].kcEvidence));
    expect(evidence.map((item) => [item.kc, item.status])).toEqual([
      ["logistic-regression.weight-calibration", "missing"],
      ["logistic-regression.bias-prior", "demonstrated"],
    ]);
  });

  it("groups the class by the knowledge component they missed", async () => {
    const labId = "logistic-regression";
    const s1Project = projectFor(ctx.db, "s1", labId);
    const s2Project = projectFor(ctx.db, "s2", labId);

    // 张三: one attempt, the word weights are still wrong.
    insertSubmission(ctx.db, {
      projectId: s1Project,
      userId: "s1",
      labId,
      stageIndex: 2,
      snapshot: {},
      score: 1,
      total: 2,
      passed: false,
      testSummary: {},
      evidence: judgeEvidence(labId, 2, {
        passed: false,
        testSummary: {
          parts: [
            { id: "calibration", ok: false, detail: "4 / 6 条分对" },
            { id: "prior", ok: true },
          ],
        },
      }),
    });

    // 李四: passes on the second attempt after reading two hints.
    // The hints are recorded first and backdated so the test does not depend on
    // the millisecond clock: help-seeking only counts before the submission.
    recordHint(ctx.db, { id: s2Project, userId: "s2", labId }, 2, 1);
    recordHint(ctx.db, { id: s2Project, userId: "s2", labId }, 2, 2);
    backdate(ctx.db, "hint_events", s2Project, "2026-01-01T00:00:00.000Z");
    for (let attempt = 0; attempt < 2; attempt += 1) {
      insertSubmission(ctx.db, {
        projectId: s2Project,
        userId: "s2",
        labId,
        stageIndex: 2,
        snapshot: {},
        score: 2,
        total: 2,
        passed: true,
        testSummary: {},
        evidence: judgeEvidence(labId, 2, {
          passed: true,
          testSummary: {
            parts: [
              { id: "calibration", ok: true },
              { id: "prior", ok: true },
            ],
          },
        }),
      });
    }
    backdate(ctx.db, "submissions", s2Project, "2026-01-02T00:00:00.000Z");

    const response = await call(
      ctx.app,
      "GET",
      `/api/classes/${CLASS_ID}/dashboard/study?lab=${labId}`,
      undefined,
      ctx.teacherCookie,
    );
    expect(response.status).toBe(200);
    const payload = (await response.json()) as StudyResponse;
    expect(payload.hintTotal).toBe(2);

    const weights = payload.kcs.find((kc) => kc.kc === "logistic-regression.weight-calibration")!;
    expect(weights).toMatchObject({ stageIndex: 2, mastered: 0 });
    expect(weights.gaps).toHaveLength(1);
    expect(weights.gaps[0]).toMatchObject({
      name: "张三",
      status: "missing",
      attempts: 1,
      hints: 0,
      mastery: "gap",
    });
    expect(weights.gaps[0].detail).toContain("4 / 6 条分对");

    // A pass on the second attempt after two hints is reported as shaky —
    // not folded into `mastered` where the teacher would never see it.
    expect(weights.shaky).toHaveLength(1);
    expect(weights.shaky[0]).toMatchObject({
      name: "李四",
      status: "demonstrated",
      attempts: 2,
      hints: 2,
      mastery: "shaky",
    });

    const prior = payload.kcs.find((kc) => kc.kc === "logistic-regression.bias-prior")!;
    // 张三 did demonstrate the bias prior even though the stage as a whole failed.
    expect(prior).toMatchObject({ mastered: 1, gaps: [] });
    expect(prior.shaky).toHaveLength(1);
  });

  it("does not count hints opened after the pass, so review cannot undo mastery", async () => {
    const labId = "logistic-regression";
    const projectId = projectFor(ctx.db, "s1", labId);
    const submissionId = insertSubmission(ctx.db, {
      projectId,
      userId: "s1",
      labId,
      stageIndex: 2,
      snapshot: {},
      score: 2,
      total: 2,
      passed: true,
      testSummary: {},
      evidence: judgeEvidence(labId, 2, {
        passed: true,
        testSummary: {
          parts: [
            { id: "calibration", ok: true },
            { id: "prior", ok: true },
          ],
        },
      }),
    });
    ctx.db
      .prepare("UPDATE submissions SET submitted_at = ? WHERE id = ?")
      .run("2026-01-02T00:00:00.000Z", submissionId);
    // The student passed first try, then went back and read the hints.
    recordHint(ctx.db, { id: projectId, userId: "s1", labId }, 2, 1);
    recordHint(ctx.db, { id: projectId, userId: "s1", labId }, 2, 2);

    const response = await call(
      ctx.app,
      "GET",
      `/api/classes/${CLASS_ID}/dashboard/study?lab=${labId}`,
      undefined,
      ctx.teacherCookie,
    );
    const payload = (await response.json()) as StudyResponse;
    const weights = payload.kcs.find((kc) => kc.kc === "logistic-regression.weight-calibration")!;
    expect(weights).toMatchObject({ mastered: 1 });
    expect(weights.shaky).toHaveLength(0);
    expect(weights.gaps).toHaveLength(0);
  });

  it("drops a stage's hint events on reset so a fresh attempt starts clean", async () => {
    const labId = "decoding";
    const path = `/api/classes/${CLASS_ID}/labs/${labId}`;
    await call(ctx.app, "POST", `${path}/hint`, { stageIndex: 1, level: 1 }, ctx.s1Cookie);
    await call(ctx.app, "POST", `${path}/hint`, { stageIndex: 2, level: 1 }, ctx.s1Cookie);
    await call(ctx.app, "POST", `${path}/hint`, { stageIndex: 2, level: 2 }, ctx.s1Cookie);

    const reset = await call(
      ctx.app,
      "POST",
      `${path}/reset`,
      { scope: "stage", stageIndex: 2, expectedGeneration: 0 },
      ctx.s1Cookie,
    );
    expect(reset.status).toBe(200);

    const rows = ctx.db
      .prepare("SELECT stage_index AS stageIndex, level FROM hint_events ORDER BY stage_index")
      .all() as { stageIndex: number; level: number }[];
    // Stage 1 is preserved; stage 2 starts over with no help-seeking history.
    expect(rows).toEqual([{ stageIndex: 1, level: 1 }]);
    const payload = (await reset.json()) as { hintsByStage: Record<string, number> };
    expect(payload.hintsByStage).toEqual({ 1: 1 });
  });
});
