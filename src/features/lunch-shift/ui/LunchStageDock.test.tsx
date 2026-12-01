import { fireEvent, render, screen } from "@solidjs/testing-library";
import { expect, it, vi } from "vitest";
import type { LunchLessonState } from "../lesson/state";
import { LUNCH_STAGES } from "../domain/stages";
import { LunchStageDock } from "./LunchStageDock";

const STATE: LunchLessonState = {
  stageIndex: 1,
  currentStage: 1,
  passedStages: [],
  freeNavigation: false,
  drafts: { 1: { actions: [] } },
  conflictedLocalDrafts: {},
  draftRevisions: {},
  judgeOutcome: null,
  runSummaries: {
    manual: null,
    intake: null,
    queue: null,
    final: null,
    compensate: null,
  },
  aiOrders: null,
  saveStatusByStage: {},
  unresolvedSyncConflicts: {},
  message: null,
};

it("renders the current stage brief and exposes the dock collapse action", () => {
  const collapse = vi.fn();
  render(() => (
    <LunchStageDock
      attemptsOf={() => 0}
      compensationOrders={() => []}
      compensationReady={() => false}
      compensateDraft={{ code: "", compensate: null }}
      dispatch={() => {}}
      finalDraft={{ assignCode: "", assignment: null, queueCode: "", priority: null }}
      finalReplay={{ report: {} as never, state: {} as never }}
      highlighted={false}
      intakeDraft={{ code: "", assignment: null }}
      loadError={null}
      manualDraft={{ actions: [] }}
      manualReport={null}
      onCollapse={collapse}
      outcomeForStage={() => null}
      passedStages={[]}
      projectLoaded
      queueDraft={{ code: "", priority: null }}
      recordHint={() => {}}
      stage={LUNCH_STAGES[0]}
      stageFiveReport={null}
      stageIndex={1}
      state={STATE}
      submitError={null}
      submitJudge={() => {}}
      submitting={false}
      summaryFor={() => null}
    />
  ));

  expect(screen.getByText("午市开火")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "提交本关" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "收起右栏，先看舞台" }));
  expect(collapse).toHaveBeenCalledOnce();
});
