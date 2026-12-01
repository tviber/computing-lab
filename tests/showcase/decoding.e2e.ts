import { expect, test, type Locator, type Page } from "@playwright/test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LOCAL_LEARNER_ID } from "../../src/app/showcase/localRuntime";
import { readBmpPixelOffset } from "../../src/features/decoding/domain/bmp";
import { decodeManual, defaultControls } from "../../src/features/decoding/domain/forensics";
import {
  generatePayload,
  hiddenChannelIndexForSeed,
} from "../../src/features/decoding/domain/payload";
import type { LabPayload } from "../../src/features/decoding/domain/protocol";
import { seedFor } from "../../src/features/decoding/domain/rng";
import { getDecodingStage } from "../../src/features/decoding/domain/stages";

const shot = (name: string) => join(tmpdir(), `computing-lab-decoding-${name}.png`);
const stageSeed = (index: number) => seedFor(LOCAL_LEARNER_ID, "decoding", index);
const fixture = (index: number) => generatePayload(getDecodingStage(index)!, stageSeed(index));

type BitSolution = {
  groupSize: 5 | 6 | 7 | 8;
  bitOrder: "msb" | "lsb";
  bitOffset: number;
};

function bitSolution(payload: LabPayload, text: string): BitSolution {
  for (const groupSize of [5, 6, 7, 8] as const) {
    for (const bitOrder of ["msb", "lsb"] as const) {
      for (let bitOffset = 0; bitOffset <= 7; bitOffset += 1) {
        const decoded = decodeManual(payload, {
          ...defaultControls(2),
          groupSize,
          bitOrder,
          bitOffset,
        });
        if (decoded && "text" in decoded && decoded.text === text) {
          return { groupSize, bitOrder, bitOffset };
        }
      }
    }
  }
  throw new Error("stage-2 fixture has no alignment");
}

async function slider(control: Locator, value: number) {
  // The shared slider keeps the native range input as its accessible control,
  // but it is visually absorbed into the custom thumb. Filling the range is the
  // reliable way to exercise the same input/change path without clicking an
  // invisible, pointer-events:none element.
  await control.fill(String(value), { force: true });
  await expect(control).toHaveValue(String(value));
}

async function start(page: Page) {
  const intro = page.getByRole("dialog");
  await expect(intro).toHaveAttribute("open", "");
  // A stage-local intro leaves the shared topbar available.
  await expect(page.getByRole("link", { name: "返回首页" })).toBeVisible();
  await intro.getByRole("button", { name: "开始破译" }).click();
  await expect(intro).toHaveCount(0);
}

async function submitAndContinue(page: Page, stageIndex: number) {
  await page.getByRole("button", { name: "提交本关", exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("computing-lab:project:v1:decoding") ?? "{}")
            .passedStages,
      ),
    )
    .toEqual(Array.from({ length: stageIndex }, (_, i) => i + 1));
  await page.getByRole("button", { name: "下一关", exact: true }).click();
  await start(page);
}

async function assertSingleWorkbenchScroll(page: Page) {
  const bounds = await page.evaluate(() => ({
    document: document.documentElement.scrollHeight,
    viewport: innerHeight,
    mainBottom: document.querySelector(".decoding-workbench")!.getBoundingClientRect().bottom,
    stageBody: (() => {
      const element = document.querySelector<HTMLElement>(".decoding-stage-body")!;
      return {
        overflowY: getComputedStyle(element).overflowY,
        scrollable: element.scrollHeight > element.clientHeight,
      };
    })(),
    nested: [
      document.querySelector<HTMLElement>(".decoding-byte-scroll")!,
      document.querySelector<HTMLElement>(".decoding-instrument__controls")!,
      document.querySelector<HTMLElement>(".decoding-instrument__screen")!,
    ].map((element) => ({
      overflowY: getComputedStyle(element).overflowY,
      scrollable: element.scrollHeight > element.clientHeight,
    })),
  }));
  expect(bounds.document).toBeLessThanOrEqual(bounds.viewport);
  expect(bounds.mainBottom).toBeLessThanOrEqual(bounds.viewport);
  expect(bounds.stageBody.overflowY).toBe("auto");
  expect(bounds.stageBody.scrollable).toBe(true);
  for (const pane of bounds.nested) {
    expect(pane.overflowY).toBe("visible");
    expect(pane.scrollable).toBe(false);
  }
}

