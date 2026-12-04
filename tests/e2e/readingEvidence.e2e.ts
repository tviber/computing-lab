import { expect, test } from "@playwright/test";

import { generatePayload } from "../../src/features/decoding/domain/payload";
import { seedFor } from "../../src/features/decoding/domain/rng";
import { getDecodingStage } from "../../src/features/decoding/domain/stages";

// Keep the three independent page flows on separate timeout budgets and browser
// contexts. A slow screenshot must not consume the next page's interaction time.
for (const width of [1440, 390]) {
  test.describe(`reading evidence at ${width}px`, () => {
    let labs: string;
    let errors: string[];

    test.beforeEach(async ({ page }) => {
      errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      const request = page.context().request;
      expect(
        (
          await request.post("/api/auth/login", {
            data: {
              studentNo: "admin",
              password: process.env.LAB_ADMIN_PASSWORD ?? "admin-dev-password",
            },
          })
        ).ok(),
      ).toBe(true);
      const { classes } = (await (await request.get("/api/admin/classes")).json()) as {
        classes: { id: string }[];
      };
      labs = `classes/${classes[0].id}/labs`;
      await page.setViewportSize({ width, height: 900 });
    });

    test.afterEach(async ({ page }) => {
      await expect(page.locator("vite-error-overlay")).toHaveCount(0);
      expect(errors).toEqual([]);
    });

    test("reads and edits a BMP header", async ({ page }, testInfo) => {
      const api = `/api/${labs}/decoding`;
      const project = await (await page.request.get(`${api}/project`)).json();
      const { user } = await (await page.request.get("/api/auth/me")).json();
      for (const stageIndex of [1, 2]) {
        const { expected } = generatePayload(
          getDecodingStage(stageIndex)!,
          seedFor(user.id, "decoding", stageIndex),
        );
        const result = await page.request.post(`${api}/judge`, {
          data: { stageIndex, artifact: expected, expectedGeneration: project.projectGeneration },
        });
        expect(result.ok()).toBe(true);
        expect((await result.json()).passed).toBe(true);
      }
      await page.goto(`${labs}/decoding?stage=3`);
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("button", { name: "开始破译" }).click();
      const reader = page.getByRole("region", { name: "原始字节流" });
      await expect(reader.getByRole("table", { name: "BMP 字节" })).toBeVisible();
      const widthControl = page.getByRole("slider", { name: "Width", exact: true });
      await expect(widthControl).toBeVisible();
      await widthControl.fill("8");
      await expect(widthControl).toHaveValue("8");
      await expect(page.getByRole("img", { name: "BMP 实时解码图像" })).toBeVisible();
      await reader.screenshot({
        animations: "disabled",
        timeout: 5_000,
        path: testInfo.outputPath("byte-reader.png"),
      });
    });

    test("inspects a colliding sample pair", async ({ page }, testInfo) => {
      // Stage 1 evidence: a colliding pair, the box where the two originals differ,
      // and the receiver's grid that no longer tells them apart.
      await page.goto(`${labs}/image-coding?stage=1`);
      // The stage rail is an overlay drawer on narrow screens, so reset lives
      // one tap away instead of always occupying the workbench.
      if (width < 1024) {
        await page.locator(".lab-rail-toggle").click();
      }
      await expect(page.getByRole("button", { name: "重置进度" })).toBeEnabled();
      if (width < 1024) {
        await page.locator(".lab-rail-backdrop").click({ position: { x: 4, y: 4 } });
      }
      const side = page.getByRole("spinbutton", { name: "正方形边长 n" });
      await side.fill("4");
      const pairs = page.locator(".coding-pair-list li button");
      await expect(pairs.first()).toBeVisible();
      await pairs.first().click();
      const detail = page.locator(".coding-pair-detail");
      await expect(detail.locator(".coding-pair-grids figure")).toHaveCount(3);
      await expect(detail.locator(".sample-grid-region")).toHaveCount(1);
      await expect(detail.locator(".coding-note").first()).toContainText("格");
      await expect(page.locator(".sampling-result figcaption")).toContainText("接收端所见 4×4");
      await detail.screenshot({
        animations: "disabled",
        timeout: 5_000,
        path: testInfo.outputPath("sample-cell.png"),
      });
    });

    test("compares original and edited print territories", async ({ page }, testInfo) => {
      // Stage 2 evidence: the 8×8 pass code, the difference counter, and the
      // painted board that produced both.
      const api = `/api/${labs}/image-coding`;
      const project = await (await page.request.get(`${api}/project`)).json();
      const result = await page.request.post(`${api}/judge`, {
        data: { stageIndex: 1, n: 10, expectedGeneration: project.projectGeneration },
      });
      expect(result.ok()).toBe(true);
      expect((await result.json()).passed).toBe(true);
      await page.goto(`${labs}/image-coding?stage=2`);
      const board = page.getByRole("grid", { name: "16×16 卡片图画板" });
      await expect(board).toBeVisible();
      // `exact` keeps the figcaption apart from the stage note that quotes the
      // same phrase inside "过关条件：…官方 8×8…".
      await expect(page.getByText("官方 8×8 通行码", { exact: true })).toBeVisible();
      await expect(page.getByText("你的 8×8 通行码", { exact: true })).toBeVisible();
      const cells = board.getByRole("gridcell");
      for (let index = 0; index < 8; index += 1) await cells.nth(index).click();
      await expect(page.locator(".coding-meters")).toContainText("与原图差异：8");
      await page.locator(".coding-panel.forge-board").screenshot({
        animations: "disabled",
        timeout: 5_000,
        path: testInfo.outputPath("color-distances.png"),
      });
    });
  });
}
