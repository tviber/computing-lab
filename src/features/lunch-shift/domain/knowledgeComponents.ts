import type {
  JudgeView,
  KcCatalog,
  KcEvidence,
  KcStatus,
  StageKnowledgeClaim,
} from "../../../shared/lab/knowledge.ts";
import type { LunchTestSummary } from "./protocol.ts";
import { MANUAL_PASS_ON_TIME, QUEUE_PASS } from "./stages.ts";

/**
 * Lunch-shift KCs.
 *
 * Each stage names the judgments its judge actually measures.
 */

const LAB = "lunch-shift";

type Kc = StageKnowledgeClaim["kcs"][number];
type KcPlan = { status: KcStatus; detail?: string };

const manualLoop: Kc = {
  id: `${LAB}.manual-loop`,
  label: "手动闭环",
  summary: "按点单、下灶、出菜、送餐跑完一轮午市，不把客人晾到收档。",
};

const stovePacing: Kc = {
  id: `${LAB}.stove-pacing`,
  label: "灶时分配",
  summary: "把两口灶错开用，不把两碗慢面一起押在灶上。",
};

const urgentFirst: Kc = {
  id: `${LAB}.urgent-first`,
  label: "加急先走",
  summary: "识别加急单并让空灶先接它，保证加急单准时。",
};

const stoveRouting: Kc = {
  id: `${LAB}.stove-routing`,
  label: "快慢分灶",
  summary: "加急单和蛋炒饭走快道 B，普通牛肉面只占 A。",
};

const fastLane: Kc = {
  id: `${LAB}.fast-lane`,
  label: "快道留白",
  summary: "两口灶都忙时宁可让单先等，也不让慢菜把 B 占死。",
};

const routingGain: Kc = {
  id: `${LAB}.routing-gain`,
  label: "规则增益",
  summary: "用自己的分灶规则救回比默认规则更多的加急单。",
};

const queueScoring: Kc = {
  id: `${LAB}.queue-scoring`,
  label: "排队打分",
  summary: "用加急、等待时长、菜的长短给等着的单打分，分高的先下锅。",
};

const urgentJump: Kc = {
  id: `${LAB}.urgent-jump`,
  label: "加急插队",
  summary: "刚到的加急单能插到还在等的普通单前面。",
};

const slackFirst: Kc = {
  id: `${LAB}.slack-first`,
  label: "先救快到期",
  summary: "等久了的普通单可能比刚到的加急单更接近超时，先救它。",
};

const fullAuto: Kc = {
  id: `${LAB}.full-auto`,
  label: "全自动跑通",
  summary: "把分灶、排单、送餐三条规则接起来，让晚高峰自动跑完。",
};

const urgentCover: Kc = {
  id: `${LAB}.urgent-cover`,
  label: "加急兜底",
  summary: "全自动时也不漏加急单，加急一张都不晚。",
};

const pipelineGain: Kc = {
  id: `${LAB}.pipeline-gain`,
  label: "整线增益",
  summary: "判断整条流水线比默认分灶多救了几单，而不是单看某一环。",
};

const deliveryDeadline: Kc = {
  id: `${LAB}.delivery-deadline`,
  label: "最早截止时间优先",
  summary: "排除来不及送到的盘子，再从候选单里选最早到期的。",
};

const deliveryBatch: Kc = {
  id: `${LAB}.delivery-batch`,
  label: "顺路批量送餐",
  summary: "保住第一张急单，合并能顺路准时送达的第二盘。",
};

const prepPolicy: Kc = {
  id: `${LAB}.prep-policy`,
  label: "滑动窗口与保温备料",
  summary: "用最近十单统计需求，并按保温架的有效期和容量决定是否预取。",
};

const stages: readonly StageKnowledgeClaim[] = [
  { stageIndex: 1, kcs: [manualLoop, stovePacing, urgentFirst] },
  { stageIndex: 2, kcs: [stoveRouting, fastLane, routingGain] },
  { stageIndex: 3, kcs: [queueScoring, urgentJump, slackFirst] },
  { stageIndex: 4, kcs: [fullAuto, urgentCover, pipelineGain] },
  { stageIndex: 5, kcs: [deliveryDeadline, deliveryBatch] },
  { stageIndex: 6, kcs: [prepPolicy] },
];

const URGENT_IDS: readonly string[] = ["K1", "K2", "K3"];
const SLACK_IDS: readonly string[] = ["K4", "K5", "K6", "K7", "K8", "K9", "K10", "K11", "K12"];

