import { fireEvent, render, screen, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { expect, it, vi } from "vitest";
import { encodeBmp, type Pixel, type PixelMatrix } from "../domain/bmp.ts";
import { defaultControls } from "../domain/forensics.ts";
import { generatePayload } from "../domain/payload.ts";
import { getDecodingStage } from "../domain/stages.ts";
import type { DecodingFocus } from "./decodingFocus.ts";
import { BytePanel } from "./BytePanel.tsx";

const pixels: PixelMatrix = [
  Array.from({ length: 4 }, () => [11, 12, 13]),
  Array.from({ length: 4 }, () => [21, 22, 23]),
];

function clickFirst(name: RegExp | string) {
  fireEvent.click(screen.getAllByRole("button", { name })[0]);
}

it("collapses the microscope contents from its heading", () => {
  render(() => (
    <BytePanel
      controls={{ ...defaultControls(1), shift: 6 }}
      payload={{ kind: "codes", codes: [70, 59, 60, 65, 66, 67] }}
      stageIndex={1}
    />
  ));

  const reader = screen.getByRole("region", { name: "原始字节流" });
  const toggle = screen.getByRole("button", { name: "字节流显微镜" });
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(reader).not.toHaveClass("is-collapsed");
  expect(reader.querySelector(".decoding-byte-scroll")).toBeInTheDocument();

  fireEvent.click(toggle);
  flush();
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  expect(reader).toHaveClass("is-collapsed");
  expect(reader.querySelector(".decoding-byte-scroll")).toBeNull();

  fireEvent.click(toggle);
  flush();
  expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect(reader.querySelector(".decoding-byte-scroll")).toBeInTheDocument();
});

it("maps the LAB crib to live shifted characters and the ASCII zones", () => {
  const focus: DecodingFocus[] = [];
  render(() => (
    <BytePanel
      controls={{ ...defaultControls(1), shift: 6 }}
      onFocus={(next) => focus.push(next)}
      payload={{ kind: "codes", codes: [70, 59, 60, 65, 66, 67] }}
      stageIndex={1}
    />
  ));

  const crib = screen.getByLabelText("前 3 个字节的换算");
  expect(within(crib).getAllByText("70").length).toBeGreaterThan(0);
  expect(within(crib).getByLabelText("解出字符 L")).toBeVisible();
  expect(within(crib).getByLabelText("解出字符 A")).toBeVisible();
  expect(within(crib).getByLabelText("解出字符 B")).toBeVisible();
  expect(screen.getByLabelText("ASCII 关注区间")).toHaveTextContent("65–90 A–Z");
  expect(screen.getByLabelText("ASCII 关注区间")).toHaveTextContent("32 空格");

  fireEvent.click(screen.getByRole("button", { name: /第 1 个字节 70/ }));
  expect(focus.at(-1)).toMatchObject({ kind: "range", start: 0, end: 1 });
});

it("chunks the bit stream live and highlights the space group", () => {
  const view = render(() => (
    <BytePanel
      controls={{
        ...defaultControls(2),
        bitOffset: 0,
        bitOrder: "msb",
        groupSize: 8,
      }}
      payload={{ kind: "bits", groups: ["00100000"] }}
      stageIndex={2}
    />
  ));

  expect(screen.queryByLabelText("连续二进制流")).toBeNull();
  expect(view.container.querySelector("pre")).toBeNull();
  const groups = screen.getByRole("list", { name: "按当前边界切分的字节组" });
  expect(within(groups).getByLabelText(/第 1 组.*十进制 32.*字符/)).toBeVisible();
  expect(within(groups).getByText("32")).toBeVisible();
  expect(within(groups).getAllByRole("listitem")[0]).toHaveClass("is-space");
});

it("dims skipped leading bits and reveals each group's decimal value", () => {
  render(() => (
    <BytePanel
      controls={{ ...defaultControls(2), bitOffset: 1, bitOrder: "msb", groupSize: 8 }}
      payload={{ kind: "bits", groups: ["001001000"] }}
      stageIndex={2}
    />
  ));
  expect(screen.getByLabelText("被跳过的位")).toHaveTextContent("0");
  expect(screen.getByLabelText(/第 1 组.*二进制 01001000.*十进制 72.*字符 H/)).toBeVisible();
});

it("explains a BMP header field and fills the manual instrument", () => {
  const fill = vi.fn<(patch: Partial<ReturnType<typeof defaultControls>>) => void>();
  const focus: DecodingFocus[] = [];
  const bytes = encodeBmp(pixels, {
    pixelOffset: 58,
    paddingBytes: [0xde, 0xad, 0xbe, 0xef],
  });
  const view = render(() => (
    <BytePanel
      controls={defaultControls(3)}
      onFillControl={fill}
      onFocus={(next) => focus.push(next)}
      payload={{ kind: "bmp", bytes, width: 4, height: 2 }}
      stageIndex={3}
    />
  ));

  const table = screen.getByRole("table", { name: "BMP 字节" });
  expect(
    within(table)
      .getAllByRole("cell")
      .map((cell) => Number(cell.textContent)),
  ).toEqual(bytes.slice(0, 32));
  expect(table.querySelectorAll("td.is-offset")).toHaveLength(4);

  const offsetCard = screen
    .getAllByRole("button")
    .find(
      (button) =>
        button.textContent?.includes("像素起点 Offset") &&
        button.textContent.includes("bytes[10..13]"),
    );
  if (!offsetCard) throw new Error("missing offset field card");
  fireEvent.click(offsetCard);
  flush();
  const bubble = screen.getByLabelText("像素起点 Offset 解码");
  expect(bubble).toHaveTextContent(/58 \+ 0×256/);
  clickFirst("填入仪器");
  flush();
  expect(fill).toHaveBeenLastCalledWith({ offset: 58 });

  clickFirst("填入整套读法");
  expect(fill).toHaveBeenLastCalledWith({
    offset: 58,
    width: 4,
    bottomUp: true,
    channels: "bgr",
  });

  fireEvent.click(screen.getByRole("button", { name: /像素 x1 y1/ }));
  expect(focus.at(-1)).toMatchObject({
    kind: "pixel",
    pixelIndex: 0,
    start: 58 + 12,
    end: 58 + 15,
  });

  const widthCell = view.container.querySelector(
    'button[aria-label="data[18]，字节值 4，宽度 Width"]',
  );
  expect(widthCell).not.toBeNull();

  const plainCell = view.container.querySelector('button[aria-label^="data[2]，字节值"]');
  if (!plainCell) throw new Error("missing inspectable plain byte cell");
  fireEvent.click(plainCell);
  flush();
  expect(screen.getByLabelText("字节详情")).toHaveTextContent("data[2]");
});

it("shows stage four as a bounded fingerprint probe, never a 32k table", () => {
  const payload = generatePayload(getDecodingStage(4)!, 7).payload;
  if (payload.kind !== "files") throw new Error("missing files payload");
  const audio = payload.files.find((file) => file.bytes.length === 32_000);
  if (!audio) throw new Error("missing audio fixture");

  const focus: DecodingFocus[] = [];
  const view = render(() => (
    <BytePanel
      controls={defaultControls(4)}
      onFocus={(next) => focus.push(next)}
      payload={payload}
      stageIndex={4}
    />
  ));
  expect(view.container.querySelectorAll(".decoding-byte-table")).toHaveLength(0);
  expect(screen.queryByRole("table")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: new RegExp(audio.id) }));
  flush();
  expect(focus.at(-1)).toMatchObject({
    kind: "range",
    label: audio.id,
    sampleIndex: payload.files.indexOf(audio),
  });
  expect(screen.getAllByText(/32,000/).length).toBeGreaterThan(0);
  expect(screen.getByText(/可见字符占比/)).toBeVisible();
  expect(view.container.querySelectorAll(".decoding-ascii-slice > button")).toHaveLength(64);
  fireEvent.click(screen.getByRole("button", { name: /第 1 个字节/ }));
  flush();
  expect(screen.getByLabelText("字节详情")).toHaveTextContent("data[0]");

  fireEvent.click(screen.getByRole("button", { name: /RGB 色块/ }));
  flush();
  expect(screen.getByLabelText("RGB 色块视角")).toBeVisible();
  expect(view.container.querySelectorAll(".decoding-rgb-swatches > span").length).toBeGreaterThan(
    0,
  );

  fireEvent.click(screen.getByRole("button", { name: /波形采样/ }));
  flush();
  expect(screen.getByLabelText("围绕 128 的字节波形")).toBeVisible();
  expect(screen.getByText(/围绕 128 平滑上下摆动/)).toBeVisible();
});

