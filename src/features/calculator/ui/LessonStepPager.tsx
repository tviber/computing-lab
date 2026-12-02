import { Button } from "@ui-sdk/solid/button";
import { For, Show } from "solid-js";
import { Icon } from "../../../shared/ui/Icon";
import type { StageLessonStep } from "../domain/stages";

type LessonStepPagerProps = {
  steps: readonly StageLessonStep[];
  stepIndex: number;
  unlockedStepLimit: number;
  isComplete: (step: StageLessonStep) => boolean;
  onSelect: (stepIndex: number) => void;
};

/**
 * Page switcher for a multi-page lesson that still occupies one rail stage.
 * The prev/next buttons are the primary control; the numbered track gives a
 * quick overview, and later pages unlock as each page's tests pass.
 */
export function LessonStepPager(props: LessonStepPagerProps) {
  const lastIndex = () => props.steps.length - 1;

  return (
    <section aria-label="基本操作分页" class="calculator-pager">
      <header class="calculator-pager-head">
        <p class="eyebrow">基本操作</p>
        <span class="calculator-pager-count">
          第 {props.stepIndex + 1} 页 / 共 {props.steps.length} 页
        </span>
      </header>

      <div class="calculator-pager-controls">
        <Button
          class="button button-secondary calculator-pager-nav"
          disabled={props.stepIndex <= 0}
          onClick={() => props.onSelect(props.stepIndex - 1)}
          type="button"
        >
          <Icon name="chevron-left" size={14} />
          <span class="calculator-pager-nav-label">上一页</span>
        </Button>

        <ol class="calculator-pager-steps">
          <For each={props.steps}>
            {(step, index) => {
              const active = () => index() === props.stepIndex;
              const complete = () => props.isComplete(step);
              const locked = () => index() > props.unlockedStepLimit;
              return (
                <li>
                  <Button
                    aria-current={active() ? "step" : undefined}
                    aria-label={`第 ${index() + 1} 页：${step.title}${locked() ? "（未解锁）" : ""}`}
                    class={`calculator-pager-step${active() ? " is-active" : ""}${complete() ? " is-complete" : ""}`}
                    disabled={locked()}
                    onClick={() => props.onSelect(index())}
                    type="button"
                  >
                    <span aria-hidden="true" class="calculator-pager-step-mark">
                      <Show
                        fallback={
                          <Show fallback={index() + 1} when={complete()}>
                            <Icon name="check" size={12} />
                          </Show>
                        }
                        when={locked()}
                      >
                        <Icon name="lock" size={10} />
                      </Show>
                    </span>
                    <span class="calculator-pager-step-title">{step.title}</span>
                  </Button>
                </li>
              );
            }}
          </For>
        </ol>

        <Button
          class="button button-secondary calculator-pager-nav"
          disabled={props.stepIndex >= lastIndex() || props.stepIndex >= props.unlockedStepLimit}
          onClick={() => props.onSelect(props.stepIndex + 1)}
          type="button"
        >
          <span class="calculator-pager-nav-label">下一页</span>
          <Icon name="chevron-right" size={14} />
        </Button>
      </div>

      <p class="calculator-pager-note">
        每页运行测试通过后解锁下一页；{props.steps.length} 页都通过后再提交本关。
      </p>
    </section>
  );
}
