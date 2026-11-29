import { fireEvent, render, screen, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { describe, expect, it } from "vitest";
import { LAB_CATEGORY_LABELS, LAB_IDS } from "../../shared/lab/labMetadata";
import { ShowcaseHomePage } from "./HomePage";

describe("showcase home catalog", () => {
  it("shares the full catalog with filters, category labels, and lab links", () => {
    render(() => <ShowcaseHomePage />);

    expect(screen.getByRole("heading", { name: "计算机怎么处理信息？" })).toBeVisible();
    expect(screen.queryByRole("link", { name: "开始实现 ALU" })).toBeNull();

    const filter = screen.getByRole("radiogroup", { name: "按主题筛选" });
    expect(within(filter).getAllByRole("radio")).toHaveLength(5);
    for (const label of Object.values(LAB_CATEGORY_LABELS)) {
      expect(within(filter).getByRole("radio", { name: new RegExp(label) })).toBeVisible();
    }
    expect(screen.getAllByRole("article")).toHaveLength(7);
    expect(
      screen.getAllByRole("link", { name: "进入实验" }).map((link) => link.getAttribute("href")),
    ).toEqual(LAB_IDS.map((id) => `/labs/${id}`));

    for (const article of screen.getAllByRole("article")) {
      expect(article.querySelector(".topic-dot")).toBeInTheDocument();
      expect(article.querySelector(".category-label")).toBeInTheDocument();
    }

    fireEvent.click(within(filter).getByRole("radio", { name: /数据与编码/ }));
    flush();

    expect(screen.getAllByRole("article")).toHaveLength(3);
    expect(screen.getByRole("heading", { name: "解码侦探" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "空间采样" })).toBeVisible();
    expect(screen.getByRole("heading", { name: "颜色量化" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "实现ALU" })).toBeNull();
  });
});
