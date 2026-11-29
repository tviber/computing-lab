import { For, Show } from "solid-js";
import { Icon } from "../../../shared/ui/Icon";
import type { DecodingLabViewModel } from "../controller/viewModel.ts";
import "./decoding-evidence.css";

const LABELS = ["字符表", "字节分组", "猫图", "文件读法", "隐藏密文", "修复清单"];
const CONCLUSIONS = [
  "数字对上了字符",
  "每 8 位归成一组",
  "猫从字节里回来了",
  "同一数据，不同读法",
  "最低位藏着消息",
  "三张猫图全部修复",
];

export function EvidenceBoard(props: {
  evidence: DecodingLabViewModel["evidence"];
  finalMessage: string | null;
  onSelect: (stage: number) => void;
}) {
  const complete = () =>
    props.evidence.length === 6 && props.evidence.every((stage) => stage.passed);
  return (
    <section aria-label="证据板" class="decoding-evidence-board">
      <div class="decoding-evidence-caption">
        <strong>证据板</strong>
        <span>{props.evidence.filter((stage) => stage.passed).length} / 6</span>
      </div>
      <ol>
        <For each={props.evidence}>
          {(stage, index) => (
            <li class={stage.passed ? "decoding-evidence-pinned" : ""}>
              <button
                disabled={!stage.passed}
                onClick={() => props.onSelect(stage.stageIndex)}
                type="button"
              >
                <span class="decoding-evidence-number">
                  {stage.passed ? (
                    <Icon name="check" size={14} />
                  ) : (
                    String(stage.stageIndex).padStart(2, "0")
                  )}
                </span>
                <span>
                  <strong>{LABELS[index()]}</strong>
                  <small>{stage.passed ? CONCLUSIONS[index()] : "等待证据"}</small>
                </span>
              </button>
            </li>
          )}
        </For>
      </ol>
      <Show when={complete()}>
        <p class="decoding-case-closed" role="status">
          E–01 取证完成 · 最终情报：{props.finalMessage ?? "密文已还原"}
          。猫图与三份影像均已修复，前往线索指向的实验室。
        </p>
      </Show>
    </section>
  );
}
