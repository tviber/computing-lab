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
    task: "没有代码，也没有选择题。你就是前台、厨师和跑堂：点顾客接单，点小票直接送进空灶，再把出锅的餐从出餐口送走。先轻松跑熟一轮午市。",
    judgeNote:
      "判题程序会重放这一轮的真实决策时间线，核对最终准时送达的单数。前 20 秒只有少量顾客，先把前几单舒服地送出去，再感受后面单量变密时手点的压力。",
    takeaway:
      "接单 → 下锅 → 出锅 → 送餐，每个动作都占时间。单少时手动很爽，单多起来后，瓶颈会自己浮出来。",
    hints: [
      "点顾客接单；接完的小票可以直接点，它会自动进入任意一口空灶。",
      "两口灶能同时开火。成品出锅后，点小票或点出餐口的大按钮都能送餐。",
      "键盘 1–6 选票，Q/W 指定灶台，空格送餐；按 P 可以暂停。",
    ],
  },
  {
    index: 2,
    id: "ai-intake",
    title: "AI 接单台",
    task: "AI 接单台会同时把顾客的话与三道菜比对：最高的一条是 similarity，第一、二名的差距是 margin。先看它在舞台上怎么翻车，再写 need_confirm 决定哪些单请顾客再说一遍。",
    judgeNote:
      "判题程序会按你的 need_confirm 重放 12 张练习单：叫回来确认的单按顾客复述记对，没叫的单沿用 AI 的小票。12 张全对且确认不超过 4 次才过关。",
    takeaway:
      "similarity 低说明“谁都不像”，margin 小说明“前两名拿不准”。这两个信号来自真实 BGE 模型，正好可以决定何时把单退回给顾客确认。",
    hints: [
      "先运行一次，在舞台上等 3 条匹配条出现；看清最高分和第一二名的差距。",
      "可以先用 if similarity < 0.75: return True 试试，再补上 margin 很小的情况。",
      "确认次数只有 4 次。优先留给分数最低、或前两名贴得最近、又确实可能记错的单。",
    ],
  },
  {
    index: 3,
    id: "fix-queue",
    title: "自动排单机",
    task: "第 2 关的 AI 接单台继续运转，前台不再由你点。现在轮到你写 priority(urgent, wait, cook)，让两口灶在单多起来时先做最等不起的那张。",
    judgeNote:
      "判题程序会拿 12 个排队瞬间检查你的函数：每个瞬间给出几张在等的单，看你的返回值会不会先做最等不起的那张。答对 11 个过关，12 个全对加星。",
    takeaway:
      "只按到店顺序排，加急单会等到超时；只照顾加急单，普通单又会被一直插队。priority 要同时看紧急程度、已经等多久，以及菜做起来要多久。",
    hints: [
      "先运行一次，在舞台上观察两口灶每次如何挑下一张票。",
      "加急单和普通单的等待上限不同。让 wait 把“已经等多久”变成分数，urgent 再把加急单的分数抬高。",
      "如果想让两张单一样急时仍按先来后到，就让它们拿到相同的分数，不要给后到的单额外加分。",
    ],
  },
  {
    index: 4,
    id: "dinner-rush",
    title: "晚餐高峰",
    task: "把 need_confirm 与 priority 同时挂到舞台上。点击开店后不用再手动点击：接单、排单、送餐全自动运行，你只负责观察、暂停、倍速和复盘。",
    judgeNote:
      "判题程序会用你的 need_confirm 处理 12 张正式订单，再把你写的 priority 放进厨房和出餐台重放整轮。记对 12 张、确认不超过 4 次、记对且准时至少 11 张，三条都满足才过关。",
    takeaway:
      "全自动不是“写完就完事”：确认会让接单台慢一拍，排单决定厨房顺序，最终都反映在舞台的准时与离席上。",
    hints: [
      "先在右侧运行一次，把两个函数都挂上舞台，再全自动开店。",
      "用 2x 快进到高峰；暂停在红色事件气泡出现的位置，看看是哪张票先下锅或哪一桌被拖慢。",
      "如果只差一张准时，回到第 2 关改 need_confirm，或回第 3 关调整 priority，再回来重跑。",
    ],
  },
  {
    index: 5,
    id: "compensate",
    title: "补偿超时单",
    task: "晚市打烊后，舞台结算会留下这一轮真实的超时与漏单。先在三张典型单上比较补偿代价，再写 compensate(urgent, overtime, delivered, price) 处理全部问题单。",
    judgeNote:
      "判题程序会用同一轮晚市结算找到问题单，再按你的函数逐张计算差评率和花费。预计差评和总花费都在线内才过关。",
    takeaway:
      "补偿能降低差评，但每一次补偿都要花钱。退款退的是这道菜自己的价格，所以贵菜和便宜菜不能按同一档处理。",
    hints: [
      "先看「没送到」和「送到了但超时」的差评率差多少，再看退款要花多少钱。",
      "可以先用 if not delivered and price <= 12: return 2 试试，再处理送到的单。",
      "送到后超时的单退款只退一半。算一算每花 1 元能降多少差评，再决定退哪几张。",
    ],
  },
];

export function getLunchStage(index: number): LunchStageDef | undefined {
  return LUNCH_STAGES.find((stage) => stage.index === index);
}

export const AI_PASS_CORRECT = 12;
export const AI_CONFIRM_BUDGET = 4;
export const AI_SERVED_MIN = 11;
export const MANUAL_PASS_ON_TIME = 6;

export const QUEUE_PASS = 11;

function lunchStagePrerequisite(index: number): number {
  return index === 5 ? 3 : index - 1;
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
