import { render, screen, within } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { expect, it } from "vitest";
import { encodeBmp, type PixelMatrix } from "../domain/bmp.ts";
import type { LabPayload } from "../domain/protocol.ts";
import { BytePanel } from "./BytePanel.tsx";

const pixels: PixelMatrix = [
  Array.from({ length: 4 }, () => [11, 12, 13]),
  Array.from({ length: 4 }, () => [21, 22, 23]),
];
const bytes = encodeBmp(pixels);

it("keeps the entire BMP available in the independent byte stream", () => {
  render(() => <BytePanel payload={{ kind: "bmp", bytes, width: 4, height: 2 }} />);
  const table = screen.getByRole("table", { name: "BMP 字节" });
  expect(
    within(table)
      .getAllByRole("cell")
      .map((cell) => Number(cell.textContent)),
  ).toEqual(bytes);
  expect(screen.getByText("bytes[10..13] · 像素起点字段")).toBeVisible();
  expect(table.querySelectorAll(".is-header")).toHaveLength(50);
  expect(table.querySelectorAll(".is-field")).toHaveLength(4);
  expect(screen.queryByRole("button", { name: /展开其余|试读图像高度/ })).toBeNull();
});

it("uses the header's real pixel offset and marks only the field bytes, never values", () => {
  const padded = encodeBmp(pixels, {
    pixelOffset: 58,
    paddingBytes: [0xde, 0xad, 0xbe, 0xef],
  });
  render(() => <BytePanel payload={{ kind: "bmp", bytes: padded, width: 4, height: 2 }} />);
  const table = screen.getByRole("table", { name: "BMP 字节" });
  expect(table.querySelectorAll(".is-header")).toHaveLength(54);
  const field = [...table.querySelectorAll(".is-field")];
  expect(field).toHaveLength(4);
  expect(field.map((cell) => cell.textContent)).toEqual(["58", "0", "0", "0"]);
  expect(field.map((cell) => cell.getAttribute("title"))).toEqual([
    "像素起点字段 · data[10]",
    "像素起点字段 · data[11]",
    "像素起点字段 · data[12]",
    "像素起点字段 · data[13]",
  ]);
});

it("shows every repair sample and changes back to the raw binary stream", () => {
  const [payload, setPayload] = createSignal<LabPayload>({
    kind: "repair",
    samples: (["offset", "channels", "height"] as const).map((id) => ({
      id,
      bytes,
      width: 4,
      height: id === "height" ? -2 : 2,
      offset: 54,
    })),
  });
  render(() => <BytePanel payload={payload()} />);
  expect(screen.getAllByRole("table", { name: /影像 \d BMP 字节/ })).toHaveLength(3);
  setPayload({ kind: "bits", groups: ["01001000", "01001001"] });
  flush();
  expect(screen.queryByRole("table")).toBeNull();
  expect(screen.getByLabelText("连续二进制流")).toHaveTextContent("0100100001001001");
});
