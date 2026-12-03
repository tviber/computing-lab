import { describe, expect, it } from "vitest";
import { Hono, type MiddlewareHandler } from "hono";
import { hashPassword } from "../auth/password.ts";
import { createSession } from "../auth/session.ts";
import { newId, openMemoryDb } from "../db/client.ts";
import { attachDb, attachSession, type AppVariables } from "../http/context.ts";
import { LAB_IDS, type LabId } from "../../src/shared/lab/labMetadata.ts";
import type { CalculatorProjectPayload } from "../../src/features/calculator/domain/protocol.ts";
import {
  DELIVERY_CASES,
  DELIVERY_PAIR_CASES,
  pickDelivery,
  pickDeliveryPair,
} from "../../src/features/lunch-shift/domain/delivery.ts";
import { PREP_CASES, expectedPrep } from "../../src/features/lunch-shift/domain/prep.ts";
import { calculatorRoutes } from "./calculator.ts";
import { decodingRoutes } from "./decoding.ts";
import { imageCodingRoutes } from "./imageCoding.ts";
import { lunchShiftRoutes } from "./lunchShift.ts";
import { logisticRegressionRoutes } from "./logisticRegression.ts";
import { statsFoundationsRoutes } from "./statsFoundations.ts";

type LabCase = {
  labId: LabId;
  mount: () => Hono<{ Variables: AppVariables }>;
  gatedStage: number;
  draftBody: Record<string, unknown>;
  judgeBody: Record<string, unknown>;
};

const LAB_CASES: LabCase[] = [
  {
    labId: "calculator",
    mount: calculatorRoutes,
    gatedStage: 7,
    draftBody: {
      stageIndex: 1,
      expectedRevision: 0,
      expectedGeneration: 0,
      graph: { nodes: [], edges: [] },
    },
    judgeBody: { stageIndex: 7, expectedGeneration: 0, graph: { nodes: [], edges: [] } },
  },
  {
    labId: "decoding",
    mount: decodingRoutes,
    gatedStage: 2,
    draftBody: {
      stageIndex: 1,
      expectedRevision: 0,
      expectedGeneration: 0,
      draft: { fills: { "1": "ord(c)" } },
    },
    judgeBody: { stageIndex: 2, expectedGeneration: 0, artifact: { text: "AB" }, code: "" },
  },
  {
    labId: "lunch-shift",
    mount: lunchShiftRoutes,
    gatedStage: 3,
    draftBody: {
      stageIndex: 2,
      expectedRevision: 0,
      expectedGeneration: 0,
      draft: { code: 'def assign_stove(u, c, a, b): return "wait"' },
    },
    judgeBody: {
      stageIndex: 3,
      expectedGeneration: 0,
      draft: { code: "def priority(u, w, c): return u", priority: null },
    },
  },
  {
    labId: "stats-foundations",
    mount: statsFoundationsRoutes,
    gatedStage: 3,
    draftBody: {
      stageIndex: 1,
      expectedRevision: 0,
      expectedGeneration: 0,
      draft: { slope: 3.2, intercept: -22, showSquares: true, answer: 0 },
    },
    judgeBody: {
      stageIndex: 3,
      expectedGeneration: 0,
      draft: { p: 0.7, viewMode: "likelihood", answer: 0 },
    },
  },
  {
    labId: "logistic-regression",
    mount: logisticRegressionRoutes,
    gatedStage: 4,
    draftBody: {
      stageIndex: 1,
      expectedRevision: 0,
      expectedGeneration: 0,
      draft: { weights: { 中奖: 2 } },
    },
    judgeBody: { stageIndex: 4, expectedGeneration: 0, draft: { eta: 0.1, epochs: 12 } },
  },
  {
    labId: "image-coding",
    mount: imageCodingRoutes,
    gatedStage: 3,
    draftBody: {
      stageIndex: 1,
      expectedRevision: 0,
      expectedGeneration: 0,
      draft: { n: 8 },
    },
    judgeBody: {
      stageIndex: 3,
      expectedGeneration: 0,
      toners: [1, 6],
    },
  },
];

