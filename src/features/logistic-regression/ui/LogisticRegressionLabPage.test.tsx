import { fireEvent, screen, waitFor, within } from "@solidjs/testing-library";
import { flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderAppAt,
  studentAuthState,
  teacherAuthState,
} from "../../../test/router-test-helpers.tsx";
import { CHAIN_RULE_STEPS, LIKELIHOOD_STEPS, LOGARITHM_STEPS } from "../domain/derivation.ts";
import { HACK_TARGETS } from "../domain/smsDefense.ts";
import type {
  LogisticRegressionJudgeResult,
  LogisticRegressionProjectPayload,
} from "../domain/protocol.ts";
import { LOGISTIC_REGRESSION_STAGES } from "../domain/stages.ts";

function json(body: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
    ...init,
  });
}

function makeProject(
  overrides: Partial<LogisticRegressionProjectPayload> = {},
): LogisticRegressionProjectPayload {
  return {
    currentStage: 1,
    passedStages: [],
    drafts: {},
    draftRevisions: {},
    runSummaries: {
      s1: null,
      s2: null,
      s3: null,
      s4: null,
      s5: null,
      s6: null,
      s7: null,
    },
    ...overrides,
  };
}

function passResult(stageIndex: number, passedStages: number[]): LogisticRegressionJudgeResult {
  return {
    passed: true,
    score: 1,
    total: 1,
    submissionId: `sub-${stageIndex}`,
    currentStage: Math.min(7, Math.max(...passedStages, stageIndex)),
    passedStages,
    testSummary: {
      parts: [{ id: "ok", label: "达标", ok: true, detail: null }],
      detail: "这一关过了。",
    },
  };
}

function stubFetch(
  project: LogisticRegressionProjectPayload,
  onJudge: (body: { stageIndex: number; draft: unknown }) => Promise<Response> | Response,
) {
  const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (url.includes("/judge")) {
      const parsed = init?.body ? JSON.parse(String(init.body)) : {};
      return onJudge(parsed);
    }
    if (url.includes("/draft")) return json({ applied: true, revision: 4 });
    if (url.includes("/project")) return json(project);
    if (url.includes("/api/labs")) {
      return json({ labs: [{ id: "logistic-regression", visible: true }] });
    }
    return json({});
  });
  vi.stubGlobal("fetch", fetchSpy);
  return fetchSpy;
}

function judgeBodies(fetchSpy: ReturnType<typeof stubFetch>) {
  return fetchSpy.mock.calls
    .filter(([input]) => String(input).includes("/judge"))
    .map(([, init]) => JSON.parse(String(init?.body)));
}

/** The stage intro card covers the workspace until the student dismisses it. */
function closeIntro() {
  const dialog = screen.queryByRole("dialog");
  if (!dialog) return;
  fireEvent.click(within(dialog).getByRole("button", { name: /开始本关|再过一遍/ }));
  flush();
}

