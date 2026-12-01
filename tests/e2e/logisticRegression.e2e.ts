import { expect, test, type Locator, type Page } from "@playwright/test";
import {
  CHAIN_RULE_STEPS,
  LIKELIHOOD_STEPS,
  LOGARITHM_STEPS,
} from "../../src/features/logistic-regression/domain/derivation.ts";
import {
  HACK_TARGETS,
  KEYWORD_BLACKLIST,
} from "../../src/features/logistic-regression/domain/smsDefense.ts";
import { LOGISTIC_REGRESSION_STAGES } from "../../src/features/logistic-regression/domain/stages.ts";

/** Two rewrites that walk around the old keyword blocker while still selling. */
const DISGUISED: Record<string, string> = {
  [HACK_TARGETS[0].id]: "限时名额开抢了，老客户专享优惠",
  [HACK_TARGETS[1].id]: "恭喜您被选中，专属折扣等你领取",
};

/**
 * Weight setup that separates all six defender messages at the 0.5 threshold:
 * the five advert words stay at their default +2, the three everyday words sit
 * at -2 so the "同学…优惠名额…领取" normal message lands under the line, and a
 * bias of -1 keeps every unseen-word message in the inbox.
 */
const WEIGHTS: Record<string, number> = {
  限时: 2,
  名额: 2,
  优惠: 2,
  领取: 2,
  兑换: 2,
  同学: -2,
  明天: -2,
  一起: -2,
};
const BIAS = -1;

function collectFailures(page: Page): string[] {
  const failures: string[] = [];
  page.on("console", (message) => {
    if (message.type() !== "error") return;
    const url = message.location()?.url ?? "";
    if (new URL(url, "http://localhost").pathname.startsWith("/api/")) return;
    failures.push(`console: ${message.text()}`);
  });
  page.on("pageerror", (error) => failures.push(`pageerror: ${error.message}`));
  return failures;
}

async function moveSliderByKeys(slider: Locator, value: number) {
  const step = Number(await slider.getAttribute("step")) || 1;
  await slider.focus();
  for (let attempt = 0; attempt < 120; attempt++) {
    const current = Number(await slider.inputValue());
    if (Math.abs(current - value) <= step / 2) break;
    await slider.press(value > current ? "ArrowRight" : "ArrowLeft");
    await expect(slider)
      .not.toHaveValue(String(current), { timeout: 250 })
      .catch(() => undefined);
  }
  await expect(slider).toHaveValue(String(value));
}

async function setSlider(slider: Locator, value: number) {
  await slider.fill(String(value));
  const stuck = await expect(slider)
    .toHaveValue(String(value), { timeout: 1_000 })
    .then(() => true)
    .catch(() => false);
  if (!stuck) await moveSliderByKeys(slider, value);
}

/** The three-second stage card covers the workspace until the student starts. */
async function dismissIntro(page: Page) {
  const dialog = page.getByRole("dialog");
  if ((await dialog.count()) === 0) return;
  await dialog.getByRole("button", { name: /开始本关|再过一遍/ }).click();
  await expect(dialog).toHaveCount(0);
}

async function submitStage(page: Page, stageIndex: number) {
  const judged = page.waitForResponse(
    (res) =>
      res.request().method() === "POST" && res.url().endsWith("/labs/logistic-regression/judge"),
  );
  await page.getByRole("button", { name: `提交第 ${stageIndex} 关判定` }).click();
  expect((await judged).status()).toBe(200);
  await expect(page.getByText("通过本关判定")).toBeVisible();
}

async function solveBonusStep(
  page: Page,
  step: (typeof LIKELIHOOD_STEPS)[number],
  expectedCards: number,
) {
  const group = page.getByRole("group", { name: step.eyebrow });
  await expect(group).toBeVisible();
  const cards = group.getByRole("button");
  await expect(cards).toHaveCount(expectedCards);
  await cards.nth(step.options.findIndex((option) => option.id === step.correct)).click();
}

