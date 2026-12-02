/**
 * 《极限传图》 — one page, five stages, one draft.
 *
 * The page owns nothing but wiring: a reducer for the drafts, the shared session
 * hook for autosave/conflict/reset, and the five panels. Every stage submits pure
 * data; the verdict comes back from the server (or the showcase judge in the
 * browser demo) and is rendered by the same `VerdictPanel`.
 */

import { useSearchParams } from "@solidjs/router";
import { Button } from "@ui-sdk/solid/button";
import { createEffect, createMemo, createSignal, Show, untrack } from "solid-js";
import { createReducer } from "../../../shared/lab/createReducer";
import { LabPageShell } from "../../../shared/lab/LabPageShell";
import { labMetadata, labStageTitle } from "../../../shared/lab/labMetadata";
import { useLabRuntime } from "../../../shared/lab/runtime";
import { StageBrief } from "../../../shared/lab/StageBrief";
import { StageRail } from "../../../shared/lab/StageRail";
import { LabSaveIndicator, useLabSession } from "../../../shared/lab/useLabSession";
import { AppPageLayout } from "../../../shared/layout/AppTopbar";
import { DismissibleAlert } from "../../../shared/ui/DismissibleAlert";
import { MathText } from "../../../shared/ui/MathFormula";
import { bitmaskToBase64 } from "../domain/bits.ts";
import { officialBadge } from "../domain/fixtures.ts";
import { nnTable } from "../domain/quantize.ts";
import { badgeToMask } from "../domain/badge.ts";
import type { ImageCodingJudgeResult, ImageCodingSubmission } from "../domain/protocol.ts";
import { IMAGE_CODING_STAGES } from "../domain/stages.ts";
import {
  codingScenarioActions,
  encodeCodingScenario,
  parseCodingScenario,
} from "../lesson/scenario.ts";
import {
  boardMaskOf,
  createImageCodingLessonState,
  draftOf,
  isStageUnlocked,
  stageOf,
  transitionImageCodingLesson,
  type ImageCodingLessonAction,
  type ImageCodingLessonState,
  type StageDraft,
} from "../lesson/state.ts";
import { BitBudgetPanel } from "./BitBudgetPanel.tsx";
import { ColorTerritoryPanel } from "./ColorTerritoryPanel.tsx";
import { ForgeBoardPanel, forgeShortfall } from "./ForgeBoardPanel.tsx";
import { MapHackPanel } from "./MapHackPanel.tsx";
import { NightWatchPanel } from "./NightWatchPanel.tsx";
import { VerdictPanel } from "./VerdictPanel.tsx";
import "./imageCoding.css";

