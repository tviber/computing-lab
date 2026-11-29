import { expect, test, type Locator, type Page } from "@playwright/test";

const LUNCH_PROJECT_KEY = "computing-lab:project:v1:lunch-shift";

test.afterEach(async ({ page }) => {
  await page.unrouteAll({ behavior: "ignoreErrors" });
});

async function openLunchStage(page: Page, stage: 1 | 2 | 3 | 4): Promise<void> {
  // The vendored 24 MB ONNX weight load can hit ERR_CACHE_WRITE_FAILURE in
  // headless Chromium. Serve the same preview asset as no-store instead.
  await page.route("**/vendor/models/**/*.onnx", async (route) => {
    const headers = { ...route.request().headers() };
    delete headers["if-modified-since"];
    delete headers["if-none-match"];
    const response = await route.fetch({ headers });
    await route.fulfill({
      response,
      headers: { ...response.headers(), "cache-control": "no-store" },
    });
  });
  await page.goto("/");
  await page.evaluate(
    ({ key, stageIndex }) => {
      localStorage.setItem(
        key,
        JSON.stringify({
          userId: "local-learner-v1",
          labId: "lunch-shift",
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

async function expectModelReady(page: Page, stage: 1 | 2 | 3 | 4): Promise<void> {
  const status = page.locator(".lunch-note").filter({ hasText: "本地模型" }).first();
  for (let attempt = 0; attempt < 2; attempt++) {
    await expect(status).toContainText(/已就绪|加载失败/, { timeout: 120_000 });
    if ((await status.innerText()).includes("已就绪")) return;
    // Chromium can report ERR_CACHE_WRITE_FAILURE when the 24 MB ONNX file is
    // first fetched. The server is healthy, so one fresh page retries cleanly.
    if (attempt === 1) break;
    await page.reload();
    await expect(page.locator(`.rush-game--stage-${stage}`)).toBeVisible({ timeout: 30_000 });
    await expect(page.locator(".lunch-note").filter({ hasText: "本地模型" }).first()).toBeVisible();
  }
  throw new Error("本地 BGE 模型在两次页面加载后仍未就绪。");
}

test("stage 1 stays gentle in the first 20 seconds and cooks from one ticket click", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 1);
  await pauseClock(page);

  const start = page.getByRole("button", { name: "开门！我来接单" });
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.locator(".rush-diorama")).toHaveClass(/is-playing/);

  const seenRequestIds = new Set<number>();
  let directTicketCook = false;
  for (let elapsedTicks = 0; elapsedTicks < 199; elapsedTicks++) {
    const arrivedIds = await page.locator(".rush-diorama").evaluate((root) => {
      const requestIds = [...root.querySelectorAll<HTMLElement>(".rush-stage-request")].map(
        (element) => Number(element.dataset.requestId),
      );
      const ticketIds = [...root.querySelectorAll<HTMLElement>(".rush-stage-ticket")].map(
        (element) => Number(element.dataset.ticketId),
      );
      return [...new Set([...requestIds, ...ticketIds])];
    });
    for (const id of arrivedIds) seenRequestIds.add(id);

    const pass = page.locator(".rush-pass-send:not([disabled])");
    if ((await pass.count()) > 0) await pass.first().click();

    const incoming = page.locator(".rush-stage-request > button:first-child:not([disabled])");
    for (let index = 0, count = await incoming.count(); index < count; index++) {
      await incoming.first().click();
    }

    const freeStoves =
      (await page.locator(".rush-stage-burner").count()) -
      (await page.locator(".rush-stage-burner.is-busy").count());
    for (let station = 0; station < freeStoves; station++) {
      const queued = page.locator(".rush-stage-ticket:not(.is-ready):not([disabled])").first();
      if ((await queued.count()) === 0) break;
      await queued.click();
      directTicketCook = true;
    }

    await page.clock.runFor(100);
  }

  await expect(page.locator(".rush-phase")).toContainText("01 / 热身");
  expect([...seenRequestIds].sort((left, right) => left - right)).toEqual([1, 2, 3, 4]);
  expect(directTicketCook).toBe(true);

  const score = Number(
    (await page.locator(".rush-score span").first().innerText())
      .replace(",", "")
      .match(/\d+/)?.[0] ?? Number.NaN,
  );
  const onTime = Number(
    (await page.locator(".rush-score span").nth(1).innerText()).match(/准时 (\d+)/)?.[1] ?? 0,
  );
  expect(onTime).toBeGreaterThanOrEqual(3);
  expect(score).toBeLessThan(1_000);
});

test("stage 2 runs the real BGE and links three match bars to similarity and margin", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 2);
  await expectModelReady(page, 2);

  const runRules = page.getByRole("button", { name: "运行并同步到舞台" });
  await expect(runRules).toBeEnabled();
  await runRules.click();
  await expect(page.getByText("已接入舞台", { exact: true })).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("button", { name: "开门，让 AI 接单" })).toBeEnabled();

  await pauseClock(page);
  await page.getByRole("button", { name: "开门，让 AI 接单" }).click();
  await page.clock.runFor(1_000);
  expect(await stageTick(page)).toBeGreaterThanOrEqual(8);
  expect(await stageTick(page)).toBeLessThanOrEqual(12);

  const match = page.locator(".rush-stage-request .rush-ai-match").first();
  await expect(match).toBeVisible();
  await expect(match).toHaveAttribute("aria-label", "AI 与三道菜的匹配度");

  const sample = await match.evaluate((element) => {
    const rows = [...element.querySelectorAll<HTMLElement>(".rush-ai-match-row")].map((row) => {
      const score = row.querySelector("em")?.textContent ?? "";
      return {
        dish: row.dataset.dish ?? "",
        score,
        width: row.querySelector<HTMLElement>("i > b")?.style.width ?? "",
        winner: row.classList.contains("is-winner"),
      };
    });
    return {
      rows,
      similarity: element.querySelector(".rush-ai-match-title em")?.textContent ?? "",
      margin: element.querySelector(".rush-ai-match-gap > b")?.textContent ?? "",
      lead: element.querySelector(".rush-ai-match-gap > span")?.textContent ?? "",
    };
  });

  expect(sample.rows).toHaveLength(3);
  expect(new Set(sample.rows.map((row) => row.dish)).size).toBe(3);
  expect(sample.rows.filter((row) => row.winner)).toHaveLength(1);
  expect(sample.rows[0].winner).toBe(true);
  expect(sample.rows.every((row) => row.score === row.width)).toBe(true);

  const scores = sample.rows.map((row) => Number(row.score.replace("%", "")));
  expect(scores[0]).toBeGreaterThanOrEqual(scores[1]);
  expect(scores[1]).toBeGreaterThanOrEqual(scores[2]);

  const similarity = Number(sample.similarity.match(/(\d+)%/)?.[1]);
  const margin = Number(sample.margin.match(/margin \+(\d+)%/)?.[1]);
  const lead = Number(sample.lead.match(/(\d+)%/)?.[1]);
  expect(scores[0]).toBe(similarity);
  expect(margin).toBe(lead);
  expect(Math.abs(scores[0] - scores[1] - margin)).toBeLessThanOrEqual(1);
  expect(sample.lead).toContain(`领先 ${sample.rows[1].dish}`);

  await page.clock.runFor(900);
  await expect(page.locator(".rush-stage-ticket")).toHaveCount(1);
  await expect(page.locator(".rush-automation-chip")).toContainText("AI 接单台");
});

