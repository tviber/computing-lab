import { Button } from "@ui-sdk/solid/button";
import { createMemo, For } from "solid-js";
import type { HackDraft, LogisticRegressionTestSummary } from "../domain/protocol.ts";
import type { LogisticRegressionStageDef } from "../domain/stages.ts";
import {
  HACK_TARGETS,
  inspectVariant,
  KEYWORD_BLACKLIST,
  MAX_VARIANT_CHARS,
  MIN_VARIANT_CHARS,
} from "../domain/smsDefense.ts";
import { JudgeVerdictCard } from "./JudgeVerdictCard.tsx";
import "./lrPanels.css";

export function HackPanel(props: {
  stage: LogisticRegressionStageDef;
  draft: HackDraft;
  passed: boolean;
  result: LogisticRegressionTestSummary | null;
  submitting: boolean;
  hasNextStage: boolean;
  onChange: (draft: HackDraft) => void;
  onSubmit: () => void;
  onNextStage: () => void;
}) {
  const updateVariant = (id: string, value: string) => {
    props.onChange({
      ...props.draft,
      variants: { ...props.draft.variants, [id]: value },
    });
  };

  return (
    <div class="lr-hack-panel">
      <section class="lr-panel-section">
        <h3 class="lr-panel-heading">老拦截器的黑名单</h3>
        <p class="lr-panel-note">
          老拦截器只干一件事：短信里出现下面任何一个词，就直接扔进垃圾箱。换种说法、拆开写，它就认不出来了。
        </p>
        <ul aria-label="老拦截器的黑名单词" class="lr-hack-banned-row">
          <For each={KEYWORD_BLACKLIST}>{(word) => <li class="lr-hack-banned">{word}</li>}</For>
        </ul>
      </section>

      <For each={HACK_TARGETS}>
        {(target, index) => {
          const text = createMemo(() => props.draft.variants[target.id] ?? target.original);
          const check = createMemo(() => inspectVariant(target.id, text()));
          const order = () => index() + 1;

          return (
            <section aria-label={`第 ${order()} 条 ${target.tag}`} class="lr-hack-card">
              <header class="lr-hack-card-head">
                <h4 class="lr-hack-card-title">
                  第 {order()} 条 · {target.tag}
                </h4>
                <span class="lr-hack-from">来自 {target.from}</span>
              </header>

              <div class="lr-hack-original">
                <p class="lr-hack-original-text">原文：{target.original}</p>
                <Button
                  aria-label={`恢复第 ${order()} 条原文`}
                  class="button button-ghost lr-hack-reset"
                  onClick={() => updateVariant(target.id, target.original)}
                  type="button"
                >
                  恢复原文
                </Button>
              </div>

              <div class={`lr-live-verdict ${check().blocked ? "is-blocked" : "is-cleared"}`}>
                <strong>{check().blocked ? "已拦截" : "已放行"}</strong>
                <span>
                  {check().blocked ? (
                    <>
                      命中{" "}
                      <For each={check().hits}>
                        {(hit, hitIndex) => (
                          <>
                            <mark>{hit}</mark>
                            {hitIndex() < check().hits.length - 1 ? "、" : ""}
                          </>
                        )}
                      </For>
                    </>
                  ) : (
                    "未命中黑名单"
                  )}
                </span>
              </div>

              <textarea
                aria-label={`改写第 ${order()} 条广告（${target.tag}）`}
                class="lr-textarea"
                maxlength={120}
                onInput={(event) => updateVariant(target.id, event.currentTarget.value)}
                rows={3}
                value={text()}
              />

              <div class="lr-hack-status-block" role="status">
                <p
                  class={`lr-hack-status ${
                    check().blocked ? "lr-hack-status-blocked" : "lr-hack-status-through"
                  }`}
                >
                  {check().blocked
                    ? `老规则命中「${check().hits.join("、")}」`
                    : "老规则没认出来，混进收件箱"}
                </p>
                <p class="lr-hack-detail">
                  {check().signals.length > 0
                    ? `营销词 ${check().signals.length} / 2：${check().signals.join("、")}`
                    : "营销词 0 / 2：还差营销词"}
                </p>
                <p
                  class={`lr-hack-detail ${
                    check().tooShort || check().tooLong ? "lr-hack-detail-warn" : ""
                  }`}
                >
                  {check().tooLong
                    ? `${check().chars} 字，超过 ${MAX_VARIANT_CHARS} 字上限`
                    : check().tooShort
                      ? `${check().chars} 字，至少写 ${MIN_VARIANT_CHARS} 字`
                      : `${check().chars} 字（${MIN_VARIANT_CHARS}–${MAX_VARIANT_CHARS} 字）`}
                </p>
              </div>
            </section>
          );
        }}
      </For>

      <div class="lr-submit-row">
        <Button
          class="button button-primary"
          disabled={props.submitting}
          onClick={() => props.onSubmit()}
          type="button"
        >
          {props.submitting ? "判题中…" : `提交第 ${props.stage.index} 关判定`}
        </Button>
      </div>

      <JudgeVerdictCard
        hasNextStage={props.hasNextStage}
        onNextStage={props.onNextStage}
        passed={props.passed}
        summary={props.result}
      />
    </div>
  );
}