async function setupEnv() {
  const db = openMemoryDb();
  const classId = newId();
  db.prepare("INSERT INTO classes (id, name, invite_code) VALUES (?, ?, ?)").run(
    classId,
    "教师测试班",
    "invite-staff",
  );
  db.prepare(
    "INSERT INTO lab_settings (lab_id, hidden, open_class_ids) VALUES ('image-coding', 0, ?)",
  ).run(JSON.stringify([classId]));
  const mkUser = async (no: string, role: string, memberRole: string | null) => {
    const id = newId();
    db.prepare(
      "INSERT INTO users (id, student_no, name, password_hash, role) VALUES (?, ?, ?, ?, ?)",
    ).run(id, no, no, await hashPassword("pass"), role);
    if (memberRole) {
      db.prepare("INSERT INTO class_members (id, class_id, user_id, role) VALUES (?, ?, ?, ?)").run(
        newId(),
        classId,
        id,
        memberRole,
      );
    }
    return id;
  };
  const studentId = await mkUser("stu-1", "user", "student");
  const teacherId = await mkUser("tea-1", "teacher", "teacher");
  const adminId = await mkUser("adm-1", "admin", null);

  const app = new Hono<{ Variables: AppVariables }>();
  app.use(
    "/api/*",
    attachDb(db),
    attachSession() as MiddlewareHandler<{ Variables: AppVariables }>,
  );
  for (const c of LAB_CASES) {
    app.route(`/api/classes/:classId/labs/${c.labId}`, c.mount());
  }

  const cookieFor = (userId: string) => `lab_session=${createSession(db, userId).id}`;
  return { db, classId, studentId, teacherId, adminId, app, cookieFor };
}

const labUrl = (classId: string, labId: LabId, path: string) =>
  `http://lab.test/api/classes/${classId}/labs/${labId}${path}`;

