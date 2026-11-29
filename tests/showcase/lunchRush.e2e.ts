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
const PRIORITY_CODE = `def priority(urgent, wait, cook):
    return (1 if urgent else 0) + (1 if wait >= 10 else 0)
`;
async function editCode(page: Page, label: string, code: string) {
  const editor = page.getByRole("textbox", { name: label });
  await editor.fill(code);
}
async function sendReady(page: Page) {
  const ready = page.locator(".rush-stage-ticket.is-ready:not([disabled])").first();
  if (await ready.count()) await ready.click();
}

test("stage 1 rewards deliberate stove reservation and urgent delivery with three stars", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 1);
  await pauseClock(page);
  await page.getByRole("button", { name: "开门！我来排班" }).click();
  const seen = new Set<number>();
  for (let tick = 0; tick < 600; tick++) {
    await sendReady(page);
    const tickets = await page
      .locator(".rush-stage-ticket:not(.is-ready)")
      .evaluateAll((elements) =>
        elements.map((element) => ({
          id: Number((element as HTMLElement).dataset.ticketId),
          fast: element.classList.contains("is-urgent") || element.textContent?.includes("蛋炒饭"),
        })),
      );
    if (tick < 200) for (const ticket of tickets) seen.add(ticket.id);
    for (const ticket of tickets) {
      const stoves = page.locator(".rush-stage-burner");
      const aFree = !(await stoves.nth(0).getAttribute("class"))?.includes("is-busy");
      const bFree = !(await stoves.nth(1).getAttribute("class"))?.includes("is-busy");
      const station = ticket.fast && bFree ? 1 : aFree ? 0 : -1;
      if (station < 0) continue;
      await page.locator(`[data-ticket-id="${ticket.id}"].rush-stage-ticket`).click();
      await stoves.nth(station).click();
    }
    if (tick === 225) {
      await expect(page.locator(".rush-stage-burner").nth(1)).toHaveAttribute(
        "aria-label",
        /蛋炒饭/,
      );
      await page.screenshot({ path: "test-results/lunch-manual-strategy.png" });
    }
    await page.clock.runFor(100);
  }
  expect([...seen].sort((a, b) => a - b)).toEqual([1, 2, 3, 4]);
  await expect(page.locator(".rush-settlement")).toBeVisible();
  await expect(page.getByLabel("3 星评价")).toBeVisible();
  await expect(page.locator(".rush-settlement")).toContainText("避免了 2 次慢菜堵灶");
  await page.getByRole("button", { name: "提交这一轮午市" }).click();
  await expect(page.getByText(/这一轮已经记录/)).toBeVisible();
});

test("stage 2 previews the starter then runs Python assignment, reserves B and saves urgent orders", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 2);
  await expect(page.getByRole("button", { name: "开门，让分灶机上岗" })).toBeEnabled();
  await editCode(page, "assign_stove 函数代码", STOVE_CODE);
  await expect(page.getByRole("button", { name: "等待规则接入…" })).toBeDisabled();
  await page.getByRole("button", { name: "运行并同步到舞台" }).click();
  await expect(page.getByText("已接入舞台", { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("多救下的加急单")).toContainText("2");
  await pauseClock(page);
  await page.getByRole("button", { name: "开门，让分灶机上岗" }).click();
  for (let tick = 0; tick < 600; tick++) {
    await sendReady(page);
    await page.clock.runFor(100);
    if (tick === 216) {
      await expect(page.locator(".rush-stage-toast--reserve")).toContainText(
        "预留快道，不让慢菜占坑！",
      );
      await expect(page.locator(".rush-stage-burner").nth(1)).not.toHaveClass(/is-busy/);
    }
  }
  await expect(page.locator(".rush-settlement")).toContainText("加急准时 3 / 3");
  await page.getByRole("button", { name: "提交这版分灶规则" }).click();
  await expect(page.getByText("这版分灶规则的回放结果已记录。")).toBeVisible();
});

test("stage 3 can preview unchanged starter rules immediately", async ({ page }) => {
  await openLunchStage(page, 3);
  await expect(page.getByRole("button", { name: "开门，让 priority 排单" })).toBeEnabled();
});

test("stage 4 mounts both Python rules and finishes automatically with pause and 2x", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 4);
  await expect(page.getByRole("button", { name: "开店，全自动运行" })).toBeEnabled();
  await editCode(page, "assign_stove 函数代码", STOVE_CODE);
  await editCode(page, "priority 函数代码", PRIORITY_CODE);
  await page.getByRole("button", { name: "运行并挂载到舞台" }).click();
  await expect(page.getByText("系统已挂载", { exact: true })).toBeVisible({ timeout: 60_000 });
  await pauseClock(page);
  await page.getByRole("button", { name: "开店，全自动运行" }).click();
  await page.clock.runFor(1_000);
  await page.getByRole("button", { name: "暂停营业" }).click();
  const paused = await stageTick(page);
  await page.clock.runFor(5_000);
  expect(await stageTick(page)).toBe(paused);
  await page.getByRole("button", { name: "继续营业" }).click();
  await page.getByRole("button", { name: "2x", exact: true }).click();
  await page.clock.runFor(2_000);
  expect((await stageTick(page)) - paused).toBeGreaterThanOrEqual(30);
  for (let index = 0; index < 6; index++) await page.clock.runFor(5_000);
  await expect(page.locator(".rush-settlement")).toContainText("终态订单 12 / 12");
  await expect(page.locator(".rush-settlement")).toContainText("全自动系统已经跑完");
  await expect(page.locator(".rush-score")).toContainText("准时 12");
  await page.screenshot({ path: "test-results/lunch-auto-settlement.png" });
  await page.getByRole("button", { name: "提交全自动系统" }).click();
  await expect(page.locator(".lunch-dock-metrics")).toContainText("12 / 12");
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

  await page.setViewportSize({ width: 390, height: 844 });
  const railToggle = page.getByRole("button", { name: "收起关卡栏" });
  const railPanel = page.locator(".lab-rail-scroll");
  const railBarBox = await page.locator(".lab-rail-bar").boundingBox();
  const railPanelBox = await railPanel.boundingBox();
  expect(railPanelBox!.y).toBeGreaterThanOrEqual(railBarBox!.y + railBarBox!.height - 1);
  await railToggle.click();
  await expect(page.getByRole("button", { name: "展开关卡栏" })).toBeVisible();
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
