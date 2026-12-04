import type { JSX } from "@solidjs/web";
import { Button } from "@ui-sdk/solid/button";
import { createMemo, For, Match, Show, Switch } from "solid-js";
import { Disclosure } from "../ui/Disclosure";
import { Icon } from "../ui/Icon";

export type StageRailItem = {
  index: number;
  id: string;
  title: string;

  englishTitle?: string;
  optional?: boolean;
};

export function StageLink(props: {
  title: JSX.Element;
  subtitle?: JSX.Element;
  active: boolean;
  passed: boolean;
  unlocked: boolean;

  optional?: boolean;
  onSelect: () => void;
}) {
  return (
    <Button
      aria-current={props.active ? "step" : undefined}
      class={`lab-stage-link${props.optional ? " is-optional" : ""}${props.active ? " is-active" : ""}${props.passed ? " is-passed" : ""}`}
      disabled={!props.unlocked}
      onClick={() => props.onSelect()}
      type="button"
    >
      <span class="lab-stage-titles">
        <strong>{props.title}</strong>
        <Show when={props.subtitle}>
          <span>{props.subtitle}</span>
        </Show>
      </span>
      <span aria-hidden="true" class="lab-stage-mark">
        <Switch fallback={<Icon name="lock" size={12} />}>
          <Match when={props.passed}>
            <Icon name="check" size={13} />
          </Match>
          <Match when={props.unlocked}>
            <Icon name="circle" size={11} />
          </Match>
        </Switch>
      </span>
    </Button>
  );
}

export function OptionalChallengeGroup(props: {
  passedCount?: number;
  totalCount?: number;
  open: boolean;
  note?: JSX.Element;
  class?: string;
  children: JSX.Element;
}) {
  return (
    <Disclosure
      chevronSize={12}
      class={
        props.class
          ? `stage-branch optional-challenge-group ${props.class}`
          : "stage-branch optional-challenge-group"
      }
      open={props.open}
      summary={
        <>
          <span>选做挑战</span>
          <Show when={props.totalCount !== undefined}>
            <span class="stage-branch-progress">
              {props.passedCount} / {props.totalCount}
            </span>
          </Show>
        </>
      }
      summaryClass="stage-branch-summary"
    >
      <Show when={props.note}>{props.note}</Show>
      <ol class="stage-list stage-branch-list">{props.children}</ol>
    </Disclosure>
  );
}

export function StageRail(props: {

  label: string;
  stages: StageRailItem[];
  unlocked: (stage: StageRailItem) => boolean;
  passedStages: readonly number[];
  stageIndex: number;
  onSelect: (index: number) => void;
  /** Extra challenge entries that don't count toward stage progress. */
  optionalActivities?: JSX.Element;
}) {
  const coreStages = createMemo(() => props.stages.filter((stage) => !stage.optional));
  const optionalStages = createMemo(() => props.stages.filter((stage) => stage.optional));
  const optionalPassed = createMemo(
    () => optionalStages().filter((stage) => props.passedStages.includes(stage.index)).length,
  );
  const optionalActive = createMemo(() =>
    optionalStages().some((stage) => stage.index === props.stageIndex),
  );

  return (
    <aside aria-label="关卡进度" class="lab-rail">
      <p class="eyebrow">{props.label}</p>
      <ol>
        <For each={coreStages()}>
          {(stage) => (
            <li>
              <StageLink
                active={stage.index === props.stageIndex}
                onSelect={() => props.onSelect(stage.index)}
                passed={props.passedStages.includes(stage.index)}
                subtitle={stage.englishTitle}
                title={stage.title}
                unlocked={props.unlocked(stage)}
              />
            </li>
          )}
        </For>
        <Show when={optionalStages().length > 0 || props.optionalActivities}>
          <li class="stage-branch-item">
            <OptionalChallengeGroup
              open={optionalActive()}
              passedCount={optionalPassed()}
              totalCount={optionalStages().length || undefined}
            >
              <For each={optionalStages()}>
                {(stage) => (
                  <li>
                    <StageLink
                      active={stage.index === props.stageIndex}
                      onSelect={() => props.onSelect(stage.index)}
                      optional
                      passed={props.passedStages.includes(stage.index)}
                      subtitle={stage.englishTitle}
                      title={stage.title}
                      unlocked={props.unlocked(stage)}
                    />
                  </li>
                )}
              </For>
              {props.optionalActivities}
            </OptionalChallengeGroup>
          </li>
        </Show>
      </ol>
    </aside>
  );
}
