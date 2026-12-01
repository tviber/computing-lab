import { expect, test } from "@playwright/test";

test.use({
  hasTouch: true,
  isMobile: true,
  viewport: { width: 390, height: 844 },
});

async function dragTouch(
  page: Page,
  start: { x: number; y: number },
  end: { x: number; y: number },
) {
  const client = await page.context().newCDPSession(page);
  await client.send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ ...start, id: 1 }],
  });
  for (let step = 1; step <= 8; step += 1) {
    const ratio = step / 8;
    await client.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [
        {
          x: start.x + (end.x - start.x) * ratio,
          y: start.y + (end.y - start.y) * ratio,
          id: 1,
        },
      ],
    });
    await page.waitForTimeout(16);
  }
  await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(250);
}

test("calculator canvas pans horizontally while vertical drags still scroll the page", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "CDP touch gestures are Chromium-only");
  await page.goto("/labs/calculator", { waitUntil: "networkidle" });
  await expect(page.getByRole("main", { name: "计算器实验区" })).toBeVisible();

  const canvas = page.getByRole("region", { name: "可滚动电路画布" });
  const scroller = page.locator(".page-layout-content");
  await expect(canvas).toBeVisible();
  expect(await canvas.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);

  await page.getByRole("button", { name: "全览" }).click();
  const zoom = page.locator(".circuit-canvas-mode-hint output");
  await expect(zoom).not.toHaveText("100%");
  await page.getByRole("button", { name: "恢复 100% 缩放" }).click();
  await expect(zoom).toHaveText("100%");

  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });
  const beforeVertical = await scroller.evaluate((element) => element.scrollTop);
  const horizontalBeforeVertical = await canvas.evaluate((element) => element.scrollLeft);
  const firstBox = (await canvas.boundingBox())!;
  await dragTouch(
    page,
    { x: 180, y: Math.min(firstBox.y + 120, 740) },
    { x: 180, y: Math.min(firstBox.y + 120, 740) - 180 },
  );
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(beforeVertical);
  expect(await canvas.evaluate((element) => element.scrollLeft)).toBe(horizontalBeforeVertical);

  await scroller.evaluate((element) => {
    element.scrollTop = 300;
  });
  await canvas.evaluate((element) => {
    element.scrollLeft = 0;
  });
  const secondBox = (await canvas.boundingBox())!;
  const start = { x: Math.min(secondBox.x + 250, 340), y: secondBox.y + 100 };
  const beforeHorizontal = await scroller.evaluate((element) => element.scrollTop);
  await dragTouch(page, start, { x: start.x - 120, y: start.y });
  expect(await canvas.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  expect(
    Math.abs((await scroller.evaluate((element) => element.scrollTop)) - beforeHorizontal),
  ).toBeLessThan(12);
});

test("tapping an output port on touch does not show a mouse wire preview", async ({ page }) => {
  await page.goto("/labs/calculator", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: "A 输出 out", exact: true }).tap();
  await expect(page.locator(".wire.is-pending")).toHaveCount(0);
});

test("coarse pointer keeps deck tabs and chart epochs tappable", async ({ page }) => {
  await page.goto("/");
  expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);

  const sampling = page.getByRole("radio", { name: "极限传图" });
  const tabBox = await sampling.boundingBox();
  expect(tabBox?.height ?? 0).toBeGreaterThanOrEqual(44);
  await sampling.tap();
  await expect(page.getByRole("figure")).toContainText("极限传图");

  await page.addInitScript(() => {
    localStorage.setItem(
      "computing-lab:project:v1:logistic-regression",
      JSON.stringify({
        userId: "local-learner-v1",
        labId: "logistic-regression",
        currentStage: 3,
        passedStages: [1, 2],
        drafts: {},
        draftRevisions: {},
        projectGeneration: 0,
        unlockedSubmodules: [],
        runSummaries: {},
      }),
    );
  });
  await page.goto("/labs/logistic-regression?stage=3");
  const point = page.getByRole("button", { name: /^查看第 1 轮，验证损失/ });
  await expect(point).toBeVisible();
  const hitArea = point.locator(".logistic-regression-epoch-hit-area");
  await point.scrollIntoViewIfNeeded();
  const box = await hitArea.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.width).toBeGreaterThanOrEqual(44);
  expect(await hitArea.evaluate((element) => getComputedStyle(element).strokeWidth)).toBe("44px");
  // Tap outside the small dot but inside its enlarged touch target.
  await page.touchscreen.tap(box!.x + box!.width * 0.3, box!.y + box!.height * 0.3);
  await expect(page.getByRole("slider", { name: "回放轮次" })).toHaveValue("1");
});
