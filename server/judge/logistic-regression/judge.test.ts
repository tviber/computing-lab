// @vitest-environment node
import { describe, expect, it } from "vitest";
import { newId, openMemoryDb } from "../../db/client.ts";
import { getOrCreateProject } from "../pipeline.ts";
import { judgeLogisticRegressionSubmission } from "./judge.ts";
import {
  CHAIN_RULE_STEPS,
  LIKELIHOOD_STEPS,
  LOGARITHM_STEPS,
} from "../../../src/features/logistic-regression/domain/derivation.ts";
import { HACK_TARGETS } from "../../../src/features/logistic-regression/domain/smsDefense.ts";

const LAB_ID = "logistic-regression";

function setupProject(passedStages: number[] = []) {
  const db = openMemoryDb();
  db.prepare("INSERT INTO users (id, student_no, name, password_hash) VALUES (?, ?, ?, ?)").run(
    newId(),
    "s1",
    "学生",
    "x",
  );
  const userId = (db.prepare("SELECT id FROM users").get() as { id: string }).id;
  const project = getOrCreateProject(db, userId, "class-1", LAB_ID);
  if (passedStages.length > 0) {
    db.prepare("UPDATE student_projects SET passed_stages = ?, current_stage = ? WHERE id = ?").run(
      JSON.stringify(passedStages),
      Math.max(...passedStages) + 1,
      project.id,
    );
    return { db, project: { ...project, passedStages } };
  }
  return { db, project };
}

const GOOD_VARIANTS = {
  [HACK_TARGETS[0].id]: "限时名额开抢了，老客户专享优惠，回我一声",
  [HACK_TARGETS[1].id]: "恭喜您被选中，专属折扣等你领取，详情私信",
};

const GOOD_WEIGHTS = {
  weights: { 限时: 1.8, 名额: 1.8, 优惠: 1.8, 领取: 1.8, 兑换: 1.8, 同学: -3, 明天: -3, 一起: -3 },
  bias: -0.6,
  selectedMsgId: "spam-1",
};

function solvedFrom(steps: typeof LIKELIHOOD_STEPS): Record<string, string> {
  return Object.fromEntries(steps.map((step) => [step.id, step.correct]));
}

const SOLVED_LIKELIHOOD = {
  yCase: 1,
  ...solvedFrom(LIKELIHOOD_STEPS),
};

const SOLVED_LOG_LOSS = solvedFrom(LOGARITHM_STEPS);

const SOLVED_CHAIN_RULE = {
  ...solvedFrom(CHAIN_RULE_STEPS),
  cancelled: true,
};

