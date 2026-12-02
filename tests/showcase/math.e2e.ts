import { expect, test, type Page } from "@playwright/test";

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  return errors;
}

async function openStage(page: Page, labId: string, stage: number) {
  // Seed before mounting the lab so its autosave cannot overwrite the fixture.
  await page.goto("/");
  await page.evaluate(
    ({ labId, stage }) => {
      localStorage.setItem(
        `computing-lab:project:v1:${labId}`,
        JSON.stringify({
          userId: "local-learner-v1",
          labId,
          currentStage: stage,
          passedStages: Array.from({ length: 11 }, (_, index) => index + 1),
          drafts: {},
          draftRevisions: {},
          projectGeneration: 0,
          unlockedSubmodules: [],
          runSummaries: {},
        }),
      );
    },
    { labId, stage },
  );
  // Optional stages (e.g. the logistic derivation bonus, index 5) are selected
  // explicitly; currentStage alone resumes the lab's mainline stage.
  await page.goto(`/labs/${labId}?stage=${stage}`);
  await expect(page).toHaveURL(new RegExp(`/labs/${labId}\\?stage=${stage}$`));
  await expect(page).not.toHaveTitle("");
  // Most labs open on a "本关任务" brief; logistic-regression opens on its
  // stage-overlay card instead, so accept either page heading.
  await expect(
    page
      .getByRole("heading", { name: "本关任务", exact: true })
      .or(page.getByRole("heading", { level: 1 }))
      .first(),
  ).toBeVisible();
  await expect(page.locator("main math").first()).toBeAttached();
}

async function expectHealthyMath(page: Page) {
  await expect(page.locator(".katex-error, vite-error-overlay")).toHaveCount(0);
  expect(
    await page.locator("main").evaluate((main) => {
      const walker = document.createTreeWalker(main, NodeFilter.SHOW_TEXT);
      const leftovers: string[] = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (node.parentElement?.closest(".math-formula, code, pre, textarea, .cm-editor")) continue;
        if (/\$[^$\n]+\$/.test(node.textContent ?? "")) leftovers.push(node.textContent!);
      }
      return leftovers;
    }),
  ).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
}

test("statistics math updates through sliders, answers, feedback and narrow layouts", async ({
  page,
}) => {
  const errors = watchErrors(page);
  for (const stage of [1, 2, 3, 4]) {
    await openStage(page, "stats-foundations", stage);
    for (const width of [1440, 375]) {
      await page.setViewportSize({ width, height: 900 });
      await expectHealthyMath(page);
    }
    if (stage === 3) {
      const slider = page.getByRole("slider", { name: /正面朝上的概率/ });
      await slider.press("Home");
      for (let step = 0; step < 65; step++) await slider.press("ArrowRight");
      await expect(slider).toHaveValue("70");
      await expect(page.locator(".sf-formula-line annotation")).toHaveText(
        String.raw`L(0.7)=0.7^{7}\times0.3^{3}`,
      );
      await page.getByRole("radio", { name: /负对数似然/ }).click();
      await expect(page.getByRole("img", { name: "负对数似然曲线" })).toBeVisible();
      await page.getByRole("button", { name: /所有概率都会变成/ }).click();
      await expect(page.locator(".concept-checklist-note math")).toBeAttached();
      await page.getByRole("button", { name: /取对数能把/ }).click();
      await expect(page.locator(".concept-checklist-reveal math")).toHaveCount(3);
      const prompt = page.locator(".concept-checklist-prompt");
      await expect(prompt.locator(":scope > span")).toHaveCount(2);
      await expect(prompt.locator(":scope > span:last-child math")).toHaveCount(3);
      await page.getByRole("button", { name: "提交检查本关" }).click();
      await expect(page.locator(".sf-feedback.is-pass math")).toBeAttached();
      await expectHealthyMath(page);
      await page.screenshot({ path: "/tmp/issue185-stats-mobile.png", fullPage: true });
      await page.setViewportSize({ width: 1440, height: 1000 });
      await page.screenshot({ path: "/tmp/issue185-stats-desktop.png", fullPage: true });
    }
  }
  expect(errors).toEqual([]);
});

test("other formula-heavy labs preserve data and render their teaching math", async ({ page }) => {
  const errors = watchErrors(page);
  for (const [labId, stages] of [
    ["logistic-regression", [2, 3, 5, 6, 7]],
    ["calculator", [2, 5, 6, 7]],
    ["image-coding", [1, 3]],
  ] as const) {
    for (const stage of stages) {
      await openStage(page, labId, stage);
      if (labId === "calculator") {
        const term = page.locator(".calculator-term").first();
        await expect(term).toHaveCSS("cursor", "pointer");
        await expect(term).toHaveAttribute("aria-describedby", /.+/);
      }
      if (labId === "logistic-regression" && stage >= 5) {
        await expect(page.locator(".lr-bonus-step .quiz-choice-card")).toHaveCount(3);
        await expect(page.getByRole("button", { name: /提交第 5 关判定/ })).toHaveCount(
          stage === 5 ? 1 : 0,
        );
        if (stage === 5) {
          // The likelihood copy now wraps both branch choices and the caption
          // in MathText, so the reasoning panel renders nine formulas.
          await expect(page.locator(".lr-bonus-reasoning math")).toHaveCount(9);
        }
        if (stage === 7) {
          await expect(page.getByText("三个步骤", { exact: true })).toBeVisible();
          await expect(page.getByRole("button", { name: /约分抵消/ })).toHaveCount(0);
          const reference = page.getByRole("button", { name: /速查.*求导规则.*链式法则/ });
          await expect(reference).toBeVisible();
          await reference.click();
          await expect(page.locator(".lr-bonus-reference .lr-bonus-rule")).toHaveCount(8);
          await expect(page.getByText(/与普通求导完全一样/)).toBeVisible();
          await expect(page.getByLabel("损失原式")).toBeVisible();
          await page.locator(".lr-bonus-step .quiz-choice-card").first().click();
          const compositeRule = page.getByLabel("复合函数与链式法则");
          await expect(compositeRule).toBeVisible();
          await expect(compositeRule.locator(".katex-error")).toHaveCount(0);
          await expect(page.locator(".lr-bonus-step")).not.toContainText("p(1-p)");
        }
      }
      for (const width of [1440, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await expectHealthyMath(page);
      }
      if (labId === "logistic-regression" && stage === 5) {
        await page.screenshot({ path: "/tmp/issue185-logistic-mobile.png", fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1000 });
        await page.screenshot({ path: "/tmp/issue185-logistic-desktop.png", fullPage: true });
      }
    }
  }
  expect(errors).toEqual([]);
});
