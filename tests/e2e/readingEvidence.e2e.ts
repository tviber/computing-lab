import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`read a header, inspect a sample, and compare color distances at ${width}px`, async ({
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

    await page.goto(`${labs}/image-sampling?stage=1`);
    await expect(page.getByRole("button", { name: "重置进度" })).toBeEnabled();
    const receiver = page.getByRole("button", { name: /接收端看到的/ });
    await receiver.press("Enter");
    const inspector = page.getByRole("status").filter({ has: page.locator(".bitmap-canvas") });
    await expect(inspector.locator("strong annotation")).toHaveText("(0,0)");
    await expect(inspector).toContainText("不到一半。内置规则发 0");
    await receiver.press("ArrowRight");
    await expect(inspector.locator("strong annotation")).toHaveText("(1,0)");
    await page
      .locator(".cell-inspector")
      .screenshot({ path: testInfo.outputPath("sample-cell.png") });

    await page.goto(`${labs}/color-quantization?stage=1`);
    const rack = page.getByRole("radiogroup", { name: "crimson 的候选色" });
    await rack.getByRole("radio", { name: /black/ }).click();
    await expect(page.getByText("你选了 black，red 更近。")).toBeVisible();
    await page
      .locator(".quant-prediction")
      .screenshot({ path: testInfo.outputPath("color-distances.png") });
    await rack.getByRole("radio", { name: /red/ }).click();
    await expect(page.getByText("猜中了，这是最短距离。")).toBeVisible();
    await expect(page.locator("vite-error-overlay")).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}
