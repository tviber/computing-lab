import { screen, waitFor, within } from "@solidjs/testing-library";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { adminAuthState, renderAppAt } from "../../test/router-test-helpers";

const labs = [
  {
    id: "calculator",
    stageCount: 11,
    hidden: false,
    openClassIds: null,
    visible: true,
    visibleClassIds: [],
  },
  {
    id: "decoding",
    stageCount: 5,
    hidden: true,
    openClassIds: null,
    visible: true,
    visibleClassIds: [],
  },
  {
    id: "logistic-regression",
    stageCount: 5,
    hidden: false,
    openClassIds: null,
    visible: true,
    visibleClassIds: ["c1", "c2"],
  },
];
const classes = [
  { id: "c1", name: "一班", inviteCode: "C1", memberCount: 0 },
  { id: "c2", name: "二班", inviteCode: "C2", memberCount: 0 },
];

function jsonResponse(payload: unknown) {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function mockApi() {
  return vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const path = String(input);
    if (init?.method === "PUT") return jsonResponse({ lab: {} });
    if (path.includes("/api/admin/classes")) return jsonResponse({ classes });
    if (path.includes("/api/labs")) return jsonResponse({ labs });
    return jsonResponse({});
  });
}

function labRow(title: string) {
  const row = screen.getByText(title).closest("tr");
  if (!row) throw new Error(`row for ${title} not found`);
  return within(row);
}

