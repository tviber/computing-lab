import { expect, test, type Locator, type Page } from "@playwright/test";

const LUNCH_PROJECT_KEY = "computing-lab:project:v1:lunch-shift";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

async function openLunchStage(page: Page, stage: 1 | 2 | 3 | 4): Promise<void> {
  await page.goto("/");
  await page.evaluate(
    ({ key, stageIndex }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          userId: "local-learner-v1",
          labId: "lunch-shift",
          lunchRulesVersion: 1,
          currentStage: stageIndex,
          passedStages: [1, 2, 3, 4],
          drafts: {},
          draftRevisions: {},
          projectGeneration: 0,
          unlockedSubmodules: [],
          runSummaries: {},
        }),
      );
    },
    { key: LUNCH_PROJECT_KEY, stageIndex: stage },
  );
  await page.goto("/labs/lunch-shift");
  await expect(page.locator(`.rush-game--stage-${stage}`)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".lunch-stage-dock")).toBeVisible();
  await expect(page.locator(".rush-intro-overlay")).toBeVisible();
}

async function pauseClock(page: Page): Promise<void> {
  await page.clock.install();
  const now = await page.evaluate(() => Date.now());
  await page.clock.pauseAt(now + 1_000);
}

async function stageTick(page: Page): Promise<number> {
  return Number(await page.locator(".rush-diorama").getAttribute("data-tick"));
}

async function expectStageInsideViewport(page: Page, target: Locator): Promise<void> {
  const box = await target.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(-1);
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width + 1);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height + 1);
}

const STOVE_CODE = `def assign_stove(urgent, cook, stove_a_free, stove_b_free):
    if urgent or cook <= 3:
        if stove_b_free:
            return "B"
        if stove_a_free:
            return "A"
    elif stove_a_free:
        return "A"
    return "wait"
`;
async function editCode(page: Page, label: string, code: string) {
  const editor = page.getByRole("textbox", { name: label });
  await editor.fill(code);
}
async function sendReady(page: Page) {
  const ready = page.locator(".rush-stage-ticket.is-ready:not([disabled])").first();
  if (await ready.count()) await ready.click();
}

