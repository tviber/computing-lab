import { For, Show } from "solid-js";
import type { DecodingLabViewModel } from "../controller/viewModel.ts";
import { Icon } from "../../../shared/ui/Icon";

export function DecodingConsole(props: { model: DecodingLabViewModel }) {
  const output = () => props.model.output;
  const running = () => props.model.editor?.running ?? false;
  const runError = () => output()?.runError ?? null;
  const stdout = () => output()?.stdout ?? null;
  const diagnostics = () => output()?.repairDiagnostics ?? [];
  const hasRun = () => Boolean(output()?.lastRun);
  const status = () => {
    if (running()) return "running";
    if (runError()) return "error";
    if (hasRun()) return "success";
    return "idle";
  };

  return (
    <section aria-label="运行结果与控制台" class="decoding-console">
      <header class="decoding-console__header">
        <div>
          <p class="decoding-tool-label">RUN OUTPUT / 控制台</p>
          <strong>运行结果与诊断</strong>
        </div>
        <span aria-live="polite" class={`decoding-console__status is-${status()}`} role="status">
          <Show when={status() === "running"}>
            <span class="decoding-console__spinner" aria-hidden="true" />
            正在运行…
          </Show>
          <Show when={status() === "error"}>
            <Icon name="x" size={13} /> 运行失败
          </Show>
          <Show when={status() === "success"}>
            <Icon name="check" size={13} /> 运行完成
          </Show>
          <Show when={status() === "idle"}>尚未运行</Show>
        </span>
      </header>

      <div aria-live="polite" class="decoding-console__body">
        <Show
          when={running()}
          fallback={
            <Show
              when={runError()}
              fallback={
                <Show
                  when={hasRun()}
                  fallback={
                    <p class="decoding-console__empty">
                      点击“运行解码”。这里会立刻显示执行状态、<code>print(...)</code>{" "}
                      输出和每只猫的诊断。
                    </p>
                  }
                >
                  <p class="decoding-console__ok">
                    Python 已返回三张图。先看下面哪只猫还没变绿，再针对它的文件头线索修一处。
                  </p>
                </Show>
              }
            >
              {(error) => (
                <div class="decoding-console__error" role="alert">
                  <strong>代码没有跑通</strong>
                  <pre>{error()}</pre>
                  <p>报错停在上面的位置；修好后再运行一次，左侧旧结果不会冒充新结果。</p>
                </div>
              )}
            </Show>
          }
        >
          <p class="decoding-console__running">
            <span class="decoding-console__spinner" aria-hidden="true" />
            正在把三份 bytes 交给 <code>decode(data)</code>…
          </p>
        </Show>

        <Show when={stdout() !== null}>
          <div class="decoding-console__stdout">
            <span>print 输出</span>
            <pre aria-label="Python print 输出">{stdout()?.trim() || "（没有 print 输出）"}</pre>
          </div>
        </Show>

        <Show when={diagnostics().length > 0}>
          <ol aria-label="三只猫逐项诊断" class="decoding-console__diagnostics">
            <For each={diagnostics()}>
              {(item) => (
                <li class={item.ok ? "is-ok" : "is-failed"}>
                  <span aria-hidden="true">{item.ok ? "✅" : "❌"}</span>
                  <div>
                    <strong>{item.label}</strong>
                    <small>{item.header}</small>
                    <p>{item.ok ? "已修复 · 像素矩阵与文件头规则一致" : item.detail}</p>
                  </div>
                </li>
              )}
            </For>
          </ol>
        </Show>
      </div>
    </section>
  );
}
