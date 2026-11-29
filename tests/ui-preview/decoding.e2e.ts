import { expect, test } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expectFrameHeightSynced, fullPageShot } from "./helpers";

const scenarios = [
  "initial",
  "decoded",
  "bits-stage",
  "bmp-stage",
  "files-stage",
  "plane-stage",
  "repair-stage",
  "judge-failed",
  "saving",
  "save-error",
  "load-error",
];

for (const viewport of ["desktop", "tablet", "mobile"]) {
  test(`decoding fixed scenes at ${viewport} without API or authentication`, async ({ page }) => {
    const errors: string[] = [];
    const requests: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await page.setViewportSize({
      width: viewport === "desktop" ? 1536 : viewport === "tablet" ? 1024 : 480,
      height: 1100,
    });
    await page.route(
      (url) => url.pathname.startsWith("/api/"),
      async (route) => {
        requests.push(route.request().url());
        await route.abort();
      },
    );
    await page.goto(`__dev/labs/decoding?scenario=initial&viewport=${viewport}`);
    await expect(page.getByRole("heading", { name: "解码侦探视觉开发预览" })).toBeVisible();
    const frame = page.frameLocator('iframe[title="解码侦探实验预览"]');
    for (const scenario of scenarios) {
      await page.getByLabel("固定场景").selectOption(scenario);
      await expect(page).toHaveURL(new RegExp(`scenario=${scenario}`));
      await expect(frame.locator(".lab-preview-event")).toHaveAttribute("data-scene", scenario);
      await expect(frame.getByRole("main", { name: "解码实验区" })).toBeVisible();
      await expect(frame.locator("vite-error-overlay")).toHaveCount(0);
      await frame.getByRole("button", { name: "开始破译" }).click();
      await expect(frame.getByRole("dialog")).toHaveCount(0);
      if (scenario === "files-stage") {
        await expect(frame.getByRole("button", { name: "提交本关", exact: true })).toBeDisabled();
      }
      if (scenario === "repair-stage") {
        await expect(frame.getByRole("button", { name: "提交本关", exact: true })).toBeDisabled();
        await expect(frame.getByRole("img", { name: /猫.*预览/ })).toHaveCount(3);
      }
      if (scenario === "plane-stage") {
        await expect(frame.getByRole("img", { name: "猫图位平面 X 光" })).toBeVisible();
        await expect(frame.getByRole("slider", { name: "位平面" })).toHaveValue("0");
      }
      if (scenario === "decoded") {
        await expect(frame.getByRole("button", { name: "提交本关", exact: true })).toBeEnabled();
        await frame.getByRole("button", { name: "提交本关", exact: true }).click();
        await expect(frame.getByRole("status")).toContainText("submit");
      }
      if (scenario === "judge-failed")
        await expect(frame.getByText("第 1 个字符不符", { exact: true })).toBeVisible();
      if (scenario === "save-error")
        await expect(frame.getByText("保存失败", { exact: true })).toBeVisible();
      if (scenario === "load-error")
        await expect(frame.getByRole("alert")).toContainText("草稿加载失败");
      // Each scene switch remounts the frame — its height must re-converge
      // to the new document before the capture.
      await expectFrameHeightSynced(page);
      // Save review evidence outside the checkout; no machine-specific baselines.
      // fullPage covers the whole scroll height, including the auto-sized frame.
      await fullPageShot(
        page,
        join(tmpdir(), `computing-lab-decoding-${viewport}-${scenario}.png`),
      );
    }
    await page.getByLabel("预览视口").selectOption(viewport === "mobile" ? "desktop" : "mobile");
    await expect(page.locator("iframe")).toHaveCSS(
      "width",
      viewport === "mobile" ? "1440px" : "393px",
    );
    expect(requests, "preview must not read or mutate live data").toEqual([]);
    expect(errors).toEqual([]);
  });
}
