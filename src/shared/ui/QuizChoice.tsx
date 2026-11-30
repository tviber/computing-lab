import type { JSX } from "@solidjs/web";
import { For, Show, createUniqueId } from "solid-js";
import { Icon } from "./Icon";
import "./quizChoice.css";

export type QuizChoiceOption<T extends string> = {
  value: T;
  label: JSX.Element;
  /** Stable accessible name when the visible label is rich formula markup. */
  ariaLabel?: string;
  /** Shown after selection, or when a revealed correct answer needs context. */
  note?: JSX.Element;
  disabled?: boolean;
};

export type QuizChoiceGroupProps<T extends string> = {
  /** Accessible name for the whole question. */
  label: string;
  /** Optional short line above the prompt, such as a step or topic label. */
  eyebrow?: JSX.Element;
  prompt: JSX.Element;
  options: readonly QuizChoiceOption<T>[];
  value: T | null;
  onSelect: (value: T) => void;
  columns?: 1 | 2 | 3;
  class?: string;
  optionClass?: string;
  disabled?: boolean;
  /** When both are supplied, cards can show correct / incorrect feedback. */
  correctValue?: T;
  reveal?: boolean;
  noteMode?: "selected" | "always";
  selectedLabel?: string;
  correctLabel?: string;
  incorrectLabel?: string;
};

type QuizChoiceResult = "correct" | "incorrect";

/**
 * Shared single-choice question with formula-capable cards. Lesson scoring and
 * answer semantics stay with the caller; this component only renders choices
 * and their selected/revealed state.
 */
export function QuizChoiceGroup<T extends string>(props: QuizChoiceGroupProps<T>) {
  const instanceId = createUniqueId();

  const selected = (option: QuizChoiceOption<T>) => props.value === option.value;
  const result = (option: QuizChoiceOption<T>): QuizChoiceResult | undefined => {
    if (!props.reveal || props.correctValue === undefined) return undefined;
    if (option.value === props.correctValue) return "correct";
    return selected(option) ? "incorrect" : undefined;
  };
  const showNote = (option: QuizChoiceOption<T>) => {
    if (!option.note) return false;
    if (props.noteMode === "always") return true;
    return selected(option) || result(option) === "correct";
  };
  const statusLabel = (option: QuizChoiceOption<T>) => {
    const state = result(option);
    if (state === "correct") return props.correctLabel ?? "正确";
    if (state === "incorrect") return props.incorrectLabel ?? "再试一次";
    return selected(option) ? (props.selectedLabel ?? "已选") : null;
  };

  return (
    <fieldset
      class={`quiz-choice-group${props.class ? ` ${props.class}` : ""}`}
      disabled={props.disabled}
    >
      <legend class="sr-only">{props.label}</legend>
      <div class="quiz-choice-heading">
        <Show when={props.eyebrow}>
          <span class="eyebrow">{props.eyebrow}</span>
        </Show>
        <span class="quiz-choice-prompt">{props.prompt}</span>
      </div>
      <div class="quiz-choice-options" data-columns={props.columns ?? 3}>
        <For each={props.options}>
          {(option, index) => {
            const noteId = () => `${instanceId}-${option.value}-note`;
            const status = () => statusLabel(option);
            return (
              <button
                aria-label={option.ariaLabel}
                aria-describedby={showNote(option) ? noteId() : undefined}
                aria-pressed={selected(option) ? "true" : "false"}
                class={`quiz-choice-card${props.optionClass ? ` ${props.optionClass}` : ""}`}
                data-result={result(option)}
                disabled={props.disabled || option.disabled}
                onClick={() => props.onSelect(option.value)}
                type="button"
              >
                <span class="quiz-choice-topline">
                  <span aria-hidden="true" class="quiz-choice-index">
                    {String.fromCharCode(65 + index())}
                  </span>
                  <Show when={status()}>
                    {(label) => (
                      <span class="quiz-choice-status">
                        <Show when={result(option) === "correct"}>
                          <Icon name="check" size={12} />
                        </Show>
                        <Show when={result(option) === "incorrect"}>
                          <Icon name="x" size={11} />
                        </Show>
                        {label()}
                      </span>
                    )}
                  </Show>
                </span>
                <span class="quiz-choice-label">{option.label}</span>
                <Show when={showNote(option) ? option.note : undefined}>
                  {(note) => (
                    <span class="quiz-choice-note" id={noteId()}>
                      {note()}
                    </span>
                  )}
                </Show>
              </button>
            );
          }}
        </For>
      </div>
    </fieldset>
  );
}

/** Compact, non-interactive progress indicator for a multi-question exercise. */
export function QuizProgress(props: {
  solved: number;
  total: number;
  label?: string;
  class?: string;
}) {
  const safeTotal = () => Math.max(0, Math.round(props.total));
  const safeSolved = () => Math.max(0, Math.min(safeTotal(), Math.round(props.solved)));
  const label = () => props.label ?? "完成进度";

  return (
    <div
      aria-label={`${label()} ${safeSolved()} / ${safeTotal()}`}
      class={`quiz-progress${props.class ? ` ${props.class}` : ""}`}
      role="status"
    >
      <span class="quiz-progress-label">{label()}</span>
      <span aria-hidden="true" class="quiz-progress-dots">
        <For each={Array.from({ length: safeTotal() })}>
          {(_, index) => (
            <span
              class="quiz-progress-dot"
              data-state={
                index() < safeSolved() ? "solved" : index() === safeSolved() ? "current" : undefined
              }
            />
          )}
        </For>
      </span>
      <span class="quiz-progress-count">
        <strong>{safeSolved()}</strong>
        <span> / {safeTotal()}</span>
      </span>
    </div>
  );
}
