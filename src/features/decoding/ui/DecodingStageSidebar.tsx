import type { LabResetControlsProps } from "../../../shared/lab/LabPageShell";
import { LabProgressTools } from "../../../shared/lab/LabPageShell";
import { Icon } from "../../../shared/ui/Icon";
import { For, Show } from "solid-js";
import type { DecodingLabViewModel } from "../controller/viewModel.ts";

export function DecodingStageSidebar(props: {
  model: DecodingLabViewModel;
  collapsed: boolean;
  onToggle: () => void;
  onSelect: (stageIndex: number) => void;
  resetControls?: LabResetControlsProps;
}) {
  const entries = () => props.model.rail.core;
  const passedCount = () => props.model.rail.corePassed;
  const total = () => props.model.rail.coreTotal;
  const complete = () => total() > 0 && passedCount() === total();
  const evidenceFor = (stageIndex: number) =>
    props.model.evidence.find((item) => item.stageIndex === stageIndex);

  return (
    <Show
      fallback={
        <aside aria-label="取证关卡栏" class="decoding-sidebar is-collapsed">
          <button
            aria-expanded="false"
            aria-label="展开关卡栏"
            class="decoding-sidebar__toggle"
            onClick={props.onToggle}
            title="展开关卡栏"
            type="button"
          >
            <Icon name="panel-left-open" size={19} />
          </button>
          <span class="decoding-sidebar__rail-label">E–01</span>
          <ol class="decoding-sidebar__rail-list">
            <For each={entries()}>
              {(entry) => {
                const item = () => entry.stage;
                return (
                  <li>
                    <button
                      aria-current={item().active ? "step" : undefined}
                      aria-label={`第 ${item().index} 关 · ${item().title}`}
                      class={item().passed ? "is-passed" : item().active ? "is-active" : undefined}
                      disabled={!item().unlocked}
                      onClick={() => props.onSelect(item().index)}
                      title={item().title}
                      type="button"
                    >
                      <span>{String(item().index).padStart(2, "0")}</span>
                      <Icon
                        name={item().passed ? "check" : item().unlocked ? "circle" : "lock"}
                        size={11}
                      />
                    </button>
                  </li>
                );
              }}
            </For>
          </ol>
          <span class="decoding-sidebar__rail-progress">
            {passedCount()}/{total()}
          </span>
          <Show when={complete()}>
            <span class="decoding-sidebar__rail-done" title="取证完成">
              <Icon name="check" size={14} />
            </span>
          </Show>
        </aside>
      }
      when={!props.collapsed}
    >
      <aside aria-label="取证关卡栏" class="decoding-sidebar">
        <header class="decoding-sidebar__header">
          <div>
            <span class="decoding-sidebar__eyebrow">证据盘</span>
            <strong>E–01</strong>
          </div>
          <div class="decoding-sidebar__header-meta">
            <span>
              {passedCount()} / {total()}
            </span>
            <button
              aria-expanded="true"
              aria-label="收起关卡栏"
              class="decoding-sidebar__toggle"
              onClick={props.onToggle}
              title="收起关卡栏"
              type="button"
            >
              <Icon name="panel-left-close" size={18} />
            </button>
          </div>
        </header>
        <div
          aria-hidden="true"
          class="decoding-sidebar__progress"
          style={`--decoding-progress: ${total() > 0 ? (passedCount() / total()) * 100 : 0}%`}
        />
        <nav aria-label="取证关卡" class="decoding-sidebar__nav">
          <ol>
            <For each={entries()}>
              {(entry) => {
                const item = () => entry.stage;
                const evidence = () => evidenceFor(item().index);
                return (
                  <li>
                    <button
                      aria-current={item().active ? "step" : undefined}
                      class={`decoding-sidebar__stage${item().active ? " is-active" : ""}${
                        item().passed ? " is-passed" : ""
                      }`}
                      disabled={!item().unlocked}
                      onClick={() => props.onSelect(item().index)}
                      type="button"
                    >
                      <span class="decoding-sidebar__stage-number">
                        {String(item().index).padStart(2, "0")}
                      </span>
                      <span class="decoding-sidebar__stage-copy">
                        <strong>{item().title}</strong>
                        <Show
                          fallback={
                            <Show when={item().unlocked}>
                              <small>待取证</small>
                            </Show>
                          }
                          when={item().passed}
                        >
                          <small>{evidence()?.takeaway ?? "证据已钉入"}</small>
                        </Show>
                      </span>
                      <span aria-hidden="true" class="decoding-sidebar__stage-mark">
                        <Icon
                          name={item().passed ? "check" : item().unlocked ? "circle" : "lock"}
                          size={12}
                        />
                      </span>
                    </button>
                  </li>
                );
              }}
            </For>
          </ol>
        </nav>
        <Show when={complete()}>
          <section aria-label="取证完成" class="decoding-sidebar__case-closed" role="status">
            <span>E–01 取证完成 · 最终情报</span>
            <strong>{props.model.finalMessage ?? "密文已还原"}</strong>
            <p>猫图与三份影像均已修复，前往线索指向的实验室。</p>
          </section>
        </Show>
        <Show when={props.resetControls}>
          {(reset) => (
            <div class="decoding-sidebar__reset">
              <LabProgressTools {...reset()} />
            </div>
          )}
        </Show>
      </aside>
    </Show>
  );
}
