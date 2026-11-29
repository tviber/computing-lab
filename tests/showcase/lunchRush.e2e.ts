import { expect, test, type Locator, type Page } from "@playwright/test";

async function clickStageTarget(page: Page, target: Locator): Promise<boolean> {
  try {
    await target.waitFor({ state: "visible", timeout: 1200 });
    if (!(await target.isEnabled())) return false;
    await target.scrollIntoViewIfNeeded({ timeout: 1200 });
    const point = await target.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const x = rect.left + rect.width / 2;
      const y = rect.top + rect.height / 2;
      const hit = document.elementFromPoint(x, y);
      return {
        x,
        y,
        receivesPointer: hit === element || (hit instanceof Node && element.contains(hit)),
      };
    });
    expect(point.receivesPointer, "stage target must be the real pointer hit target").toBe(true);
    // Native pointer input at the checked center avoids locator stability retries
    // racing the 100 ms live clock and reactive keyed ticket nodes.
    await page.mouse.click(point.x, point.y);
    return true;
  } catch {
    // A human-priority ticket can expire between rendering its affordance and
    // the pointer arriving. Re-read the stage on the next loop rather than
    // letting Playwright wait for a stale reactive node until the global timeout.
    return false;
  }
}

async function screenshotGame(page: Page, path: string) {
  const game = page.locator(".rush-game");
  await game.evaluate((element) => element.scrollIntoView({ block: "start", behavior: "instant" }));
  const box = await game.boundingBox();
  const viewport = page.viewportSize();
  expect(box).not.toBeNull();
  expect(viewport).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width);
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height);
  await page.screenshot({
    path,
    clip: {
      x: Math.floor(box!.x),
      y: Math.floor(box!.y),
      width: Math.ceil(box!.width),
      height: Math.ceil(box!.height),
    },
  });
}

async function openLunchRush(page: Page) {
  await page.goto("/labs/lunch-shift?stage=1");
  await page.evaluate(() => {
    localStorage.setItem(
      "computing-lab:project:v1:lunch-shift",
      JSON.stringify({
        userId: "local-learner-v1",
        labId: "lunch-shift",
        currentStage: 1,
        passedStages: Array.from({ length: 11 }, (_, index) => index + 1),
        drafts: {},
        draftRevisions: {},
        projectGeneration: 0,
        unlockedSubmodules: [],
        runSummaries: {},
      }),
    );
  });
  await page.goto("/labs/lunch-shift?stage=1");
  await expect(page.getByRole("heading", { name: "小满餐馆 · 午市开火" })).toBeVisible();
  await expect(page.locator(".rush-diorama")).toHaveClass(/is-ready|is-fallback/);
}

