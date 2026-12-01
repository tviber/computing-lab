import { createEffect, createMemo, createSignal, onCleanup, onSettled } from "solid-js";
import { inspectComponentSelection } from "../domain/componentize";
import type { CircuitNode } from "../domain/graph";
import type { CircuitCanvasProps } from "./circuitCanvasTypes";
import {
  MARQUEE_MIN_SIZE,
  NODE_DRAG_THRESHOLD,
  marqueeSelection,
  rectangleBetween,
} from "./circuitCanvasModel";
import type { ComponentizeForm } from "./CustomComponentDialog";
import { canvasBounds, PORT_SPACING, portAnchor, TOUCH_PORT_SPACING, wirePath } from "./geometry";

export type CircuitCanvasMode = "pan" | "wire" | "marquee";

const COMPACT_QUERY = "(max-width: 1023px)";
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 2.5;
const PAN_AXIS_LOCK = 8;

function isCompactViewport() {
  return window.matchMedia?.(COMPACT_QUERY).matches ?? false;
}

function clampZoom(value: number) {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, value));
}

export function useCircuitCanvas(options: CircuitCanvasProps) {
  let svgRef: SVGSVGElement | undefined;
  let wrapperRef: HTMLDivElement | undefined;
  let activePointerId: number | null = null;
  let dragRef: {
    id: string;
    dx: number;
    dy: number;
    startX: number;
    startY: number;
    moved: boolean;
    capture: Element | null;
  } | null = null;
  let suppressClick = false;
  let marqueeRef: {
    start: { x: number; y: number };
    current: { x: number; y: number };
  } | null = null;
  let pinchRef: {
    distance: number;
    zoom: number;
    contentX: number;
    contentY: number;
    midpointX: number;
    midpointY: number;
  } | null = null;
  let panRef: {
    pointerId: number;
    startX: number;
    startY: number;
    startScrollLeft: number;
    moved: boolean;
    axis: "horizontal" | "vertical" | null;
  } | null = null;

  const [compact, setCompact] = createSignal(isCompactViewport());
  const [mode, setModeSignal] = createSignal<CircuitCanvasMode>("pan");
  const [zoom, setZoom] = createSignal(1);
  const [panning, setPanning] = createSignal(false);
  const [marquee, setMarqueeSignal] = createSignal<{
    start: { x: number; y: number };
    current: { x: number; y: number };
  } | null>(null);
  const [selectedNodeIds, setSelectedNodeIds] = createSignal<string[]>([]);
  const [selectedEdgeId, setSelectedEdgeId] = createSignal<string | null>(null);
  const [componentDialogOpen, setComponentDialogOpen] = createSignal(false);
  const [cursor, setCursor] = createSignal<{ x: number; y: number } | null>(null);
  const [collapsedOverrides, setCollapsedOverrides] = createSignal<Record<string, boolean>>({});

  const readOnly = () => options.readOnly ?? false;
  const portSpacing = () => (compact() ? TOUCH_PORT_SPACING : PORT_SPACING);
  const updateMarquee = (
    next: { start: { x: number; y: number }; current: { x: number; y: number } } | null,
  ) => {
    marqueeRef = next;
    setMarqueeSignal(next);
  };

  const collapsedOf = (node: CircuitNode) =>
    readOnly()
      ? (collapsedOverrides()[node.id] ?? node.collapsed ?? false)
      : (node.collapsed ?? false);

  const bounds = createMemo(() => canvasBounds(options.graph, options.components, portSpacing()));
  const nodesById = createMemo(() => new Map(options.graph.nodes.map((node) => [node.id, node])));
  const selection = createMemo(() => inspectComponentSelection(options.graph, selectedNodeIds()));
  const actionableNodeIds = createMemo(() => {
    const local = selectedNodeIds();
    if (local.length > 0) return local;
    return options.selectedNodeId ? [options.selectedNodeId] : [];
  });
  const selectedNode = createMemo(() => {
    const ids = actionableNodeIds();
    return ids.length === 1 ? nodesById().get(ids[0]) : undefined;
  });
  const marqueeRectangle = createMemo(() => {
    const current = marquee();
    return current ? rectangleBetween(current.start, current.current) : null;
  });
  const pendingWirePath = createMemo(() => {
    const pending = options.pendingWire;
    const currentCursor = cursor();
    if (!pending || !currentCursor) return null;
    const fromNode = nodesById().get(pending.from.node);
    if (!fromNode) return null;
    const from = portAnchor(fromNode, pending.from.port, "out", options.components, portSpacing());
    return wirePath(from, currentCursor);
  });

  const finishNodeDrag = () => {
    if (!dragRef) return;
    dragRef = null;
    options.dispatch({ type: "finish-node-move" });
  };

  onSettled(() => {
    const media = window.matchMedia?.(COMPACT_QUERY);
    if (!media) return;
    const onChange = () => {
      setCompact(media.matches);
      pinchRef = null;
      activePointerId = null;
      finishNodeDrag();
      updateMarquee(null);
    };
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  });

  createEffect(
    () => options.graph,
    (graph) => {
      const graphNodeIds = new Set(graph.nodes.map((node) => node.id));
      const graphEdgeIds = new Set(graph.edges.map((edge) => edge.id));
      setSelectedNodeIds((current) => {
        const next = current.filter((id) => graphNodeIds.has(id));
        return next.length === current.length ? current : next;
      });
      setSelectedEdgeId((current) => (current && graphEdgeIds.has(current) ? current : null));
    },
  );

  const clearSelectionState = () => {
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
    options.dispatch({ type: "select-node", id: null });
  };

  const nodePoint = (clientX: number, clientY: number) => {
    const svg = svgRef;
    if (!svg) return { x: clientX, y: clientY };
    const matrix = svg.getScreenCTM?.();
    if (matrix && typeof DOMPoint !== "undefined") {
      const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
      if (Number.isFinite(point.x) && Number.isFinite(point.y)) {
        return { x: point.x, y: point.y };
      }
    }
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return { x: clientX, y: clientY };
    return {
      x: ((clientX - rect.left) / rect.width) * bounds().width,
      y: ((clientY - rect.top) / rect.height) * bounds().height,
    };
  };

  const toCanvas = (event: { clientX: number; clientY: number }) =>
    nodePoint(event.clientX, event.clientY);

  const claimPointer = (event: PointerEvent) => {
    if (activePointerId !== null && activePointerId !== event.pointerId) return false;
    activePointerId = event.pointerId;
    return true;
  };

  const clearPan = () => {
    const pan = panRef;
    panRef = null;
    setPanning(false);
    if (pan && svgRef?.hasPointerCapture?.(pan.pointerId)) {
      svgRef.releasePointerCapture(pan.pointerId);
    }
  };

  const onPortPointerDown = (event: PointerEvent) => {
    event.stopPropagation();
    if (readOnly()) return false;
    if (!claimPointer(event)) {
      event.preventDefault();
      return false;
    }
    (event.currentTarget as Element).setPointerCapture?.(event.pointerId);
    return true;
  };

  const onNodePointerDown = (event: PointerEvent, node: CircuitNode) => {
    if (readOnly()) return;
    if (activePointerId !== null && activePointerId !== event.pointerId) {
      event.stopPropagation();
      return;
    }
    event.stopPropagation();
    suppressClick = false;
    setSelectedEdgeId(null);
    const point = toCanvas(event);

    // In pan mode a finger owns native scrolling. Keep tap-to-select, but do
    // not begin a drag for an unselected node; once selected, the same finger
    // can drag it without leaving pan mode.
    if (compact() && mode() === "pan" && event.pointerType === "touch") {
      const alreadySelected =
        selectedNodeIds().includes(node.id) || options.selectedNodeId === node.id;
      if (!alreadySelected) {
        setSelectedNodeIds([node.id]);
        options.dispatch({ type: "select-node", id: node.id });
        claimPointer(event);
        return;
      }
    }

    dragRef = {
      id: node.id,
      dx: point.x - node.x,
      dy: point.y - node.y,
      startX: point.x,
      startY: point.y,
      moved: false,
      // Capturing on pointerdown would retarget the follow-up click away from
      // the pin hit rect, so capture only once the drag actually starts.
      capture: event.currentTarget as Element,
    };
    setSelectedNodeIds([node.id]);
    options.dispatch({ type: "start-node-move", id: node.id });
    options.dispatch({ type: "select-node", id: node.id });

    if (!claimPointer(event)) return;
  };

  const onCanvasPointerDown = (event: PointerEvent) => {
    if (readOnly()) return;
    if (activePointerId !== null && activePointerId !== event.pointerId) return;
    suppressClick = false;
    if ((event.target as Element).closest(".wire-hit, .wire")) return;

    // Pan mode: one finger drags the canvas horizontally while vertical
    // gestures keep scrolling the page. Pinch remains a separate two-finger
    // gesture handled by the touch listeners on the wrapper.
    if (compact() && mode() === "pan" && event.pointerType === "touch") {
      const wrapper = wrapperRef;
      if (!wrapper || !claimPointer(event)) return;
      panRef = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        startScrollLeft: wrapper.scrollLeft,
        moved: false,
        axis: null,
      };
      svgRef?.setPointerCapture?.(event.pointerId);
      return;
    }

    if (compact()) {
      if (options.pendingWire) {
        options.dispatch({ type: "cancel-wire" });
        return;
      }
      if (mode() === "wire") return;
    } else if (options.pendingWire) {
      options.dispatch({ type: "cancel-wire" });
      return;
    }

    const point = toCanvas(event);
    clearSelectionState();
    updateMarquee({ start: point, current: point });
    if (!claimPointer(event)) return;
    svgRef?.setPointerCapture?.(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent) => {
    if (readOnly() || activePointerId === null || event.pointerId !== activePointerId) return;
    const pan = panRef;
    if (pan) {
      const dx = event.clientX - pan.startX;
      const dy = event.clientY - pan.startY;
      if (!pan.axis) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) < PAN_AXIS_LOCK) return;
        if (Math.abs(dx) <= Math.abs(dy)) {
          pan.axis = "vertical";
          clearPan();
          activePointerId = null;
          return;
        }
        pan.axis = "horizontal";
        pan.moved = true;
        setPanning(true);
      }
      if (wrapperRef) wrapperRef.scrollLeft = pan.startScrollLeft - dx;
      return;
    }
    const point = toCanvas(event);
    if (marqueeRef) {
      updateMarquee({ ...marqueeRef, current: point });
      return;
    }
    if (options.pendingWire) setCursor(point);
    const drag = dragRef;
    if (!drag) return;
    if (
      !drag.moved &&
      Math.max(Math.abs(point.x - drag.startX), Math.abs(point.y - drag.startY)) <
        NODE_DRAG_THRESHOLD
    ) {
      return;
    }
    drag.moved = true;
    drag.capture?.setPointerCapture?.(event.pointerId);
    options.dispatch({
      type: "move-node",
      id: drag.id,
      x: Math.max(0, Math.round(point.x - drag.dx)),
      y: Math.max(0, Math.round(point.y - drag.dy)),
    });
  };

  const endPointerInteraction = (event?: PointerEvent) => {
    if (event && activePointerId !== null && event.pointerId !== activePointerId) return;
    if (panRef) {
      if (panRef.moved) suppressClick = true;
      clearPan();
      activePointerId = null;
      return;
    }
    if (readOnly()) {
      finishNodeDrag();
      activePointerId = null;
      return;
    }
    const nodeDrag = dragRef;
    if (nodeDrag?.moved) suppressClick = true;
    if (event && nodeDrag?.capture?.hasPointerCapture?.(event.pointerId)) {
      nodeDrag.capture.releasePointerCapture?.(event.pointerId);
    }
    const currentMarquee = marqueeRef;
    if (currentMarquee) {
      const point = event ? toCanvas(event) : currentMarquee.current;
      const rectangle = rectangleBetween(currentMarquee.start, point);
      if (rectangle.width >= MARQUEE_MIN_SIZE && rectangle.height >= MARQUEE_MIN_SIZE) {
        setSelectedNodeIds(
          marqueeSelection(options.graph.nodes, options.components, rectangle, portSpacing()),
        );
      } else {
        setSelectedNodeIds([]);
      }
      updateMarquee(null);
      if (event && svgRef?.hasPointerCapture?.(event.pointerId)) {
        svgRef.releasePointerCapture?.(event.pointerId);
      }
    }
    finishNodeDrag();
    activePointerId = null;
  };

  const setMode = (next: CircuitCanvasMode) => {
    if (readOnly()) return;
    clearPan();
    finishNodeDrag();
    activePointerId = null;
    updateMarquee(null);
    if (next !== "wire" && options.pendingWire) options.dispatch({ type: "cancel-wire" });
    setModeSignal(next);
  };

  const fitCanvas = () => {
    const wrapper = wrapperRef;
    if (!wrapper || !compact()) {
      setZoom(1);
      return;
    }
    const availableWidth = Math.max(1, wrapper.clientWidth - 2);
    const next = clampZoom(Math.min(1, availableWidth / bounds().width));
    setZoom(next);
    wrapper.scrollLeft = 0;
    wrapper.scrollTop = 0;
  };

  const resetZoom = () => {
    const wrapper = wrapperRef;
    const previous = zoom();
    if (!wrapper || previous === 1) {
      setZoom(1);
      return;
    }
    const centerX = (wrapper.scrollLeft + wrapper.clientWidth / 2) / previous;
    setZoom(1);
    requestAnimationFrame(() => {
      wrapper.scrollLeft = Math.max(0, centerX - wrapper.clientWidth / 2);
      wrapper.scrollTop = 0;
    });
  };

  const pinchStart = (event: TouchEvent) => {
    if (readOnly() || !compact() || event.touches.length !== 2) return;
    event.preventDefault();
    clearPan();
    finishNodeDrag();
    activePointerId = null;
    updateMarquee(null);
    const wrapper = wrapperRef;
    if (!wrapper) return;
    const [first, second] = Array.from(event.touches);
    const rect = wrapper.getBoundingClientRect();
    const midpointX = (first.clientX + second.clientX) / 2;
    const midpointY = (first.clientY + second.clientY) / 2;
    const currentZoom = zoom();
    pinchRef = {
      distance: Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY),
      zoom: currentZoom,
      contentX: (wrapper.scrollLeft + midpointX - rect.left) / currentZoom,
      contentY: (wrapper.scrollTop + midpointY - rect.top) / currentZoom,
      midpointX: midpointX - rect.left,
      midpointY: midpointY - rect.top,
    };
  };

  const pinchMove = (event: TouchEvent) => {
    const pinch = pinchRef;
    if (!pinch || event.touches.length < 2) return;
    event.preventDefault();
    const [first, second] = Array.from(event.touches);
    const distance = Math.hypot(second.clientX - first.clientX, second.clientY - first.clientY);
    if (distance <= 0 || pinch.distance <= 0) return;
    const nextZoom = clampZoom(pinch.zoom * (distance / pinch.distance));
    setZoom(nextZoom);
    if (!wrapperRef) return;
    wrapperRef.scrollLeft = pinch.contentX * nextZoom - pinch.midpointX;
    wrapperRef.scrollTop = pinch.contentY * nextZoom - pinch.midpointY;
  };

  const pinchEnd = (event: TouchEvent) => {
    if (event.touches.length < 2) pinchRef = null;
  };

  const detachTouchListeners = () => {
    if (!wrapperRef) return;
    wrapperRef.removeEventListener("touchstart", pinchStart);
    wrapperRef.removeEventListener("touchmove", pinchMove);
    wrapperRef.removeEventListener("touchend", pinchEnd);
    wrapperRef.removeEventListener("touchcancel", pinchEnd);
  };

  const setWrapperRef = (element: HTMLDivElement) => {
    detachTouchListeners();
    wrapperRef = element;
    element.addEventListener("touchstart", pinchStart, { passive: false });
    element.addEventListener("touchmove", pinchMove, { passive: false });
    element.addEventListener("touchend", pinchEnd);
    element.addEventListener("touchcancel", pinchEnd);
  };

  onCleanup(detachTouchListeners);

  createEffect(
    () => readOnly(),
    (isReadOnly) => {
      if (isReadOnly) return;
      const onKeyDown = (event: KeyboardEvent) => {
        if (
          document.querySelector(
            'dialog[open], [role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]',
          )
        ) {
          return;
        }
        const target = event.target;
        if (
          target instanceof Element &&
          target.closest("input, textarea, select, [contenteditable='true']")
        ) {
          return;
        }

        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
          event.preventDefault();
          options.dispatch({ type: "undo" });
          return;
        }
        if (event.key !== "Delete") return;

        const ids = actionableNodeIds();
        if (ids.length === 0) return;
        event.preventDefault();
        options.dispatch({ type: "delete-nodes", ids });
        setSelectedNodeIds([]);
      };

      window.addEventListener("keydown", onKeyDown);
      return () => window.removeEventListener("keydown", onKeyDown);
    },
  );

  const toggleCollapse = (node: CircuitNode) => {
    if (readOnly()) {
      setCollapsedOverrides((overrides) => ({
        ...overrides,
        [node.id]: !collapsedOf(node),
      }));
      return;
    }
    options.dispatch({ type: "toggle-collapse-node", id: node.id });
  };

  const consumeSuppressClick = () => {
    if (!suppressClick) return false;
    suppressClick = false;
    return true;
  };

  const handleCanvasClick = (event: MouseEvent) => {
    if (readOnly()) return;
    if (consumeSuppressClick()) {
      event.preventDefault();
      return;
    }
    if (options.pendingWire) {
      options.dispatch({ type: "cancel-wire" });
      return;
    }
    if (!compact() || mode() === "marquee") return;
    const target = event.target as Element;
    if (
      target.closest(".circuit-node, .wire-hit, .wire, .port-hit, .pin-hit, .node-collapse-toggle")
    ) {
      return;
    }
    clearSelectionState();
  };

  const createComponent = (form: ComponentizeForm) => {
    options.dispatch({
      type: "componentize-selection",
      selectedIds: selection().selectedIds,
      name: form.name,
      inputNames: form.inputNames,
      outputNames: form.outputNames,
      inputPortKeys: form.inputPortKeys,
      outputPortKeys: form.outputPortKeys,
    });
    setComponentDialogOpen(false);
    setSelectedNodeIds([]);
    setSelectedEdgeId(null);
  };

  const selectEdge = (edgeId: string) => {
    setSelectedNodeIds([]);
    setSelectedEdgeId(edgeId);
    options.dispatch({ type: "select-node", id: null });
  };

  const deleteSelection = () => {
    const edgeId = selectedEdgeId();
    if (edgeId) {
      options.dispatch({ type: "delete-edge", id: edgeId });
      setSelectedEdgeId(null);
      return;
    }
    const ids = actionableNodeIds();
    if (ids.length === 0) return;
    options.dispatch({ type: "delete-nodes", ids });
    setSelectedNodeIds([]);
  };

  const toggleSelectedCollapse = () => {
    const node = selectedNode();
    if (node?.kind === "component") toggleCollapse(node);
  };

  return {
    bounds,
    nodesById,
    selection,
    selectedNode,
    marqueeRectangle,
    pendingWirePath,
    selectedNodeIds,
    selectedEdgeId,
    componentDialogOpen,
    collapsedOf,
    compact,
    mode,
    zoom,
    panning,
    portSpacing,
    readOnly,
    setSvgRef: (element: SVGSVGElement) => {
      svgRef = element;
    },
    setWrapperRef,
    setMode,
    fitCanvas,
    resetZoom,
    onNodePointerDown,
    onPortPointerDown,
    onCanvasPointerDown,
    onPointerMove,
    endPointerInteraction,
    handleCanvasClick,
    consumeSuppressClick,
    toggleCollapse,
    toggleSelectedCollapse,
    startWire: (nodeId: string, port: string) => {
      if (compact()) {
        const current = mode();
        if (current === "pan") setModeSignal("wire");
        else if (current !== "wire") return;
      }
      options.dispatch({ type: "start-wire", from: { node: nodeId, port } });
    },
    completeWire: (nodeId: string, port: string) => {
      if (options.pendingWire) {
        options.dispatch({ type: "complete-wire", to: { node: nodeId, port } });
      }
    },
    toggleInput: (nodeId: string) => options.dispatch({ type: "toggle-input", id: nodeId }),
    deleteEdge: (edgeId: string) => {
      if (selectedEdgeId() === edgeId) setSelectedEdgeId(null);
      options.dispatch({ type: "delete-edge", id: edgeId });
    },
    selectEdge,
    deleteSelection,
    undo: () => options.dispatch({ type: "undo" }),
    openComponentDialog: () => setComponentDialogOpen(true),
    closeComponentDialog: () => setComponentDialogOpen(false),
    clearSelection: clearSelectionState,
    createComponent,
  };
}
