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
    task: "顾客到店自动出票。你决定哪张票进哪口灶、哪盘菜先送：快菜 3.5 秒、中菜 5 秒、慢菜 7.5 秒，两口灶别同时被慢菜占满。",
    judgeNote:
      "完整打烊且准时至少 6 单得一星；没有离席得二星；全部加急准时并达到 8 连击得三星。判题会重放你的每次分灶和送餐决定。",
    takeaway: "空灶不一定要立即塞满。为快菜预留一口灶，能在加急单到达时保住准时和连击。",
    hints: [
      "前 20 秒慢慢熟悉。留意点单栏预告的加急波次。",
      "两张牛肉面接连到达时，先做一张，给即将到来的加急蛋炒饭留快道。",
      "跑堂一次只能送一盘。两盘同时出锅时，先送剩余耐心最少的桌。",
    ],
  },
  {
    index: 2,
    id: "stove-routing",
    title: "快慢灶分流",
    task: "给餐馆装自动分灶机：写 assign_stove(urgent, cook, stove_a_free, stove_b_free)，返回 A、B 或 wait。A 是普通灶，B 是留给快菜的快道灶；你继续手动送餐。",
    judgeNote:
      "先用默认规则预览有空灶就塞的结果。判题用同样订单和自动跑堂比较规则：全部加急准时，且总准时至少 12 单过关。",
    takeaway: "慢菜在队头不应该挡住后面的快菜。返回 wait 后仍会检查后续小票，这就是避免队头阻塞。",
    hints: [
      "cook 输入为 3、5、8，分别对应快、中、慢菜。不要把它和舞台的 0.1 秒一拍混淆。",
      "可以把 B 留给 urgent 或 cook <= 3 的订单。普通慢菜只进 A，没有 A 就 wait。",
      "返回的灶必须空闲。规则能预留快道，送餐时也要先照顾快超时的桌。",
    ],
  },
  {
    index: 3,
    id: "fix-queue",
    title: "自动排单机",
    task: "第 2 关的分灶规则继续运转。写 priority(urgent, wait, cook)，让厨房在同样能下锅的订单里先做最等不起的那张。",
    judgeNote:
      "判题检查 12 个排队瞬间，答对至少 11 个过关。舞台同时挂载分灶和排单规则，送餐仍由你决定。",
    takeaway: "快慢分流管能去哪口灶，priority 管先考虑谁。加急、等待时间和烹煮耗时共同决定次序。",
    hints: [
      "不用先运行就能预览默认先来先到的效果。",
      "urgent 抬高加急单分数，wait 也要抬高等了很久的普通单，避免饿死。",
      "分数相同时按先来先到；cook 在排单练习里用 1/3 表示短/长任务。",
    ],
  },
  {
    index: 4,
    id: "dinner-rush",
    title: "晚餐高峰",
    task: "把 assign_stove 与 priority 同时挂载。开店后分灶、排单、送餐全部自动运行；你用暂停和 1x / 2x 观察高密度晚高峰。",
    judgeNote:
      "判题与舞台运行同一个确定性引擎。全部加急准时且总准时至多漏掉 1 单才过关，并展示无分流基线的差距。",
    takeaway:
      "全自动的价值来自规则配合：分灶预留快道，排单照顾最等不起的顾客，跑堂按截止时间送餐。",
    hints: [
      "未修改规则时可直接预览默认晚高峰，再运行你写的两个函数。",
      "暂停在预留快道的气泡处，观察后面的快菜怎样越过慢菜。",
      "结算中的真实超时单会交给第 5 关，不会重新捏造问题单。",
    ],
  },
  {
    index: 5,
    id: "compensate",
    title: "补偿超时单",
    task: "用第 4 关同一轮晚市真实产生的超时与漏单，写 compensate(urgent, overtime, delivered, price) 比较补偿代价。",
    judgeNote: "按保存的晚高峰规则重放问题单，计算差评率与花费。完美晚市没有问题单，就不需要补偿。",
    takeaway: "补偿降低差评也花钱。退款取决于菜价，应该按真实损失选择。",
    hints: [
      "先比较没送到和送到但超时的差评率。",
      "便宜的漏单退款可能比贵菜退款划算。",
      "送到后超时的退款只退一半，比较每元能降低多少差评。",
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