test("stage 1 teaches the first order and rewards leaving B free for the urgent wave", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 1);
  await expect(page.locator(".rush-intro-card")).toContainText("牛肉面要煮 8 秒");
  await expect(page.locator(".rush-intro-card")).toContainText("蛋炒饭 3 秒");
  await expect(page.locator(".rush-intro-card")).toContainText("鸡腿饭 5 秒");
  await expect(page.locator(".stage-brief-hints")).toHaveCount(0);
  await pauseClock(page);
  await page.getByRole("button", { name: "开门营业" }).click();
  await expect(page.getByRole("button", { name: "1x", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "0.5x", exact: true }).click();
  await expect(page.getByRole("button", { name: "0.5x", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "1x", exact: true }).click();
  await expect(page.locator(".rush-intro-overlay")).toHaveCount(0);
  await expect(page.getByText("点这里下锅！")).toBeVisible();
  for (const selector of [".rush-stage-ticket", ".rush-wave-preview", ".rush-guide-bubble"]) {
    await expect(page.locator(selector).first()).toHaveCSS(
      "background-color",
      "rgba(255, 255, 255, 0.5)",
    );
  }
  await expect(page.locator(".rush-stage-frame.is-guide-ticket")).toBeVisible();
  await expect(page.locator(".rush-key-guide")).toHaveCount(0);
  await expect(page.getByText(/40\.0s/)).toBeVisible();

  // First-order guide: ticket -> stove, then ready plate -> serve.
  await page.locator('[data-ticket-id="1"].rush-stage-ticket').click();
  await page.locator(".rush-stage-burner").nth(0).click();
  await expect(page.getByText("点这里下锅！")).toHaveCount(0);
  for (let index = 0; index < 30; index++) await page.clock.runFor(100);
  await expect(page.getByText("点这里端给顾客！")).toBeVisible();
  await page.locator('[data-ticket-id="1"].rush-stage-ticket').click();
  for (let index = 0; index < 8; index++) await page.clock.runFor(100);
  await expect(page.getByText("点这里端给顾客！")).toHaveCount(0);

  for (let tick = 38; tick < 400; tick++) {
    await sendReady(page);
    const tickets = await page
      .locator(".rush-stage-ticket:not(.is-ready)")
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: Number((element as HTMLElement).dataset.ticketId),
          fast: element.classList.contains("is-urgent") || element.textContent?.includes("蛋炒饭"),
          slow: element.textContent?.includes("牛肉面") === true,
        })),
      );
    for (const ticket of tickets) {
      const stoves = page.locator(".rush-stage-burner");
      const aFree = !(await stoves.nth(0).getAttribute("class"))?.includes("is-busy");
      const bFree = !(await stoves.nth(1).getAttribute("class"))?.includes("is-busy");
      const station = ticket.fast
        ? bFree
          ? 1
          : aFree
            ? 0
            : -1
        : ticket.slow
          ? aFree
            ? 0
            : -1
          : aFree
            ? 0
            : bFree
              ? 1
              : -1;
      if (station < 0) continue;
      await page.locator(`[data-ticket-id="${ticket.id}"].rush-stage-ticket`).click();
      await stoves.nth(station).click();
    }
    if (tick === 160) {
      await expect(page.locator(".rush-diorama")).toHaveAttribute("data-tick", "160");
      await expect(page.getByText(/24\.0s/)).toBeVisible();
      await expect(page.getByText(/离席 0/)).toBeVisible();
    }
    if (tick === 230) {
      await expect(page.locator(".rush-stage-burner").nth(0)).toHaveAttribute(
        "aria-label",
        /牛肉面/,
      );
      await expect(page.locator(".rush-stage-burner").nth(1)).toHaveAttribute(
        "aria-label",
        /蛋炒饭/,
      );
      await page.screenshot({ path: "test-results/lunch-manual-strategy.png" });
    }
    if (tick === 250) {
      await expect(page.getByText(/15\.0s/)).toBeVisible();
      await expect(page.getByText(/离席 0/)).toBeVisible();
    }
    await page.clock.runFor(100);
  }
  await expect(page.locator(".rush-settlement")).toBeVisible();
  await expect(page.getByLabel("3 星评价")).toBeVisible();
  await expect(page.locator(".rush-settlement")).toContainText("加急准时 2 / 2");
  await expect(page.locator(".rush-settlement")).toContainText("躲过了 1 次慢菜堵灶");
  await expect(page.locator(".rush-settlement")).toContainText("已结束订单 8 / 8");
  await page.locator(".rush-settlement").getByRole("button", { name: "提交本关" }).click();
  await expect(page.getByText(/成绩记下了/)).toBeVisible();
  await page.locator(".rush-settlement").getByRole("button", { name: "下一关" }).click();
  await expect(page.locator(".rush-game--stage-2")).toBeVisible();
});

test("stage 1 failed submission never shows the green success banner", async ({ page }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 1);
  await pauseClock(page);
  await page.getByRole("button", { name: "开门营业" }).click();
  await page.getByRole("button", { name: "1x", exact: true }).click();
  for (let tick = 0; tick < 400; tick++) await page.clock.runFor(100);
  await expect(page.locator(".rush-settlement")).toBeVisible();
  await page.locator(".rush-settlement").getByRole("button", { name: "提交本关" }).click();
  await expect(page.getByText("这轮没过：8 单里至少要有 5 单准时。再开一局。")).toBeVisible();
  await expect(page.locator(".lunch-feedback.success")).toHaveCount(0);
});

test("stage 2 previews the starter then runs Python assignment, reserves B and saves urgent orders", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 2);
  await expect(page.locator(".rush-intro-card")).toContainText("哪口空就放哪口");
  await expect(page.locator(".rush-intro-card")).toContainText("B 灶 · ⚡快道");
  await expect(page.getByRole("button", { name: "看默认规则怎么堵灶" })).toBeVisible();
  await expect(page.getByRole("button", { name: "写我的分灶规则" })).toBeVisible();
  await page.getByRole("button", { name: "写我的分灶规则" }).click();
  await expect(page.locator(".rush-intro-overlay")).toHaveCount(0);
  await expect(page.locator(".lunch-stage-dock.is-highlighted")).toBeVisible();
  await expect(page.getByRole("button", { name: "用这版规则开门" })).toBeEnabled();
  await editCode(page, "assign_stove 函数代码", STOVE_CODE);
  await page.getByRole("button", { name: "运行这版规则" }).click();
  await expect(page.getByText("这版规则能用了", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await expect(page.getByText("多救回几张加急单")).toContainText("1");
  await pauseClock(page);
  await page.getByRole("button", { name: "用这版规则开门" }).click();
  for (let tick = 0; tick < 400; tick++) {
    await sendReady(page);
    await page.clock.runFor(100);
    if (tick === 214) {
      await expect(page.locator(".rush-stage-toast--reserve")).toContainText(
        "B 灶先留着，给后面的快菜",
      );
      await expect(page.locator(".rush-stage-burner").nth(1)).not.toHaveClass(/is-busy/);
    }
  }
  await expect(page.locator(".rush-settlement")).toContainText("加急准时 3 / 3");
  await expect(page.locator(".rush-settlement")).toContainText("准时 10 单");
  await page.locator(".lunch-stage-dock").getByRole("button", { name: "提交判题" }).click();
  await expect(
    page.getByText("规则记下了。提交后会拿一套没给你看过的订单再跑一遍。"),
  ).toBeVisible();
});