describe("shared staff privilege abstraction across all registered labs", () => {
  it("covers every registered LAB_ID", () => {
    expect(LAB_CASES.map((c) => c.labId).sort()).toEqual([...LAB_IDS].sort());
  });

  it.each(LAB_CASES)(
    "$labId: applies navigation policy and grants all roles isolated self-reset",
    async ({ labId, gatedStage, draftBody, judgeBody }) => {
      const { db, classId, studentId, teacherId, adminId, app, cookieFor } = await setupEnv();
      const studentCookie = cookieFor(studentId);
      const teacherCookie = cookieFor(teacherId);
      const adminCookie = cookieFor(adminId);
      const staffFreeNavigation = !["logistic-regression", "calculator"].includes(labId);

      const stuProjRes = await app.fetch(
        new Request(labUrl(classId, labId, "/project"), { headers: { cookie: studentCookie } }),
      );
      expect(stuProjRes.status).toBe(200);
      expect(await stuProjRes.json()).toMatchObject({ staffFreeNavigation: false });

      const teaProjRes = await app.fetch(
        new Request(labUrl(classId, labId, "/project"), { headers: { cookie: teacherCookie } }),
      );
      expect(teaProjRes.status).toBe(200);
      expect(await teaProjRes.json()).toMatchObject({ staffFreeNavigation });

      const admProjRes = await app.fetch(
        new Request(labUrl(classId, labId, "/project"), { headers: { cookie: adminCookie } }),
      );
      expect(admProjRes.status).toBe(200);
      expect(await admProjRes.json()).toMatchObject({ staffFreeNavigation });

      const stuJudge = await app.fetch(
        new Request(labUrl(classId, labId, "/judge"), {
          method: "POST",
          headers: { cookie: studentCookie, "content-type": "application/json" },
          body: JSON.stringify(judgeBody),
        }),
      );
      expect(stuJudge.status).toBe(409);
      expect(await stuJudge.json()).toMatchObject({ error: "stage-locked" });

      const stuDraft = await app.fetch(
        new Request(labUrl(classId, labId, "/draft"), {
          method: "PUT",
          headers: { cookie: studentCookie, "content-type": "application/json" },
          body: JSON.stringify(draftBody),
        }),
      );
      expect(stuDraft.status).toBe(200);

      for (const [userId, cookie] of [
        [teacherId, teacherCookie],
        [adminId, adminCookie],
      ] as const) {
        const putDraft = await app.fetch(
          new Request(labUrl(classId, labId, "/draft"), {
            method: "PUT",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify(draftBody),
          }),
        );
        expect(putDraft.status).toBe(200);

        const judgeRes = await app.fetch(
          new Request(labUrl(classId, labId, "/judge"), {
            method: "POST",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify(judgeBody),
          }),
        );
        expect(judgeRes.status).toBe(staffFreeNavigation ? 200 : 409);
        if (!staffFreeNavigation) {
          expect(await judgeRes.json()).toMatchObject({ error: "stage-locked" });
        }

        const projectRow = db
          .prepare(
            "SELECT id FROM student_projects WHERE class_id = ? AND user_id = ? AND lab_id = ?",
          )
          .get(classId, userId, labId) as { id: string };
        db.prepare(
          "INSERT INTO cpu_guided_first_answers (project_id, stage_index, prompt_id, option_index) VALUES (?, ?, ?, ?)",
        ).run(projectRow.id, gatedStage, "probe", 0);

        const beforeResetSubs = db
          .prepare("SELECT COUNT(*) AS n FROM submissions WHERE project_id = ?")
          .get(projectRow.id) as { n: number };
        expect(beforeResetSubs.n).toBe(staffFreeNavigation ? 1 : 0);

        const resetRes = await app.fetch(
          new Request(labUrl(classId, labId, "/reset"), {
            method: "POST",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify({ scope: "lab" }),
          }),
        );
        expect(resetRes.status).toBe(200);
        expect(await resetRes.json()).toMatchObject({
          labId,
          currentStage: 1,
          passedStages: [],
          drafts: {},
          draftRevisions: {},
          projectGeneration: 1,
          staffFreeNavigation,
        });

        const staleDraftRes = await app.fetch(
          new Request(labUrl(classId, labId, "/draft"), {
            method: "PUT",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify({ ...draftBody, expectedRevision: 0, expectedGeneration: 0 }),
          }),
        );
        expect(staleDraftRes.status).toBe(200);
        expect(await staleDraftRes.json()).toMatchObject({
          applied: false,
          revision: 0,
          projectGeneration: 1,
        });

        const staleJudgeRes = await app.fetch(
          new Request(labUrl(classId, labId, "/judge"), {
            method: "POST",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify({ ...judgeBody, expectedGeneration: 0 }),
          }),
        );
        expect(staleJudgeRes.status).toBe(409);
        expect(await staleJudgeRes.json()).toMatchObject({ error: "stale-project-generation" });

        const freshDraftRes = await app.fetch(
          new Request(labUrl(classId, labId, "/draft"), {
            method: "PUT",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify({ ...draftBody, expectedRevision: 0, expectedGeneration: 1 }),
          }),
        );
        expect(freshDraftRes.status).toBe(200);
        expect(await freshDraftRes.json()).toMatchObject({
          applied: true,
          revision: 1,
          projectGeneration: 1,
        });
        await app.fetch(
          new Request(labUrl(classId, labId, "/reset"), {
            method: "POST",
            headers: { cookie, "content-type": "application/json" },
            body: JSON.stringify({ scope: "lab" }),
          }),
        );

        const afterResetSubs = db
          .prepare("SELECT COUNT(*) AS n FROM submissions WHERE project_id = ?")
          .get(projectRow.id) as { n: number };
        expect(afterResetSubs.n).toBe(0);

        const afterResetGuided = db
          .prepare("SELECT COUNT(*) AS n FROM cpu_guided_first_answers WHERE project_id = ?")
          .get(projectRow.id) as { n: number };
        expect(afterResetGuided.n).toBe(0);
      }

      const stuAfter = await app.fetch(
        new Request(labUrl(classId, labId, "/project"), { headers: { cookie: studentCookie } }),
      );
      const stuBody = (await stuAfter.json()) as { drafts: Record<string, unknown> };
      expect(Object.keys(stuBody.drafts).length).toBeGreaterThan(0);
      const stuReset = await app.request(labUrl(classId, labId, "/reset"), {
        method: "POST",
        headers: { cookie: studentCookie, "content-type": "application/json" },
        body: JSON.stringify({ scope: "lab" }),
      });
      expect(stuReset.status).toBe(200);
      expect(await stuReset.json()).toMatchObject({
        currentStage: 1,
        drafts: {},
        projectGeneration: 1,
      });
    },
  );

  it("resets the chosen stage and every later record while preserving earlier work", async () => {
    const { db, classId, studentId, teacherId, app, cookieFor } = await setupEnv();
    const labId = "logistic-regression";
    const projectId = newId();
    db.prepare(
      `INSERT INTO student_projects
      (id, user_id, class_id, lab_id, current_stage, passed_stages, draft_graph, draft_revisions)
      VALUES (?, ?, ?, ?, 5, '[1,2,3,4,5]', '{"1":{},"2":{},"4":{}}', '{"1":8,"2":2,"4":4}')`,
    ).run(projectId, studentId, classId, labId);
    for (const stage of [1, 2, 4, 7]) {
      db.prepare(
        `INSERT INTO submissions
        (id, project_id, user_id, lab_id, stage_index, snapshot_graph, score, total, passed, test_summary)
        VALUES (?, ?, ?, ?, ?, '{}', 1, 1, 1, '{}')`,
      ).run(newId(), projectId, studentId, labId, stage);
      db.prepare(
        "INSERT INTO cpu_guided_first_answers (project_id, stage_index, prompt_id, option_index) VALUES (?, ?, 'probe', 0)",
      ).run(projectId, stage);
    }
    const resetUrl = labUrl(classId, labId, "/reset");
    const reset = (body: unknown, cookie = cookieFor(studentId)) =>
      app.request(resetUrl, {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await reset({ scope: "stage", stageIndex: 2 }, "")).status).toBe(401);
    expect((await reset({})).status).toBe(400);
    for (const stageIndex of [null, true, "2", 0, 1.5, 8]) {
      expect((await reset({ scope: "stage", stageIndex })).status).toBe(400);
    }
    expect((await reset({ scope: "lab", userId: studentId }, cookieFor(teacherId))).status).toBe(
      200,
    );
    const response = await reset({ scope: "stage", stageIndex: 2 });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      currentStage: 2,
      passedStages: [1],
      drafts: { 1: {} },
      draftRevisions: { 1: 8 },
      projectGeneration: 1,
      runSummaries: { s1: {}, s2: null, s4: null },
    });
    for (const table of ["submissions", "cpu_guided_first_answers"]) {
      const rows = db
        .prepare(`SELECT stage_index AS stage FROM ${table} WHERE project_id = ?`)
        .all(projectId);
      expect(rows).toEqual([{ stage: 1 }]);
    }
  });

  it("resets the bonus chain from a chosen bonus while preserving earlier bonus levels", async () => {
    const { db, classId, studentId, app, cookieFor } = await setupEnv();
    const projectId = newId();
    db.prepare(
      `INSERT INTO student_projects
      (id, user_id, class_id, lab_id, current_stage, passed_stages, draft_graph, draft_revisions)
      VALUES (?, ?, ?, 'logistic-regression', 7, '[1,2,3,4,5,6]',
        '{"1":{},"2":{},"3":{},"4":{},"5":{},"6":{}}',
        '{"1":8,"2":2,"3":3,"4":4,"5":2,"6":1}')`,
    ).run(projectId, studentId, classId);
    for (const stage of [1, 2, 3, 4, 5, 6]) {
      db.prepare(
        `INSERT INTO submissions
        (id, project_id, user_id, lab_id, stage_index, snapshot_graph, score, total, passed, test_summary)
        VALUES (?, ?, ?, 'logistic-regression', ?, '{}', 1, 1, 1, '{}')`,
      ).run(newId(), projectId, studentId, stage);
    }

    const response = await app.request(labUrl(classId, "logistic-regression", "/reset"), {
      method: "POST",
      headers: { cookie: cookieFor(studentId), "content-type": "application/json" },
      body: JSON.stringify({ scope: "stage", stageIndex: 6, expectedGeneration: 0 }),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      currentStage: 6,
      passedStages: [1, 2, 3, 4, 5],
      drafts: { 1: {}, 2: {}, 3: {}, 4: {}, 5: {} },
      draftRevisions: { 1: 8, 2: 2, 3: 3, 4: 4, 5: 2 },
    });
    expect(
      db
        .prepare(
          "SELECT stage_index AS stage FROM submissions WHERE project_id = ? ORDER BY stage_index",
        )
        .all(projectId),
    ).toEqual([{ stage: 1 }, { stage: 2 }, { stage: 3 }, { stage: 4 }, { stage: 5 }]);
  });

  it.each([
    {
      labId: "calculator",
      fromStage: 1,
      completed: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
      preserved: [],
    },
    {
      labId: "calculator",
      fromStage: 3,
      completed: [1, 2, 3, 4, 9, 10, 11, 12],
      preserved: [1, 2, 9, 10, 11, 12],
    },
    {
      labId: "calculator",
      fromStage: 2,
      completed: [1, 2, 3, 9, 10, 11, 12],
      preserved: [1, 9, 10],
    },
    {
      labId: "calculator",
      fromStage: 9,
      completed: [1, 2, 3, 9, 10, 11, 12],
      preserved: [1, 2, 3, 10, 11, 12],
    },
    { labId: "lunch-shift", fromStage: 4, completed: [1, 2, 3, 4, 5], preserved: [1, 2, 3] },
    { labId: "lunch-shift", fromStage: 3, completed: [1, 2, 3, 4, 5], preserved: [1, 2] },
  ] satisfies {
    labId: LabId;
    fromStage: number;
    completed: number[];
    preserved: number[];
  }[])(
    "$labId reset at $fromStage preserves independent branches",
    async ({ labId, fromStage, completed, preserved }) => {
      const { db, classId, studentId, app, cookieFor } = await setupEnv();
      const projectId = newId();
      const drafts = Object.fromEntries(completed.map((stage) => [stage, { stage }]));
      const revisions = Object.fromEntries(completed.map((stage) => [stage, stage + 10]));
      db.prepare(
        `INSERT INTO student_projects
       (id, user_id, class_id, lab_id, current_stage, passed_stages, draft_graph, draft_revisions)
       VALUES (?, ?, ?, ?, 5, ?, ?, ?)`,
      ).run(
        projectId,
        studentId,
        classId,
        labId,
        JSON.stringify(completed),
        JSON.stringify(drafts),
        JSON.stringify(revisions),
      );
      for (const stage of completed) {
        db.prepare(
          `INSERT INTO submissions
         (id, project_id, user_id, lab_id, stage_index, snapshot_graph, score, total, passed, test_summary)
         VALUES (?, ?, ?, ?, ?, '{}', 1, 1, 1, '{}')`,
        ).run(newId(), projectId, studentId, labId, stage);
        db.prepare(
          "INSERT INTO cpu_guided_first_answers (project_id, stage_index, prompt_id, option_index) VALUES (?, ?, 'probe', 0)",
        ).run(projectId, stage);
      }
      const response = await app.request(labUrl(classId, labId, "/reset"), {
        method: "POST",
        headers: { cookie: cookieFor(studentId), "content-type": "application/json" },
        body: JSON.stringify({ scope: "stage", stageIndex: fromStage, expectedGeneration: 0 }),
      });
      expect(response.status).toBe(200);
      const project = (await response.json()) as {
        passedStages: number[];
        drafts: Record<string, unknown>;
        draftRevisions: Record<string, number>;
      };
      expect(project.passedStages).toEqual(preserved);
      expect(project.drafts).toEqual(
        Object.fromEntries(preserved.map((stage) => [stage, drafts[stage]])),
      );
      expect(project.draftRevisions).toEqual(
        Object.fromEntries(preserved.map((stage) => [stage, revisions[stage]])),
      );
      for (const table of ["submissions", "cpu_guided_first_answers"]) {
        const records = db
          .prepare(
            `SELECT stage_index AS stage FROM ${table} WHERE project_id = ? ORDER BY stage_index`,
          )
          .all(projectId);
        expect(records).toEqual(preserved.map((stage) => ({ stage })));
      }
    },
  );

  it("keeps the full-adder acknowledgement across resets and separate between accounts", async () => {
    const { classId, studentId, teacherId, app, cookieFor } = await setupEnv();
    const lab = labUrl(classId, "calculator", "");
    const headers = { cookie: cookieFor(studentId), "content-type": "application/json" };
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(
        (await app.request(`${lab}/guide/full-adder/acknowledge`, { method: "POST", headers }))
          .status,
      ).toBe(200);
    }
    const reset = await app.request(`${lab}/reset`, {
      method: "POST",
      headers,
      body: JSON.stringify({ scope: "lab" }),
    });
    expect(await reset.json()).toMatchObject({ fullAdderGuideAcknowledged: true });
    const other = await app.request(`${lab}/project`, {
      headers: { cookie: cookieFor(teacherId) },
    });
    expect(await other.json()).toMatchObject({ fullAdderGuideAcknowledged: false });
  });

  it("removes direct and nested calculator component dependencies on reset", async () => {
    const { db, classId, studentId, app, cookieFor } = await setupEnv();
    const component = (name: string, dependency?: string, custom = true) => ({
      name,
      custom,
      graph: {
        nodes: dependency
          ? [{ id: "dependency", kind: "component", name: dependency, x: 0, y: 0 }]
          : [],
        edges: [],
      },
    });
    const library = [
      component("HalfAdder", undefined, false),
      component("Add4", "HalfAdder", false),
      component("Direct", "Add4"),
      component("Nested", "Direct"),
      component("Independent", "HalfAdder"),
    ];
    const nodes = ["Independent", "HalfAdder", "Nested", "Lost"].map((name, i) => ({
      id: name,
      kind: "component",
      name,
      x: i * 100,
      y: 0,
    }));
    const edges = nodes.slice(1).map((node, i) => ({
      id: `e${i}`,
      from: { node: nodes[i].id, port: "out" },
      to: { node: node.id, port: "in" },
    }));
    const projectId = newId();
    db.prepare(
      `INSERT INTO student_projects (id, user_id, class_id, lab_id, current_stage, passed_stages, unlocked_submodules, draft_graph, draft_revisions)
       VALUES (?, ?, ?, 'calculator', 5, '[1,2,3,4]', ?, ?, '{"2":7}')`,
    ).run(
      projectId,
      studentId,
      classId,
      JSON.stringify(library),
      JSON.stringify({ 2: { nodes, edges } }),
    );
    const load = () =>
      app.request(labUrl(classId, "calculator", "/project"), {
        headers: { cookie: cookieFor(studentId) },
      });
    const recovered = (await (await load()).json()) as CalculatorProjectPayload;
    expect(recovered.drafts).toEqual({ 2: { nodes: nodes.slice(0, 3), edges: edges.slice(0, 2) } });
    expect(recovered.draftNotices).toEqual([expect.stringContaining("Lost")]);
    expect(recovered.draftRevisions).toEqual({ 2: 8 });
    const stored = db
      .prepare("SELECT draft_graph, draft_revisions FROM student_projects WHERE id = ?")
      .get(projectId);
    expect(JSON.parse(String(stored?.draft_graph))).toEqual(recovered.drafts);
    expect(JSON.parse(String(stored?.draft_revisions))).toEqual(recovered.draftRevisions);
    const again = (await (await load()).json()) as CalculatorProjectPayload;
    expect(again.draftNotices).toBeUndefined();
    expect(again.draftRevisions).toEqual(recovered.draftRevisions);
    const staleSave = await app.request(labUrl(classId, "calculator", "/draft"), {
      method: "PUT",
      headers: { cookie: cookieFor(studentId), "content-type": "application/json" },
      body: JSON.stringify({
        stageIndex: 2,
        graph: { nodes, edges },
        expectedRevision: 7,
        expectedGeneration: 0,
      }),
    });
    expect(await staleSave.json()).toMatchObject({ applied: false, revision: 8 });
    const reset = (expectedGeneration: number) =>
      app.request(labUrl(classId, "calculator", "/reset"), {
        method: "POST",
        headers: { cookie: cookieFor(studentId), "content-type": "application/json" },
        body: JSON.stringify({ scope: "stage", stageIndex: 4, expectedGeneration }),
      });
    const response = await reset(0);
    expect(response.status).toBe(200);
    const project = (await response.json()) as CalculatorProjectPayload;
    expect(project.unlockedSubmodules).toEqual([library[0], library[4]]);
    expect(project.drafts).toEqual({ 2: { nodes: nodes.slice(0, 2), edges: edges.slice(0, 1) } });
    expect(project.draftRevisions).toEqual({ 2: 9 });
    expect(project.draftNotices).toEqual([expect.stringContaining("Nested")]);
    const reloaded = (await (await load()).json()) as CalculatorProjectPayload;
    expect(reloaded.drafts).toEqual(project.drafts);
    expect(reloaded.draftNotices).toBeUndefined();
    expect((await reset(0)).status).toBe(409);
  });

  it.each([true, false])(
    "preserves the valid gate sharing a reset component ID (component first: %s)",
    async (componentFirst) => {
      const { db, classId, studentId, app, cookieFor } = await setupEnv();
      const gate = { id: "n1", kind: "xor", x: 200, y: 60 };
      const component = { id: "n1", kind: "component", name: "FullAdder", x: 200, y: 160 };
      const input = { id: "in-A", kind: "input", name: "A", x: 0, y: 0 };
      const output = { id: "out-Sum", kind: "output", name: "Sum", x: 400, y: 0 };
      const nodes = [input, ...(componentFirst ? [component, gate] : [gate, component]), output];
      const valid = [
        { id: "e1", from: { node: input.id, port: "out" }, to: { node: gate.id, port: "in0" } },
        { id: "e2", from: { node: gate.id, port: "out" }, to: { node: output.id, port: "in" } },
      ];
      const edges = [
        ...valid,
        { id: "e3", from: valid[0].from, to: { node: component.id, port: "A" } },
      ];
      const library = [{ name: "FullAdder", graph: { nodes: [input, output], edges: [] } }];
      const unchanged = { nodes: [input], edges: [] };
      db.prepare(
        `INSERT INTO student_projects (id, user_id, class_id, lab_id, unlocked_submodules, draft_graph, draft_revisions)
      VALUES (?, ?, ?, 'calculator', ?, ?, '{"1":4,"2":7,"components":2}')`,
      ).run(
        newId(),
        studentId,
        classId,
        JSON.stringify(library),
        JSON.stringify({ 1: unchanged, 2: { nodes, edges } }),
      );
      const headers = { cookie: cookieFor(studentId), "content-type": "application/json" };
      const res = await app.request(labUrl(classId, "calculator", "/reset"), {
        method: "POST",
        headers,
        body: JSON.stringify({ scope: "stage", stageIndex: 3, expectedGeneration: 0 }),
      });
      expect(res.status).toBe(200);
      const project = (await res.json()) as CalculatorProjectPayload;
      expect(project.drafts).toEqual({
        1: unchanged,
        2: { nodes: [input, gate, output], edges: valid },
      });
      expect(project.draftRevisions).toEqual({ 1: 4, 2: 8, components: 2 });
      const load = await app.request(labUrl(classId, "calculator", "/project"), { headers });
      expect(await load.json()).toMatchObject({
        drafts: project.drafts,
        draftRevisions: project.draftRevisions,
      });
    },
  );

  it("lunch-shift ships final aiOrders immediately to teacher/admin before stage 4 unlocks", async () => {
    const { classId, studentId, teacherId, adminId, app, cookieFor } = await setupEnv();

    const stuBody = (await (
      await app.fetch(
        new Request(labUrl(classId, "lunch-shift", "/project"), {
          headers: { cookie: cookieFor(studentId) },
        }),
      )
    ).json()) as { aiOrders: unknown };
    expect(stuBody.aiOrders).toBeNull();

    for (const staffId of [teacherId, adminId]) {
      const staffBody = (await (
        await app.fetch(
          new Request(labUrl(classId, "lunch-shift", "/project"), {
            headers: { cookie: cookieFor(staffId) },
          }),
        )
      ).json()) as { aiOrders: unknown[] | null; staffFreeNavigation: boolean };
      expect(staffBody.staffFreeNavigation).toBe(true);
      expect(Array.isArray(staffBody.aiOrders)).toBe(true);
      expect((staffBody.aiOrders ?? []).length).toBeGreaterThan(0);
    }
  });

  it("lunch-shift persists dispatch and prep attempts and resets their dependency chain", async () => {
    const { db, classId, studentId, app, cookieFor } = await setupEnv();
    db.prepare(
      `INSERT INTO student_projects (id, user_id, class_id, lab_id, current_stage, passed_stages)
       VALUES (?, ?, ?, 'lunch-shift', 5, '[1,2,3,4]')`,
    ).run(newId(), studentId, classId);
    const headers = { cookie: cookieFor(studentId), "content-type": "application/json" };
    const request = (path: string, method: string, body?: unknown) =>
      app.request(labUrl(classId, "lunch-shift", path), {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const judge = (stageIndex: number, draft: unknown) =>
      request("/judge", "POST", { stageIndex, expectedGeneration: 0, draft });
    const dispatch = {
      code: "single-code",
      pairCode: "pair-code",
      delivery: DELIVERY_CASES.map(({ readyOrders }) => pickDelivery(readyOrders)),
      pair: DELIVERY_PAIR_CASES.map(({ readyOrders }) => pickDeliveryPair(readyOrders)),
    };
    const prep = {
      code: "prep-code",
      prep: PREP_CASES.map(expectedPrep),
    };

    expect((await judge(6, prep)).status).toBe(409);
    expect((await judge(5, { ...dispatch, delivery: ["invalid-id"] })).status).toBe(400);
    expect((await judge(5, dispatch)).status).toBe(409);
    expect(await (await judge(5, { ...dispatch, pair: null })).json()).toMatchObject({
      passed: true,
      currentStage: 6,
      passedStages: [1, 2, 3, 4, 5],
      testSummary: { kind: "delivery", pairScore: null },
    });
    expect(await (await judge(5, dispatch)).json()).toMatchObject({
      passed: true,
      testSummary: { pairPassed: true },
    });
    expect(await (await judge(6, prep)).json()).toMatchObject({
      passed: true,
      currentStage: 7,
      testSummary: { kind: "prep" },
    });
    for (const [stageIndex, draft] of [
      [5, dispatch],
      [6, prep],
    ] as const) {
      expect(
        await (
          await request("/draft", "PUT", {
            stageIndex,
            expectedRevision: 0,
            expectedGeneration: 0,
            draft,
          })
        ).json(),
      ).toMatchObject({ applied: true });
    }
    expect(await (await request("/project", "GET")).json()).toMatchObject({
      passedStages: [1, 2, 3, 4, 5, 6],
      drafts: { 5: dispatch, 6: prep },
      runSummaries: { delivery: { pairPassed: true }, prep: { passed: true } },
    });
    const reset = await request("/reset", "POST", {
      scope: "stage",
      stageIndex: 5,
      expectedGeneration: 0,
    });
    expect(await reset.json()).toMatchObject({
      passedStages: [1, 2, 3, 4],
      drafts: {},
      currentStage: 5,
      runSummaries: { delivery: null, prep: null },
    });
  });

  it("requires valid non-negative integer expectedGeneration on /draft and /judge", async () => {
    const { classId, teacherId, app, cookieFor } = await setupEnv();
    const cookie = cookieFor(teacherId);

    for (const expectedGeneration of [undefined, -1, "0", 1.5, null]) {
      const draftRes = await app.fetch(
        new Request(labUrl(classId, "logistic-regression", "/draft"), {
          method: "PUT",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            stageIndex: 1,
            expectedRevision: 0,
            expectedGeneration,
            draft: { weights: { 中奖: 2 } },
          }),
        }),
      );
      expect(draftRes.status).toBe(400);
      expect(await draftRes.json()).toMatchObject({ error: "invalid-generation" });

      const judgeRes = await app.fetch(
        new Request(labUrl(classId, "logistic-regression", "/judge"), {
          method: "POST",
          headers: { cookie, "content-type": "application/json" },
          body: JSON.stringify({
            stageIndex: 1,
            expectedGeneration,
            draft: { weights: { 中奖: 2 } },
          }),
        }),
      );
      expect(judgeRes.status).toBe(400);
      expect(await judgeRes.json()).toMatchObject({ error: "invalid-generation" });
    }
  });
});
