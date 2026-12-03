import { expect, test, type Locator } from "@playwright/test";

const LUNCH_PROJECT_KEY = "computing-lab:project:v1:lunch-shift";

const SINGLE_CODE = `def pick_delivery(ready_orders):
    best = None
    best_key = None
    for order in ready_orders:
        if order["table_dist"] >= order["time_left"]:
            continue
        key = (order["time_left"], not order["urgent"], order["table_dist"])
        if best_key is None or key < best_key:
            best = order["id"]
            best_key = key
    return best
`;

const PAIR_CODE = `def pick_delivery_pair(ready_orders):
    def key(order):
        return (order["time_left"], not order["urgent"], order["table_dist"])

    first = min((o for o in ready_orders if o["table_dist"] < o["time_left"]), key=key, default=None)
    if first is None:
        return []

    second = None
    start = round(first["table_dist"] * 10)
    for order in ready_orders:
        if order["id"] == first["id"]:
            continue
        gap = abs(round(order["table_dist"] * 10) - start)
        if gap > 10 or start + gap >= round(order["time_left"] * 10):
            continue
        if second is None or key(order) < key(second):
            second = order
    if second is None:
        return [first["id"]]
    return [first["id"], second["id"]]
`;

const PREP_CODE = `def decide_prep(recent_orders, warming_rack):
    active = [slot["dish"] for slot in warming_rack if slot["age"] < 15]
    if len(active) >= 3:
        return None

    counts = {}
    last_seen = {}
    for index, dish in enumerate(recent_orders[-10:]):
        counts[dish] = counts.get(dish, 0) + 1
        last_seen[dish] = index

    best = None
    best_key = (1, -1)
    for dish, count in counts.items():
        candidate = (count, last_seen[dish])
        if count >= 2 and dish not in active and candidate > best_key:
            best = dish
            best_key = candidate
    return best
`;

async function runRule(dock: Locator, ruleName?: string, code?: string) {
  if (ruleName && code)
    await dock.getByRole("textbox", { name: `${ruleName} 函数代码` }).fill(code);
  await dock.getByRole("button", { name: "运行这版规则" }).click();
  await expect(dock.getByText("回放已更新", { exact: true })).toBeVisible({ timeout: 30_000 });
}

