import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`read a header, inspect a sample, and compare print territories at ${width}px`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(30_000);
    const errors: string[] = [];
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
    const labs = `classes/${classes[0].id}/labs`;
    await page.setViewportSize({ width, height: 900 });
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
    await reader.screenshot({ path: testInfo.outputPath("byte-reader.png") });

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
    expect(await pairs.count()).toBeGreaterThan(0);
    await pairs.first().click();
    const detail = page.locator(".coding-pair-detail");
    await expect(detail.locator(".coding-pair-grids figure")).toHaveCount(3);
    await expect(detail.locator(".sample-grid-region")).toHaveCount(1);
    await expect(detail.locator(".coding-note").first()).toContainText("格");
    await expect(page.locator(".sampling-result figcaption")).toContainText("接收端所见 4×4");
    await detail.screenshot({ path: testInfo.outputPath("sample-cell.png") });

    // Stage 2 evidence: the 8×8 pass code, the difference counter, and the
    // painted board that produced both.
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
    await page
      .locator(".coding-panel.forge-board")
      .screenshot({ path: testInfo.outputPath("color-distances.png") });
    await expect(page.locator("vite-error-overlay")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
