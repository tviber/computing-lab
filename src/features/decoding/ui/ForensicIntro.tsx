import { createUniqueId, onSettled } from "solid-js";
import { Icon } from "../../../shared/ui/Icon";
import type { DecodingStageDef } from "../domain/stages.ts";

const GOALS = [
  "证据盘里只剩一串数字。调整字符表偏移，还原第一个单词。",
  "线索是一长串 0 和 1。找出正确的分组边界，整句话就会出现。",
  "乱码里是一张猫图。调整每行宽度，让像素对齐。",
  "三个文件都没有扩展名。分别尝试读成文字、图像和声音。",
  "猫图下面还有一层消息。查看最低位，再用代码取出密文。",
  "剩下三张损坏的猫图。修好同一个 decoder，一次修复全部图像。",
];
const BEFORE = ["67 65 84", "01000011…", "░▒▓░▒▓", "[ bytes ]", "Bit 7", "斜切 / 偏色 / 倒挂"];
const AFTER = [
  "C A T",
  "8 bit → CAT",
  "猫图",
  "文字 / 猫 / 旋律",
  "Bit 0 → 密文",
  "decode(data) → 三张猫图",
];

export function ForensicIntro(props: { stage: DecodingStageDef; onStart: () => void }) {
  const titleId = createUniqueId();
  let dialog: HTMLDialogElement | undefined;
  onSettled(() => {
    if (typeof dialog?.show === "function") dialog.show();
    else dialog?.setAttribute("open", "");
    return () => dialog?.close?.();
  });
  return (
    <div class="decoding-intro-scrim">
      <dialog
        aria-labelledby={titleId}
        class="decoding-intro"
        ref={(el) => {
          dialog = el;
        }}
      >
        <p class="decoding-tool-label">
          E–01 / 第 {String(props.stage.index).padStart(2, "0")} 份证据
        </p>
        <h3 id={titleId}>{GOALS[props.stage.index - 1]}</h3>
        <div aria-hidden="true" class="decoding-intro-diagram">
          <code>{BEFORE[props.stage.index - 1]}</code>
          <Icon name="arrow-right" size={24} />
          <strong>{AFTER[props.stage.index - 1]}</strong>
        </div>
        <button
          autofocus
          class="button button-primary"
          onClick={() => {
            dialog?.close?.();
            props.onStart();
          }}
          type="button"
        >
          开始破译 <Icon name="arrow-right" />
        </button>
      </dialog>
    </div>
  );
}