test("dispatches an urgent plate and a pair, then checks warming-rack hits and expiry", async ({
  page,
}, testInfo) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await page.evaluate((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({
        userId: "local-learner-v1",
        labId: "lunch-shift",
        lunchRulesVersion: 1,
        currentStage: 5,
        passedStages: [1, 2, 3, 4],
        drafts: {},
        draftRevisions: {},
        projectGeneration: 0,
        unlockedSubmodules: [],
        runSummaries: {},
      }),
    );
  }, LUNCH_PROJECT_KEY);
  await page.goto("/labs/lunch-shift");

  const dock = page.getByRole("complementary", { name: "规则和结果" });
  const submit = dock.getByRole("button", { name: "提交判题" });
  const deliveryStage = page.getByRole("button", { name: "跑堂派单员", exact: true });
  const prepStage = page.getByRole("button", { name: "备料预热师", exact: true });
  const pairMode = dock.getByRole("button", { name: "双盘进阶" });
  const delivery = page.getByRole("article", { name: "跑堂送餐回放" });
  const nextDeliveryStep = delivery.getByRole("button", { name: "下一步", exact: true });
  const deliveryStatus = delivery.getByRole("status");

  await expect(deliveryStage).toHaveAttribute("aria-current", "step");
  await expect(pairMode).toBeDisabled();
  await expect(prepStage).toBeDisabled();
  await nextDeliveryStep.click();
  await nextDeliveryStep.click();
  await expect(deliveryStatus).toContainText("2.0 秒 回到出餐口。B 桌 已超时。");

  await runRule(dock);
  await submit.click();
  await expect(dock.getByText(/单盘还差一点/)).toBeVisible();
  await expect(pairMode).toBeDisabled();

  await runRule(dock, "pick_delivery", SINGLE_CODE);
  await nextDeliveryStep.click();
  await expect(deliveryStatus).toContainText("0.8 秒 抵达 B 桌，准时送到。");
  await submit.click();
  await expect(dock.getByText(/单盘通过/)).toBeVisible();
  await expect(pairMode).toBeEnabled();
  await expect(prepStage).toBeEnabled();

  await pairMode.click();
  await runRule(dock, "pick_delivery_pair", PAIR_CODE);
  await nextDeliveryStep.click();
  await nextDeliveryStep.click();
  await expect(deliveryStatus).toContainText("1.4 秒 抵达 C 桌，准时送到。");
  await submit.click();
  await expect(dock.getByText(/双盘进阶通过/)).toBeVisible();
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  const dispatchScreenshot = testInfo.outputPath("dispatch-pair.png");
  await page.screenshot({ path: dispatchScreenshot, animations: "disabled" });
  await testInfo.attach("dispatch-pair", {
    path: dispatchScreenshot,
    contentType: "image/png",
  });

  await page.reload();
  await expect(prepStage).toHaveAttribute("aria-current", "step");
  await deliveryStage.click();
  await expect(dock.getByText(/单盘通过/)).toBeVisible();
  await expect(dock.getByRole("textbox", { name: "pick_delivery 函数代码" })).toContainText(
    "best_key = None",
  );
  await pairMode.click();
  await expect(dock.getByText(/双盘进阶通过/)).toBeVisible();
  await expect(dock.getByRole("textbox", { name: "pick_delivery_pair 函数代码" })).toContainText(
    "second = None",
  );
  await dock.getByRole("button", { name: "进入第 6 关" }).click();

  const prep = page.getByRole("region", { name: "备料回放" });
  await runRule(dock, "decide_prep", PREP_CODE);
  const nextStep = prep.getByRole("button", { name: "下一步", exact: true });
  await nextStep.click();
  await nextStep.click();
  await expect(prep.getByText("命中备料 · 2 秒出餐", { exact: true })).toBeVisible();

  const nextCase = prep.getByRole("button", { name: "下个场景" });
  for (let i = 0; i < 4; i++) await nextCase.click();
  await expect(prep.getByText("第 15 秒刚好过期", { exact: true })).toBeVisible();
  await nextStep.click();
  await expect(prep.getByText("过期报废：牛肉面", { exact: true })).toBeVisible();
  await submit.click();
  await expect(dock.getByText(/备料规则通过/)).toBeVisible();
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  const prepScreenshot = testInfo.outputPath("prep-expiry.png");
  await page.screenshot({ path: prepScreenshot, animations: "disabled" });
  await testInfo.attach("prep-expiry", {
    path: prepScreenshot,
    contentType: "image/png",
  });

  await page.reload();
  await expect(prepStage).toHaveAttribute("aria-current", "step");
  await expect(dock.getByText(/备料规则通过/)).toBeVisible();
  await expect(dock.getByRole("textbox", { name: "decide_prep 函数代码" })).toContainText(
    "last_seen = {}",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileTabs = page.getByRole("navigation", { name: "运行画面和规则编辑切换" });
  await expect(prep.getByRole("heading", { name: "保温架" })).toBeVisible();
  await mobileTabs.getByRole("button", { name: "规则编辑" }).click();
  await expect(dock.getByRole("textbox", { name: "decide_prep 函数代码" })).toBeVisible();
  await mobileTabs.getByRole("button", { name: "运行画面" }).click();
  await expect(prep.getByRole("heading", { name: "保温架" })).toBeVisible();
  const mobileScreenshot = testInfo.outputPath("prep-mobile.png");
  await page.screenshot({ path: mobileScreenshot, animations: "disabled" });
  await testInfo.attach("prep-mobile", {
    path: mobileScreenshot,
    contentType: "image/png",
  });
});