it("assembles the hidden LSB byte from eight pixels", () => {
  const messageBits = "01001000";
  const carrier: PixelMatrix = Array.from({ length: 8 }, (_, y) =>
    Array.from({ length: 8 }, (_, x) => {
      const index = y * 8 + x;
      const bit = index < 8 ? Number(messageBits[index]) : 0;
      return [bit, 96, 160] as Pixel;
    }),
  );
  const bytes = encodeBmp(carrier);
  const focus: DecodingFocus[] = [];
  const view = render(() => (
    <BytePanel
      controls={{ ...defaultControls(5), channel: "r", bitPlane: 0 }}
      onFocus={(next) => focus.push(next)}
      payload={{ kind: "bmp", bytes, width: 8, height: 8 }}
      stageIndex={5}
    />
  ));

  expect(screen.getByLabelText("8 个像素的 RGB 二进制字节")).toBeVisible();
  expect(screen.getByLabelText("拼出的隐藏字节")).toHaveTextContent("01001000");
  expect(screen.getByLabelText("拼出的隐藏字节")).toHaveTextContent("72");
  expect(view.container.querySelectorAll(".decoding-lsb-bits .is-lsb")).toHaveLength(8);
  fireEvent.click(screen.getByRole("button", { name: /像素 1 R 通道 0/ }));
  flush();
  expect(screen.getByLabelText("字节详情")).toHaveTextContent("0x00");

  fireEvent.click(screen.getByRole("button", { name: "透视前 8 个像素" }));
  expect(focus.at(-1)).toMatchObject({ kind: "pixel", pixelIndex: 0 });
});