async function createStudent(
  page: Page,
  request: Page["request"],
  prefix: string,
): Promise<{ classId: string; studentNo: string; password: string }> {
  const adminLogin = await request.post("/api/auth/login", {
    data: { studentNo: "admin", password: process.env.LAB_ADMIN_PASSWORD ?? "admin-dev-password" },
  });
  expect(adminLogin.status()).toBe(200);
  const classesResponse = await request.get("/api/admin/classes");
  const { classes } = (await classesResponse.json()) as { classes: { id: string }[] };
  const classId = classes[0]?.id;
  expect(classId).toBeTruthy();

  const studentNo = `${prefix}-${Date.now()}`;
  const password = "e2e-password";
  const created = await request.post("/api/admin/users", {
    data: { studentNo, name: "逻辑回归学生", password, role: "user", classId },
  });
  expect(created.status()).toBe(201);

  await page.goto("login", { waitUntil: "networkidle" });
  await page.getByLabel("学号").fill(studentNo);
  await page.getByLabel("密码").fill(password);
  const login = page.waitForResponse(
    (res) => res.request().method() === "POST" && res.url().endsWith("/auth/login"),
  );
  await page.getByRole("button", { name: "登录" }).click();
  expect((await login).status()).toBe(200);
  await expect(
    page.getByRole("heading", { name: "计算机怎么处理信息？", exact: true }),
  ).toBeVisible();
  return { classId, studentNo, password };
}

