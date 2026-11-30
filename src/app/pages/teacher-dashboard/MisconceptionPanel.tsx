import { For, Show } from "solid-js";
import type { StudyPayload } from "./types";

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
 * concept. Rows are ordered by how many students share the gap, so a teacher
 * reads the class-level misconception first and the names second.
 */
export function MisconceptionPanel(props: { study: StudyPayload | null }) {
  const rows = () => (props.study?.kcs ?? []).filter((kc) => kc.gaps.length > 0).slice(0, 8);

  return (
    <Show when={rows().length > 0}>
      <section aria-label="知识点卡点" class="study-panel">
        <header class="study-panel-head">
          <div>
            <p class="eyebrow">知识点卡点</p>
            <h2>同一批人，被同一个概念卡住</h2>
            <p class="study-panel-note">
              按每位学生最近一次提交的知识点证据分组。第 3 次以上提交、或开过 2 条以上提示才通过的，
              标为「勉强通过」。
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
                  <span class="study-count">{kc.gaps.length} 人卡住</span>
                  <span class="study-mastered">已达成 {kc.mastered} 人</span>
                </div>
                <ul class="study-students">
                  <For each={kc.gaps}>
                    {(gap) => (
                      <li class="study-student">
                        <span class="study-student-name">{gap.name}</span>
                        <span class={`study-status is-${gap.mastery}`}>
                          {MASTERY_LABELS[gap.mastery] ?? gap.mastery}
                        </span>
                        <span class="study-student-meta">
                          {GAP_STATUS_LABELS[gap.status] ?? gap.status} · 第 {gap.attempts} 次提交
                          {gap.hints > 0 ? ` · 看过 ${gap.hints} 次提示` : ""}
                        </span>
                        <Show when={gap.detail}>
                          <span class="study-student-detail">{gap.detail}</span>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
