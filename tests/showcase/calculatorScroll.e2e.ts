import { expect, test, type Locator, type Page } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 620 } });

async function visibleCanvasPoint(page: Page, canvas: Locator, xRatio: number, yOffset: number) {
  const box = (await canvas.boundingBox())!;
  const viewport = page.viewportSize()!;
  return {
    x: box.x + box.width * xRatio,
    y: Math.min(box.y + yOffset, viewport.height - 24),
  };
}

test("wheel scrolling over the circuit canvas still scrolls the page", async ({ page }) => {
  await page.goto("/labs/calculator", { waitUntil: "networkidle" });

  const canvas = page.getByRole("region", { name: "可滚动电路画布" });
  await expect(canvas).toBeVisible();

  const scroller = page.locator(".page-layout-content");
  expect(
    await scroller.evaluate((element) => element.scrollHeight > element.clientHeight + 40),
  ).toBe(true);
  await scroller.evaluate((element) => {
    element.scrollTop = 0;
  });

  const point = await visibleCanvasPoint(page, canvas, 0.5, 80);
  await page.mouse.move(point.x, point.y);
  await page.mouse.wheel(0, 400);

  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test("connecting a wire follows the mouse with a dashed preview", async ({ page }) => {
  await page.goto("/labs/calculator", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: "A 输出 out", exact: true }).click();
  const canvas = page.getByRole("region", { name: "可滚动电路画布" });
  const first = await visibleCanvasPoint(page, canvas, 0.55, 80);
  await page.mouse.move(first.x, first.y, { steps: 6 });
  const preview = page.locator(".wire.is-pending");
  await expect(preview).toHaveCount(1);
  const firstPath = await preview.getAttribute("d");
  const second = await visibleCanvasPoint(page, canvas, 0.4, 160);
  await page.mouse.move(second.x, second.y, { steps: 6 });
  await expect.poll(() => preview.getAttribute("d")).not.toBe(firstPath);

  await page.getByRole("button", { name: "Y 输入 in", exact: true }).click();
  await expect(preview).toHaveCount(0);
  const wire = page.locator(".circuit-canvas .wire");
  await expect(wire).toHaveCount(1);
  expect(await wire.getAttribute("class")).toMatch(/is-(high|low)/);
});
