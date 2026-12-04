import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { hashPassword } from "../auth/password.ts";
import { createSession } from "../auth/session.ts";
import { openMemoryDb, newId } from "../db/client.ts";
import { attachDb, attachSession, type AppVariables } from "../http/context.ts";
import { minimalPassingSide } from "../../src/features/image-coding/domain/solvability.ts";
import { imageCodingRoutes } from "./imageCoding.ts";
import { judgeGallery } from "../judge/image-coding/hiddenSet.ts";

const URL_BASE = "http://lab.test/api/classes";

async function setup() {
  const db = openMemoryDb();
  const classId = newId();
  db.prepare("INSERT INTO classes (id, name, invite_code) VALUES (?, ?, ?)").run(
    classId,
    "实验班",
    "invite-1",
  );
  db.prepare(
    "INSERT INTO lab_settings (lab_id, hidden, open_class_ids) VALUES ('image-coding', 0, ?)",
  ).run(JSON.stringify([classId]));
  const studentId = newId();
  db.prepare(
    "INSERT INTO users (id, student_no, name, password_hash, role) VALUES (?, ?, ?, ?, ?)",
  ).run(studentId, "stu-1", "stu-1", await hashPassword("pass"), "user");
  db.prepare("INSERT INTO class_members (id, class_id, user_id, role) VALUES (?, ?, ?, ?)").run(
    newId(),
    classId,
    studentId,
    "student",
  );
  // Teacher projects follow the same prerequisite rules as student projects.
  const teacherId = newId();
  db.prepare(
    "INSERT INTO users (id, student_no, name, password_hash, role) VALUES (?, ?, ?, ?, ?)",
  ).run(teacherId, "tea-1", "tea-1", await hashPassword("pass"), "teacher");
  db.prepare("INSERT INTO class_members (id, class_id, user_id, role) VALUES (?, ?, ?, ?)").run(
    newId(),
    classId,
    teacherId,
    "teacher",
  );
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", attachDb(db), attachSession());
  app.route("/api/classes/:classId/labs/image-coding", imageCodingRoutes());
  const cookie = `lab_session=${createSession(db, studentId).id}`;
  const staffCookie = `lab_session=${createSession(db, teacherId).id}`;
  const send = (who: string, path: string, init?: { method?: string; body?: unknown }) =>
    app.fetch(
      new Request(`${URL_BASE}/${classId}/labs/image-coding${path}`, {
        method: init?.method ?? "GET",
        headers: { cookie: who, "content-type": "application/json" },
        ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  const call = (path: string, init?: { method?: string; body?: unknown }) =>
    send(cookie, path, init);
  const staffJudge = (body: Record<string, unknown>) =>
    send(staffCookie, "/judge", { method: "POST", body: { expectedGeneration: 0, ...body } });
  return { db, classId, studentId, teacherId, cookie, app, call, staffJudge };
}

type Call = Awaited<ReturnType<typeof setup>>["call"];

const judge = (call: Call, body: Record<string, unknown>) =>
  call("/judge", { method: "POST", body: { expectedGeneration: 0, ...body } });

const putDraft = (call: Call, body: Record<string, unknown>) =>
  call("/draft", { method: "PUT", body: { expectedRevision: 0, expectedGeneration: 0, ...body } });

describe("image-coding routes", () => {
  it("serves a fresh project with five stages and no progress", async () => {
    const { call } = await setup();
    const project = await call("/project");
    expect(project.status).toBe(200);
    expect(await project.json()).toMatchObject({
      labId: "image-coding",
      currentStage: 1,
      passedStages: [],
      drafts: {},
      draftRevisions: {},
      staffFreeNavigation: false,
    });
  });

  it("refuses a locked stage with 409 before looking at the body", async () => {
    const { call } = await setup();
    const response = await judge(call, { stageIndex: 2 });
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ error: "stage-locked" });
  });

  it("rejects an out-of-range stage index", async () => {
    const { call } = await setup();
    const response = await judge(call, { stageIndex: 6, n: 8 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid-stage" });
  });

  it("rejects a malformed stage-1 body", async () => {
    const { call } = await setup();
    const response = await judge(call, { stageIndex: 1, n: 99 });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: "invalid-side" });
  });

  it("judges stage 1 against the hidden sixteen-card gallery and records KC evidence", async () => {
    const { call, db } = await setup();
    const side = minimalPassingSide(judgeGallery())!;

    const fail = await judge(call, { stageIndex: 1, n: 4 });
    expect(fail.status).toBe(200);
    const failBody = (await fail.json()) as { passed: boolean; collisions: unknown[] };
    expect(failBody.passed).toBe(false);
    expect(failBody.collisions.length).toBeGreaterThan(0);

    const pass = await judge(call, { stageIndex: 1, n: side });
    expect(pass.status).toBe(200);
    expect(await pass.json()).toMatchObject({
      passed: true,
      total: 16,
      passedStages: [1],
      currentStage: 2,
    });

    const project = await call("/project");
    expect(await project.json()).toMatchObject({ passedStages: [1], currentStage: 2 });

    const submission = db
      .prepare(
        "SELECT attempt_no AS attemptNo, kc_evidence AS kcEvidence FROM submissions ORDER BY attempt_no DESC LIMIT 1",
      )
      .get() as { attemptNo: number; kcEvidence: string };
    const evidence = JSON.parse(submission.kcEvidence) as { kc: string; status: string }[];
    expect(submission.attemptNo).toBe(2);
    expect(evidence).toHaveLength(3);
    expect(evidence.every((entry) => entry.kc.startsWith("image-coding."))).toBe(true);
    expect(evidence.every((entry) => entry.status === "demonstrated")).toBe(true);
  });

  it("rejects a non-integer submission with 400 instead of rounding it", async () => {
    const { call, staffJudge, db, teacherId } = await setup();

    const half = await judge(call, { stageIndex: 1, n: 2.5 });
    expect(half.status).toBe(400);
    expect(await half.json()).toMatchObject({ error: "invalid-side" });

    const eightAndAHalf = await judge(call, { stageIndex: 1, n: 8.5 });
    expect(eightAndAHalf.status).toBe(400);
    expect(await eightAndAHalf.json()).toMatchObject({ error: "invalid-side" });

    // Establish prerequisite progress before testing the transfer body.
    await staffJudge({ stageIndex: 1, n: 10 });
    db.prepare(
      "UPDATE student_projects SET passed_stages = ?, current_stage = 5 WHERE user_id = ?",
    ).run(JSON.stringify([1, 2, 3, 4]), teacherId);
    const transfer = await staffJudge({ stageIndex: 5, width: 8.5, height: 8, bits: 2 });
    expect(transfer.status).toBe(400);
    expect(await transfer.json()).toMatchObject({ error: "invalid-transfer" });

    const integer = await staffJudge({ stageIndex: 5, width: 8, height: 8, bits: 3 });
    expect(integer.status).toBe(200);
  });

  it("clamps a hostile draft instead of storing it", async () => {
    const { call } = await setup();
    const saved = await putDraft(call, { stageIndex: 1, draft: { n: 99, toners: [0, 42] } });
    expect(saved.status).toBe(200);

    const project = (await (await call("/project")).json()) as {
      drafts: Record<string, { n: number | null; toners: number[] }>;
    };
    expect(project.drafts["1"].n).toBeNull();
    expect(project.drafts["1"].toners).toEqual([]);
  });

  it("stores a legal draft and reports its revision", async () => {
    const { call } = await setup();
    const saved = await putDraft(call, {
      stageIndex: 5,
      draft: { width: 4, height: 5, bits: 2 },
    });
    expect(await saved.json()).toMatchObject({ ok: true, applied: true, revision: 1 });

    const project = (await (await call("/project")).json()) as {
      drafts: Record<string, { width: number; height: number; bits: number }>;
      draftRevisions: Record<string, number>;
    };
    expect(project.drafts["5"]).toMatchObject({ width: 4, height: 5, bits: 2 });
    expect(project.draftRevisions["5"]).toBe(1);
  });

  it("requires a stage index and a generation on writes", async () => {
    const { call } = await setup();
    const noStage = await call("/draft", {
      method: "PUT",
      body: { expectedRevision: 0, expectedGeneration: 0, draft: { n: 8 } },
    });
    expect(noStage.status).toBe(400);
    expect(await noStage.json()).toMatchObject({ error: "invalid-stage" });

    const noGeneration = await call("/draft", {
      method: "PUT",
      body: { stageIndex: 1, expectedRevision: 0, draft: { n: 8 } },
    });
    expect(noGeneration.status).toBe(400);
    expect(await noGeneration.json()).toMatchObject({ error: "invalid-generation" });
  });

  it("resets the whole lab and clears progress", async () => {
    const { call } = await setup();
    const side = minimalPassingSide(judgeGallery())!;
    await judge(call, { stageIndex: 1, n: side });

    const reset = await call("/reset", { method: "POST", body: { scope: "lab" } });
    expect(reset.status).toBe(200);
    expect(await reset.json()).toMatchObject({ passedStages: [], currentStage: 1, drafts: {} });
  });

  it("rejects an unknown reset scope", async () => {
    const { call } = await setup();
    const reset = await call("/reset", { method: "POST", body: { scope: "everything" } });
    expect(reset.status).toBe(400);
    expect(await reset.json()).toMatchObject({ error: "invalid-reset-scope" });
  });
});