test("E-01 rebuilds the six forensic puzzles and keeps the repaired evidence", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    class TestAudioContext {
      state = "running";
      destination = {};
      createBuffer() {
        return { copyToChannel: () => undefined };
      }
      createBufferSource() {
        return {
          buffer: null,
          onended: null,
          connect: () => undefined,
          start: () => undefined,
          stop: () => undefined,
        };
      }
      createGain() {
        return { gain: { value: 1 }, connect: () => undefined };
      }
      resume() {
        return Promise.resolve();
      }
      close() {
        this.state = "closed";
        return Promise.resolve();
      }
    }
    window.AudioContext = TestAudioContext as unknown as typeof AudioContext;
  });
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("computing-lab:project:v1:decoding"));
  await page.goto("/labs/decoding");
  await expect(page).toHaveURL(/\/labs\/decoding$/);
  await expect(page).toHaveTitle("计算实验室 · 交互式计算实验");
  await expect(page.getByRole("heading", { name: /解码侦探/ })).toBeVisible();
  await expect(page.locator("vite-error-overlay")).toHaveCount(0);
  await page.screenshot({ path: shot("intro") });
  await start(page);

  // 1. The crib is visible; the default zero shift displays ciphertext.
  const rail = page.getByRole("complementary", { name: "关卡进度" });
  await expect(rail).toContainText("还原字符编码");
  await expect(rail.getByRole("button")).toHaveCount(6);
  const stage1 = fixture(1);
  if (stage1.payload.kind !== "codes" || !("text" in stage1.expected))
    throw new Error("missing stage-1 fixture");
  const reader = page.getByRole("region", { name: "原始字节流" });
  const microscopeToggle = reader.getByRole("button", { name: "字节流显微镜" });
  const microscopeBody = reader.locator(".decoding-byte-scroll");
  await expect(microscopeToggle).toHaveAttribute("aria-expanded", "true");
  await expect(microscopeBody).toHaveCSS("overflow-y", "visible");
  await microscopeToggle.click();
  await expect(microscopeToggle).toHaveAttribute("aria-expanded", "false");
  await expect(microscopeBody).toHaveCount(0);
  await microscopeToggle.click();
  await expect(microscopeBody).toBeVisible();
  const shift = stage1.expected.text.charCodeAt(0) - stage1.payload.codes[0];
  expect(Math.abs(shift)).toBeGreaterThanOrEqual(3);
  await expect(page.getByLabel("侦探线索")).toContainText("以 LAB 开头");
  await expect(page.locator(".decoding-instrument__text-result code")).not.toHaveText(
    stage1.expected.text,
  );
  await expect(page.locator(".python-editor")).toHaveCount(0);
  await expect(page.locator(".decoding-first-pulse")).toHaveCount(1);
  await slider(page.getByRole("slider", { name: "字符偏移" }), shift);
  await expect(page.locator(".decoding-instrument__text-result code")).toHaveText(
    stage1.expected.text,
  );
  await expect(page.locator(".decoding-first-pulse")).toHaveCount(0);
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  await page.reload();
  await start(page);
  await expect(page.getByRole("slider", { name: "字符偏移" })).toHaveValue(String(shift));
  await submitAndContinue(page, 1);

  // 2. Noise bits + random bit order require finding width, offset and order.
  const stage2 = fixture(2);
  if (!("text" in stage2.expected)) throw new Error("missing stage-2 fixture");
  const bits = bitSolution(stage2.payload, stage2.expected.text);
  await expect(page.getByLabel("侦探线索")).toContainText("空格");
  await page.getByRole("button", { name: `${bits.groupSize}-bit`, exact: true }).click();
  await page
    .getByRole("button", {
      name: bits.bitOrder === "msb" ? "高位先读" : "低位先读",
      exact: true,
    })
    .click();
  await slider(page.getByRole("slider", { name: "起始位偏移" }), bits.bitOffset);
  await expect(page.locator(".decoding-instrument__text-result code")).toHaveText(
    stage2.expected.text,
  );
  await submitAndContinue(page, 2);

  // 3. The BMP starts from neutral controls and a non-54 pixel offset.
  const stage3 = fixture(3);
  if (stage3.payload.kind !== "bmp") throw new Error("missing stage-3 fixture");
  const pixelOffset = readBmpPixelOffset(stage3.payload.bytes);
  expect([58, 62, 66, 70]).toContain(pixelOffset);
  const cat = page.getByRole("img", { name: "BMP 实时解码图像（点击像素联动字节）" });
  await expect(page.getByRole("slider", { name: "Offset", exact: true })).toHaveValue("0");
  await expect(page.getByRole("slider", { name: "Width", exact: true })).toHaveValue("16");
  await expect(page.getByRole("combobox", { name: "颜色通道" })).toHaveValue("rgb");
  await expect(page.getByRole("checkbox", { name: "从底部开始存行" })).not.toBeChecked();
  const offsetBytes = await page.locator(".decoding-byte-table td.is-offset").allTextContents();
  expect(offsetBytes.map(Number)).toEqual([pixelOffset & 0xff, (pixelOffset >> 8) & 0xff, 0, 0]);
  await expect(page.getByRole("table", { name: "BMP 字节" })).toBeVisible();
  await page.screenshot({ path: shot("bmp-noise") });
  await page.locator(".decoding-field-card.is-offset").click();
  await expect(page.getByLabel("像素起点 Offset 解码")).toContainText(
    `${pixelOffset & 0xff} + ${(pixelOffset >> 8) & 0xff}×256`,
  );
  await page.getByRole("button", { name: "填入整套读法" }).click();
  await expect(page.getByRole("slider", { name: "Offset", exact: true })).toHaveValue(
    String(pixelOffset),
  );
  await expect(page.getByRole("slider", { name: "Width", exact: true })).toHaveValue("8");
  await expect(page.getByRole("combobox", { name: "颜色通道" })).toHaveValue("bgr");
  await expect(page.getByRole("checkbox", { name: "从底部开始存行" })).toBeChecked();
  await page.screenshot({ path: shot("bmp-offset-cleared") });
  await expect(cat).toBeVisible();
  await page.screenshot({ path: shot("bmp-upside-down-blue") });
  await expect(page.getByText("SIGNAL LOCKED", { exact: true })).toBeVisible();
  await expect(page.locator(".decoding-instrument__rule")).toBeVisible();
  await assertSingleWorkbenchScroll(page);
  await page.screenshot({ path: shot("cat-1440") });
  await page.setViewportSize({ width: 1280, height: 800 });
  await assertSingleWorkbenchScroll(page);
  await page.screenshot({ path: shot("cat-1280") });
  await page.setViewportSize({ width: 1440, height: 900 });
  await submitAndContinue(page, 3);

  // 4. Fingerprint first, then power the chosen decoder and compare its real product.
  const stage4 = fixture(4);
  if (stage4.payload.kind !== "files" || !("verdicts" in stage4.expected))
    throw new Error("missing files fixture");
  const fileTabs = page.locator(".decoding-instrument__file-tabs button");
  const prediction = page.getByRole("group", { name: /预测标签/ });
  const slotFor = (decoder: string) =>
    decoder === "text" ? /TXT.*文字/ : decoder === "image" ? /IMG.*图像/ : /PCM.*声音/;
  const wrongDecoder = (decoder: string) => (decoder === "text" ? "image" : "text");
  await fileTabs.nth(0).click();
  await prediction
    .getByRole("button", {
      name: slotFor(wrongDecoder(stage4.expected.verdicts[0].decoder)),
    })
    .click();
  await page.getByRole("button", { name: "验证读取 / 接入解码器" }).click();
  await expect(page.getByText("判断错误", { exact: true })).toBeVisible();
  await expect(page.locator(".decoding-instrument__wrong-hint").first()).toContainText(/更像/);

  for (const [index, file] of stage4.payload.files.entries()) {
    await fileTabs.nth(index).click();
    const meta = await page.locator(".decoding-instrument__clue").innerText();
    expect(meta).not.toMatch(/RGB|PCM|Hz|采集|文字|图像|声音/);
    const decoder = stage4.expected.verdicts[index].decoder;
    await prediction.getByRole("button", { name: slotFor(decoder) }).click();
    await page.getByRole("button", { name: "验证读取 / 接入解码器" }).click();
    await expect(page.getByText("判断正确", { exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /已采用此读法/ })).toBeVisible();
    if (decoder === "audio") {
      await expect(page.getByRole("button", { name: "停止", exact: true })).toBeDisabled();
      await page.getByRole("button", { name: /播放声音/ }).click();
      await expect(page.getByRole("button", { name: "停止", exact: true })).toBeEnabled();
    } else {
      await expect(page.getByRole("button", { name: /播放声音/ })).toHaveCount(0);
    }
    await expect(page.getByRole("button", { name: new RegExp(file.id) }).first()).toBeVisible();
  }
  await submitAndContinue(page, 4);

  // 5. Scan all three channels, find the glyph, then fill the channel slot in
  // generated Python. Changing the chip auto-runs the real decoder.
  const stage5 = fixture(5);
  if (!("text" in stage5.expected)) throw new Error("missing stage-5 fixture");
  const hiddenChannel = hiddenChannelIndexForSeed(stageSeed(5));
  await expect(page.locator(".python-editor")).toHaveCount(0);
  await slider(page.getByRole("slider", { name: "位平面", exact: true }), 0);
  for (const [index, channel] of (["r", "g", "b"] as const).entries()) {
    await page.getByRole("button", { name: channel.toUpperCase(), exact: true }).click();
    if (index === hiddenChannel) {
      await expect(page.getByText(/隐藏字形浮出来了/).first()).toBeVisible();
      await expect(page.getByRole("button", { name: /切换到批量提取/ })).toBeVisible();
    } else {
      await expect(page.getByRole("button", { name: /切换到批量提取/ })).toHaveCount(0);
    }
  }
  await page.getByRole("button", { name: "透视前 8 个像素 →" }).click();
  await expect(page.getByLabel("8 个像素的 RGB 二进制字节")).toBeVisible();
  await expect(page.locator(".decoding-lsb-summary")).toContainText("长度");
  await page.screenshot({ path: shot("xray") });
  await page.getByRole("button", { name: /切换到批量提取/ }).click();
  const tools = page.getByRole("complementary", { name: "取证工具抽屉" });
  await expect(tools).toBeVisible();
  const toolBox = await tools.boundingBox();
  expect(toolBox?.width ?? 0).toBeGreaterThanOrEqual(480);
  await expect(page.getByRole("region", { name: "第 5 关代码填空" })).toBeVisible();
  await expect(page.getByRole("button", { name: "运行解码", exact: true })).toHaveCount(0);
  await expect(page.locator(".python-editor")).toHaveCount(0);
  const slot = page.getByRole("button", { name: "代码插槽 channel" });
  const starterChannel = Number(await slot.innerText());
  expect(starterChannel).not.toBe(hiddenChannel);
  const hiddenLabel = (["R", "G", "B"] as const)[hiddenChannel];
  await slot.click();
  await page.getByRole("button", { name: `候选 ${hiddenLabel}`, exact: true }).click();
  await expect(slot).toHaveText(String(hiddenChannel));
  await expect(page.locator(".decoding-instrument__" + "secret code")).toHaveText(
    stage5.expected.text,
    {
      timeout: 30_000,
    },
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("computing-lab:project:v1:decoding") ?? "{}").drafts?.[5]
            ?.code,
      ),
    )
    .toContain(`pixel[${hiddenChannel}]`);
  await page.screenshot({ path: shot("xray-fill-complete") });
  await expect(page.getByRole("button", { name: "提交本关", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "收起工具" }).click();
  await expect(tools).toHaveCount(0);
  await submitAndContinue(page, 5);

  // 6. Three stage-3 conventions become click-only code chips. Each correct
  // chip repairs exactly one cat and auto-runs the shared decoder.
  const stage6 = fixture(6);
  if (stage6.payload.kind !== "repair") throw new Error("missing repair fixture");
  const tools6 = page.getByRole("complementary", { name: "取证工具抽屉" });
  await expect(tools6).toHaveCount(0);
  const stage = page.locator(".decoding-stage");
  const stageBeforeTools = await stage.boundingBox();
  if (!stageBeforeTools) throw new Error("missing decoding stage");
  await expect(page.getByRole("img", { name: /预览$/ })).toHaveCount(3);
  const repairCards = page.locator(".decoding-instrument__repair-grid figure");
  for (const [index, sample] of stage6.payload.samples.entries()) {
    const height = sample.height > 0 ? `+${sample.height}` : String(sample.height);
    await expect(repairCards.nth(index).locator("figcaption span")).toHaveText(
      `width = ${sample.width}, height = ${height}, offset = ${sample.offset}`,
    );
  }
  await expect(page.getByRole("table", { name: "三张猫图文件头对比" })).toBeVisible();
  await page.getByRole("button", { name: /03.*行序猫/ }).click();
  await expect(repairCards.nth(2)).toHaveAttribute("aria-current", "true");

  await page.getByRole("button", { name: "工具", exact: true }).click();
  await expect(tools6).toBeVisible();
  await expect(page.locator(".decoding-drawer-scrim")).toBeVisible();
  const stageAfterTools = await stage.boundingBox();
  expect(stageAfterTools?.width ?? 0).toBeCloseTo(stageBeforeTools.width, 0);
  const stage6Box = await tools6.boundingBox();
  expect(stage6Box?.width ?? 0).toBeGreaterThanOrEqual(440);
  const separator = page.getByRole("separator", { name: "调整代码面板宽度" });
  const initialDrawerWidth = Number(await separator.getAttribute("aria-valuenow"));
  const separatorBox = await separator.boundingBox();
  if (!separatorBox) throw new Error("missing drawer separator");
  await page.mouse.move(
    separatorBox.x + separatorBox.width / 2,
    separatorBox.y + separatorBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(separatorBox.x - 72, separatorBox.y + separatorBox.height / 2);
  await page.mouse.up();
  await expect
    .poll(async () =>
      Number(
        await page.evaluate(() => sessionStorage.getItem("computing-lab:decoding:drawer-width")),
      ),
    )
    .toBeGreaterThan(initialDrawerWidth);
  const blocks = page.getByRole("region", { name: "代码积木插槽" });
  await expect(blocks).toBeVisible();
  await expect(page.locator(".python-editor")).toHaveCount(0);
  await expect(page.getByLabel("代码积木模板")).toContainText("read_int(data, 18)");
  await expect(page.getByRole("button", { name: "代码插槽 offset" })).toHaveText("54");
  await expect(page.getByRole("button", { name: "代码插槽 channels" })).toHaveText("[b, g, r]");
  await expect(page.getByRole("button", { name: "代码插槽 flip" })).toHaveText("True");
  await expect(page.locator(".decoding-console__diagnostics li.is-failed")).toHaveCount(3, {
    timeout: 30_000,
  });
  await expect(page.getByText(/文件头第 10–13 字节/).first()).toBeVisible();
  await expect(page.getByText(/BGR 到 RGB/).first()).toBeVisible();
  await expect(page.getByText(/负高度不翻转/).first()).toBeVisible();
  await expect(page.getByText(/stride|4 字节一格的货架/)).toHaveCount(0);
  await page.screenshot({ path: shot("faults") });

  await page.getByRole("button", { name: "代码插槽 channels" }).click();
  await page.getByRole("button", { name: "候选 [r, g, b]" }).click();
  await expect(repairCards.nth(1)).toHaveClass(/is-repaired/, { timeout: 30_000 });
  await expect(page.locator(".decoding-console__diagnostics li.is-ok")).toHaveCount(1);
  await expect(page.getByRole("button", { name: "代码插槽 channels" })).toHaveText("[r, g, b]");
  await page.screenshot({ path: shot("repair-channel-green") });

  await page.getByRole("button", { name: "代码插槽 flip" }).click();
  await page.getByRole("button", { name: "候选 signed_height > 0" }).click();
  await expect(repairCards.nth(2)).toHaveClass(/is-repaired/, { timeout: 30_000 });
  await expect(page.locator(".decoding-console__diagnostics li.is-ok")).toHaveCount(2);
  await expect(page.getByRole("button", { name: "代码插槽 flip" })).toHaveText("signed_height > 0");
  await page.screenshot({ path: shot("repair-height-green") });

  await page.getByRole("button", { name: "代码插槽 offset" }).click();
  await page.getByRole("button", { name: "候选 read_int(data, 10)" }).click();
  await expect(repairCards.nth(0)).toHaveClass(/is-repaired/, { timeout: 30_000 });
  await expect(page.locator(".decoding-instrument__repair-grid .is-repaired")).toHaveCount(3);
  await expect(page.locator(".decoding-console__diagnostics li.is-ok")).toHaveCount(3);
  await expect(page.getByRole("button", { name: "代码插槽 offset" })).toHaveText(
    "read_int(data, 10)",
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem("computing-lab:project:v1:decoding") ?? "{}").drafts?.[6]
            ?.code,
      ),
    )
    .toContain("offset = read_int(data, 10)");
  await expect(page.getByRole("button", { name: "提交本关", exact: true })).toBeEnabled();
  await page.screenshot({ path: shot("repair-complete") });
  await page.getByRole("button", { name: "收起工具" }).click();
  await expect(tools6).toHaveCount(0);
  await page.getByRole("button", { name: "提交本关", exact: true }).click();
  await expect(page.getByText(/E–01 取证完成/)).toBeVisible();
  await page.screenshot({ path: shot("complete") });
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/E–01 取证完成/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("mobile keeps the stage before tools without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 393, height: 852 });
  await page.goto("/");
  await page.evaluate(() => localStorage.removeItem("computing-lab:project:v1:decoding"));
  await page.goto("/labs/decoding");
  await start(page);
  await page.getByRole("button", { name: "工具", exact: true }).click();
  const tools = page.getByRole("dialog", { name: "取证工具抽屉" });
  await expect(tools).toBeVisible();
  await expect(page.getByRole("separator", { name: "调整代码面板宽度" })).toBeHidden();
  const sheet = await tools.boundingBox();
  expect(sheet).not.toBeNull();
  expect(sheet!.width).toBeGreaterThan(360);
  expect(sheet!.y + sheet!.height).toBeGreaterThanOrEqual(844);
  expect(sheet!.y).toBeGreaterThan(0);
  const layout = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
    stageVisible: document.querySelector(".decoding-stage")!.getBoundingClientRect().height > 0,
  }));
  expect(layout.width).toBeLessThanOrEqual(layout.viewport);
  expect(layout.stageVisible).toBe(true);
  await page.screenshot({ path: shot("mobile"), fullPage: true });
});