describe("AdminLabsPage", () => {
  afterEach(() => vi.restoreAllMocks());

  it("scopes an open lab to the checked classes and saves", async () => {
    const fetchMock = mockApi();
    const user = userEvent.setup();

    await renderAppAt("/admin/labs", { auth: adminAuthState });

    expect(await screen.findByRole("heading", { name: "实验管理" })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("实现ALU")).toBeInTheDocument());
    const calc = labRow("实现ALU");
    // openClassIds null → every class box checked, nothing to save yet.
    await waitFor(() => expect(calc.getByRole("radio", { name: "开放" })).toBeChecked());
    expect(screen.getByRole("button", { name: "保存全部修改" })).toBeDisabled();
    expect(calc.getByRole("checkbox", { name: "二班" })).toBeChecked();
    expect(calc.getByText("全部班级")).toBeInTheDocument();

    // Uncheck one class → the row becomes dirty and stores the pinned subset.
    await user.click(calc.getByRole("checkbox", { name: "二班" }));
    expect(calc.getByText("1 个班")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "保存全部修改" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/labs/calculator/visibility",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: false, openClassIds: ["c1"] }),
        }),
      ),
    );
  });

  it("supports 全选 / 取消全部 and hides a lab for admins only", async () => {
    const fetchMock = mockApi();
    const user = userEvent.setup();

    await renderAppAt("/admin/labs", { auth: adminAuthState });

    await waitFor(() => expect(screen.getByText("解码侦探")).toBeInTheDocument());
    const decoding = labRow("解码侦探");
    await waitFor(() => expect(decoding.getByRole("radio", { name: /隐藏/ })).toBeChecked());
    expect(decoding.queryByRole("checkbox")).not.toBeInTheDocument();

    // Switch to 开放, clear every class → stores an empty scope.
    await user.click(decoding.getByRole("radio", { name: "开放" }));
    await user.click(decoding.getByRole("button", { name: "取消全部" }));
    expect(decoding.getByRole("checkbox", { name: "一班" })).not.toBeChecked();
    expect(decoding.getByText("0 个班")).toBeInTheDocument();
    await user.click(decoding.getByRole("button", { name: "全选" }));
    expect(decoding.getByRole("checkbox", { name: "一班" })).toBeChecked();
    await user.click(decoding.getByRole("button", { name: "取消全部" }));

    await user.click(screen.getByRole("button", { name: "保存全部修改" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/labs/decoding/visibility",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: false, openClassIds: [] }),
        }),
      ),
    );

    // Picking 隐藏 sends the hidden flag with the scope left as "all".
    const calc = labRow("实现ALU");
    await user.click(calc.getByRole("radio", { name: /隐藏/ }));
    await user.click(screen.getByRole("button", { name: "保存全部修改" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/labs/calculator/visibility",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: true, openClassIds: null }),
        }),
      ),
    );
  });

  it("lists logistic-regression, hides it, and saves class-scoped visibility", async () => {
    const fetchMock = mockApi();
    const user = userEvent.setup();

    await renderAppAt("/admin/labs", { auth: adminAuthState });

    await waitFor(() => expect(screen.getByText("逻辑回归")).toBeInTheDocument());
    const logisticRegressionRow = labRow("逻辑回归");
    expect(logisticRegressionRow.getByText("logistic-regression")).toBeInTheDocument();
    expect(logisticRegressionRow.getByText("5")).toBeInTheDocument();
    await waitFor(() =>
      expect(logisticRegressionRow.getByRole("radio", { name: "开放" })).toBeChecked(),
    );

    await user.click(logisticRegressionRow.getByRole("radio", { name: /隐藏/ }));
    await user.click(screen.getByRole("button", { name: "保存全部修改" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/labs/logistic-regression/visibility",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: true, openClassIds: null }),
        }),
      ),
    );

    await user.click(logisticRegressionRow.getByRole("radio", { name: "开放" }));
    await user.click(logisticRegressionRow.getByRole("checkbox", { name: "二班" }));
    await user.click(screen.getByRole("button", { name: "保存全部修改" }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/labs/logistic-regression/visibility",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: false, openClassIds: ["c1"] }),
        }),
      ),
    );
  });

  it("saves changes from multiple lab rows with one action", async () => {
    const fetchMock = mockApi();
    const user = userEvent.setup();
    await renderAppAt("/admin/labs", { auth: adminAuthState });
    await waitFor(() => expect(screen.getByText("实现ALU")).toBeInTheDocument());

    await user.click(labRow("实现ALU").getByRole("checkbox", { name: "二班" }));
    await user.click(labRow("逻辑回归").getByRole("checkbox", { name: "一班" }));
    expect(screen.getByText("2 个实验有未保存修改")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "保存全部修改" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/labs/calculator/visibility",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: false, openClassIds: ["c1"] }),
        }),
      );
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/admin/labs/logistic-regression/visibility",
        expect.objectContaining({
          method: "PUT",
          body: JSON.stringify({ hidden: false, openClassIds: ["c2"] }),
        }),
      );
    });
  });

  it("retains failed drafts and retries only the failed rows", async () => {
    const fetchMock = mockApi();
    const original = fetchMock.getMockImplementation()!;
    let fail = true;
    fetchMock.mockImplementation(async (input, init) => {
      if (init?.method === "PUT" && String(input).includes("logistic-regression") && fail)
        return new Response(JSON.stringify({ error: "internal-error" }), { status: 500 });
      return original(input, init);
    });
    const user = userEvent.setup();
    await renderAppAt("/admin/labs", { auth: adminAuthState });
    const save = await screen.findByRole("button", { name: "保存全部修改" });
    await waitFor(() =>
      expect(labRow("实现ALU").getByRole("checkbox", { name: "二班" })).toBeChecked(),
    );
    await user.click(labRow("实现ALU").getByRole("checkbox", { name: "二班" }));
    await user.click(labRow("逻辑回归").getByRole("checkbox", { name: "一班" }));
    await user.click(save);
    expect(await screen.findByRole("alert")).toHaveTextContent("部分实验保存失败：逻辑回归");
    expect(labRow("逻辑回归").getByRole("checkbox", { name: "一班" })).not.toBeChecked();
    expect(screen.getByText("1 个实验有未保存修改")).toBeInTheDocument();
    fail = false;
    fetchMock.mockClear();
    await user.click(save);
    await waitFor(() => expect(save).toBeDisabled());
    const writes = fetchMock.mock.calls.filter(([, init]) => init?.method === "PUT");
    expect(writes).toHaveLength(1);
    expect(writes[0][0]).toBe("/api/admin/labs/logistic-regression/visibility");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(labRow("实现ALU").getByRole("checkbox", { name: "二班" })).not.toBeChecked();
  });

  it("keeps the lab list when the class list request fails", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path.includes("/api/admin/classes")) {
        return new Response(JSON.stringify({ error: "internal-error" }), {
          status: 500,
          headers: { "content-type": "application/json" },
        });
      }
      if (path.includes("/api/labs")) return jsonResponse({ labs });
      return jsonResponse({});
    });

    await renderAppAt("/admin/labs", { auth: adminAuthState });

    expect(await screen.findByText("实现ALU")).toBeInTheDocument();
    expect(screen.queryByText("还没有实验。")).not.toBeInTheDocument();
    expect(screen.getByText("班级列表不可用，开放范围暂时无法编辑。")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存全部修改" })).toBeDisabled();
  });

  it("shows current registered labs when an older API still returns retired ids", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path.includes("/api/admin/classes")) return jsonResponse({ classes });
      if (path.includes("/api/labs")) {
        return jsonResponse({
          labs: [
            labs[0],
            { ...labs[0], id: "cpu" },
            { ...labs[0], id: "audio-encoding" },
            { ...labs[0], id: "is-sim" },
          ],
        });
      }
      return jsonResponse({});
    });

    await renderAppAt("/admin/labs", { auth: adminAuthState });

    expect(await screen.findByText("逻辑回归")).toBeInTheDocument();
    expect(screen.getAllByRole("row")).toHaveLength(7);
    for (const retiredId of ["cpu", "audio-encoding", "is-sim"]) {
      expect(screen.queryByText(retiredId)).not.toBeInTheDocument();
    }
    expect(screen.getByText(/服务器尚未注册：.*逻辑回归/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "保存全部修改" })).toBeDisabled();
  });

  it("shows a loading status while classes are still being fetched", async () => {
    let resolveClasses!: (response: Response) => void;
    const classesResponse = new Promise<Response>((resolve) => {
      resolveClasses = resolve;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const path = String(input);
      if (path.includes("/api/admin/classes")) return classesResponse;
      if (path.includes("/api/labs")) return jsonResponse({ labs });
      return jsonResponse({});
    });

    await renderAppAt("/admin/labs", { auth: adminAuthState });

    expect(await screen.findByText("实现ALU")).toBeInTheDocument();
    expect(screen.getByText("正在加载班级列表…")).toBeInTheDocument();
    expect(screen.queryByText("班级列表不可用，开放范围暂时无法编辑。")).not.toBeInTheDocument();

    resolveClasses(jsonResponse({ classes }));
    await waitFor(() => expect(screen.queryByText("正在加载班级列表…")).not.toBeInTheDocument());
  });
});
