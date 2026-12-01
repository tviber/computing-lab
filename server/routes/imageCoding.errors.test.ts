/**
 * 《极限传图》 HTTP-level rejection paths.
 *
 * `imageCoding.test.ts` covers the happy path and the stage lock. This file
 * walks the whole five-stage ladder over the real router and asserts that every
 * malformed payload is refused with a 4xx and an `error` code — never a 500 and
 * never a silent pass. It also replays two client-claim attacks, because the
 * judge must recompute every signal from the gallery instead of trusting the
 * body.
 *
 * Run with `--environment node` (the router mounts `node:sqlite`).
 */

import { describe, expect, it } from "vitest";
import { Hono } from "hono";
import { hashPassword } from "../auth/password.ts";
import { createSession } from "../auth/session.ts";
import { openMemoryDb, newId } from "../db/client.ts";
import { attachDb, attachSession, type AppVariables } from "../http/context.ts";
import { badgeToMask } from "../../src/features/image-coding/domain/badge.ts";
import { bitmaskToBase64, cloneMask, setBit } from "../../src/features/image-coding/domain/bits.ts";
import { officialBadge } from "../../src/features/image-coding/domain/fixtures.ts";
import {
  forgePlan,
  minimalPassingSide,
  passingLoadout,
  passingTable,
} from "../../src/features/image-coding/domain/solvability.ts";
import { imageCodingRoutes } from "./imageCoding.ts";
import { judgeGallery } from "../judge/image-coding/hiddenSet.ts";

const URL_BASE = "http://lab.test/api/classes";

async function setup() {
  const db = openMemoryDb();
  const classId = newId();
  db.prepare("INSERT INTO classes (id, name, invite_code) VALUES (?, ?, ?)").run(
    classId,
    "实验班",
    "invite-errors",
  );
  db.prepare(
    "INSERT INTO lab_settings (lab_id, hidden, open_class_ids) VALUES ('image-coding', 0, ?)",
  ).run(JSON.stringify([classId]));
  const studentId = newId();
  db.prepare(
    "INSERT INTO users (id, student_no, name, password_hash, role) VALUES (?, ?, ?, ?, ?)",
  ).run(studentId, "stu-err", "stu-err", await hashPassword("pass"), "user");
  db.prepare("INSERT INTO class_members (id, class_id, user_id, role) VALUES (?, ?, ?, ?)").run(
    newId(),
    classId,
    studentId,
    "student",
  );
  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", attachDb(db), attachSession());
  app.route("/api/classes/:classId/labs/image-coding", imageCodingRoutes());
  const cookie = `lab_session=${createSession(db, studentId).id}`;
  const call = (path: string, init?: { method?: string; body?: unknown }) =>
    app.fetch(
      new Request(`${URL_BASE}/${classId}/labs/image-coding${path}`, {
        method: init?.method ?? "GET",
        headers: { cookie, "content-type": "application/json" },
        ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
      }),
    );
  /** POST /judge with a body that is always accompanied by the generation. */
  const judge = (body: Record<string, unknown>) =>
    call("/judge", { method: "POST", body: { expectedGeneration: 0, ...body } });
  return { app, call, judge };
}

type Ctx = Awaited<ReturnType<typeof setup>>;
type Response = Awaited<ReturnType<Ctx["judge"]>>;

/** Asserts a 4xx carrying the expected error code — never a 500, never a pass. */
async function expectRejected(response: Response, error: string) {
  expect(response.status).toBeGreaterThanOrEqual(400);
  expect(response.status).toBeLessThan(500);
  const body = (await response.json()) as Record<string, unknown>;
  expect(body).toMatchObject({ error });
  expect(body.passed).toBeUndefined();
}

/** A stage-2 board that keeps the official 8×8 code but moves eight cells. */
function forgedBoardBase64(): string {
  const board = cloneMask(badgeToMask(officialBadge()));
  for (const cell of forgePlan(badgeToMask(officialBadge()), 8)) {
    setBit(board, cell.x, cell.y, board.cells[cell.y * 16 + cell.x] === 1 ? 0 : 1);
  }
  return bitmaskToBase64(board);
}