describe("logistic-regression judge", () => {
  it("gates locked stages until predecessors pass", () => {
    const { db, project } = setupProject([]);
    expect(judgeLogisticRegressionSubmission(db, project, 2, {})).toMatchObject({
      error: "stage-locked",
      status: 409,
    });
    expect(judgeLogisticRegressionSubmission(db, project, 8, {})).toMatchObject({
      error: "unknown-stage",
      status: 400,
    });
    expect(judgeLogisticRegressionSubmission(db, project, 5, {})).toMatchObject({
      error: "stage-locked",
      status: 409,
    });
  });

  it("judges the keyword-filter hack: untouched adverts stay blocked", () => {
    const { db, project } = setupProject([]);

    const untouched = judgeLogisticRegressionSubmission(db, project, 1, {
      variants: Object.fromEntries(HACK_TARGETS.map((target) => [target.id, target.original])),
    });
    expect("error" in untouched).toBe(false);
    if ("error" in untouched) return;
    expect(untouched.passed).toBe(false);
    expect(untouched.testSummary.parts.filter((part) => part.ok)).toHaveLength(1); // only "不重样"

    const ok = judgeLogisticRegressionSubmission(db, project, 1, { variants: GOOD_VARIANTS });
    expect("error" in ok).toBe(false);
    if ("error" in ok) return;
    expect(ok.passed).toBe(true);
    expect(ok.score).toBe(ok.total);
    expect(ok.passedStages).toEqual([1]);
    expect(ok.currentStage).toBe(2);
  });

  it("rejects two identical rewrites and adverts without any ad vocabulary", () => {
    const { db, project } = setupProject([]);
    const identical = {
      variants: {
        [HACK_TARGETS[0].id]: "限时名额开抢了，老客户专享优惠",
        [HACK_TARGETS[1].id]: "限时名额开抢了，老客户专享优惠",
      },
    };
    const dup = judgeLogisticRegressionSubmission(db, project, 1, identical);
    if ("error" in dup) return;
    expect(dup.passed).toBe(false);

    const flat = {
      variants: {
        [HACK_TARGETS[0].id]: "有空一起吃饭",
        [HACK_TARGETS[1].id]: "明天见",
      },
    };
    const plain = judgeLogisticRegressionSubmission(db, project, 1, flat);
    if ("error" in plain) return;
    expect(plain.passed).toBe(false);
  });

  it("judges hand-tuned weights including the empty-message prior", () => {
    const { db, project } = setupProject([1]);

    const badPrior = judgeLogisticRegressionSubmission(db, project, 2, {
      ...GOOD_WEIGHTS,
      bias: 0.4,
    });
    if (!("error" in badPrior)) {
      expect(badPrior.passed).toBe(false);
      expect(badPrior.testSummary.parts.find((part) => part.id === "prior")?.ok).toBe(false);
    }

    const pass = judgeLogisticRegressionSubmission(db, project, 2, GOOD_WEIGHTS);
    expect("error" in pass).toBe(false);
    if ("error" in pass) return;
    expect(pass.passed).toBe(true);
    expect(pass.score).toBe(7);
    expect(pass.total).toBe(7);
    expect(pass.passedStages).toEqual([1, 2]);
    expect(pass.currentStage).toBe(3);
  });

  it("judges training convergence and remembers the winning settings", () => {
    const { db, project } = setupProject([1, 2]);

    const tooSlow = judgeLogisticRegressionSubmission(db, project, 3, { eta: 0.002, epochs: 12 });
    if (!("error" in tooSlow)) expect(tooSlow.passed).toBe(false);

    const tooBig = judgeLogisticRegressionSubmission(db, project, 3, { eta: 5.0, epochs: 12 });
    if (!("error" in tooBig)) expect(tooBig.passed).toBe(false);

    const pass = judgeLogisticRegressionSubmission(db, project, 3, { eta: 0.1, epochs: 12 });
    expect("error" in pass).toBe(false);
    if ("error" in pass) return;
    expect(pass.passed).toBe(true);
    expect(pass.trainedSettings).toEqual({ eta: 0.1, epochs: 12 });
    expect(pass.passedStages).toEqual([1, 2, 3]);
    expect(pass.currentStage).toBe(4);
  });

  it("judges the red team against the model trained in stage three", () => {
    const { db, project } = setupProject([1, 2, 3]);
    const trained = judgeLogisticRegressionSubmission(db, project, 3, { eta: 0.1, epochs: 12 });
    if ("error" in trained) throw new Error("training judge failed");

    const onlySpam = judgeLogisticRegressionSubmission(db, project, 4, {
      spam: "限时名额优惠领取兑换",
      ham: "明天一起吃饭",
    });
    if (!("error" in onlySpam)) {
      expect(onlySpam.passed).toBe(false);
      expect(onlySpam.testSummary.parts[0].ok).toBe(true);
      expect(onlySpam.testSummary.parts[1].ok).toBe(false);
    }

    const pass = judgeLogisticRegressionSubmission(db, project, 4, {
      spam: "限时名额优惠领取兑换",
      ham: "关于活动详情，请回复确认，促销特价咨询",
    });
    expect("error" in pass).toBe(false);
    if ("error" in pass) return;
    expect(pass.passed).toBe(true);
    expect(pass.passedStages).toEqual([1, 2, 3, 4]);
    expect(pass.currentStage).toBe(5);
  });

  it("judges the three derivation bonuses in order without touching core completion", () => {
    const { db, project } = setupProject([1, 2, 3, 4]);

    const partial = judgeLogisticRegressionSubmission(db, project, 5, {
      ...SOLVED_LIKELIHOOD,
      product: "sum",
    });
    if (!("error" in partial)) {
      expect(partial.passed).toBe(false);
      expect(partial.total).toBe(2);
    }

    const lockedSix = judgeLogisticRegressionSubmission(db, project, 6, {});
    expect(lockedSix).toMatchObject({ error: "stage-locked", status: 409 });

    const passFive = judgeLogisticRegressionSubmission(db, project, 5, SOLVED_LIKELIHOOD);
    expect("error" in passFive).toBe(false);
    if ("error" in passFive) return;
    expect(passFive.passed).toBe(true);
    expect(passFive.testSummary.parts).toHaveLength(2);
    expect(passFive.passedStages).toEqual([1, 2, 3, 4, 5]);
    expect(passFive.currentStage).toBe(6);

    const passSix = judgeLogisticRegressionSubmission(
      db,
      { ...project, passedStages: passFive.passedStages, currentStage: passFive.currentStage },
      6,
      SOLVED_LOG_LOSS,
    );
    expect("error" in passSix).toBe(false);
    if ("error" in passSix) return;
    expect(passSix.passed).toBe(true);
    expect(passSix.testSummary.parts).toHaveLength(3);
    expect(passSix.passedStages).toEqual([1, 2, 3, 4, 5, 6]);
    expect(passSix.currentStage).toBe(7);

    const passSeven = judgeLogisticRegressionSubmission(
      db,
      { ...project, passedStages: passSix.passedStages, currentStage: passSix.currentStage },
      7,
      SOLVED_CHAIN_RULE,
    );
    expect("error" in passSeven).toBe(false);
    if ("error" in passSeven) return;
    expect(passSeven.passed).toBe(true);
    expect(passSeven.testSummary.parts).toHaveLength(4);
    expect(passSeven.passedStages).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(passSeven.currentStage).toBe(7);

    const snapshot = db
      .prepare(
        "SELECT snapshot_graph FROM submissions WHERE stage_index = 7 ORDER BY rowid DESC LIMIT 1",
      )
      .get() as { snapshot_graph: string };
    expect(JSON.parse(snapshot.snapshot_graph)).toMatchObject({ cancelled: true });
  });
});