function planFor(claim: StageKnowledgeClaim, plans: Record<string, KcPlan>): KcEvidence[] {
  return claim.kcs.map((kc) => {
    const plan = plans[kc.id] ?? { status: "missing", detail: "本关没有对应证据" };
    return {
      kc: kc.id,
      label: kc.label,
      status: plan.status,
      ...(plan.detail ? { detail: plan.detail } : {}),
    };
  });
}

function manualPlans(
  summary: Extract<LunchTestSummary, { kind: "manual" }>,
): Record<string, KcPlan> {
  const served = `按时出餐 ${summary.onTime} / ${summary.total} 单`;
  const loop: KcPlan =
    summary.terminal && summary.onTime >= MANUAL_PASS_ON_TIME
      ? { status: "demonstrated", detail: served }
      : summary.delivered > 0
        ? { status: "partial", detail: `${served}，没跑到收档` }
        : { status: "missing", detail: "还没有出餐" };

  return {
    [manualLoop.id]: loop,
    [stovePacing.id]:
      summary.lost === 0 && summary.late === 0
        ? { status: "demonstrated", detail: "全部准时，没有晚送或丢单" }
        : summary.lost === 0
          ? { status: "partial", detail: `晚送 ${summary.late} 单，没有丢单` }
          : {
              status: "missing",
              detail: `晚送 ${summary.late} 单、丢单 ${summary.lost} 单`,
            },
    [urgentFirst.id]:
      summary.urgentTotal > 0 && summary.urgentOnTime === summary.urgentTotal
        ? {
            status: "demonstrated",
            detail: `加急准时 ${summary.urgentOnTime} / ${summary.urgentTotal} 单`,
          }
        : summary.urgentOnTime > 0
          ? {
              status: "partial",
              detail: `加急准时 ${summary.urgentOnTime} / ${summary.urgentTotal} 单`,
            }
          : {
              status: "missing",
              detail: `加急只准时 ${summary.urgentOnTime} / ${summary.urgentTotal} 单`,
            },
  };
}

function stovePlans(summary: Extract<LunchTestSummary, { kind: "stove" }>): Record<string, KcPlan> {
  const report = summary.report;
  const served =
    `准时 ${report.onTime} / ${summary.total} 单，` +
    `加急准时 ${report.urgentOnTime} / ${report.urgentTotal} 单`;

  return {
    [stoveRouting.id]:
      report.urgentOnTime === report.urgentTotal && report.late <= 1 && report.lost === 0
        ? { status: "demonstrated", detail: served }
        : report.onTime >= summary.total - 2
          ? { status: "partial", detail: served }
          : { status: "missing", detail: served },
    [fastLane.id]:
      report.lost === 0 && report.late <= 1
        ? { status: "demonstrated", detail: `没有丢单，晚送 ${report.late} 单` }
        : report.lost === 0
          ? { status: "partial", detail: `晚送 ${report.late} 单，但没有丢单` }
          : { status: "missing", detail: `丢单 ${report.lost} 张、晚送 ${report.late} 张` },
    [routingGain.id]:
      summary.savedUrgent > 0
        ? {
            status: "demonstrated",
            detail: `比默认规则多救 ${summary.savedUrgent} 张加急单`,
          }
        : summary.savedUrgent === 0
          ? { status: "partial", detail: "和默认规则救回一样多的加急单" }
          : {
              status: "missing",
              detail: `比默认规则少救 ${-summary.savedUrgent} 张加急单`,
            },
  };
}