export function ImageCodingLabPage() {
  const [searchParams] = useSearchParams();
  const runtime = useLabRuntime();
  const isStaff = () => runtime.freeNavigation;
  const [state, dispatch] = createReducer(
    transitionImageCodingLesson,
    createImageCodingLessonState(
      1,
      untrack(() => isStaff()),
    ),
  );
  const [submitError, setSubmitError] = createSignal<string | null>(null);
  let scenarioApplied = false;

  const stage = createMemo(() => stageOf(state()));
  const draft = createMemo(() => draftOf(state()));

  const session = useLabSession<
    StageDraft,
    Record<never, never>,
    ImageCodingLessonAction,
    ImageCodingLessonState
  >(() => ({
    scopeId: () => runtime.scopeId,
    ready: () => runtime.ready,
    labId: "image-coding",
    state,
    dispatch,
    dispatchSession: dispatch,
    draftOf: (stageIndex) => draftOf(state(), stageIndex),
    onResetSuccess: () => setSubmitError(null),
    toAction: (proj, meta) => ({
      type: "load-project",
      currentStage: proj.currentStage,
      passedStages: proj.passedStages,
      draftRevisions: proj.draftRevisions,
      drafts: Object.fromEntries(
        Object.entries(proj.drafts ?? {}).map(([key, value]) => [Number(key), value]),
      ),
      freeNavigation: proj.staffFreeNavigation ?? isStaff(),
      isReset: meta?.isReset,
    }),
  }));
  const { project } = session;

  createEffect(
    () => project.projectLoaded,
    (loaded) => {
      if (scenarioApplied || !loaded) return;
      scenarioApplied = true;
      const scenario = parseCodingScenario(untrack(() => ({ ...searchParams })));
      codingScenarioActions(untrack(state), scenario).forEach((action) => dispatch(action));
    },
  );

  const board = createMemo(() => boardMaskOf(draft()));

  /**
   * Stage 2 will not let the student submit artwork that is still (almost) the
   * official one: the whole point is that it must differ by at least
   * `editRequired` cells. The judge keeps its own rule; this only stops an
   * obviously doomed submission from costing a round trip.
   */
  const shortOfForge = createMemo(() => {
    const current = stage();
    if (current?.mode !== "forge") return 0;
    return forgeShortfall(current, board());
  });

  /** The submission body for the current stage, or a message saying what is missing. */
  const submission = createMemo<{ body: ImageCodingSubmission } | { missing: string } | null>(
    () => {
      const current = stage();
      if (!current) return null;
      const values = draft();
      switch (current.mode) {
        case "sampling":
          return values.n === null
            ? { missing: "先选一个正方形边长 n。" }
            : {
                body: { stageIndex: 1, n: values.n },
              };
        case "forge": {
          const encoded = values.board || bitmaskToBase64(badgeToMask(officialBadge()));
          return {
            body: {
              stageIndex: 2,
              board: { width: 16, height: 16, b64: encoded },
            },
          };
        }
        case "pick":
          return values.toners.length === 0
            ? { missing: "至少选择一支墨粉。" }
            : { body: { stageIndex: 3, toners: values.toners } };
        case "free":
          return {
            body: {
              stageIndex: 4,
              table: values.table ?? nnTable(current.fixedLoadout ?? []),
            },
          };
        case "budget":
          return values.width === null || values.height === null || values.bits === null
            ? { missing: "先把宽度、高度和色深都拨好。" }
            : {
                body: {
                  stageIndex: 5,
                  width: values.width,
                  height: values.height,
                  bits: values.bits,
                },
              };
        default:
          return null;
      }
    },
  );

  const bodyOf = (): ImageCodingSubmission | null => {
    const ready = submission();
    return ready && "body" in ready ? ready.body : null;
  };

  const missingOf = (): string | null => {
    const ready = submission();
    return ready && "missing" in ready ? ready.missing : null;
  };

  const onSubmit = async () => {
    const ready = bodyOf();
    if (!runtime.scopeId || !stage()) return;
    if (!ready) {
      const missing = missingOf();
      if (missing) dispatch({ type: "message", text: missing });
      return;
    }
    setSubmitError(null);
    // An edit clears the previous verdict in the reducer, so a late response can
    // never describe a draft that is no longer on screen.
    const response = await project.postJudge<ImageCodingJudgeResult>(ready);
    if (response.status === "applied") {
      dispatch({ type: "judge-result", outcome: response.outcome });
    } else if (response.status === "error") {
      setSubmitError(response.error);
    }
  };

  const submitting = () => project.submittingJudge || project.resetting;

  const shareSearch = createMemo(() => {
    const current = stage();
    if (!current || !isStaff()) return undefined;
    const values = draft();
    return encodeCodingScenario({
      stageIndex: current.index,
      n: values.n,
      width: values.width,
      height: values.height,
      bits: values.bits,
      toners: values.toners.length ? values.toners : null,
      table: values.table,
    });
  });

  return (
    <AppPageLayout
      class="coding-lab"
      topbar={<LabSaveIndicator controls={session.saveIndicator} />}
      topbarProps={{
        subtitle: stage()?.englishTitle,
        title: labStageTitle("image-coding", stage()?.title),
      }}
    >
      <LabPageShell
        collapsedLabel={stage() ? `第 ${stage()!.index} 关` : undefined}
        labId="image-coding"
        rail={
          <StageRail
            label={labMetadata["image-coding"].title}
            onSelect={(index) => dispatch({ type: "select-stage", stageIndex: index })}
            passedStages={state().passedStages}
            stageIndex={state().stageIndex}
            stages={[...IMAGE_CODING_STAGES]}
            unlocked={(item) => isStageUnlocked(state(), item.index)}
          />
        }
        resetControls={project.resetControls}
      >
        <Show keyed when={String(project.saveGeneration)}>
          {(_) => (
            <main aria-label="极限传图实验区" class="coding-workspace">
              <Show when={stage()}>
                {(current) => (
                  <StageBrief
                    description={<MathText>{current().description}</MathText>}
                    hints={[<MathText>{current().hint}</MathText>]}
                    judgeNote={<MathText>{current().judgeNote}</MathText>}
                    attempts={project.attemptsOf(current().index)}
                    onHintOpen={(level) => project.recordHint(current().index, level)}
                    passed={state().passedStages.includes(current().index)}
                    takeaway={<MathText>{current().takeaway}</MathText>}
                    task={<MathText>{current().mission}</MathText>}
                  />
                )}
              </Show>

              <Show when={state().message}>
                {(msg) => (
                  <DismissibleAlert onDismiss={() => dispatch({ type: "dismiss-message" })}>
                    {msg()}
                  </DismissibleAlert>
                )}
              </Show>
              <Show when={project.loadError ?? submitError()}>
                {(err) => (
                  <p class="test-error" role="alert">
                    {err()}
                  </p>
                )}
              </Show>

              <Show when={stage()}>
                {(current) => (
                  <>
                    <Show when={current().mode === "sampling"}>
                      <NightWatchPanel
                        n={draft().n}
                        onSelectPair={(key) => dispatch({ type: "select-pair", key })}
                        onSide={(n) => dispatch({ type: "set-side", n })}
                        selectedPairKey={state().selectedPairKey}
                        stage={current()}
                      />
                    </Show>

                    <Show when={current().mode === "forge"}>
                      <ForgeBoardPanel
                        board={board()}
                        onResetBoard={() => dispatch({ type: "reset-board" })}
                        onToggleCell={(x, y) =>
                          dispatch({
                            type: "paint-cell",
                            x,
                            y,
                            value: board().cells[y * 16 + x] === 1 ? 0 : 1,
                          })
                        }
                        stage={current()}
                      />
                    </Show>

                    <Show when={current().mode === "pick"}>
                      <ColorTerritoryPanel
                        onToggleToner={(index) => dispatch({ type: "toggle-toner", index })}
                        stage={current()}
                        toners={draft().toners}
                      />
                    </Show>

                    <Show when={current().mode === "free"}>
                      <MapHackPanel
                        onAssign={(sourceIndex, target) =>
                          dispatch({ type: "assign-override", sourceIndex, target })
                        }
                        stage={current()}
                        table={draft().table}
                      />
                    </Show>

                    <Show when={current().mode === "budget"}>
                      <BitBudgetPanel
                        bits={draft().bits}
                        height={draft().height}
                        onTransfer={(next) => dispatch({ type: "set-transfer", ...next })}
                        stage={current()}
                        width={draft().width}
                      />
                    </Show>

                    <div class="submit-row">
                      <Button
                        class="button button-primary"
                        disabled={submitting() || bodyOf() === null || shortOfForge() > 0}
                        onClick={() => void onSubmit()}
                        type="button"
                      >
                        {submitting() ? "判定中…" : "提交判定"}
                      </Button>
                      <span class="submit-note">
                        {missingOf() ??
                          (shortOfForge() > 0
                            ? `还差 ${shortOfForge()} 格才能上交`
                            : "判题题库共 16 张卡片图，其中 8 张未公开。")}
                      </span>
                      <Show when={shareSearch()}>
                        <span class="submit-note">教师可分享该状态。</span>
                      </Show>
                    </div>

                    <Show when={state().judgeOutcome}>
                      {(outcome) => <VerdictPanel mode={current().mode} outcome={outcome()} />}
                    </Show>
                  </>
                )}
              </Show>
            </main>
          )}
        </Show>
      </LabPageShell>
    </AppPageLayout>
  );
}