it("compares the three repair headers and focuses the clicked sample", () => {
  const topDown = encodeBmp(pixels, { topDown: true });
  const focus: DecodingFocus[] = [];
  render(() => (
    <BytePanel
      controls={defaultControls(6)}
      onFocus={(next) => focus.push(next)}
      payload={{
        kind: "repair",
        samples: [
          {
            id: "offset",
            bytes: encodeBmp(pixels, { pixelOffset: 58, paddingBytes: [0, 0, 0, 0] }),
            width: 4,
            height: 2,
            offset: 58,
          },
          {
            id: "channels",
            bytes: encodeBmp(pixels),
            width: 4,
            height: 2,
            offset: 54,
          },
          {
            id: "height",
            bytes: topDown,
            width: 4,
            height: -2,
            offset: 54,
          },
        ],
      }}
      stageIndex={6}
    />
  ));

  const comparison = screen.getByRole("table", { name: "三张猫图文件头对比" });
  expect(comparison).toHaveTextContent("58 + 0×256");
  expect(comparison).toHaveTextContent("补码 → -2");
  expect(comparison).toHaveTextContent("负高度：从上往下存行");
  expect(screen.queryByRole("table", { name: "BMP 字节" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: /行序猫/ }));
  expect(focus.at(-1)).toMatchObject({ kind: "range", sampleIndex: 2 });
});
