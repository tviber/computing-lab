import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import { createTooltipController } from "@ui-sdk/solid/tooltip";

import { HintLayer, HintTrigger, type HintPayload } from "../../../shared/ui/Hint";
import { Icon } from "../../../shared/ui/Icon";
import { createStatusBarClock } from "./useStatusBarClock.ts";

export type PhoneSmsChip = {
  word: string;
  weight: number;
};

export type PhoneSms = {
  id: string;
  from: string;
  text: string;
  verdict: "inbox" | "spam" | "pending";
  probability?: number;
  trueLabel?: 0 | 1;
  note?: string;
  chips?: PhoneSmsChip[];
};

const VERDICT_LABEL: Record<PhoneSms["verdict"], string> = {
  inbox: "进了收件箱",
  spam: "被拦进垃圾箱",
  pending: "还没判",
};

function pct(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

/**
 * The fixed left-hand stage: one phone, a live inbox/spam list, and the word
 * chips that explain every verdict. Stage panels only hand it data.
 */
export function PhoneStage(props: {
  mode: string;
  caption: string;
  sms: PhoneSms[];
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  footer?: JSX.Element;
  empty?: string;
}) {
  const hints = createTooltipController<HintPayload>();
  const clock = createStatusBarClock();
  const inboxCount = () => props.sms.filter((item) => item.verdict === "inbox").length;
  const spamCount = () => props.sms.filter((item) => item.verdict === "spam").length;

  return (
    <div class="lr-stage">
      <header class="lr-stage-head">
        <div>
          <p class="eyebrow">短信拦截中心</p>
          <h2>{props.mode}</h2>
        </div>
        <span class="lr-stage-caption">{props.caption}</span>
      </header>

      <div class="lr-phone-wrap">
        <div class="lr-phone">
          {/* Device chrome: the whole strip is decorative, so screen readers skip
              it. The clock is live wall-clock time and the right-hand glyphs are
              the shared filled SVG set (never characters). */}
          <div class="lr-phone-status" aria-hidden="true">
            <span class="lr-phone-clock">{clock()}</span>
            <span class="lr-phone-island" />
            <span class="lr-phone-status-icons">
              {/* Sizes differ per glyph because each keeps its own ink box; they
                  are tuned so all three read at the same optical height as the
                  clock (≈11pt of ink, like a real iPhone status bar). */}
              <Icon name="signal" size={19} />
              <Icon name="wifi" size={22} />
              <Icon name="battery" size={26} />
            </span>
          </div>
          <div class="lr-phone-app">
            <p class="lr-phone-app-title">拦截中心</p>
            <p class="lr-phone-app-sub">
              {inboxCount()} 封放进了收件箱 · {spamCount()} 封被拦下
            </p>
          </div>

          <div class="lr-phone-body">
            <Show
              fallback={
                <p class="lr-phone-empty">
                  {props.empty ?? "还没有短信。右边写一条，这里会立刻出现。"}
                </p>
              }
              when={props.sms.length > 0}
            >
              <ul aria-label="短信列表" class="lr-phone-list">
                {/* Keyed by sms id, not by object identity: every keystroke in
                    the dock rebuilds this array, and reference-keyed rows would
                    be thrown away — dropping focus on the row the keyboard user
                    just opened. */}
                <For each={props.sms} keyed={(row) => row.id}>
                  {(item) => {
                    const selectable = () => Boolean(props.onSelect);
                    const active = () => props.selectedId === item().id;
                    return (
                      <li>
                        <div
                          aria-pressed={selectable() ? (active() ? "true" : "false") : undefined}
                          class={`lr-sms is-${item().verdict}${active() ? " is-active" : ""}${
                            selectable() ? " is-selectable" : ""
                          }`}
                          onClick={() => {
                            if (selectable()) props.onSelect?.(item().id);
                          }}
                          onKeyDown={(event) => {
                            if (!selectable()) return;
                            if (event.key === "Enter" || event.key === " ") {
                              event.preventDefault();
                              props.onSelect?.(item().id);
                            }
                          }}
                          role={selectable() ? "button" : undefined}
                          tabindex={selectable() ? 0 : undefined}
                        >
                          <div class="lr-sms-head">
                            <span class="lr-sms-from">{item().from}</span>
                            <span class={`lr-sms-verdict is-${item().verdict}`}>
                              {VERDICT_LABEL[item().verdict]}
                            </span>
                          </div>
                          <p class="lr-sms-text">{item().text}</p>

                          <Show when={item().chips && item().chips!.length > 0}>
                            <div class="lr-sms-chips">
                              <For each={item().chips}>
                                {(chip) => (
                                  <HintTrigger
                                    as="span"
                                    class={`lr-sms-chip ${chip.weight >= 0 ? "is-spam" : "is-ham"}`}
                                    controller={hints}
                                    payload={{
                                      title: chip.word,
                                      body: `权重 ${chip.weight >= 0 ? "+" : ""}${chip.weight.toFixed(2)}`,
                                    }}
                                    tabindex={-1}
                                  >
                                    {chip.word}
                                    <b>
                                      {chip.weight >= 0 ? "+" : ""}
                                      {chip.weight.toFixed(1)}
                                    </b>
                                  </HintTrigger>
                                )}
                              </For>
                            </div>
                          </Show>

                          <Show when={item().probability !== undefined}>
                            <div aria-hidden="true" class="lr-sms-meter">
                              <span
                                class={`lr-sms-meter-fill is-${item().verdict}`}
                                style={{
                                  width: `${Math.min(100, (item().probability ?? 0) * 100)}%`,
                                }}
                              />
                            </div>
                            <p class="lr-sms-prob">
                              垃圾概率 <strong>{pct(item().probability ?? 0)}</strong>
                              <Show when={item().trueLabel !== undefined}>
                                <span
                                  class={`lr-sms-truth is-${item().trueLabel === 1 ? "spam" : "ham"}`}
                                >
                                  真实：{item().trueLabel === 1 ? "垃圾" : "正常"}
                                </span>
                              </Show>
                            </p>
                          </Show>

                          <Show when={item().note}>
                            <p class="lr-sms-note">{item().note}</p>
                          </Show>
                        </div>
                      </li>
                    );
                  }}
                </For>
              </ul>
            </Show>
          </div>

          <Show when={props.footer}>
            <div class="lr-phone-foot">{props.footer}</div>
          </Show>
        </div>
      </div>
      <HintLayer controller={hints} />
    </div>
  );
}