function queuePlans(summary: Extract<LunchTestSummary, { kind: "queue" }>): Record<string, KcPlan> {
  if (summary.errors && summary.errors.length > 0) {
    const reason = summary.errors[0];
    return {
      [queueScoring.id]: { status: "missing", detail: reason },
      [urgentJump.id]: { status: "missing", detail: "规则没跑起来，先修语法错误" },
      [slackFirst.id]: { status: "missing", detail: "规则没跑起来，先修语法错误" },
    };
  }

  const probes = summary.probes ?? [];
  const passed = (id: string) => probes.some((probe) => probe.id === id && probe.passed);
  const urgentPassed = URGENT_IDS.filter(passed).length;
  const slackPassed = SLACK_IDS.filter(passed).length;

  return {
    [queueScoring.id]:
      summary.onTime >= QUEUE_PASS
        ? {
            status: "demonstrated",
            detail: `选对 ${summary.onTime} / ${summary.total} 个场景`,
          }
        : summary.onTime > 0
          ? {
              status: "partial",
              detail: `选对 ${summary.onTime} / ${summary.total} 个场景`,
            }
          : { status: "missing", detail: `一个场景都没选对（0 / ${summary.total}）` },
    [urgentJump.id]:
      urgentPassed === URGENT_IDS.length
        ? { status: "demonstrated", detail: `加急插队场景对 ${urgentPassed} / 3 个` }
        : urgentPassed > 0
          ? { status: "partial", detail: `加急插队场景对 ${urgentPassed} / 3 个` }
          : { status: "missing", detail: "刚到的加急单仍排在普通单后面" },
    [slackFirst.id]:
      slackPassed === SLACK_IDS.length
        ? { status: "demonstrated", detail: `等久先救场景对 ${slackPassed} / 9 个` }
        : slackPassed > 0
          ? { status: "partial", detail: `等久先救场景对 ${slackPassed} / 9 个` }
          : { status: "missing", detail: "只看加急，忽略了普通单的等待时间" },
  };
}

function finalPlans(summary: Extract<LunchTestSummary, { kind: "final" }>): Record<string, KcPlan> {
  const report = summary.report;
  const gain = report.onTime - summary.baseline.onTime;
  const autoServed = `自动出餐 ${report.onTime}/${summary.total} 单，丢单 ${report.lost}`;

  return {
    [fullAuto.id]:
      report.terminal && report.onTime >= summary.total - 1
        ? { status: "demonstrated", detail: autoServed }
        : report.onTime > 0
          ? { status: "partial", detail: autoServed }
          : {
              status: "missing",
              detail: "晚高峰没有出餐，先检查三条规则是否接通",
            },
    [urgentCover.id]:
      report.urgentOnTime === report.urgentTotal
        ? {
            status: "demonstrated",
            detail: `加急准时 ${report.urgentOnTime} / ${report.urgentTotal} 单`,
          }
        : report.urgentOnTime > 0
          ? {
              status: "partial",
              detail: `加急准时 ${report.urgentOnTime} / ${report.urgentTotal} 单`,
            }
          : {
              status: "missing",
              detail: `加急只准时 ${report.urgentOnTime} / ${report.urgentTotal} 单`,
            },
    [pipelineGain.id]:
      gain > 0
        ? { status: "demonstrated", detail: `比默认分灶多救 ${gain} 单` }
        : gain === 0
          ? { status: "partial", detail: "和默认分灶救回一样多的单" }
          : { status: "missing", detail: `比默认分灶少救 ${-gain} 单` },
  };
}

function casePlan(score: number, total: number): KcPlan {
  return {
    status: score === total ? "demonstrated" : score > 0 ? "partial" : "missing",
    detail: `选对 ${score} / ${total} 个情境`,
  };
}

function evidenceFor(stageIndex: number, judgment: JudgeView): KcEvidence[] {
  const claim = stages.find((entry) => entry.stageIndex === stageIndex);
  if (!claim) return [];

  const summary = judgment.testSummary as LunchTestSummary | null | undefined;
  if (!summary) {
    return claim.kcs.map((kc) => ({
      kc: kc.id,
      label: kc.label,
      status: judgment.passed ? "demonstrated" : "missing",
      detail: judgment.passed ? "整关通过" : "没有判题摘要",
    }));
  }

  if (summary.kind === "manual") return planFor(claim, manualPlans(summary));
  if (summary.kind === "stove") return planFor(claim, stovePlans(summary));
  if (summary.kind === "queue") return planFor(claim, queuePlans(summary));
  if (summary.kind === "final") return planFor(claim, finalPlans(summary));
  if (summary.kind === "delivery") {
    return planFor(claim, {
      [deliveryDeadline.id]: casePlan(summary.score, summary.total),
      [deliveryBatch.id]:
        summary.pairScore == null
          ? { status: "missing", detail: "尚未提交双盘进阶" }
          : casePlan(summary.pairScore, summary.pairTotal),
    });
  }
  if (summary.kind === "prep")
    return planFor(claim, { [prepPolicy.id]: casePlan(summary.score, summary.total) });

  return planFor(claim, {});
}

export const lunchShiftKnowledge: KcCatalog = {
  labId: LAB,
  stages,
  evidenceFor,
};
