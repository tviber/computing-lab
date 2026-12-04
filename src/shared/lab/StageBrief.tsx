import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { HintDisclosure } from "../ui/HintDisclosure";
import { StageTask } from "./StageTask";

export type StageBriefProps = {
  task: JSX.Element;
  mission?: JSX.Element;
  description?: JSX.Element;
  judgeNote?: JSX.Element;
  hints?: readonly JSX.Element[];
  takeaway?: JSX.Element;
  passed?: boolean;

  attempts?: number;

  onHintOpen?: (level: number) => void;

  children?: JSX.Element;

  footer?: JSX.Element;
  taskTitle?: string;
  judgeNoteTitle?: string;
  takeawayTitle?: string;
  class?: string;
};

export function StageBrief(props: StageBriefProps) {
  const hintCount = () => props.hints?.length ?? 0;

  const visibleHints = () => {
    const hints = props.hints ?? [];
    if (props.passed || props.attempts === undefined) return hints;
    const unlocked = Math.min(hints.length, 1 + Math.max(0, props.attempts));
    return hints.slice(0, unlocked);
  };
  const lockedHints = () => {
    if (props.passed || props.attempts === undefined) return 0;
    return Math.max(0, hintCount() - visibleHints().length);
  };

  return (
    <section class={`stage-brief${props.class ? ` ${props.class}` : ""}`}>
      <StageTask title={props.taskTitle}>{props.task}</StageTask>
      <Show when={props.mission}>{(mission) => <p>{mission()}</p>}</Show>
      <Show when={props.description}>{(description) => <p>{description()}</p>}</Show>
      {props.children}
      <Show when={props.judgeNote}>
        {(note) => (
          <p class="submit-note">
            {props.judgeNoteTitle ?? "过关条件"}：{note()}
          </p>
        )}
      </Show>
      <Show when={hintCount() > 0}>
        <div class="stage-brief-hints">
          <For each={visibleHints()}>
            {(hint, index) => (
              <HintDisclosure
                onOpenChange={(open) => {
                  if (open) props.onHintOpen?.(index() + 1);
                }}
              >
                {hint}
              </HintDisclosure>
            )}
          </For>
          <Show when={lockedHints() > 0}>
            <p class="stage-brief-hints-note">还有 {lockedHints()} 条提示，提交判定后逐条解锁。</p>
          </Show>
        </div>
      </Show>
      <Show when={props.passed && props.takeaway}>
        {(takeaway) => (
          <p class="stage-takeaway">
            {props.takeawayTitle ?? "本关收获"}：{takeaway()}
          </p>
        )}
      </Show>
      {props.footer}
    </section>
  );
}
