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
      stdout: "width=7\nsigned_height=8\nstride=21\n",
      repairDiagnostics: [
        {
          index: 0,
          label: "1 号猫（宽 7px）",
          header: "width = 7, height = +8",
          ok: false,
          detail: "行步长未按 4 字节对齐，画面斜切。",
        },
        {
          index: 1,
          label: "2 号猫（宽 8px）",
          header: "width = 8, height = +8",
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
  expect(screen.getByLabelText("Python print 输出")).toHaveTextContent("stride=21");
  expect(screen.getByRole("list", { name: "三只猫逐项诊断" })).toHaveTextContent(
    "1 号猫（宽 7px）",
  );
  expect(screen.getByText("行步长未按 4 字节对齐，画面斜切。")).toBeVisible();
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
