import { For, Show } from "solid-js";
import { Hint } from "../../../shared/ui/Hint";
import { CircuitCanvasTools } from "./CircuitCanvasTools";
import { CircuitNodes } from "./CircuitNodes";
import type { CircuitCanvasProps } from "./circuitCanvasTypes";
import { CircuitWires } from "./CircuitWires";
import { useCircuitCanvas, type CircuitCanvasMode } from "./useCircuitCanvas";

const TOUCH_MODES: { id: CircuitCanvasMode; label: string; hint: string }[] = [
  {
    id: "pan",
    label: "平移",
    hint: "单指左右拖动；上下滑动页面；双指缩放；点选元件后可拖动",
  },
  { id: "wire", label: "连线", hint: "点输出端口，再点输入端口" },
  { id: "marquee", label: "框选", hint: "在空白处拖动框选元件" },
];

export function CircuitCanvas(props: CircuitCanvasProps) {
  const canvas = useCircuitCanvas(props);

  return (
    <div class={`circuit-canvas-shell${canvas.compact() ? " is-compact" : ""}`}>
      <div class="circuit-canvas-frame">
        <Show when={canvas.compact() && !canvas.readOnly()}>
          <div aria-label="画布触控工具" class="circuit-canvas-mobile-tools" role="toolbar">
            <div aria-label="画布模式" class="circuit-canvas-mode-switch" role="group">
              <For each={TOUCH_MODES}>
                {(item) => (
                  <Hint
                    aria-pressed={canvas.mode() === item.id ? "true" : "false"}
                    class="circuit-canvas-mode"
                    content={item.hint}
                    onClick={() => canvas.setMode(item.id)}
                    type="button"
                  >
                    {item.label}
                  </Hint>
                )}
              </For>
            </div>
            <div class="circuit-canvas-zoom-tools">
              <span class="circuit-canvas-pinch-hint">双指缩放</span>
              <button
                aria-label="恢复 100% 缩放"
                class="circuit-canvas-fit"
                onClick={canvas.resetZoom}
                type="button"
              >
                原大
              </button>
              <button class="circuit-canvas-fit" onClick={canvas.fitCanvas} type="button">
                全览
              </button>
            </div>
            <p class="circuit-canvas-mode-hint">
              <output>{Math.round(canvas.zoom() * 100)}%</output>
              <span>{TOUCH_MODES.find((item) => item.id === canvas.mode())?.hint}</span>
            </p>
          </div>
        </Show>

        <div
          aria-label="可滚动电路画布"
          class={`circuit-canvas-wrap${canvas.mode() !== "pan" ? " is-touch-editing" : ""}`}
          ref={(element) => canvas.setWrapperRef(element)}
          role="region"
          tabindex={0}
        >
          <svg
            aria-label="电路画布"
            class="circuit-canvas"
            height={canvas.bounds().height}
            onClick={canvas.handleCanvasClick}
            onPointerCancel={(event) => canvas.endPointerInteraction(event)}
            onPointerDown={canvas.onCanvasPointerDown}
            onPointerLeave={canvas.onPointerLeave}
            onPointerMove={canvas.onPointerMove}
            onPointerUp={(event) => canvas.endPointerInteraction(event)}
            ref={(element) => canvas.setSvgRef(element)}
            role="application"
            style={{
              height: `${Math.round(canvas.bounds().height * canvas.zoom())}px`,
              width: `${Math.round(canvas.bounds().width * canvas.zoom())}px`,
            }}
            viewBox={`0 0 ${canvas.bounds().width} ${canvas.bounds().height}`}
            width={canvas.bounds().width}
          >
            <defs>
              <pattern height="20" id="grid" patternUnits="userSpaceOnUse" width="20">
                <path d="M 20 0 L 0 0 0 20" fill="none" stroke="currentColor" stroke-width="0.5" />
              </pattern>
            </defs>
            <rect
              class="canvas-grid"
              fill="url(#grid)"
              height={canvas.bounds().height}
              width={canvas.bounds().width}
            />
            <Show when={canvas.marqueeRectangle()}>
              {(rect) => (
                <rect
                  class="selection-box"
                  height={rect().height}
                  pointer-events="none"
                  width={rect().width}
                  x={rect().x}
                  y={rect().y}
                />
              )}
            </Show>

            <CircuitWires
              collapsedOf={canvas.collapsedOf}
              components={props.components}
              edgeAction={canvas.compact() ? "select" : "delete"}
              edges={props.graph.edges}
              nodesById={canvas.nodesById()}
              onDeleteEdge={canvas.deleteEdge}
              onSelectEdge={canvas.selectEdge}
              pendingWirePath={canvas.pendingWirePath()}
              portSpacing={canvas.portSpacing()}
              portValues={props.portValues}
              readOnly={canvas.readOnly()}
              selectedEdgeId={canvas.selectedEdgeId()}
            />
            <CircuitNodes
              collapsedOf={canvas.collapsedOf}
              components={props.components}
              consumeSuppressClick={canvas.consumeSuppressClick}
              nodes={props.graph.nodes}
              onCompleteWire={canvas.completeWire}
              onNodePointerDown={canvas.onNodePointerDown}
              onPortPointerDown={canvas.onPortPointerDown}
              onStartWire={canvas.startWire}
              onToggleCollapse={canvas.toggleCollapse}
              onToggleInput={canvas.toggleInput}
              portSpacing={canvas.portSpacing()}
              portValues={props.portValues}
              readOnly={canvas.readOnly()}
              selectedNodeId={props.selectedNodeId}
              selectedNodeIds={canvas.selectedNodeIds()}
            />
          </svg>
        </div>

        <Show when={!canvas.readOnly()}>
          <CircuitCanvasTools
            compact={canvas.compact()}
            componentizeCount={canvas.selection().selectedIds.length}
            dialogOpen={canvas.componentDialogOpen()}
            existingNames={Object.keys(props.components)}
            onClearSelection={canvas.clearSelection}
            onCloseDialog={canvas.closeComponentDialog}
            onCreate={canvas.createComponent}
            onDeleteSelection={canvas.deleteSelection}
            onOpenDialog={canvas.openComponentDialog}
            onToggleCollapse={canvas.toggleSelectedCollapse}
            onUndo={canvas.undo}
            selectedCount={
              canvas.selectedNodeIds().length || (props.selectedNodeId !== null ? 1 : 0)
            }
            selectedEdgeId={canvas.selectedEdgeId()}
            selectedNode={canvas.selectedNode()}
            selection={canvas.selection()}
          />
        </Show>
      </div>
    </div>
  );
}
