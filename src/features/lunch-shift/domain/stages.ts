export type LunchStageDef = {
  index: number;
  id: string;
  title: string;
  /** Optional challenge stages sit outside the core path in the stage rail. */
  optional?: boolean;
  task: string;
  judgeNote: string;
  takeaway: string;
  hints?: [string, string, string];
};

export const MANUAL_PASS_ON_TIME = 5;

export const LUNCH_STAGES: LunchStageDef[] = [
  {
    index: 1,
    id: "order-journey",
    title: "午市开火",
    task: "客人坐下就出票。先点小票，再点 A 或 B 灶。菜好了点小票，跑堂会来端。两碗牛肉面最占灶，别一起下锅。蛋炒饭 3 秒，鸡腿饭 5 秒，牛肉面 8 秒。",
    judgeNote:
      "40 秒，8 张单。送到 5 张就过关，剩下 3 张慢了也不影响过关。一个客人都不走，拿 2 星。3 星更难：加急一张不能晚，8 张得连着准时，还要至少一次把空灶让给加急单。",
    takeaway: "灶空着时先留住一口，优先给快菜或加急单。不要把两口灶都押在慢菜上。",
  },
  {
    index: 2,
    id: "stove-routing",
    title: "快慢灶分流",
    task: "写 assign_stove，决定每张单去 A、去 B，还是先等（wait）。B 是快道，先给加急单和蛋炒饭。普通牛肉面只走 A。送餐还是你点。",
    judgeNote:
      "同一批单跑两遍。加急单一张都不能晚，普通单最多晚 1 张。跑完看右边：默认规则救回几单，你的规则又多救几单。",
    takeaway: "慢菜先来也能先等。B 留出来，后面的加急单才进得去。",
    hints: [
      "cook 就是菜要煮几秒：蛋炒饭 3、鸡腿饭 5、牛肉面 8。",
      "加急单和蛋炒饭先看 B；B 忙再看 A。普通牛肉面尽量只占 A；两口都忙就 wait。",
      "返回的灶得真空着。拿不准就 wait，别让慢菜把 B 占死。",
    ],
  },
  {
    index: 3,
    id: "fix-queue",
    title: "先做谁",
    task: "上一关的分灶规则接着用。这关你排先后：写 priority(urgent, wait, cook)，给每张等着的单打分。分高的先下锅，同分就按来的顺序。",
    judgeNote: "12 个小场景，每个都挑一张最该先做的单。选对 11 个就过关。",
    takeaway: "排先后不能只看加急。普通单等久了，也会比刚到的加急单更急。",
    hints: [
      "urgent 是加急；wait 是 0–30，越大越接近超时；cook 只看长短，短菜 1、长菜 3，不是秒数。",
      "普通单等到 18 就危险，加急单等到 9 就危险。谁更接近超时，谁就先做。",
      "先试试这版：加急加 1 分，wait 过 10 再加 1 分。再拿 12 个场景对一对。",
    ],
  },
  {
    index: 4,
    id: "dinner-rush",
    title: "晚高峰全自动",
    task: "两条规则一起上晚班：assign_stove 分灶，priority 排先后，跑堂自己送。暂停时检查哪一步卡住。",
    judgeNote:
      "加急单一张不能晚，普通单最多晚 1 张。过了以后，还会用“完全不把 B 留出来”的版本再跑一遍，看你多救了几单。",
    takeaway: "全自动也要盯着。分灶、排单或送餐任一步处理不好，晚高峰都会堵。",
    hints: [
      "规则没改也能先开店，看看默认版本会怎么堵。",
      "暂停在“两碗牛肉面占着灶、加急炒饭刚到”的时候，看 wait 有没有把 B 留出来。",
      "结算里晚送和没送到的单，会直接进第 5 关等你补偿。",
    ],
  },
  {
    index: 5,
    id: "compensate",
    title: "补偿问题单",
    optional: true,
    task: "晚市结束，排单改不了。写 compensate(urgent, overtime, delivered, price)，给每张出问题的单选：不补、送小食、退款。最多花 70 元，把差评压到 4 单以内。",
    judgeNote: "拿第 4 关真晚送、真没送到的单一张张算。差评不超过 4 单，补偿不超过 70 元，就过。",
    takeaway: "补偿先算账。便宜单退款可能更省，贵单送份小食反而划算。",
    hints: [
      "delivered 是送到没有；overtime 是晚了几拍，1 拍 = 0.1 秒；price 是原价。",
      "没送到就全退；送到了但晚点，只退一半。送小食每单固定 2 元。",
      "加急客人更容易给差评。先处理差评风险高、退款又不贵的单。",
    ],
  },
];

export function getLunchStage(index: number): LunchStageDef | undefined {
  return LUNCH_STAGES.find((stage) => stage.index === index);
}

export const QUEUE_PASS = 11;

function lunchStagePrerequisite(index: number): number {
  return index - 1;
}

export function lunchStageUnlocked(passedStages: readonly number[], index: number): boolean {
  return index === 1 || passedStages.includes(lunchStagePrerequisite(index));
}

export function lunchStageAffectedByReset(fromStage: number, stageIndex: number): boolean {
  for (let index = stageIndex; index > 0; index = lunchStagePrerequisite(index)) {
    if (index === fromStage) return true;
  }
  return false;
}

export function nextLunchStage(passedStages: readonly number[]): number {
  for (const stage of LUNCH_STAGES) {
    if (!passedStages.includes(stage.index)) return stage.index;
  }
  return LUNCH_STAGES.length + 1;
}