test("walks the four spam-defence stages and then the derivation bonus", async ({
  page,
  request,
}) => {
  test.setTimeout(90_000);
  const failures = collectFailures(page);
  const { classId } = await createStudent(page, request, "e2e-lr");

  // ---------------------------------------------------------------- stage 1
  await page.goto("labs/logistic-regression", { waitUntil: "networkidle" });
  await expect(page.getByRole("main", { name: "逻辑回归实验区" })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "逻辑回归 - 先当黑客，骗过老规则", exact: true }),
  ).toBeVisible();
  const intro = page.getByRole("dialog");
  await expect(intro).toContainText("这关要做的");
  await expect(intro).toContainText(LOGISTIC_REGRESSION_STAGES[0].kicker);
  await dismissIntro(page);

  const bannedWords = page.getByRole("list", { name: "老拦截器的黑名单词" });
  await expect(bannedWords.getByRole("listitem")).toHaveCount(KEYWORD_BLACKLIST.length);
  await expect(bannedWords).toContainText("免费");
  await expect(page.getByRole("list", { name: "短信列表" })).toBeVisible();
  await expect(page.getByRole("button", { name: /接管拦截器/ })).toBeDisabled();

  // The untouched adverts are still caught, and the phone says so.
  await expect(page.getByText(/老规则抓到/).first()).toBeVisible();

  const firstAd = page.getByRole("textbox", { name: /改写第 1 条广告/ });
  const secondAd = page.getByRole("textbox", { name: /改写第 2 条广告/ });
  await expect(firstAd).toHaveValue(HACK_TARGETS[0].original);
  await firstAd.fill(DISGUISED[HACK_TARGETS[0].id]);
  await secondAd.fill(DISGUISED[HACK_TARGETS[1].id]);
  await expect(page.getByText(/混进去了/).first()).toBeVisible();
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();

  await submitStage(page, 1);
  await expect(page.getByRole("button", { name: /接管拦截器/ })).toBeEnabled();

  // The draft survives a reload, intro card and all. Passing stage 1 moved the
  // lab on to stage 2, so the reload pins the stage back to 1 explicitly.
  await page.goto("labs/logistic-regression?stage=1", { waitUntil: "networkidle" });
  await dismissIntro(page);
  await expect(firstAd).toHaveValue(DISGUISED[HACK_TARGETS[0].id]);

  await page.getByRole("button", { name: /进入下一关/ }).click();

  // ---------------------------------------------------------------- stage 2
  await expect(
    page.getByRole("heading", { name: "逻辑回归 - 接管拦截器，手调词权", exact: true }),
  ).toBeVisible();
  await dismissIntro(page);
  const phone = page.getByRole("list", { name: "短信列表" });
  await expect(phone.getByRole("button")).toHaveCount(6);
  await expect(page.getByRole("list", { name: "六条短信的分类账本" })).toBeVisible();

  for (const [word, value] of Object.entries(WEIGHTS)) {
    await setSlider(page.getByRole("slider", { name: word }), value);
  }
  await setSlider(page.getByRole("slider", { name: /偏置/ }), BIAS);
  await expect(page.getByText("分对 6 / 6").first()).toBeVisible();

  await phone.getByRole("button").nth(3).click();
  await expect(page.getByText("当前选中的短信拆解")).toBeVisible();

  await submitStage(page, 2);
  await page.getByRole("button", { name: /进入下一关/ }).click();

  // ---------------------------------------------------------------- stage 3
  await expect(
    page.getByRole("heading", { name: "逻辑回归 - 让机器自己学", exact: true }),
  ).toBeVisible();
  await dismissIntro(page);
  await expect(page.getByLabel("训练前后验证短信表现对比")).toBeVisible();
  await page.getByRole("radio", { name: /适中/ }).click();
  await expect(page.getByRole("button", { name: "提交第 3 关判定" })).toBeEnabled();
  await expect(page.getByText(/机器自己学到的红黑榜/)).toBeVisible();
  await expect(page.locator(".lr-baseline-grid .lr-stat-box.is-ok")).toHaveCount(1);

  await submitStage(page, 3);
  await page.getByRole("button", { name: /进入下一关/ }).click();

  // ---------------------------------------------------------------- stage 4
  await expect(
    page.getByRole("heading", { name: "逻辑回归 - 回头攻破自己的模型", exact: true }),
  ).toBeVisible();
  await dismissIntro(page);
  const presets = page.getByRole("button", { name: /给我一个起点/ });
  await expect(presets).toHaveCount(2);
  await presets.first().click();
  await expect(page.getByText(/达标：垃圾概率已压到 30% 以下/)).toBeVisible();
  await presets.nth(1).click();
  await expect(page.getByText(/达标：垃圾概率已顶到 70% 以上/)).toBeVisible();

  await submitStage(page, 4);

  // ---------------------------------------------------------------- bonus 1
  await page.goto("labs/logistic-regression?stage=5", { waitUntil: "networkidle" });
  await expect(
    page.getByRole("heading", { name: "逻辑回归 - Bonus 1 · 猜对的概率", exact: true }),
  ).toBeVisible();
  await dismissIntro(page);
  for (const step of LIKELIHOOD_STEPS) await solveBonusStep(page, step, 3);
  await expect(page.getByText("似然已经搭好")).toBeVisible();
  await submitStage(page, 5);
  await page.getByRole("button", { name: /进入下一关/ }).click();
  await dismissIntro(page);

  // ---------------------------------------------------------------- bonus 2
  await expect(
    page.getByRole("heading", { name: "逻辑回归 - Bonus 2 · 连乘变连加", exact: true }),
  ).toBeVisible();
  for (const step of LOGARITHM_STEPS) await solveBonusStep(page, step, 3);
  await expect(page.getByText("交叉熵已经出现")).toBeVisible();
  await submitStage(page, 6);
  await page.getByRole("button", { name: /进入下一关/ }).click();
  await dismissIntro(page);

  // ---------------------------------------------------------------- bonus 3
  await expect(
    page.getByRole("heading", { name: "逻辑回归 - Bonus 3 · 链式法则", exact: true }),
  ).toBeVisible();
  for (const step of CHAIN_RULE_STEPS) await solveBonusStep(page, step, 3);
  const cancel = page.getByRole("button", { name: /约分抵消/ });
  await expect(cancel).toBeEnabled();
  await cancel.click();
  await expect(page.getByText("w[j] -= eta * (p - y) * x[j]")).toBeVisible();

  await submitStage(page, 7);
  const verdictDetail = page.locator(".logistic-regression-verdict-detail");
  await expect(verdictDetail.locator("math")).toHaveCount(2);
  await expect(verdictDetail).not.toContainText("$");
  await expect(verdictDetail.locator(".katex-error")).toHaveCount(0);

  // page.request carries the student's session; the `request` fixture is admin.
  const project = await page.request.get(
    `/api/classes/${classId}/labs/logistic-regression/project`,
  );
  expect((await project.json()).passedStages).toEqual([1, 2, 3, 4, 5, 6, 7]);
  expect(failures).toEqual([]);
});

