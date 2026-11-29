export type LunchStageDef = {
  index: number;
  id: string;
  title: string;
  task: string;
  judgeNote: string;
  takeaway: string;
  hints?: [string, string, string];
};

export const LUNCH_STAGES: LunchStageDef[] = [
  {
    index: 1,
    id: "order-journey",
    title: "午市开火",
    task: "顾客一到，小票就会出现。点小票，再点 A 或 B 灶开始做；菜熟后点那张小票，让跑堂送到顾客桌。等太久，顾客会离席。蛋炒饭 3 秒、鸡腿饭 5 秒、牛肉面 8 秒。",
    judgeNote:
      "把 80 秒午市跑到打烊。准时送到至少 6 单得 1 星；没有顾客离席得 2 星；所有加急单都准时、连续准时送达至少 8 单，并且至少一次把空灶留给加急单，才拿 3 星。",
    takeaway: "空灶不用马上塞满。给快菜和加急单留一口灶，比让两口灶一直忙着更重要。",
    hints: [
      "前 25 秒只有 3 单，不用抢。先熟悉：点小票 → 点灶 → 菜熟后点小票送餐。",
      "两碗牛肉面连着来时，先做一碗。另一口灶先空着，等后面的加急炒饭。",
      "跑堂一次只能端一盘。两盘一起好了，先送剩余时间最少的那桌。",
    ],
  },
  {
    index: 2,
    id: "stove-routing",
    title: "快慢灶分流",
    task: "写一个 assign_stove 函数。每来一张小票，它要回答：进 A 灶、进 B 灶，还是先等一等（wait）。B 是快道灶，优先留给加急单和蛋炒饭；普通牛肉面只用 A。送餐还是你来点。",
    judgeNote:
      "拿同一批订单跑一轮：所有加急单都要准时，普通单最多只能有 1 单不能准时送到。右边会同时给出两组结果：默认的“有空灶就放”救回几张加急单，你的规则又能救回几张。",
    takeaway: "慢菜先来，不代表它要把两口灶都占住。把 B 留给快菜，后面的加急单才接得住。",
    hints: [
      "cook 就是这道菜要煮几秒：蛋炒饭 3、鸡腿饭 5、牛肉面 8。",
      "加急单和蛋炒饭优先去 B；B 忙就看看 A；普通牛肉面尽量只占 A；两口都忙就返回 wait。",
      "返回的灶必须真的空着。拿不准就 wait，别让慢菜把快道占住。",
    ],
  },
  {
    index: 3,
    id: "fix-queue",
    title: "先做谁",
    task: "上一关的分灶规则会继续用。这一关决定“谁先下锅”：写 priority(urgent, wait, cook)，给每张在等的小票打一个分。分数最高的先做；分数一样，就按先来后到。",
    judgeNote:
      "这里会摆出 12 个排队小场景。每个场景里，你的 priority 都要指出该先做哪张；选对 11 个就过关。",
    takeaway: "先做谁，不只看加急。等了很久的普通单，也可能比刚到的加急单更等不起。",
    hints: [
      "urgent 表示加急；wait 是已经等了几拍（1 拍 = 0.1 秒）；cook 只分短菜 1 和长菜 3。",
      "普通单最多等 18 拍，加急单最多等 9 拍。越接近上限，越该先做。",
      "可以这样起步：加急加 1 分，等满 10 拍再加 1 分。再对照排队瞬间微调。",
    ],
  },
  {
    index: 4,
    id: "dinner-rush",
    title: "晚高峰全自动",
    task: "分灶规则和排单规则一起值晚班。assign_stove 决定每张单去哪口灶，priority 决定谁先做，跑堂会自动送餐。你只要开店，用暂停和倍速看它怎么撑过晚高峰。",
    judgeNote:
      "所有加急单都要准时，普通单最多只能有 1 单不能准时送到。过关后，还会再跑一遍完全不预留 B 灶的版本，让你看看你的规则多救了几张加急单。",
    takeaway:
      "自动化不是按一下就不管。分灶、排单、送餐要互相配合，任何一环只顾自己，晚高峰都会堵。",
    hints: [
      "规则没改也能先开店，看看默认版本会怎么堵。",
      "暂停在“牛肉面占住灶、加急炒饭刚到”的那一刻，看看 wait 有没有把 B 留给快菜。",
      "结算里的超时单和漏单，会直接变成第 5 关要补偿的顾客。",
    ],
  },
  {
    index: 5,
    id: "compensate",
    title: "补偿问题单",
    task: "晚市已经结束，不能再改排单。写 compensate(urgent, overtime, delivered, price)，给每个出问题的顾客选补偿：不补、送小食、退款。目标是花不超过 70 元，把预计差评压到 4 单以内。",
    judgeNote:
      "这里会拿第 4 关那一轮真正超时或没送到的订单逐张算。预计差评 ≤ 4 单，补偿花费 ≤ 70 元，就过关。",
    takeaway: "补偿要算值不值。便宜的单退款可能更划算，贵的单送小食也许能花小钱把差评压下来。",
    hints: [
      "delivered 表示送到没有；overtime 是超时几拍（1 拍 = 0.1 秒）；price 是这单原价。",
      "没送到就全退；送到了但超时，退款只退一半。送小食每单固定 2 元。",
      "加急顾客更容易给差评。先处理差评风险高、退款又不贵的单。",
    ],
  },
];

export function getLunchStage(index: number): LunchStageDef | undefined {
  return LUNCH_STAGES.find((stage) => stage.index === index);
}

export const MANUAL_PASS_ON_TIME = 6;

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
