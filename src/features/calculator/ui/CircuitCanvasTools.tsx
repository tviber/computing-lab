import { Button } from "@ui-sdk/solid/button";
import { Show } from "solid-js";
import { MobileActionBar } from "../../../shared/ui/MobileActionBar";
import type { ComponentSelection } from "../domain/componentize";
import type { CircuitNode } from "../domain/graph";
import { CustomComponentDialog, type ComponentizeForm } from "./CustomComponentDialog";

export function CircuitCanvasTools(props: {
  selectedCount: number;
  componentizeCount: number;
  selection: ComponentSelection;
  selectedNode?: CircuitNode;
  selectedEdgeId: string | null;
  compact: boolean;
  dialogOpen: boolean;
  existingNames: readonly string[];
  onOpenDialog: () => void;
  onClearSelection: () => void;
  onDeleteSelection: () => void;
  onToggleCollapse: () => void;
  onUndo: () => void;
  onCloseDialog: () => void;
  onCreate: (form: ComponentizeForm) => void;
}) {
  const hasSelection = () => props.selectedCount > 0 || props.selectedEdgeId !== null;
  const selectedComponent = () =>
    props.selectedNode?.kind === "component" ? props.selectedNode : undefined;

  return (
    <>
      <Show when={hasSelection()}>
        <MobileActionBar class="circuit-canvas-selection-bar">
          <div
            aria-label="选中对象操作"
            class="circuit-canvas-tools"
            role={props.compact ? "toolbar" : undefined}
          >
            <span>
              {props.selectedEdgeId
                ? "已选中 1 条连线"
                : `已框选 ${props.selection.selectedIds.length} 个元件`}
              {!props.selectedEdgeId &&
                (props.selection.error
                  ? ` · ${props.selection.error}`
                  : "，可封装为可重复使用的组件")}
            </span>
            <div class="circuit-canvas-tool-actions">
              <Button
                class="button button-secondary"
                onClick={props.onDeleteSelection}
                type="button"
              >
                {props.selectedEdgeId ? "删除连线" : props.compact ? "删除元件" : "删除选中元件"}
              </Button>
              <Show when={props.compact}>
                <Show when={selectedComponent()}>
                  {(node) => (
                    <Button
                      class="button button-ghost"
                      onClick={props.onToggleCollapse}
                      type="button"
                    >
                      {node().collapsed ? "展开组件" : "折叠组件"}
                    </Button>
                  )}
                </Show>
                <Button class="button button-ghost" onClick={props.onUndo} type="button">
                  撤销
                </Button>
              </Show>
              <Show when={props.componentizeCount > 0}>
                <Button
                  class="button button-secondary"
                  disabled={Boolean(props.selection.error)}
                  onClick={props.onOpenDialog}
                  type="button"
                >
                  封装为自定义组件
                </Button>
              </Show>
              <Button class="button button-ghost" onClick={props.onClearSelection} type="button">
                清除选区
              </Button>
              <Show when={!props.compact}>
                <span class="circuit-canvas-tool-note">选中画布中的自定义组件后可拆分回去</span>
              </Show>
            </div>
          </div>
        </MobileActionBar>
      </Show>
      <Show when={props.dialogOpen}>
        <CustomComponentDialog
          existingNames={[...props.existingNames]}
          onCancel={props.onCloseDialog}
          onCreate={props.onCreate}
          selection={props.selection}
        />
      </Show>
    </>
  );
}
