import { expect, test } from "@playwright/test";

for (const width of [1440, 390]) {
  test(`admin saves multiple labs and retries failed rows at ${width}px`, async ({
    page,
  }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    await page.route("**/api/auth/me", (route) =>
      route.fulfill({
        json: {
          user: { id: "admin", studentNo: "admin", name: "管理员", role: "admin" },
          memberships: [],
        },
      }),
    );
    await page.route("**/api/admin/classes", (route) =>
      route.fulfill({
        json: {
          classes: [
            { id: "c1", name: "一班" },
            { id: "c2", name: "二班" },
          ],
        },
      }),
    );
    const labs = ["calculator", "logistic-regression"].map((id) => ({
      id,
      stageCount: 5,
      hidden: false,
      openClassIds: null,
      visible: true,
      visibleClassIds: ["c1", "c2"],
    }));
    await page.route("**/api/labs", (route) => route.fulfill({ json: { labs } }));
    const writes: string[] = [];
    let fail = true;
    await page.route("**/api/admin/labs/*/visibility", (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-2)!;
      writes.push(id);
      return route.fulfill(
        fail && id === "logistic-regression"
          ? { status: 500, json: { error: "internal-error" } }
          : { json: { ok: true } },
      );
    });
    await page.goto("admin/labs");
    await expect(page).toHaveURL(/\/admin\/labs$/);
    await expect(page.getByRole("heading", { name: "实验管理" })).toBeVisible();
    const row = (id: string) => page.getByRole("row").filter({ hasText: id });
    const calc = row("calculator").getByRole("checkbox", { name: "二班" });
    const logistic = row("logistic-regression").getByRole("checkbox", { name: "一班" });
    await calc.click();
    await logistic.focus();
    await logistic.press("Space");
    await expect(logistic).not.toBeChecked();
    const save = page.getByRole("button", { name: "保存全部修改" });
    await expect(save).toHaveCount(1);
    await save.click();
    await expect(page.getByRole("alert")).toContainText("部分实验保存失败：逻辑回归");
    await expect(page.getByText("1 个实验有未保存修改")).toBeVisible();
    await expect(calc).not.toBeChecked();
    await expect(logistic).not.toBeChecked();
    expect(writes.sort()).toEqual(["calculator", "logistic-regression"]);
    writes.length = 0;
    fail = false;
    await save.click();
    await expect(save).toBeDisabled();
    expect(writes).toEqual(["logistic-regression"]);
    await expect(page.getByRole("alert")).toHaveCount(0);
    await expect(page.locator("vite-error-overlay")).toHaveCount(0);
    await page.screenshot({ path: testInfo.outputPath(`admin-labs-${width}.png`) });
    expect(errors).toEqual([]);
  });
}