test("stage 3 can preview unchanged starter rules immediately", async ({ page }) => {
  await openLunchStage(page, 3);
  await expect(page.locator(".rush-intro-pipeline")).toContainText("你来写");
  await expect(page.getByRole("button", { name: "开始这一关" })).toBeEnabled();
});

test("pressure challenge opens outside the mainline and replays a deterministic distribution", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 4);
  await page.getByRole("button", { name: "选做挑战", exact: true }).click();
  await page.getByRole("button", { name: "压力测试 · 无尽波次" }).click();
  await expect(page.getByRole("heading", { name: "压力测试 · 极端订单分布" })).toBeVisible();
  await page.getByRole("button", { name: "运行 / 同种子复盘" }).first().click();
  await expect(page.locator(".rush-diorama.is-challenge")).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: "暂停营业" }).click();
  await pauseClock(page);
  const paused = await stageTick(page);
  await page.clock.runFor(1000);
  expect(await stageTick(page)).toBe(paused);
  await page.getByRole("button", { name: "单步 0.1 秒" }).click();
  expect(await stageTick(page)).toBe(paused + 1);
  await page.getByRole("button", { name: "4x", exact: true }).click();
  await page.getByRole("button", { name: "继续营业" }).click();
  for (let index = 0; index < 14; index++) await page.clock.runFor(1500);
  await expect(page.getByRole("region", { name: "挑战结算" })).toContainText("同 seed：lunch-2026");
  await page.getByRole("region", { name: "失单复盘" }).getByRole("button").first().click();
  await expect(page.getByRole("slider", { name: "关键现场回放进度" })).toBeVisible();
  await page.screenshot({ path: "/tmp/lunch-pressure-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "/tmp/lunch-pressure-mobile.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "返回主线" }).click();
  await expect(page.locator(".rush-game--stage-4")).toBeVisible();
});

test("fresh showcase players can enter pressure challenges without completing the mainline", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/labs/lunch-shift");
  await expect(page.locator(".rush-game--stage-1")).toBeVisible();
  await page.getByRole("button", { name: "开门营业", exact: true }).click();
  await page.getByRole("button", { name: "展开关卡栏" }).click();
  const optional = page.getByRole("button", { name: "选做挑战", exact: true });
  const endless = page.getByRole("button", { name: "压力测试 · 无尽波次" });
  await expect(optional).toHaveAttribute("aria-expanded", "false");
  await expect(endless).toBeHidden();
  await optional.click();
  await endless.click();
  await expect(page.getByRole("heading", { name: "压力测试 · 极端订单分布" })).toBeVisible();
  await page
    .locator("select")
    .filter({ has: page.locator('option[value="endless-rush"]') })
    .selectOption("endless-rush");
  await expect(page.getByText("今晚不打烊", { exact: true }).first()).toBeVisible();
  await page.getByRole("button", { name: "返回主线" }).click();
  await expect(page.locator(".rush-game--stage-1")).toBeVisible();
});

