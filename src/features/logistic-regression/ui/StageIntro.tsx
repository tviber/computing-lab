import { Button } from "@ui-sdk/solid/button";
import { Show } from "solid-js";
import { MathText } from "../../../shared/ui/MathFormula";
import type { LogisticRegressionStageDef } from "../domain/stages.ts";

/**
 * The 3-second "what am I doing here" card that covers the stage on entry.
 * It replaces the old wall of textbook prose; the same copy is reachable from
 * the dock's 「目标」 button.
 */
export function StageIntro(props: {
  stage: LogisticRegressionStageDef;
  open: boolean;
  passed: boolean;
  onStart: () => void;
}) {
  return (
    <Show when={props.open}>
      <div
        aria-labelledby={`lr-intro-title-${props.stage.index}`}
        aria-modal="true"
        class="lr-intro"
        onKeyDown={(event) => {
          if (event.key === "Escape") props.onStart();
        }}
        role="dialog"
      >
        <div class="lr-intro-card">
          <p class="eyebrow">
            {props.stage.optional
              ? `选做挑战 ${props.stage.index - 4} / 3`
              : `第 ${props.stage.index} 关`}{" "}
            · {props.stage.englishTitle}
          </p>
          <h3 id={`lr-intro-title-${props.stage.index}`}>{props.stage.title}</h3>
          <p class="lr-intro-kicker">
            <MathText>{props.stage.kicker}</MathText>
          </p>
          <div class="lr-intro-task">
            <strong>这关要做的</strong>
            <p>
              <MathText>{props.stage.task}</MathText>
            </p>
          </div>
          <div class="lr-intro-actions">
            <Button
              autofocus
              class="button button-primary"
              onClick={() => props.onStart()}
              type="button"
            >
              {props.passed ? "再过一遍" : "开始本关"}
            </Button>
            <span class="lr-intro-hint">按 Esc 也能关掉</span>
          </div>
        </div>
      </div>
    </Show>
  );
}