describe("LogisticRegressionLabPage", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("opens stage 1 on the phone stage with an intro card and a locked rail", async () => {
    stubFetch(makeProject(), () => json({}));
    await renderAppAt("/classes/c1/labs/logistic-regression", { auth: studentAuthState });

    await screen.findByRole("heading", { name: "逻辑回归 - 先当黑客，骗过老规则" });
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText("这关要做的")).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "开始本关" })).toBeInTheDocument();

    // Esc dismisses it, and the dock's 「目标」 button brings the same copy back.
    fireEvent.keyDown(dialog, { key: "Escape" });
    flush();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "目标" }));
    flush();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    closeIntro();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    // The dock only mounts once the project payload lands, so wait for it.
    expect(await screen.findByRole("list", { name: "老拦截器的黑名单词" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "短信列表" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /接管拦截器/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "提交第 1 关判定" })).toBeEnabled();
    const textarea = screen.getByRole("textbox", { name: /改写第 1 条广告/ });
    expect((textarea as HTMLTextAreaElement).value).toBe(HACK_TARGETS[0].original);
  });

  it("judges the rewritten adverts and unlocks the defender stage", async () => {
    const fetchSpy = stubFetch(makeProject(), () => json(passResult(1, [1])));
    await renderAppAt("/classes/c1/labs/logistic-regression", { auth: teacherAuthState });

    await screen.findByRole("heading", { name: "逻辑回归 - 先当黑客，骗过老规则" });
    closeIntro();

    const first = await screen.findByRole("textbox", { name: /改写第 1 条广告/ });
    const second = screen.getByRole("textbox", { name: /改写第 2 条广告/ });
    fireEvent.input(first, { target: { value: "限时名额开抢了，老客户专享优惠" } });
    flush();
    fireEvent.input(second, { target: { value: "恭喜您被选中，专属折扣等你领取" } });
    flush();

    expect(screen.getAllByText(/混进收件箱|老规则没认出来/).length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "提交第 1 关判定" }));
    await screen.findByText("通过本关判定");

    const body = judgeBodies(fetchSpy)[0];
    expect(body.stageIndex).toBe(1);
    expect(body.draft.variants[HACK_TARGETS[0].id]).toBe("限时名额开抢了，老客户专享优惠");
    expect(screen.getByRole("button", { name: /接管拦截器/ })).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: /进入下一关/ }));
    flush();
    await screen.findByRole("heading", { name: "逻辑回归 - 接管拦截器，手调词权" });
  });

  it("shows the six defender messages and lets the phone pick which one to inspect", async () => {
    stubFetch(makeProject({ currentStage: 2, passedStages: [1] }), () => json({}));
    await renderAppAt("/classes/c1/labs/logistic-regression?stage=2", {
      auth: teacherAuthState,
    });

    await screen.findByRole("heading", { name: "逻辑回归 - 接管拦截器，手调词权" });
    closeIntro();

    const list = await screen.findByRole("list", { name: "短信列表" });
    const items = within(list).getAllByRole("button");
    expect(items).toHaveLength(6);
    expect(
      within(screen.getByRole("list", { name: "六条短信的分类账本" })).getAllByRole("listitem"),
    ).toHaveLength(6);

    fireEvent.click(items[3]);
    flush();
    expect(items[3]).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("当前选中的短信拆解")).toBeInTheDocument();
  });

  it("keeps training live in the dock and submits the settled learning rate", async () => {
    const fetchSpy = stubFetch(makeProject({ currentStage: 3, passedStages: [1, 2] }), () =>
      json(passResult(3, [1, 2, 3])),
    );
    await renderAppAt("/classes/c1/labs/logistic-regression?stage=3", {
      auth: teacherAuthState,
    });

    await screen.findByRole("heading", { name: "逻辑回归 - 让机器自己学" });
    closeIntro();

    fireEvent.click(await screen.findByRole("radio", { name: /适中/ }));
    flush();
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "正在重新计算…" })).not.toBeInTheDocument(),
    );
    expect(screen.getByText(/机器自己学到的红黑榜/)).toBeInTheDocument();
    expect(screen.getByLabelText("训练前后验证短信表现对比")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "提交第 3 关判定" }));
    await screen.findByText("通过本关判定");
    const body = judgeBodies(fetchSpy)[0];
    expect(body.stageIndex).toBe(3);
    expect(body.draft.eta).toBeCloseTo(0.1, 4);
    expect(body.draft.epochs).toBe(12);
  });

  it("lets the red team prefill both messages and submit them", async () => {
    const fetchSpy = stubFetch(
      makeProject({
        currentStage: 4,
        passedStages: [1, 2, 3],
        trainedSettings: { eta: 0.1, epochs: 12 },
      }),
      () => json(passResult(4, [1, 2, 3, 4])),
    );
    await renderAppAt("/classes/c1/labs/logistic-regression?stage=4", {
      auth: teacherAuthState,
    });

    await screen.findByRole("heading", { name: "逻辑回归 - 回头攻破自己的模型" });
    closeIntro();

    const presetButtons = await screen.findAllByRole("button", { name: /给我一个起点/ });
    expect(presetButtons).toHaveLength(2);
    // One click per turn: each preset reads the other field's current text.
    for (const button of presetButtons) {
      fireEvent.click(button);
      flush();
    }

    const spamBox = screen.getByRole("textbox", { name: "写一条广告短信" }) as HTMLTextAreaElement;
    const hamBox = screen.getByRole("textbox", { name: "写一条正常短信" }) as HTMLTextAreaElement;
    expect(spamBox.value.length).toBeGreaterThan(0);
    expect(hamBox.value.length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "提交第 4 关判定" }));
    await screen.findByText("通过本关判定");
    const body = judgeBodies(fetchSpy)[0];
    expect(body.stageIndex).toBe(4);
    expect(body.draft.spam).toBe(spamBox.value);
    expect(body.draft.ham).toBe(hamBox.value);
  });

  it("unlocks the three derivation levels one at a time and keeps later formulas hidden", async () => {
    const fetchSpy = stubFetch(
      makeProject({
        currentStage: 5,
        passedStages: [1, 2, 3, 4],
        trainedSettings: { eta: 0.1, epochs: 12 },
      }),
      ({ stageIndex }) =>
        json(
          passResult(
            stageIndex,
            Array.from({ length: stageIndex }, (_, index) => index + 1),
          ),
        ),
    );
    await renderAppAt("/classes/c1/labs/logistic-regression?stage=5", {
      auth: teacherAuthState,
    });

    const solveStep = (step: (typeof LIKELIHOOD_STEPS)[number]) => {
      const group = screen.getByRole("group", { name: step.eyebrow });
      const cards = within(group)
        .getAllByRole("button")
        .filter((button) => button.hasAttribute("aria-pressed"));
      expect(cards).toHaveLength(3);
      const correctIndex = step.options.findIndex((option) => option.id === step.correct);
      fireEvent.click(cards[correctIndex]);
      flush();
    };

    await screen.findByRole("heading", { name: "逻辑回归 - Bonus 1 · 猜对的概率" });
    closeIntro();
    expect(screen.queryByText(/链式法则/)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "提交第 5 关判定" })).toBeDisabled();
    const reasoning = screen
      .getByRole("heading", { name: "标签只有两种，猜对概率先写成两段" })
      .closest(".lr-bonus-reasoning");
    expect(reasoning).not.toBeNull();
    expect(reasoning!.querySelectorAll("math").length).toBeGreaterThanOrEqual(2);
    expect(reasoning!.querySelector(".katex-error")).toBeNull();
    const branchBoard = reasoning!.querySelector(".lr-bonus-branch-board");
    expect(branchBoard?.querySelector("annotation")).toHaveTextContent("P_i=p_i");
    fireEvent.click(screen.getByRole("radio", { name: "y = 0（正常短信）" }));
    flush();
    expect(branchBoard?.querySelector("annotation")).toHaveTextContent("P_i=1-p_i");

    for (const step of LIKELIHOOD_STEPS) solveStep(step);
    expect(screen.getByText("似然已经搭好")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "提交第 5 关判定" }));
    await screen.findByText("通过本关判定");
    fireEvent.click(screen.getByRole("button", { name: /进入下一关/ }));
    closeIntro();

    await screen.findByRole("heading", { name: "逻辑回归 - Bonus 2 · 连乘变连加" });
    expect(screen.queryByRole("button", { name: /链式法则/ })).not.toBeInTheDocument();
    for (const step of LOGARITHM_STEPS) solveStep(step);
    expect(screen.getByText("交叉熵已经出现")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "提交第 6 关判定" }));
    await screen.findByText("通过本关判定");
    fireEvent.click(screen.getByRole("button", { name: /进入下一关/ }));
    closeIntro();

    await screen.findByRole("heading", { name: "逻辑回归 - Bonus 3 · 链式法则" });
    const chainRailHeading = screen.getByText("三节车厢");
    const reference = screen.getByRole("button", { name: /速查.*求导规则.*链式法则/ });
    expect(
      reference.compareDocumentPosition(chainRailHeading) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    const referenceChevron = reference.querySelector(".disclosure-chevron");
    expect(referenceChevron).toHaveAttribute("data-open", "false");
    fireEvent.click(reference);
    flush();
    expect(referenceChevron).toHaveAttribute("data-open", "true");
    expect(screen.getByText("三层变化，串起来相乘")).toBeInTheDocument();
    const referencePanel = reference.closest(".lr-bonus-reference");
    expect(referencePanel?.querySelectorAll(".lr-bonus-rule")).toHaveLength(8);
    expect(referencePanel?.querySelector(".katex-error")).toBeNull();
    expect(screen.getByText("偏导记号 ∂ 读作 partial")).toBeInTheDocument();
    expect(screen.getByText(/与普通求导完全一样/)).toBeInTheDocument();

    const given = screen.getByLabelText("损失原式");
    expect(given.querySelector("math")).not.toBeNull();
    expect(given.querySelector(".katex-error")).toBeNull();

    solveStep(CHAIN_RULE_STEPS[0]);
    const chainRuleGiven = screen.getByLabelText("复合函数与链式法则");
    expect(chainRuleGiven.querySelector("math")).not.toBeNull();
    expect(chainRuleGiven.querySelector(".katex-error")).toBeNull();
    expect(chainRuleGiven).toHaveTextContent("g'(f(z))");
    expect(chainRuleGiven).toHaveTextContent("f'(z)");
    expect(within(chainRuleGiven.parentElement!).queryByText("p(1-p)")).not.toBeInTheDocument();
    solveStep(CHAIN_RULE_STEPS[1]);
    solveStep(CHAIN_RULE_STEPS[2]);
    expect(screen.getByRole("button", { name: /约分抵消/ })).toBeEnabled();
    fireEvent.click(screen.getByRole("button", { name: /约分抵消/ }));
    flush();
    expect(screen.getByText(/w\[j\] -= eta \* \(p - y\) \* x\[j\]/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "提交第 7 关判定" }));
    await screen.findByText("通过本关判定");
    const bodies = judgeBodies(fetchSpy);
    expect(bodies.map((body) => body.stageIndex)).toEqual([5, 6, 7]);
    for (const step of LIKELIHOOD_STEPS) expect(bodies[0].draft[step.id]).toBe(step.correct);
    for (const step of LOGARITHM_STEPS) expect(bodies[1].draft[step.id]).toBe(step.correct);
    for (const step of CHAIN_RULE_STEPS) expect(bodies[2].draft[step.id]).toBe(step.correct);
    expect(bodies[2].draft.cancelled).toBe(true);
  });

  it("falls back to the first stage when a locked stage is requested", async () => {
    stubFetch(makeProject({ currentStage: 1, passedStages: [] }), () => json({}));
    await renderAppAt("/classes/c1/labs/logistic-regression?stage=4", {
      auth: teacherAuthState,
    });
    await screen.findByRole("heading", { name: "逻辑回归 - 先当黑客，骗过老规则" });
    expect(LOGISTIC_REGRESSION_STAGES[0].index).toBe(1);
  });
});