/** Walks the real ladder so later stages unlock exactly as a student sees them. */
async function passStageOne(judge: Ctx["judge"]) {
  const side = minimalPassingSide(judgeGallery())!;
  const response = await judge({ stageIndex: 1, n: side });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ passed: true, currentStage: 2 });
}

async function passStageTwo(judge: Ctx["judge"]) {
  const response = await judge({
    stageIndex: 2,
    board: { width: 16, height: 16, b64: forgedBoardBase64() },
  });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ passed: true, currentStage: 3 });
}

async function passStageThree(judge: Ctx["judge"]) {
  const loadout = passingLoadout(judgeGallery(), 4)!;
  const response = await judge({ stageIndex: 3, toners: loadout });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ passed: true, currentStage: 4 });
}

async function passStageFour(judge: Ctx["judge"]) {
  const table = passingTable(judgeGallery(), [0, 1, 2, 3], 4)!;
  const response = await judge({ stageIndex: 4, table });
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ passed: true, currentStage: 5 });
}

describe("stage index guards", () => {
  it("rejects every out-of-range or non-integer stage index with 400", async () => {
    const { judge } = await setup();
    for (const stageIndex of [0, 6, -1, 1.5, "1", null, undefined, NaN, Infinity]) {
      await expectRejected(await judge({ stageIndex }), "invalid-stage");
    }
  });
});