test("keeps the phone stage locked to the viewport and lets the dock move", async ({
  page,
  request,
}) => {
  test.setTimeout(60_000);
  const failures = collectFailures(page);
  await createStudent(page, request, "e2e-lr-dock");
  await page.goto("labs/logistic-regression", { waitUntil: "networkidle" });
  await dismissIntro(page);

  const stage = page.locator(".lr-stage");
  const dock = page.locator(".lr-dock");
  const workspace = page.locator(".lr-workspace");
  const scroll = (locator: Locator) =>
    locator.evaluate((el) => ({
      horizontal: el.scrollWidth - el.clientWidth,
      document: document.documentElement.scrollWidth - window.innerWidth,
    }));

  for (const width of [1440, 1180, 1024, 960, 768, 640, 390, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(stage).toBeVisible();
    await expect(dock).toBeVisible();
    const overflow = await scroll(workspace);
    expect(overflow.horizontal, `workspace scrolls sideways at ${width}px`).toBeLessThanOrEqual(1);
    expect(overflow.document, `page scrolls sideways at ${width}px`).toBeLessThanOrEqual(1);
    const phoneBox = await page.locator(".lr-phone").boundingBox();
    expect(phoneBox!.x, `phone leaves the viewport at ${width}px`).toBeGreaterThanOrEqual(0);
    expect(phoneBox!.x + phoneBox!.width, `phone overflows at ${width}px`).toBeLessThanOrEqual(
      width + 1,
    );

    if (width <= 767) {
      // Phone-sized layouts drop the decorative iOS chrome entirely.
      await expect(page.locator(".lr-phone-status")).toBeHidden();
      await expect(page.locator(".lr-phone-island")).toBeHidden();
      expect(phoneBox!.height, `phone collapsed at ${width}px`).toBeGreaterThan(200);
    } else {
      // The island is absolutely centred inside a clipped phone, so it can slide
      // under the status icons without ever producing scroll overflow — only a
      // rectangle comparison sees it. Regressions this guards: -7px at 320px and
      // -14px at 1024px (a wide dock squeezing the stage column).
      const bar = await page.evaluate(() => {
        const rect = (selector: string) =>
          document.querySelector(selector)!.getBoundingClientRect();
        const island = rect(".lr-phone-island");
        const strip = rect(".lr-phone-status");
        const clock = rect(".lr-phone-clock");
        const icons = rect(".lr-phone-status-icons");
        return {
          leftGap: island.left - clock.right,
          rightGap: icons.left - island.right,
          inside: island.left >= strip.left - 0.5 && island.right <= strip.right + 0.5,
          centreErr: Math.abs((island.left + island.right) / 2 - (strip.left + strip.right) / 2),
        };
      });
      expect(bar.rightGap, `island overlaps the status icons at ${width}px`).toBeGreaterThanOrEqual(
        2,
      );
      expect(bar.leftGap, `island overlaps the clock at ${width}px`).toBeGreaterThanOrEqual(2);
      expect(bar.inside, `island leaves the status strip at ${width}px`).toBe(true);
      expect(bar.centreErr, `island is off-centre at ${width}px`).toBeLessThanOrEqual(0.5);
    }
  }

  // Wide viewports put the dock beside the stage; narrow ones stack it below.
  await page.setViewportSize({ width: 1440, height: 900 });
  const wideStage = await stage.boundingBox();
  const wideDock = await dock.boundingBox();
  expect(wideDock!.x).toBeGreaterThan(wideStage!.x + wideStage!.width - 1);
  expect(
    await page.evaluate(() => document.documentElement.scrollHeight),
    "the shell must not scroll vertically",
  ).toBeLessThanOrEqual(901);

  await page.setViewportSize({ width: 390, height: 900 });
  const narrowStage = await stage.boundingBox();
  const narrowDock = await dock.boundingBox();
  expect(narrowDock!.y).toBeGreaterThan(narrowStage!.y);

  const mobileScrolling = await page.evaluate(() => {
    const metric = (selector: string) => {
      const element = document.querySelector(selector)!;
      return {
        clientHeight: element.clientHeight,
        overflowY: getComputedStyle(element).overflowY,
        scrollHeight: element.scrollHeight,
      };
    };
    return {
      page: metric(".page-layout-content"),
      phone: metric(".lr-phone"),
      phoneBody: metric(".lr-phone-body"),
      dockScroll: metric(".lr-dock-scroll"),
    };
  });
  expect(mobileScrolling.phoneBody.overflowY).toBe("visible");
  expect(mobileScrolling.phoneBody.scrollHeight).toBeLessThanOrEqual(
    mobileScrolling.phoneBody.clientHeight + 1,
  );
  expect(mobileScrolling.dockScroll.overflowY).toBe("visible");
  expect(mobileScrolling.dockScroll.scrollHeight).toBeLessThanOrEqual(
    mobileScrolling.dockScroll.clientHeight + 1,
  );
  expect(mobileScrolling.phone.clientHeight).toBeGreaterThan(200);
  expect(mobileScrolling.page.overflowY).toBe("auto");
  expect(mobileScrolling.page.scrollHeight).toBeGreaterThan(mobileScrolling.page.clientHeight);

  // The verdict capsule belongs to its own textarea, sticks above it, and keeps
  // every hit term highlighted instead of truncating the explanation.
  const capsules = page.locator(".lr-hack-card .lr-live-verdict");
  const editBoxes = page.getByRole("textbox", { name: /改写第/ });
  await expect(capsules).toHaveCount(2);
  for (let index = 0; index < 2; index += 1) {
    await editBoxes.nth(index).scrollIntoViewIfNeeded();
    await editBoxes.nth(index).focus();
    await expect(capsules.nth(index)).toBeVisible();
    const layout = await editBoxes.nth(index).evaluate((textarea) => {
      const capsule = textarea.parentElement!.querySelector(".lr-live-verdict")!;
      const capsuleBox = capsule.getBoundingClientRect();
      const textareaBox = textarea.getBoundingClientRect();
      return {
        capsuleBottom: capsuleBox.bottom,
        capsulePosition: getComputedStyle(capsule).position,
        marks: capsule.querySelectorAll("mark").length,
        textareaTop: textareaBox.top,
      };
    });
    expect(layout.capsulePosition).toBe("sticky");
    expect(layout.capsuleBottom).toBeLessThanOrEqual(layout.textareaTop + 1);
    expect(layout.marks).toBeGreaterThan(0);
  }

  // Collapsing hands the whole width to the phone; the floating button restores it.
  await page.setViewportSize({ width: 1440, height: 900 });
  const fullStageWidth = (await stage.boundingBox())!.width;
  await page.getByRole("button", { name: "收起", exact: true }).click();
  // Collapsing hides the dock with CSS so the phone keeps its state.
  await expect(dock).toBeHidden();
  expect((await stage.boundingBox())!.width).toBeGreaterThan(fullStageWidth);
  await page.getByRole("button", { name: "打开右侧面板" }).click();
  await expect(dock).toBeVisible();

  // Dragging the handle widens the dock and the width is remembered.
  const beforeDrag = (await dock.boundingBox())!.width;
  const handle = await page.locator(".lr-resizer").boundingBox();
  await page.mouse.move(handle!.x + handle!.width / 2, handle!.y + handle!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handle!.x - 80, handle!.y + handle!.height / 2, { steps: 8 });
  await page.mouse.up();
  const afterDrag = (await dock.boundingBox())!.width;
  expect(afterDrag).toBeGreaterThan(beforeDrag + 40);
  await page.reload({ waitUntil: "networkidle" });
  await dismissIntro(page);
  expect((await page.locator(".lr-dock").boundingBox())!.width).toBeCloseTo(afterDrag, 0);

  expect(failures).toEqual([]);
});
