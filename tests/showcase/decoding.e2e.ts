import { expect, test, type Locator, type Page } from "@playwright/test";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { LOCAL_LEARNER_ID } from "../../src/app/showcase/localRuntime";
import { generatePayload } from "../../src/features/decoding/domain/payload";
import { seedFor } from "../../src/features/decoding/domain/rng";
import { getDecodingStage, starterCodeFor } from "../../src/features/decoding/domain/stages";

const shot = (name: string) => join(tmpdir(), `computing-lab-decoding-${name}.png`);

async function slider(control: Locator, value: number) {
  const min = Number(await control.getAttribute("min"));
  const max = Number(await control.getAttribute("max"));
  const box = await control.boundingBox();
  if (!box || max <= min) throw new Error("range slider is not measurable");
  const ratio = (value - min) / (max - min);
  // Click at the thumb-center track position; this behaves like the learner
  // dragging directly to a known calibration mark and avoids lost key repeats.
  await control.click({ position: { x: 8 + ratio * (box.width - 16), y: box.height / 2 } });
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

async function assertViewportLocked(page: Page) {
  const bounds = await page.evaluate(() => ({
    document: document.documentElement.scrollHeight,
    viewport: innerHeight,
    mainBottom: document.querySelector(".decoding-workbench")!.getBoundingClientRect().bottom,
    screenBottom: document.querySelector(".decoding-instrument__screen")!.getBoundingClientRect()
      .bottom,
    streamOverflow:
      document.querySelector(".decoding-byte-scroll")!.scrollHeight >
      document.querySelector(".decoding-byte-scroll")!.clientHeight,
  }));
  expect(bounds.document).toBeLessThanOrEqual(bounds.viewport);
  expect(bounds.mainBottom).toBeLessThanOrEqual(bounds.viewport);
  expect(bounds.screenBottom).toBeLessThan(bounds.viewport);
  expect(bounds.streamOverflow).toBe(true);
}

test("E-01 stays in the viewport through six stages and persists the final evidence", async ({
  page,
}) => {
  test.setTimeout(120_000);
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
  await expect(page.locator(".python-editor")).toHaveCount(0);
  await expect(page.locator(".decoding-first-pulse")).toHaveCount(1);
  await slider(page.getByRole("slider", { name: "字符偏移" }), 0);
  await expect(page.locator(".decoding-first-pulse")).toHaveCount(0);
  await expect(page.getByText("已保存", { exact: true })).toBeVisible();
  await page.reload();
  await start(page);
  await expect(page.getByRole("slider", { name: "字符偏移" })).toHaveValue("0");
  await submitAndContinue(page, 1);
  await expect(page.locator(".python-editor")).toHaveCount(0);
  await page.getByRole("button", { name: "8-bit", exact: true }).click();
  await submitAndContinue(page, 2);
  const cat = page.getByRole("img", { name: "BMP 实时解码图像" });
  const wrongWidth = await cat.getAttribute("width");
  await slider(page.getByRole("slider", { name: "Width", exact: true }), 8);
  await expect(cat).not.toHaveAttribute("width", wrongWidth!);
  await expect(page.getByText("SIGNAL LOCKED", { exact: true })).toBeVisible();
  await expect(page.locator(".decoding-instrument__rule")).toBeVisible();
  await assertViewportLocked(page);
  await page.screenshot({ path: shot("cat-1440") });
  await page.setViewportSize({ width: 1280, height: 800 });
  await assertViewportLocked(page);
  await page.screenshot({ path: shot("cat-1280") });
  await submitAndContinue(page, 3);

  const generated = generatePayload(getDecodingStage(4)!, seedFor(LOCAL_LEARNER_ID, "decoding", 4));
  if (generated.payload.kind !== "files" || !("verdicts" in generated.expected))
    throw new Error("missing files fixture");
  for (const [index, file] of generated.payload.files.entries()) {
    await page.getByRole("button", { name: new RegExp(file.id) }).click();
    for (const slot of [/TXT.*文字/, /IMG.*图像/, /PCM.*声音/])
      await page.getByRole("button", { name: slot }).click();
    await expect(page.getByRole("button", { name: /播放声音/ })).toBeEnabled();
    await expect(page.getByRole("button", { name: "停止", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: /播放声音/ }).click();
    await expect(page.getByRole("button", { name: "停止", exact: true })).toBeEnabled();
    await page.getByRole("button", { name: /TXT.*文字/ }).click();
    await page.getByRole("button", { name: /PCM.*声音/ }).click();
    await expect(page.getByRole("button", { name: "停止", exact: true })).toBeDisabled();
    const decoder = generated.expected.verdicts[index].decoder;
    const slot = { text: /TXT.*文字/, image: /IMG.*图像/, audio: /PCM.*声音/ }[decoder];
    await page.getByRole("button", { name: slot }).click();
    await page.getByRole("button", { name: "采用这个读法", exact: true }).click();
    await expect(page.getByRole("button", { name: /已采用此读法/ })).toBeVisible();
  }
  await submitAndContinue(page, 4);
  await expect(page.locator(".python-editor")).toHaveCount(0);
  await slider(page.getByRole("slider", { name: "位平面", exact: true }), 0);
  await expect(page.getByText(/最低位/)).toBeVisible();
  await page.screenshot({ path: shot("lsb") });
  await page.getByRole("button", { name: /切换到批量提取/ }).click();
  await expect(page.getByRole("textbox", { name: "Python 解码器" })).toBeVisible();
  await page.getByRole("button", { name: "运行解码", exact: true }).click();
  await expect(page.locator(".decoding-instrument__error")).toContainText("密文还没提取出来", {
    timeout: 20_000,
  });
  await expect(page.getByRole("button", { name: "提交本关", exact: true })).toBeDisabled();
  await page.screenshot({ path: shot("lsb-starter-blocked") });
  const starter = starterCodeFor(getDecodingStage(5)!, seedFor(LOCAL_LEARNER_ID, "decoding", 5));
  await page
    .getByRole("textbox", { name: "Python 解码器" })
    .fill(starter.replace("pixel[2]", "pixel[0]"));
  await page.getByRole("button", { name: "运行解码", exact: true }).click();
  await expect
    .poll(() => page.locator(".decoding-stage-status").innerText(), { timeout: 20_000 })
    .not.toContain("先看见隐藏密文");
  await expect(page.getByRole("button", { name: "提交本关", exact: true })).toBeEnabled();
  await submitAndContinue(page, 5);
  await expect(page.getByRole("img", { name: /预览$/ })).toHaveCount(3);
  await page.screenshot({ path: shot("faults") });
  await page.getByRole("button", { name: "运行解码", exact: true }).click();
  await expect
    .poll(() => page.locator(".decoding-stage-status").innerText(), { timeout: 20_000 })
    .not.toContain("运行解码，让三张猫图一起接受检查");
  await expect(page.getByRole("button", { name: "提交本关", exact: true })).toBeEnabled();
  await page.getByRole("textbox", { name: "Python 解码器" }).fill(`def decode(data):
    width = int.from_bytes(bytes(data[18:22]), "little")
    signed_height = int.from_bytes(bytes(data[22:26]), "little", signed=True)
    height = abs(signed_height)
    offset = int.from_bytes(bytes(data[10:14]), "little")
    stride = (width * 3 + 3) // 4 * 4
    pixels = []
    for y in range(height):
        row = []
        for x in range(width):
            i = offset + y * stride + x * 3
            b, g, r = data[i:i + 3]
            row.append([r, g, b])
        pixels.append(row)
    if signed_height > 0:
        pixels.reverse()
    return pixels
`);
  await page.getByRole("button", { name: "运行解码", exact: true }).click();
  await expect(page.locator(".decoding-instrument__repair-grid .is-repaired")).toHaveCount(3);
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
  await expect(page.getByRole("complementary", { name: "取证工具抽屉" })).toBeVisible();
  const layout = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: innerWidth,
    stageBottom: document.querySelector(".decoding-stage")!.getBoundingClientRect().bottom,
    toolTop: document.querySelector(".decoding-tools")!.getBoundingClientRect().top,
  }));
  expect(layout.width).toBeLessThanOrEqual(layout.viewport);
  expect(layout.toolTop).toBeGreaterThanOrEqual(layout.stageBottom);
  await page.screenshot({ path: shot("mobile"), fullPage: true });
});
