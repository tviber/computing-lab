import { render, screen } from "@solidjs/testing-library";
import { expect, it } from "vitest";
import type { DecodingLabViewModel } from "../controller/viewModel.ts";
import { decodingPreviewFixtures } from "../preview/fixtures.ts";
import { DecodingConsole } from "./DecodingConsole.tsx";

function repairModel(): DecodingLabViewModel {
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "repair-stage");
  if (!scene?.model.output) throw new Error("missing repair fixture");
  return {
    ...scene.model,
    editor: { source: "def decode(data): ...", running: false },
    output: {
      ...scene.model.output,
      lastRun: { images: [] },
      stdout: "width=8\noffset=58\n",
      repairDiagnostics: [
        {
          index: 0,
          label: "1 号猫（起点）",
          header: "width = 8, height = +8, offset = 58",
          ok: false,
          detail: "顶部还有杂色，像素起点没有对上文件头。",
        },
        {
          index: 1,
          label: "2 号猫（通道）",
          header: "width = 8, height = +8, offset = 54",
          ok: true,
          detail: null,
        },
      ],
    },
  };
}

it("shows captured print output and per-cat repair diagnostics", () => {
  render(() => <DecodingConsole model={repairModel()} />);
  expect(screen.getByRole("region", { name: "运行结果与控制台" })).toBeVisible();
  expect(screen.getByText("运行完成")).toBeVisible();
  expect(screen.getByLabelText("Python print 输出")).toHaveTextContent("offset=58");
  expect(screen.getByRole("list", { name: "三只猫逐项诊断" })).toHaveTextContent("1 号猫（起点）");
  expect(screen.getByText("顶部还有杂色，像素起点没有对上文件头。")).toBeVisible();
  expect(screen.getByText("已修复 · 像素矩阵与文件头规则一致")).toBeVisible();
});

it("puts Python errors in the editor console with a retry cue", () => {
  const scene = decodingPreviewFixtures.find((entry) => entry.id === "repair-stage");
  if (!scene?.model.output) throw new Error("missing repair fixture");
  render(() => (
    <DecodingConsole
      model={{
        ...scene.model,
        editor: { source: "def decode(data): ...", running: false },
        output: {
          runError: "第 7 行附近语法写错了。检查括号、引号和冒号。",
          lastRun: null,
          stdout: null,
          repairDiagnostics: [],
          planePixels: null,
          targetPixels: null,
          pixelDiff: null,
        },
      }}
    />
  ));
  expect(screen.getByRole("alert")).toHaveTextContent("代码没有跑通");
  expect(screen.getByRole("alert")).toHaveTextContent("第 7 行附近语法写错了");
  expect(screen.getByText(/修好后再运行一次/)).toBeVisible();
});
