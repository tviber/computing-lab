import { randomUUID } from "node:crypto";
import { expect, test, type APIRequestContext, type Page } from "@playwright/test";

/**
 * 《极限传图》 — the two stages a student meets first, driven through the real
 * classroom API: an admin opens the lab, a staged student plays.
 *
 * Stage 1 is checked end to end because its answer is a single number the test
 * can type; stage 2 is checked for its *feedback loop* (paint a cell, watch the
 * difference meter and the 8×8 code react) rather than for a pass, because the
 * forged board is student artwork and its exact shape is not the contract.
 */

import { badgeToMask } from "../../src/features/image-coding/domain/badge";
import { bitmaskToBase64, setBit } from "../../src/features/image-coding/domain/bits";
import { officialBadge } from "../../src/features/image-coding/domain/fixtures";
import { forgePlan, passingTable } from "../../src/features/image-coding/domain/solvability";
import { judgeGallery } from "../../server/judge/image-coding/hiddenSet";

const CORRECT_SIDE = 10;

async function enterLesson(page: Page, request: APIRequestContext, asStudent: boolean) {
  let studentNo = process.env.LAB_TEACHER_STUDENT_NO ?? "teacher";
  let password = process.env.LAB_TEACHER_PASSWORD ?? "teacher-dev-password";
  if (asStudent) {
    const admin = await request.post("/api/auth/login", {
      data: {
        studentNo: process.env.LAB_ADMIN_STUDENT_NO ?? "admin",
        password: process.env.LAB_ADMIN_PASSWORD ?? "admin-dev-password",
      },
    });
    expect(admin.ok()).toBe(true);
    const { memberships } = (await admin.json()) as { memberships: { classId: string }[] };
    const classId = memberships[0].classId;
    const opened = await request.put("/api/admin/labs/image-coding/visibility", {
      data: { hidden: false, openClassIds: [classId] },
    });
    expect(opened.ok()).toBe(true);
    studentNo = `coder-${randomUUID().slice(0, 18)}`;
    password = randomUUID();
    const student = await request.post("/api/admin/users", {
      data: {
        studentNo,
        name: "传图练习学生",
        password,
        classId,
        role: "user",
      },
    });
    expect(student.status()).toBe(201);
  }
  const login = await page.request.post("/api/auth/login", { data: { studentNo, password } });
  expect(login.ok()).toBe(true);
  const { memberships } = (await login.json()) as { memberships: { classId: string }[] };
  await page.goto(`classes/${memberships[0].classId}/labs/image-coding?stage=1`);
}