describe("stage 1 · sampling", () => {
  it("rejects a side that would escape the cell budget or is not a whole number", async () => {
    const { judge } = await setup();
    // n² ≤ 256 is unreachable for n ≥ 17, so the ceiling is enforced by the side guard.
    // 2.5 must not be rounded up into a legal side either.
    for (const n of [17, 99, 256, 1, 0, -4, 2.5, 3.4, "8", null, undefined, NaN, Infinity]) {
      await expectRejected(await judge({ stageIndex: 1, n }), "invalid-side");
    }
  });

  it("refuses to believe a client that claims a pass at a colliding side", async () => {
    const { judge } = await setup();
    const response = await judge({
      stageIndex: 1,
      n: 4,
      passed: true,
      accuracy: 1,
      identified: 16,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as { passed: boolean; identified: number; total: number };
    expect(body.passed).toBe(false);
    expect(body.total).toBe(16);
    expect(body.identified).toBeLessThan(16);
  });
});

describe("stage 2 · forge", () => {
  it("rejects boards that are not a packed 16×16 mask", async () => {
    const { judge } = await setup();
    await passStageOne(judge);
    for (const board of [
      null,
      undefined,
      "AAAA",
      {},
      { width: 8, height: 8, b64: "AAAA" },
      { width: 15, height: 16, b64: bitmaskToBase64(badgeToMask(officialBadge())) },
      { width: 16, height: 16, b64: "!!not-base64!!" },
      { width: 16, height: 16, b64: "A".repeat(65) },
      { width: 16, height: 16 },
      { width: "16", height: 16, b64: "AAAA" },
    ]) {
      await expectRejected(await judge({ stageIndex: 2, board }), "invalid-board");
    }
  });

  it("refuses a client-supplied edit distance on the untouched artwork", async () => {
    const { judge } = await setup();
    await passStageOne(judge);
    const response = await judge({
      stageIndex: 2,
      board: { width: 16, height: 16, b64: bitmaskToBase64(badgeToMask(officialBadge())) },
      editDistance: 64,
      passed: true,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      passed: boolean;
      forge: { editDistance: number; editRequired: number };
    };
    expect(body.passed).toBe(false);
    expect(body.forge.editDistance).toBe(0);
    expect(body.forge.editRequired).toBe(8);
  });
});

describe("stage 3 · pick", () => {
  it("rejects an empty, non-integer or out-of-rack loadout", async () => {
    const { judge } = await setup();
    await passStageOne(judge);
    await passStageTwo(judge);
    for (const toners of [[], [0, 99], [-1], [0, "1"], "0123", null, undefined, { 0: 1 }]) {
      await expectRejected(await judge({ stageIndex: 3, toners }), "invalid-toners");
    }
  });
});

describe("stage 4 · free mapping table", () => {
  it("rejects a table of the wrong length or with non-integer entries", async () => {
    const { judge } = await setup();
    await passStageOne(judge);
    await passStageTwo(judge);
    await passStageThree(judge);
    for (const table of [
      [0, 1, 2, 3, 2, 1, 1],
      [0, 1, 2, 3, 2, 1, 1, -1, 9],
      [],
      [0, 1, 2, 3, 2, 1, 1, 8],
      [0, 1, 2, 3, 2, 1, 1, "x"],
      [0, 1, 2, 3, 2, 1, 1, 0.5],
      "01234567",
      null,
      undefined,
    ]) {
      await expectRejected(await judge({ stageIndex: 4, table }), "invalid-table");
    }
  });

  it("refuses a well-formed table that uses a cartridge the printer cannot reach", async () => {
    const { judge } = await setup();
    await passStageOne(judge);
    await passStageTwo(judge);
    await passStageThree(judge);
    // 7 = magenta; the stage-4 loadout is welded to [0,1,2,3].
    for (const table of [
      [7, 1, 2, 3, 2, 1, 1, -1],
      [0, 1, 2, 3, 2, 1, 1, 7],
      [4, 4, 4, 4, 4, 4, 4, 4],
    ]) {
      await expectRejected(await judge({ stageIndex: 4, table }), "toner-not-loaded");
    }
  });
});

describe("stage 5 · bit budget", () => {
  it("rejects an out-of-range side or colour depth", async () => {
    const { judge } = await setup();
    await passStageOne(judge);
    await passStageTwo(judge);
    await passStageThree(judge);
    await passStageFour(judge);
    for (const body of [
      { width: 1, height: 8, bits: 2 },
      { width: 8, height: 17, bits: 2 },
      { width: 0, height: 8, bits: 1 },
      { width: 8, height: 8, bits: 4 },
      { width: 8, height: 8, bits: 0 },
      { width: 8, height: 8, bits: 2.5 },
      { width: 8.5, height: 8, bits: 2 },
      { width: 8, height: 8.5, bits: 2 },
      { width: "8", height: 8, bits: 2 },
      { width: 8, height: "8", bits: 2 },
      { width: 8, height: 8 },
      {},
    ]) {
      await expectRejected(await judge({ stageIndex: 5, ...body }), "invalid-transfer");
    }
  });

  it("records an over-budget transfer as a failed attempt, not a 4xx or a pass", async () => {
    const { judge } = await setup();
    await passStageOne(judge);
    await passStageTwo(judge);
    await passStageThree(judge);
    await passStageFour(judge);
    const response = await judge({ stageIndex: 5, width: 16, height: 16, bits: 3, passed: true });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      passed: boolean;
      budget: { used: number; limit: number; withinBudget: boolean };
      currentStage: number;
    };
    expect(body.passed).toBe(false);
    expect(body.budget).toMatchObject({ used: 768, limit: 256, withinBudget: false });
    expect(body.currentStage).toBe(5);
  });

  it("accepts the cheapest transfer that clears all sixteen cards", async () => {
    const { judge, call } = await setup();
    await passStageOne(judge);
    await passStageTwo(judge);
    await passStageThree(judge);
    await passStageFour(judge);
    const response = await judge({ stageIndex: 5, width: 4, height: 5, bits: 2 });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      passed: boolean;
      budget: { used: number; withinBudget: boolean };
      passedStages: number[];
    };
    expect(body.passed).toBe(true);
    expect(body.budget).toMatchObject({ used: 40, withinBudget: true });
    expect(body.passedStages).toEqual([1, 2, 3, 4, 5]);
    const project = (await (await call("/project")).json()) as { passedStages: number[] };
    expect(project.passedStages).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("whole ladder", () => {
  it("walking all five stages over HTTP ends with every stage passed", async () => {
    const { judge, call } = await setup();
    await passStageOne(judge);
    await passStageTwo(judge);
    await passStageThree(judge);
    await passStageFour(judge);
    const last = await judge({ stageIndex: 5, width: 4, height: 5, bits: 2 });
    expect(last.status).toBe(200);
    expect(await last.json()).toMatchObject({ passed: true });
    const project = (await (await call("/project")).json()) as {
      passedStages: number[];
      currentStage: number;
    };
    expect(project.passedStages).toEqual([1, 2, 3, 4, 5]);
    expect(project.currentStage).toBe(5);
  });
});