test("stage 4 settles without manual clicks and supports pause plus 2x", async ({ page }) => {
  test.setTimeout(240_000);
  await page.setViewportSize({ width: 1440, height: 900 });
  await openLunchStage(page, 4);
  await expectModelReady(page, 4);

  const mountSystem = page.getByRole("button", { name: "运行并挂载到舞台" });
  await expect(mountSystem).toBeEnabled();
  await mountSystem.click();
  await expect(page.getByText("系统已挂载", { exact: true })).toBeVisible({ timeout: 120_000 });
  await expect(page.getByRole("button", { name: "开店，全自动运行" })).toBeEnabled();

  await pauseClock(page);
  await page.getByRole("button", { name: "开店，全自动运行" }).click();
  await expect(page.locator(".rush-automation-chip")).toContainText("全自动营业");
  await expect(page.locator(".rush-diorama")).toHaveClass(/is-playing/);
  await page.clock.runFor(1_000);

  const firstRequest = page.locator(".rush-stage-request > button:first-child").first();
  await expect(firstRequest).toBeVisible();
  await expect(firstRequest).toBeDisabled();

  await page.getByRole("button", { name: "暂停营业" }).click();
  const pausedTick = await stageTick(page);
  expect(pausedTick).toBeGreaterThan(0);
  await page.clock.runFor(5_000);
  expect(await stageTick(page)).toBe(pausedTick);
  await expect(page.getByRole("button", { name: "继续营业" })).toBeVisible();

  await page.getByRole("button", { name: "继续营业" }).click();
  const speedTwo = page.getByRole("button", { name: "2x", exact: true });
  await speedTwo.click();
  await expect(speedTwo).toHaveAttribute("aria-pressed", "true");
  const tickBeforeFast = await stageTick(page);
  await page.clock.runFor(2_000);
  expect((await stageTick(page)) - tickBeforeFast).toBeGreaterThanOrEqual(30);

  for (let index = 0; index < 8; index++) {
    if ((await page.locator(".rush-settlement").count()) > 0) break;
    await page.clock.runFor(5_000);
  }

  const settlement = page.locator(".rush-settlement");
  await expect(settlement).toBeVisible({ timeout: 10_000 });
  await expect(settlement).toContainText("终态订单 12 / 12");
  await expect(settlement).toContainText("全自动系统已经跑完");
  await expect(page.locator(".rush-diorama")).toHaveAttribute("data-tick", "600");
  const onTime = Number(
    (await page.locator(".rush-score span").nth(1).innerText()).match(/准时 (\d+)/)?.[1] ?? 0,
  );
  expect(onTime).toBeGreaterThan(0);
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
});
