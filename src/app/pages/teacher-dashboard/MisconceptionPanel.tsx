import { For, Show } from "solid-js";
import type { StudyGap, StudyPayload } from "./types";

const GAP_STATUS_LABELS: Record<string, string> = {
  partial: "部分达成",
  missing: "未达成",
  demonstrated: "已达成",
};

const MASTERY_LABELS: Record<string, string> = {
  secure: "掌握",
  shaky: "勉强通过",
  gap: "未掌握",
  unknown: "无记录",
};

/**
 * The panel the completion matrix cannot replace: who is stuck on the same
 * concept, and who passed without really having it. Rows are ordered by how
 * many students share the problem, so a teacher reads the class-level
 * misconception first and the names second.
 *
 * `gaps` (did not demonstrate) and `shaky` (demonstrated only after repeated
 * attempts or several hints) are rendered as two labelled groups. Folding
 * `shaky` into `mastered` was the bug that made this panel's 「勉强通过」 styling
 * unreachable.
 */
export function MisconceptionPanel(props: { study: StudyPayload | null }) {
  const rows = () => (props.study?.kcs ?? []).filter(needsAttention).slice(0, 8);

  return (
    <Show when={rows().length > 0}>
      <section aria-label="知识点卡点" class="study-panel">
        <header class="study-panel-head">
          <div>
            <p class="eyebrow">知识点卡点</p>
            <h2>同一批人，被同一个概念卡住</h2>
            <p class="study-panel-note">
              按每位学生最近一次提交的知识点证据分组。第 3 次以上提交、或开过 2
              条以上不同提示才通过的， 记在「勉强通过」里——过关了，但证据不足以说明掌握。
            </p>
          </div>
          <p class="study-panel-foot">
            全班 {props.study?.students ?? 0} 人 · 提示打开 {props.study?.hintTotal ?? 0} 次
          </p>
        </header>
        <ul class="study-list">
          <For each={rows()}>
            {(kc) => (
              <li class="study-row">
                <div class="study-row-head">
                  <span class="study-stage">第 {kc.stageIndex} 关</span>
                  <strong>{kc.label}</strong>
                  <Show when={kc.gaps.length > 0}>
                    <span class="study-count">{kc.gaps.length} 人卡住</span>
                  </Show>
                  <Show when={kc.shaky.length > 0}>
                    <span class="study-count is-shaky">{kc.shaky.length} 人勉强通过</span>
                  </Show>
                  <span class="study-mastered">已掌握 {kc.mastered} 人</span>
                </div>
                <ul class="study-students">
                  <For each={kc.gaps}>{(gap) => <StudentRow gap={gap} />}</For>
                  <For each={kc.shaky}>{(gap) => <StudentRow gap={gap} />}</For>
                </ul>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

function needsAttention(kc: { gaps: StudyGap[]; shaky: StudyGap[] }): boolean {
  return kc.gaps.length + kc.shaky.length > 0;
}

function StudentRow(props: { gap: StudyGap }) {
  return (
    <li class="study-student">
      <span class="study-student-name">{props.gap.name}</span>
      <span class={`study-status is-${props.gap.mastery}`}>
        {MASTERY_LABELS[props.gap.mastery] ?? props.gap.mastery}
      </span>
      <span class="study-student-meta">
        {GAP_STATUS_LABELS[props.gap.status] ?? props.gap.status} · 第 {props.gap.attempts} 次提交
        {props.gap.hints > 0 ? ` · 看过 ${props.gap.hints} 条提示` : ""}
      </span>
      <Show when={props.gap.detail}>
        <span class="study-student-detail">{props.gap.detail}</span>
      </Show>
    </li>
  );
}