test("stage 4 mounts both Python rules and finishes automatically with pause and 2x", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 4);
  await expect(page.locator(".rush-intro-pipeline")).toContainText("也交给规则");
  await expect(page.getByText("写不出来？先试这一版")).toBeVisible();
  await expect(page.getByText(/这里的 cook 是秒数/)).toBeVisible();
  await expect(page.getByText(/这里的 cook 只用来分长短/)).toBeVisible();
  await expect(page.getByRole("button", { name: "开始这一关" })).toBeEnabled();
  await page.getByRole("button", { name: "填入这版答案" }).click();
  await expect(page.getByRole("textbox", { name: "assign_stove 函数代码" })).toContainText(
    /快菜、加急先走 B/,
  );
  await expect(page.getByRole("textbox", { name: "priority 函数代码" })).toContainText(
    /wait >= 10/,
  );
  await page.getByRole("button", { name: "运行这两条规则" }).click();
  await expect(page.getByText("两条规则都能用了", { exact: true })).toBeVisible({
    timeout: 60_000,
  });
  await pauseClock(page);
  await page.getByRole("button", { name: "开始这一关" }).click();
  await page.clock.runFor(1_000);
  await page.getByRole("button", { name: "暂停营业" }).click();
  const paused = await stageTick(page);
  await page.clock.runFor(5_000);
  expect(await stageTick(page)).toBe(paused);
  await page.getByRole("button", { name: "继续营业" }).click();
  await page.getByRole("button", { name: "2x", exact: true }).click();
  await page.clock.runFor(2_000);
  expect((await stageTick(page)) - paused).toBeGreaterThanOrEqual(30);
  for (let index = 0; index < 9; index++) await page.clock.runFor(5_000);
  await expect(page.locator(".rush-settlement")).toContainText("已结束订单 10 / 10");
  await expect(page.locator(".rush-settlement")).toContainText("这轮跑完了");
  await expect(page.locator(".rush-settlement")).toContainText("加急准时 6 / 6");
  await expect(page.locator(".rush-score")).toContainText("准时 10");
  await page.screenshot({ path: "test-results/lunch-auto-settlement.png" });
  await page.locator(".lunch-stage-dock").getByRole("button", { name: "提交判题" }).click();
  await expect(page.locator(".lunch-dock-metrics")).toContainText("10 / 10");
});

test("desktop keeps the stage in the viewport while the dock scrolls; narrow pages do not overflow", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 720 });
  await openLunchStage(page, 4);

  const stageShell = page.locator(".lunch-stage-shell");
  const diorama = page.locator(".rush-diorama");
  await expectStageInsideViewport(page, stageShell);
  await expectStageInsideViewport(page, diorama);
  const stageBefore = await diorama.boundingBox();

  const dock = page.locator(".lunch-stage-dock-scroll");
  const dockScroll = await dock.evaluate((element) => {
    const max = element.scrollHeight - element.clientHeight;
    element.scrollTop = max;
    return { max, scrollTop: element.scrollTop, scrollHeight: element.scrollHeight };
  });
  expect(dockScroll.max).toBeGreaterThan(0);
  expect(dockScroll.scrollTop).toBeGreaterThan(0);
  await expect(diorama).toBeVisible();
  await expectStageInsideViewport(page, diorama);

  const stageAfter = await diorama.boundingBox();
  expect(stageAfter).not.toBeNull();
  expect(stageBefore).not.toBeNull();
  expect(Math.abs(stageAfter!.x - stageBefore!.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(stageAfter!.y - stageBefore!.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(stageAfter!.width - stageBefore!.width)).toBeLessThanOrEqual(1);
  expect(Math.abs(stageAfter!.height - stageBefore!.height)).toBeLessThanOrEqual(1);

  // The stage intro is a full-screen mobile modal. Close it before exercising
  // the global rail so this test measures the narrow shell rather than a modal.
  await page.getByRole("button", { name: "开始这一关", exact: true }).click();
  await expect(page.locator(".rush-intro-overlay")).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  const openRail = page.getByRole("button", { name: "展开关卡栏" });
  await expect(openRail).toBeVisible();
  const railPanel = page.locator(".lab-rail-scroll");
  await expect(railPanel).toBeHidden();
  await openRail.click();
  await expect(railPanel).toBeVisible();
  const railBarBox = await page.locator(".lab-rail-bar").boundingBox();
  const railPanelBox = await railPanel.boundingBox();
  expect(railPanelBox!.y).toBeGreaterThanOrEqual(railBarBox!.y + railBarBox!.height - 1);
  await page.getByRole("button", { name: "收起关卡栏" }).click();
  await expect(page.getByRole("button", { name: "展开关卡栏" })).toBeVisible();
  await expect(railPanel).toBeHidden();
  await expect(diorama).toBeVisible();
  const narrow = await page.evaluate(() => ({
    viewport: window.innerWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    stage: document.querySelector<HTMLElement>(".rush-diorama")?.getBoundingClientRect(),
  }));
  expect(narrow.document).toBeLessThanOrEqual(narrow.viewport);
  expect(narrow.body).toBeLessThanOrEqual(narrow.viewport);
  expect(narrow.stage).toBeDefined();
  expect(narrow.stage!.left).toBeGreaterThanOrEqual(-1);
  expect(narrow.stage!.right).toBeLessThanOrEqual(narrow.viewport + 1);
  await page.screenshot({ path: "test-results/lunch-mobile.png" });
});
