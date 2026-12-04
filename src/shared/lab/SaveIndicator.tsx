import { Button } from "@ui-sdk/solid/button";
import { Show } from "solid-js";
import { HintButton } from "../ui/Hint";
import { Icon } from "../ui/Icon";
import type { SaveStatus } from "./contracts";

const SAVE_LABEL: Record<SaveStatus, string> = {
  idle: "",
  dirty: "未保存",
  saving: "保存中…",
  saved: "已保存",
  error: "保存失败",
  conflict: "已载入最新进度",
  "sync-error": "同步失败",
};

export function SaveIndicator(props: {
  status: SaveStatus;

  onRestoreLocal?: () => void;

  onDiscardLocal?: () => void;

  onRetrySync?: () => void;

  unresolvedSyncConflict?: boolean;
}) {
  return (
    <span aria-live="polite" class={`save-indicator is-${props.status}`}>
      <Show when={props.status === "saved"}>
        <Icon name="check" size={11} />
      </Show>
      {SAVE_LABEL[props.status]}
      <Show
        when={
          (props.status === "sync-error" || props.unresolvedSyncConflict === true) &&
          props.onRetrySync
        }
      >
        {(onRetry) => (
          <Button class="save-indicator-restore" onClick={() => onRetry()()} type="button">
            重试同步
          </Button>
        )}
      </Show>
      <Show when={props.onRestoreLocal}>
        {(onRestore) => (
          <Button class="save-indicator-restore" onClick={() => onRestore()()} type="button">
            找回我未保存的修改
          </Button>
        )}
      </Show>
      <Show when={props.onDiscardLocal}>
        {(onDiscard) => (
          <HintButton
            aria-label="丢弃找回的本地修改"
            class="save-indicator-discard"
            hint="丢弃找回的本地修改"
            onClick={() => onDiscard()()}
            type="button"
          >
            <Icon name="x" size={10} />
          </HintButton>
        )}
      </Show>
    </span>
  );
}