for (const { width, asStudent } of [
  { width: 390, asStudent: true },
  { width: 1440, asStudent: false },
]) {
  test(`a ${asStudent ? "student" : "teacher"} narrows the grid until every card is distinct at ${width}px`, async ({
    page,
    request,
  }, testInfo) => {
    test.setTimeout(40_000);
    const errors: string[] = [];
    const labWrites: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("request", (req) => {
      const path = new URL(req.url()).pathname;
      if (path.includes("/api/") && path.includes("/image-coding/") && req.method() !== "GET") {
        labWrites.push(`${req.method()} ${path}`);
      }
    });
    await page.setViewportSize({ width, height: 900 });
    await enterLesson(page, request, asStudent);
    const labUrl = page.url().replace(/\?.*$/, "");

    // ---- stage 1: the coarse grid collides, the finer one does not ----
    const side = page.getByRole("spinbutton", { name: "正方形边长 n" });
    await expect(side).toBeVisible();
    await side.fill("4");
    await expect(side).toHaveValue("4");
    await expect(page.locator(".sampling-result figcaption")).toContainText("接收端所见 4×4");
    const receiver = page.getByRole("button", { name: "接收端看到的 4×4 格子图", exact: true });
    await expect(receiver).toBeVisible();

    const pairs = page.locator(".coding-pair-list li button");
    expect(await pairs.count()).toBeGreaterThan(0);
    await pairs.first().click();
    await expect(page.locator(".coding-pair-detail .sample-grid-region")).toHaveCount(1);
    await page
      .locator(".coding-panel.night-watch")
      .screenshot({ path: testInfo.outputPath("stage-1-collision.png") });

    await side.fill(String(CORRECT_SIDE));
    await expect(page.locator(".coding-pair-list li")).toHaveCount(0);
    await expect(page.locator(".coding-summary")).toContainText("冲突");
    await page.getByRole("button", { name: "提交判定" }).click();

    const verdict = page.getByRole("region", { name: "判定结果" });
    await expect(verdict).toBeVisible();
    await expect(verdict.getByRole("heading", { name: "通过", exact: true })).toBeVisible();
    await expect(verdict).toContainText("接收端认出");
    await verdict.screenshot({ path: testInfo.outputPath("stage-1-pass.png") });

    // ---- refresh without ?stage= must resume the server's stage, not stage 1 ----
    await page.goto(labUrl);
    await expect(page.getByRole("grid", { name: "16×16 卡片图画板" })).toBeVisible();
    await expect(page.locator(".coding-panel.night-watch")).toHaveCount(0);

    // ---- stage 2: painting moves the artwork, not (necessarily) the code ----
    await page.goto(`${labUrl}?stage=2`);
    const board = page.getByRole("grid", { name: "16×16 卡片图画板" });
    await expect(board).toBeVisible();
    const meters = page.locator(".coding-meters");
    const submit = page.getByRole("button", { name: "提交判定" });
    const shortfall = page.locator(".coding-panel.forge-board .coding-note.is-bad");
    await expect(meters).toContainText("与原图差异：0");

    // The guard: untouched artwork cannot be handed in, and the button says why.
    await expect(submit).toBeDisabled();
    await expect(shortfall).toContainText("还差 8 格才能上交");

    const cells = board.getByRole("gridcell");
    await cells.nth(0).click();
    await cells.nth(1).click();
    await expect(meters).toContainText("与原图差异：2");
    await expect(submit).toBeDisabled();
    await expect(shortfall).toContainText("还差 6 格才能上交");
    for (let index = 2; index < 8; index += 1) await cells.nth(index).click();
    await expect(meters).toContainText("与原图差异：8");
    await expect(shortfall).toHaveCount(0);
    await expect(submit).toBeEnabled();
    await expect(page.getByText("你的 8×8 通行码")).toBeVisible();

    await page.getByRole("button", { name: "恢复官方原图" }).click();
    await expect(meters).toContainText("与原图差异：0");
    await expect(submit).toBeDisabled();
    for (let index = 0; index < 8; index += 1) await cells.nth(index).click();

    await submit.click();
    await expect(verdict).toBeVisible();
    await page
      .locator(".coding-panel.forge-board")
      .screenshot({ path: testInfo.outputPath("stage-2-board.png") });

    // Complete prerequisites through the real judge before inspecting later stages.
    if (!asStudent) {
      const apiPath = `/api${new URL(labUrl).pathname}`;
      const progress = await (await page.request.get(`${apiPath}/project`)).json();
      const judge = async (body: Record<string, unknown>) => {
        const response = await page.request.post(`${apiPath}/judge`, {
          data: { expectedGeneration: progress.projectGeneration, ...body },
        });
        expect(response.ok()).toBe(true);
        expect((await response.json()).passed).toBe(true);
      };
      const board = badgeToMask(officialBadge());
      const plan = forgePlan(board, 8);
      for (const cell of plan)
        setBit(board, cell.x, cell.y, board.cells[cell.y * 16 + cell.x] === 1 ? 0 : 1);
      await judge({ stageIndex: 2, board: { width: 16, height: 16, b64: bitmaskToBase64(board) } });
      await judge({ stageIndex: 3, toners: [0, 1, 2, 6] });
      await page.goto(`${labUrl}?stage=4`);
      const table = page.locator(".coding-panel.map-hacker .coding-table");
      await expect(table).toBeVisible();
      const rowOf = (ink: string) => table.locator("tbody tr").filter({ hasText: ink });
      const printCell = (ink: string) => rowOf(ink).locator("td").first();
      await expect(printCell("靛青")).toHaveText("靛蓝");

      await rowOf("靛青").getByRole("button", { name: "黑", exact: true }).click();

      // Only 靛青 moves: a 1-based index would have rewritten 玄墨 instead.
      await expect(printCell("靛青")).toHaveText("✎ 黑");
      await expect(printCell("玄墨")).toHaveText("黑");
      await expect(printCell("竹青")).toHaveText("青");
      await expect(page.locator(".coding-quota")).toContainText("已改 1");
      await page
        .locator(".coding-panel.map-hacker")
        .screenshot({ path: testInfo.outputPath("stage-4-table.png") });

      // ---- stage 3: merged inks stay amber while the cards still separate ----
      await page.goto(`${labUrl}?stage=3`);
      const territory = page.locator(".coding-panel.color-territory");
      await expect(territory).toBeVisible();
      const toner = (name: string) => territory.getByRole("button", { name, exact: true });

      // [black, blue, cyan, red] merges a pair but every card keeps its shape.
      for (const name of ["黑", "靛蓝", "青", "红"]) await toner(name).click();
      await expect(territory.locator(".coding-merged")).toContainText("被合并的颜色对");
      await expect(territory.locator(".coding-merged")).toContainText("形状仍可区分");
      await expect(territory.locator(".coding-merged.has-merge")).toHaveCount(1);
      await expect(territory.locator(".coding-merged.is-collision")).toHaveCount(0);

      // Swapping 青 for 洋红 is the magenta trap: a real collision turns the lamp red.
      await toner("青").click();
      await toner("洋红").click();
      await expect(territory.locator(".coding-merged")).toContainText("接收端已经分不清");
      await expect(territory.locator(".coding-merged.is-collision")).toHaveCount(1);

      // Put the working set back and hand it in.
      await toner("洋红").click();
      await toner("青").click();
      await page.getByRole("button", { name: "提交判定" }).click();
      await expect(verdict).toBeVisible();
      await expect(verdict.getByRole("heading", { name: "通过", exact: true })).toBeVisible();
      await territory.screenshot({ path: testInfo.outputPath("stage-3-territory.png") });

      await judge({ stageIndex: 4, table: passingTable(judgeGallery(), [0, 1, 2, 3], 4) });
      // ---- stage 5: the budget bar gates the transfer ----
      await page.goto(`${labUrl}?stage=5`);
      const budgetPanel = page.locator(".coding-panel.bit-budget");
      await expect(budgetPanel).toBeVisible();
      const presets = budgetPanel.getByRole("group", { name: "传输预设" });
      const widthSlider = budgetPanel.getByRole("slider", { name: "传输宽度" });
      const heightSlider = budgetPanel.getByRole("slider", { name: "传输高度" });

      await presets.getByRole("button", { name: "8×8×3" }).click();
      await expect(budgetPanel.locator(".coding-budget")).toContainText("192");
      await expect(budgetPanel.locator(".coding-budget")).toContainText("还剩 64");

      // Over budget needs the sliders: 16×16×3 = 768 > 256. The panel warns and
      // the judge refuses — the bar is the lesson, not a disabled button.
      await widthSlider.fill("16");
      await heightSlider.fill("16");
      await expect(budgetPanel.locator(".coding-note.is-bad")).toContainText("超预算了");
      await expect(budgetPanel.locator(".coding-budget-fill.is-over")).toHaveCount(1);
      await page.getByRole("button", { name: "提交判定" }).click();
      await expect(verdict).toBeVisible();
      await expect(verdict.getByRole("heading", { name: "未通过", exact: true })).toBeVisible();

      await presets.getByRole("button", { name: "8×8×3" }).click();
      await page.getByRole("button", { name: "提交判定" }).click();
      await expect(verdict).toBeVisible();
      await expect(verdict.getByRole("heading", { name: "通过", exact: true })).toBeVisible();
      await budgetPanel.screenshot({ path: testInfo.outputPath("stage-5-budget.png") });
    }

    await expect(page.locator("vite-error-overlay")).toHaveCount(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1),
    ).toBe(true);
    // A student may only touch their own project: autosaved drafts and the
    // judge they explicitly submit. Anything else (other labs, admin, reset)
    // would mean the page is writing where it has no business writing.
    if (asStudent) {
      const ownProjectWrite = /\/(draft|judge)$/;
      expect(labWrites.filter((entry) => !ownProjectWrite.test(entry))).toEqual([]);
      expect(labWrites.length).toBeGreaterThan(0);
    }
    expect(errors).toEqual([]);
  });
}
