import { expect, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

export async function pngHeight(path: string): Promise<number> {
  return (await readFile(path)).readUInt32BE(20);
}

export async function expectFrameHeightSynced(page: Page): Promise<void> {
  await expect
    .poll(async () => {
      const scroll = await page.locator("iframe").evaluate((el) => {
        const iframe = el as HTMLIFrameElement;
        return iframe.contentDocument?.documentElement.scrollHeight ?? 0;
      });
      const styled = await page
        .locator("iframe")
        .evaluate((el) => Number.parseFloat((el as HTMLIFrameElement).style.height) || 0);
      return scroll > 0 && styled === scroll;
    })
    .toBe(true);
}

export async function fullPageShot(page: Page, path: string): Promise<void> {
  const docHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  await page.screenshot({ path, fullPage: true });
  expect(await pngHeight(path)).toBeGreaterThanOrEqual(docHeight);
}
