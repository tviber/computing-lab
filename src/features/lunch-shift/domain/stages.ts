import { previousStages, stagePrerequisitesPassed } from "../../../shared/lab/stageUnlock.ts";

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
      "看失误回放定位堵点，再用同一批订单重跑，比较哪条规则真正救回了订单。",
    ],
  },
  {
    index: 5,
    id: "delivery-dispatch",
    title: "跑堂派单员",
    task: "出餐口堆了三盘菜。跑堂先端走还能等 20 秒的牛肉面，1.5 秒后就要超时的加急炒饭却留在台上。写 pick_delivery(ready_orders)，挑出这一趟先送的订单。",
    judgeNote: "单盘场景全部选对就过关。可继续写双盘规则，试着把顺路的两盘合在一趟送。",
    takeaway:
      "先筛掉送不到的单，再看谁最早超时。这就是最早截止时间优先（EDF）。顺路合单能省下一趟往返。",
    hints: [
      "time_left 是还剩几秒，table_dist 是从出餐口走到桌边要几秒。必须在超时前送到。",
      "用 for 遍历，记住目前最好的那张单。时间相同先看加急，再看距离，最后保留先出锅的单。",
      "双盘先定第一站，再找相距不超过 1 秒的第二站。第二盘到达时刻要加上两桌之间的步行时间。",
    ],
  },
  {
    index: 6,
    id: "prep-warming",
    title: "备料预热师",
    task: "牛肉面现煮要 8 秒，拿一份保温架上的半成品只需 2 秒。写 decide_prep(recent_orders, warming_rack)，观察最近 10 单，决定要不要提前备一份。",
    judgeNote: "逐个检查补货、满架、冷门和过期等场景。所有场景的备料决策正确就过关。",
    takeaway: "先猜什么会被用到，是缓存预取。每份备料到 15 秒就报废，这个有效期叫 TTL。",
    hints: [
      "最近的订单在列表末尾。用字典给每种菜计数，只考虑至少出现两次的菜。",
      "只有未满 15 秒的备料占格。同一种菜有一份有效备料就够了，三格都占满时返回 None。",
      "在还没有有效备料的菜里选次数最多的。同样多就看哪道菜最近被点过。",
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
  return (
    Boolean(getLunchStage(index)) && stagePrerequisitesPassed(passedStages, previousStages(index))
  );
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