test("manual rush supports stage play and reaches full settlement", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 1500 });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await openLunchRush(page);
  await page.screenshot({
    path: "local/lunch-rush-arcade/playtest/final-arcade-e2e-01-before-open.png",
  });
  await page.getByRole("button", { name: "开门！我来接单" }).click();
  expect(
    await clickStageTarget(
      page,
      page.locator(".rush-stage-request[data-request-id='1'] > button:first-child"),
    ),
  ).toBe(true);
  await expect(page.locator(".rush-stage-ticket[data-ticket-id='1']")).toBeVisible();
  expect(await clickStageTarget(page, page.locator(".rush-stage-ticket[data-ticket-id='1']"))).toBe(
    true,
  );
  expect(
    await clickStageTarget(page, page.locator(".rush-stage-burner.is-available").first()),
  ).toBe(true);
  await expect(page.locator(".rush-stage-burner.is-busy")).toBeVisible();
  await page.screenshot({
    path: "local/lunch-rush-arcade/playtest/final-arcade-e2e-02-first-fire.png",
  });

  const deadline = Date.now() + 72_000;
  let peakShot = false;
  let sprintShot = false;
  let concurrentShot = false;
  let wrongOrderShot = false;
  let confirmedOrder = false;
  const confirmedIds = new Set<number>();
  let testedPassHotspot = false;
  const servedIds = new Set<number>();
  while (Date.now() < deadline && (await page.locator(".rush-settlement").count()) === 0) {
    const remaining = Number(
      (await page.locator(".rush-score strong").innerText()).replace("s", ""),
    );
    if (!peakShot && remaining <= 45) {
      peakShot = true;
      await page.screenshot({
        path: "local/lunch-rush-arcade/playtest/final-arcade-e2e-03-peak.png",
      });
    }
    if (!sprintShot && remaining <= 16) {
      sprintShot = true;
      await page.screenshot({
        path: "local/lunch-rush-arcade/playtest/final-arcade-e2e-04-sprint.png",
      });
    }
    const sample = await page.locator(".rush-diorama").evaluate((root) => {
      const ticketNodes = [...root.querySelectorAll<HTMLButtonElement>(".rush-stage-ticket")];
      const burners = [...root.querySelectorAll<HTMLButtonElement>(".rush-stage-burner")];
      const requests = [...root.querySelectorAll<HTMLElement>(".rush-stage-request")];
      return {
        dual:
          burners.length === 2 && burners.every((burner) => burner.classList.contains("is-busy")),
        tickets: ticketNodes.map((button) => ({
          id: Number(button.dataset.ticketId),
          ready: button.classList.contains("is-ready"),
          suspicious: button.classList.contains("is-suspicious"),
          urgent: button.classList.contains("is-urgent"),
          selected: button.classList.contains("is-selected"),
          enabled: !button.disabled,
          waiting: button.getAttribute("aria-label")?.includes("待跑堂回位") ?? false,
          label: button.getAttribute("aria-label") ?? "",
          confirmVisible: Boolean(
            button.parentElement
              ?.querySelector<HTMLButtonElement>(".rush-stage-confirm")
              ?.getBoundingClientRect().width,
          ),
          confirmEnabled:
            button.parentElement?.querySelector<HTMLButtonElement>(".rush-stage-confirm")
              ?.disabled === false,
        })),
        burners: burners.map((button) => !button.classList.contains("is-busy")),
        requests: requests.map((card) => ({
          id: Number(card.dataset.requestId),
          urgent: card.classList.contains("is-urgent"),
          suspicious: card.classList.contains("is-suspicious"),
          incoming: card.querySelector<HTMLButtonElement>("button")?.disabled === false,
          confirming: card.classList.contains("is-confirming"),
        })),
      };
    });
    if (sample.dual && !concurrentShot) {
      concurrentShot = true;
      await page.screenshot({
        path: "local/lunch-rush-arcade/playtest/final-arcade-e2e-03-dual-stove.png",
      });
    }

    const ready = sample.tickets.find((ticket) => ticket.ready && ticket.enabled);
    if (ready) {
      const sent = !testedPassHotspot
        ? await clickStageTarget(page, page.locator(".rush-stage-pass-hotspot .rush-pass-send"))
        : await clickStageTarget(
            page,
            page.locator(`.rush-stage-ticket[data-ticket-id='${ready.id}']`),
          );
      if (sent) {
        testedPassHotspot = true;
        servedIds.add(ready.id);
      }
    } else {
      const free = sample.burners.findIndex(Boolean);
      const riskyGuest = sample.requests.find((request) => request.incoming && request.id === 7);
      if (riskyGuest) {
        await clickStageTarget(
          page,
          page.locator(`.rush-stage-request[data-request-id='7'] > button:first-child`),
        );
      } else {
        const confirming = sample.requests.some((request) => request.confirming);
        const incomingRisk = sample.requests.find(
          (request) =>
            request.incoming &&
            request.suspicious &&
            [12, 17].includes(request.id) &&
            !request.confirming &&
            !confirming &&
            !confirmedIds.has(request.id),
        );
        if (incomingRisk) {
          const confirm = page.locator(
            `.rush-stage-request[data-request-id='${incomingRisk.id}'] .rush-stage-confirm`,
          );
          await clickStageTarget(page, confirm);
          confirmedIds.add(incomingRisk.id);
          confirmedOrder = true;
        }
        const riskyQueued = sample.tickets.find(
          (ticket) =>
            ticket.enabled &&
            ticket.suspicious &&
            ticket.id !== 7 &&
            ticket.confirmVisible &&
            ticket.confirmEnabled,
        );
        if (riskyQueued) {
          await clickStageTarget(
            page,
            page
              .locator(`.rush-ticket-rack [data-ticket-id='${riskyQueued.id}']`)
              .locator("xpath=..")
              .locator(".rush-stage-confirm"),
          );
          confirmedIds.add(riskyQueued.id);
          confirmedOrder = true;
        }
        const selected = sample.tickets.find((ticket) => ticket.selected && ticket.enabled);
        if (!incomingRisk && !riskyQueued && selected && free >= 0) {
          await clickStageTarget(page, page.locator(".rush-stage-burner.is-available").first());
          if (selected.id === 7) {
            await page
              .locator(".rush-stage-toast--wrong")
              .waitFor({ state: "visible", timeout: 12_000 });
            wrongOrderShot = true;
            await page.screenshot({
              path: "local/lunch-rush-arcade/playtest/final-arcade-e2e-04-wrong-order.png",
            });
          }
        }
        const queued = sample.tickets
          .filter((ticket) => ticket.enabled && !ticket.ready)
          .sort((a, b) => {
            const aSeconds = Number(a.label.match(/(\d+) 秒离席/)?.[1] ?? 0);
            const bSeconds = Number(b.label.match(/(\d+) 秒离席/)?.[1] ?? 0);
            return (
              Number(b.id === 7) - Number(a.id === 7) ||
              Number(b.urgent) - Number(a.urgent) ||
              bSeconds - aSeconds
            );
          })[0];
        if (!incomingRisk && !riskyQueued && !selected && queued && free >= 0) {
          await clickStageTarget(
            page,
            page.locator(`.rush-stage-ticket[data-ticket-id='${queued.id}']`),
          );
        } else if (!incomingRisk && !riskyQueued && !selected && (!queued || free < 0)) {
          const target = sample.requests.find(
            (request) =>
              request.incoming && request.suspicious && request.id !== 7 && !request.confirming,
          );
          if (target) {
            const confirm = page.locator(
              `.rush-stage-request[data-request-id='${target.id}'] .rush-stage-confirm`,
            );
            await clickStageTarget(page, confirm);
            const requestId = Number(target.id);
            confirmedIds.add(requestId);
            confirmedOrder = true;
          } else {
            const request = sample.requests.find((item) => item.incoming);
            if (request) {
              const intake = page.locator(
                `.rush-stage-request[data-request-id='${request.id}'] > button:first-child`,
              );
              await clickStageTarget(page, intake);
            }
          }
        }
      }
    }
    await page.waitForTimeout(140);
  }
  await expect(page.locator(".rush-settlement")).toBeVisible({ timeout: 15_000 });
  await expect(page.locator(".rush-request-rack")).toHaveClass(/is-empty/);
  await expect(page.locator(".rush-ticket-rack")).toHaveClass(/is-empty/);
  await expect(page.locator(".rush-settlement-toast")).toContainText("午市收档");
  await page.setViewportSize({ width: 1280, height: 1500 });
  await page.locator(".page-layout-content").evaluate((element) => {
    element.scrollTop = 0;
  });
  await screenshotGame(page, "local/lunch-rush-arcade/playtest/final-arcade-e2e-05-settlement.png");
  await page.setViewportSize({ width: 390, height: 1500 });
  await page.locator(".page-layout-content").evaluate((element) => {
    element.scrollTop = 0;
  });
  await expect(page.locator(".rush-settlement")).toBeVisible();
  const mobileScrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(mobileScrollWidth).toBeLessThanOrEqual(390);
  await screenshotGame(
    page,
    "local/lunch-rush-arcade/playtest/final-arcade-e2e-06-mobile-settlement.png",
  );
  expect(peakShot).toBe(true);
  expect(sprintShot).toBe(true);
  expect(concurrentShot).toBe(true);
  expect(confirmedOrder).toBe(true);
  expect(testedPassHotspot).toBe(true);
  expect(wrongOrderShot).toBe(true);
  const terminalCount = await page.locator(".rush-settlement-audit").innerText();
  expect(terminalCount).toMatch(/20\s*\/\s*20/);
  expect(servedIds.size).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test("touch stage confirmation keeps a full-size target and confirms in place", async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
  });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  try {
    await openLunchRush(page);
    await page.getByRole("button", { name: "开门！我来接单" }).tap();
    const request = page.locator('.rush-stage-request[data-request-id="7"]');
    await expect(request).toBeVisible({ timeout: 30_000 });
    await request.locator("button").first().tap();
    const ticket = page.locator('.rush-ticket-rack [data-ticket-id="7"]');
    await expect(ticket).toBeVisible();
    const confirm = page.locator(
      '.rush-stage-ticket-wrap:has([data-ticket-id="7"]) .rush-stage-confirm',
    );
    await expect(confirm).toBeVisible();
    const targetSize = await confirm.evaluate((element) => ({
      minHeight: Number.parseFloat(getComputedStyle(element).minHeight),
      height: element.getBoundingClientRect().height,
    }));
    expect(targetSize.minHeight).toBeGreaterThanOrEqual(44);
    expect(targetSize.height).toBeGreaterThanOrEqual(44);
    await confirm.tap();
    const confirmingRequest = page.locator('.rush-stage-request[data-request-id="7"]');
    await expect(confirmingRequest).toHaveClass(/is-confirming/);
    await expect(confirmingRequest.locator("button").first()).toBeDisabled();
    await page.locator(".rush-game").screenshot({
      path: "local/lunch-rush-arcade/playtest/final-v5-touch-confirming.png",
      fullPage: true,
    });
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
