import { expect, test } from "@playwright/test";

test.use({ viewport: { width: 1280, height: 620 } });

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

  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 400);

  await expect.poll(() => scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
});

test("connecting a wire follows the mouse with a dashed preview", async ({ page }) => {
  await page.goto("/labs/calculator", { waitUntil: "networkidle" });

  await page.getByRole("button", { name: "A 输出 out", exact: true }).click();
  const canvas = page.getByRole("region", { name: "可滚动电路画布" });
  const box = (await canvas.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.55, box.y + box.height * 0.6, { steps: 6 });
  const preview = page.locator(".wire.is-pending");
  await expect(preview).toHaveCount(1);
  const firstPath = await preview.getAttribute("d");
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.45, { steps: 6 });
  await expect.poll(() => preview.getAttribute("d")).not.toBe(firstPath);

  await page.getByRole("button", { name: "Y 输入 in", exact: true }).click();
  await expect(preview).toHaveCount(0);
  const wire = page.locator(".circuit-canvas .wire");
  await expect(wire).toHaveCount(1);
  expect(await wire.getAttribute("class")).toMatch(/is-(high|low)/);
});
