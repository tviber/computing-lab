import { fireEvent, render, screen } from "@solidjs/testing-library";
import { createSignal, flush } from "solid-js";
import { afterEach, describe, expect, it, vi } from "vitest";
import { halfAdderGraph } from "../domain/fixtures";
import type { CircuitGraph } from "../domain/graph";
import { CircuitCanvas } from "./CircuitCanvas";
import { COLLAPSED_NODE_HEIGHT } from "./geometry";

const componentGraph: CircuitGraph = {
  nodes: [{ id: "half-adder", kind: "component", name: "HalfAdder", x: 120, y: 80 }],
  edges: [],
};

const numericComponentGraph: CircuitGraph = {
  nodes: [{ id: "add4", kind: "component", name: "Add4", x: 120, y: 80 }],
  edges: [],
};

const legacyAdd4Graph: CircuitGraph = {
  nodes: [
    { id: "s3", kind: "output", name: "S3", x: 720, y: 40 },
    { id: "s2", kind: "output", name: "S2", x: 720, y: 86 },
    { id: "s1", kind: "output", name: "S1", x: 720, y: 132 },
    { id: "s0", kind: "output", name: "S0", x: 720, y: 178 },
    { id: "cout", kind: "output", name: "Cout", x: 720, y: 224 },
  ],
  edges: [],
};

describe("CircuitCanvas", () => {
  const originalAnimate = Object.getOwnPropertyDescriptor(SVGElement.prototype, "animate");
  afterEach(() => {
    if (originalAnimate) Object.defineProperty(SVGElement.prototype, "animate", originalAnimate);
    else delete (SVGElement.prototype as Partial<SVGElement>).animate;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("pulses evaluated changes but stays still after collapse, expansion or a floating signal", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const animate = vi.fn(() => {
      const animation = Object.assign(new EventTarget(), {
        playState: "running",
        cancel: vi.fn(() => {
          animation.playState = "idle";
          animation.dispatchEvent(new Event("cancel"));
        }),
      });
      return animation;
    });
    Object.defineProperty(SVGElement.prototype, "animate", { configurable: true, value: animate });
    const [collapsed, setCollapsed] = createSignal(false);
    const [value, setValue] = createSignal<0 | 1 | null | undefined>(0);
    const { container, unmount } = render(() => (
      <CircuitCanvas
        components={{ HalfAdder: halfAdderGraph() }}
        dispatch={vi.fn()}
        graph={{
          nodes: [
            {
              id: "half-adder",
              kind: "component",
              name: "HalfAdder",
              x: 120,
              y: 80,
              collapsed: collapsed(),
            },
            { id: "out", kind: "output", name: "Sum", x: 420, y: 80 },
          ],
          edges: [
            {
              id: "signal",
              from: { node: "half-adder", port: "Sum" },
              to: { node: "out", port: "in" },
            },
          ],
        }}
        pendingWire={null}
        portValues={value() === undefined ? {} : { "half-adder#Sum": value()! }}
        selectedNodeId={null}
      />
    ));
    flush();
    expect(animate).not.toHaveBeenCalled();
    setValue(1);
    flush();
    expect(animate).toHaveBeenCalledOnce();
    const oldPath = container.querySelector(".wire-signal");
    setCollapsed(true);
    flush();
    expect(container.querySelector(".wire-signal")).toBeNull();
    expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
    setValue(0);
    flush();
    setCollapsed(false);
    flush();
    expect(container.querySelector(".wire-signal")).not.toBe(oldPath);
    expect(animate).toHaveBeenCalledOnce();
    setValue(null);
    flush();
    setValue(1);
    flush();
    expect(animate).toHaveBeenCalledOnce();
    setValue(undefined);
    flush();
    setValue(1);
    flush();
    expect(animate).toHaveBeenCalledOnce();
    setValue(0);
    flush();
    expect(animate).toHaveBeenCalledTimes(2);
    expect(container.querySelector(".wire")).toHaveAttribute(
      "d",
      container.querySelector(".wire-signal")!.getAttribute("d"),
    );
    unmount();
  });

  it("labels component output ports at the exit side", () => {
    render(() => (
      <CircuitCanvas
        components={{ HalfAdder: halfAdderGraph() }}
        dispatch={vi.fn()}
        graph={componentGraph}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    expect(screen.getByText("Sum", { selector: ".port-label.is-out" })).toBeInTheDocument();
    expect(screen.getByText("Carry", { selector: ".port-label.is-out" })).toBeInTheDocument();
  });

  it("orders numbered component output ports from low bit to high bit", () => {
    render(() => (
      <CircuitCanvas
        components={{ Add4: legacyAdd4Graph }}
        dispatch={vi.fn()}
        graph={numericComponentGraph}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    expect(
      screen
        .getAllByText(/^(S[0-3]|Cout)$/, { selector: ".port-label.is-out" })
        .map((node) => node.textContent),
    ).toEqual(["S0", "S1", "S2", "S3", "Cout"]);
  });

  it("hides every wire connected to a collapsed component", () => {
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{ HalfAdder: halfAdderGraph() }}
        dispatch={dispatch}
        graph={{
          nodes: [
            {
              id: "half-adder",
              kind: "component",
              name: "HalfAdder",
              collapsed: true,
              x: 120,
              y: 80,
            },
            { id: "out", kind: "output", name: "Sum", x: 420, y: 80 },
            { id: "source", kind: "input", name: "A", value: 1, x: 20, y: 250 },
            { id: "other-out", kind: "output", name: "Other", x: 420, y: 250 },
          ],
          edges: [
            {
              id: "hidden",
              from: { node: "half-adder", port: "Sum" },
              to: { node: "out", port: "in" },
            },
            {
              id: "visible",
              from: { node: "source", port: "out" },
              to: { node: "other-out", port: "in" },
            },
          ],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    expect(screen.getAllByRole("button", { name: /连线/ })).toHaveLength(1);
    const toggle = screen.getByRole("button", { name: "展开组件 HalfAdder", expanded: false });
    expect(screen.getByText("HalfAdder")).toBeInTheDocument();
    expect(container.querySelector(".circuit-node.is-collapsed .node-body")).toHaveAttribute(
      "height",
      String(COLLAPSED_NODE_HEIGHT),
    );
    expect(container.querySelectorAll(".circuit-node.is-collapsed .port")).toHaveLength(0);
    fireEvent.click(toggle);
    expect(dispatch).toHaveBeenCalledWith({ type: "toggle-collapse-node", id: "half-adder" });
  });

  it("supports undo and deleting the selected node from keyboard shortcuts", () => {
    const dispatch = vi.fn();
    render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId="gate"
      />
    ));
    flush();

    fireEvent.keyDown(window, { key: "z", ctrlKey: true });
    fireEvent.keyDown(window, { key: "Delete" });

    expect(dispatch).toHaveBeenCalledWith({ type: "undo" });
    expect(dispatch).toHaveBeenCalledWith({ type: "delete-nodes", ids: ["gate"] });
  });

  it.each([1, 2])("deletes %i marquee-selected nodes with the desktop button", (count) => {
    const dispatch = vi.fn();
    render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [
            { id: "first", kind: "not", x: 200, y: 40 },
            { id: "second", kind: "not", x: 200, y: 140 },
            { id: "outside", kind: "not", x: 500, y: 40 },
          ],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    expect(screen.queryByRole("button", { name: "删除选中元件" })).not.toBeInTheDocument();
    const canvas = screen.getByRole("application", { name: "电路画布" });
    const bottom = count === 1 ? 120 : 240;
    fireEvent.pointerDown(canvas, { clientX: 150, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 400, clientY: bottom, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 400, clientY: bottom, pointerId: 1 });
    flush();

    fireEvent.click(screen.getByRole("button", { name: "删除选中元件" }));
    flush();

    expect(dispatch).toHaveBeenCalledWith({
      type: "delete-nodes",
      ids: count === 1 ? ["first"] : ["first", "second"],
    });
    expect(screen.queryByRole("button", { name: "删除选中元件" })).not.toBeInTheDocument();
  });

  it("offers the desktop delete button for a single externally selected node", () => {
    const dispatch = vi.fn();
    render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{ nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }], edges: [] }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId="gate"
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: "删除选中元件" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "delete-nodes", ids: ["gate"] });
  });

  it("does not toggle an input after dragging its node", () => {
    const dispatch = vi.fn();
    const graph: CircuitGraph = {
      nodes: [
        { id: "input", kind: "input", name: "A", value: 0, x: 40, y: 40 },
        { id: "output", kind: "output", name: "Y", x: 420, y: 40 },
      ],
      edges: [],
    };
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={graph}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    const input = screen.getByRole("button", { name: "切换 A，当前 0" });
    const canvas = screen.getByRole("application", { name: "电路画布" });
    fireEvent.pointerDown(input, { clientX: 50, clientY: 50, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 120, clientY: 90, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 120, clientY: 90, pointerId: 1 });
    fireEvent.click(input);

    expect(dispatch).toHaveBeenCalledWith({ type: "move-node", id: "input", x: 110, y: 80 });
    expect(dispatch).toHaveBeenCalledWith({ type: "finish-node-move" });
    expect(dispatch).not.toHaveBeenCalledWith({ type: "toggle-input", id: "input" });
    expect(container.querySelector('[aria-label="切换 A，当前 0"]')).toBeInTheDocument();
  });

  it("toggles an input when it is clicked without moving", () => {
    const dispatch = vi.fn();
    render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [{ id: "input", kind: "input", name: "A", value: 0, x: 40, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: "切换 A，当前 0" }));

    expect(dispatch).toHaveBeenCalledWith({ type: "toggle-input", id: "input" });
  });

  it("offers dynamic component ports after a marquee selection", () => {
    const graph: CircuitGraph = {
      nodes: [
        { id: "a", kind: "input", name: "A", value: 0, x: 40, y: 40 },
        { id: "b", kind: "input", name: "B", value: 0, x: 40, y: 86 },
        { id: "gate", kind: "and", x: 200, y: 40 },
        { id: "out", kind: "output", name: "P", x: 420, y: 40 },
      ],
      edges: [
        { id: "a-gate", from: { node: "a", port: "out" }, to: { node: "gate", port: "in0" } },
        { id: "b-gate", from: { node: "b", port: "out" }, to: { node: "gate", port: "in1" } },
        { id: "gate-out", from: { node: "gate", port: "out" }, to: { node: "out", port: "in" } },
      ],
    };
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={vi.fn()}
        graph={graph}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    const canvas = screen.getByRole("application", { name: "电路画布" });
    fireEvent.pointerDown(canvas, { clientX: 150, clientY: 20, pointerId: 1 });
    fireEvent.pointerMove(canvas, { clientX: 400, clientY: 180, pointerId: 1 });
    fireEvent.pointerUp(canvas, { clientX: 400, clientY: 180, pointerId: 1 });
    flush();

    expect(container.querySelector(".circuit-canvas-tools")).toHaveTextContent("已框选 1 个元件");
    fireEvent.click(screen.getByRole("button", { name: "封装为自定义组件" }));
    flush();
    expect(screen.getByRole("dialog", { name: "把框选部分变成组件" })).toBeInTheDocument();
    expect(screen.getByText("入口（2）")).toBeInTheDocument();
    expect(screen.getByText("出口（1）")).toBeInTheDocument();
    const mappings = screen.getByLabelText("端口对应关系");
    const dataTransfer = {
      effectAllowed: "",
      setData: vi.fn(),
    };
    const portRows = document.querySelectorAll(".custom-component-port-row");
    fireEvent.dragStart(screen.getByLabelText("拖动入口 2"), { dataTransfer });
    flush();
    fireEvent.dragOver(portRows[0], { dataTransfer });
    flush();
    fireEvent.drop(portRows[0], { dataTransfer });
    flush();
    expect(mappings).toHaveTextContent(/B\s*→\s*输入 1/);
    expect(mappings).toHaveTextContent(/A\s*→\s*输入 2/);
    expect(mappings.querySelector(".disclosure-trigger")).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByText("查看详细端口对应关系"));
    flush();
    expect(mappings.querySelector(".disclosure-trigger")).toHaveAttribute("aria-expanded", "true");
    expect(mappings).toHaveTextContent("I0当前名：B← B 的 out → AND（gate） 的 in1");
    expect(mappings).toHaveTextContent("O0当前名：P← AND（gate） 的 out → P 的 in");
  });

  it("exposes touch modes while keeping pan as the default native-scroll mode", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={vi.fn()}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    expect(screen.getByRole("toolbar", { name: "画布触控工具" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "平移" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "连线" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "框选" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "全览" })).toBeInTheDocument();
    expect(screen.getByText("双指缩放")).toBeInTheDocument();
    expect(container.querySelector(".circuit-canvas-wrap")).not.toHaveClass("is-touch-editing");

    fireEvent.click(screen.getByRole("button", { name: "连线" }));
    flush();
    expect(screen.getByRole("button", { name: "连线" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".circuit-canvas-wrap")).toHaveClass("is-touch-editing");

    Object.defineProperty(container.querySelector(".circuit-canvas-wrap"), "clientWidth", {
      configurable: true,
      value: 410,
    });
    fireEvent.click(screen.getByRole("button", { name: "全览" }));
    flush();
    expect(screen.getByText("50%")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "恢复 100% 缩放" }));
    flush();
    expect(screen.getByText("100%")).toBeInTheDocument();
  });

  it("pans the canvas horizontally with one finger in pan mode", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={vi.fn()}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));
    const wrapper = container.querySelector(".circuit-canvas-wrap") as HTMLElement;
    Object.defineProperty(wrapper, "scrollLeft", {
      configurable: true,
      value: 120,
      writable: true,
    });
    const svg = container.querySelector(".circuit-canvas")!;
    fireEvent.pointerDown(svg, {
      clientX: 300,
      clientY: 200,
      pointerId: 7,
      pointerType: "touch",
    });
    flush();
    fireEvent.pointerMove(svg, {
      clientX: 240,
      clientY: 200,
      pointerId: 7,
      pointerType: "touch",
    });
    flush();
    expect(wrapper.scrollLeft).toBe(180);
    fireEvent.pointerUp(svg, { pointerId: 7, pointerType: "touch" });
  });

  it("leaves vertical drags over the canvas to native page scrolling", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={vi.fn()}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));
    const wrapper = container.querySelector(".circuit-canvas-wrap") as HTMLElement;
    Object.defineProperty(wrapper, "scrollLeft", {
      configurable: true,
      value: 120,
      writable: true,
    });
    const svg = container.querySelector(".circuit-canvas")!;
    fireEvent.pointerDown(svg, {
      clientX: 300,
      clientY: 200,
      pointerId: 8,
      pointerType: "touch",
    });
    fireEvent.pointerMove(svg, {
      clientX: 296,
      clientY: 220,
      pointerId: 8,
      pointerType: "touch",
    });
    flush();
    expect(wrapper.scrollLeft).toBe(120);
    fireEvent.pointerUp(svg, { pointerId: 8, pointerType: "touch" });
  });

  it("selects a node first, then drags it in touch pan mode", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));
    const node = container.querySelector(".circuit-node")!;
    fireEvent.pointerDown(node, {
      clientX: 220,
      clientY: 60,
      pointerId: 1,
      pointerType: "touch",
    });
    expect(dispatch).toHaveBeenCalledWith({ type: "select-node", id: "gate" });
    expect(dispatch).not.toHaveBeenCalledWith({ type: "start-node-move", id: "gate" });
    fireEvent.pointerUp(node, { pointerId: 1 });
    flush();
    expect(container.querySelector(".circuit-node")).toHaveClass("is-selected");

    dispatch.mockClear();
    fireEvent.pointerDown(node, {
      clientX: 220,
      clientY: 60,
      pointerId: 2,
      pointerType: "touch",
    });
    expect(dispatch).toHaveBeenCalledWith({ type: "start-node-move", id: "gate" });
    expect(screen.getByRole("button", { name: "平移" })).toHaveAttribute("aria-pressed", "true");
  });

  it("shows selection styling only for removable nodes", () => {
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={vi.fn()}
        graph={{
          nodes: [
            { id: "a", kind: "input", name: "A", x: 0, y: 0 },
            { id: "b", kind: "input", name: "B", x: 0, y: 40 },
            { id: "gate", kind: "and", x: 80, y: 20 },
            { id: "carry", kind: "output", name: "Carry", x: 160, y: 20 },
          ],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId="gate"
      />
    ));

    expect(
      [...container.querySelectorAll(".kind-input")].every(
        (node) => !node.classList.contains("is-selected"),
      ),
    ).toBe(true);
    expect(container.querySelector(".kind-output")).not.toHaveClass("is-selected");
    expect(container.querySelector(".kind-and")).toHaveClass("is-selected");
  });

  it("switches touch pan to wire mode when an output port is tapped", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));
    const port = [...container.querySelectorAll(".port-hit")].find((element) =>
      element.getAttribute("aria-label")?.includes("输出"),
    );
    expect(port).toBeTruthy();
    fireEvent.click(port!);
    expect(dispatch).toHaveBeenCalledWith({
      type: "start-wire",
      from: { node: "gate", port: "out" },
    });
    flush();
    expect(screen.getByRole("button", { name: "连线" })).toHaveAttribute("aria-pressed", "true");
  });

  it("follows a mouse with a dashed pending wire but ignores touch pointers", () => {
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [{ id: "a", kind: "input", name: "A", x: 40, y: 40, value: 0 }],
          edges: [],
        }}
        pendingWire={{ from: { node: "a", port: "out" } }}
        portValues={{ "a#out": 0 }}
        selectedNodeId={null}
      />
    ));
    const svg = container.querySelector(".circuit-canvas")!;

    fireEvent.pointerMove(svg, {
      clientX: 240,
      clientY: 160,
      pointerId: 1,
      pointerType: "mouse",
    });
    flush();
    const pending = container.querySelector(".wire.is-pending");
    expect(pending).not.toBeNull();
    const firstPath = pending!.getAttribute("d");

    fireEvent.pointerMove(svg, {
      clientX: 300,
      clientY: 220,
      pointerId: 1,
      pointerType: "mouse",
    });
    flush();
    expect(container.querySelector(".wire.is-pending")!.getAttribute("d")).not.toBe(firstPath);

    fireEvent.pointerMove(svg, {
      clientX: 320,
      clientY: 240,
      pointerId: 2,
      pointerType: "touch",
    });
    flush();
    expect(container.querySelector(".wire.is-pending")).toBeNull();
  });

  it("zooms with a two-finger pinch inside the canvas", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={vi.fn()}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    const wrapper = container.querySelector(".circuit-canvas-wrap")!;
    fireEvent.touchStart(wrapper, {
      touches: [
        { clientX: 100, clientY: 100 },
        { clientX: 200, clientY: 100 },
      ],
    });
    fireEvent.touchMove(wrapper, {
      touches: [
        { clientX: 100, clientY: 100 },
        { clientX: 300, clientY: 100 },
      ],
    });
    flush();
    expect(screen.getByText("200%")).toBeInTheDocument();
  });

  it("finishes an active node move when the touch tool changes", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [{ id: "gate", kind: "not", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    fireEvent.click(screen.getByRole("button", { name: "连线" }));
    flush();
    fireEvent.pointerDown(container.querySelector(".circuit-node")!, {
      clientX: 220,
      clientY: 60,
      pointerId: 1,
      pointerType: "touch",
    });
    expect(dispatch).toHaveBeenCalledWith({ type: "start-node-move", id: "gate" });

    fireEvent.click(screen.getByRole("button", { name: "框选" }));
    flush();
    expect(dispatch).toHaveBeenCalledWith({ type: "finish-node-move" });
  });

  it("uses non-overlapping port hit discs and a 44px wire hit path", () => {
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [
            { id: "input", kind: "input", name: "A", value: 0, x: 40, y: 40 },
            { id: "output", kind: "output", name: "Y", x: 420, y: 40 },
          ],
          edges: [
            {
              id: "wire",
              from: { node: "input", port: "out" },
              to: { node: "output", port: "in" },
            },
          ],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    const portHits = [...container.querySelectorAll(".port-hit")];
    expect(portHits).not.toHaveLength(0);
    for (const hit of portHits) expect(hit).toHaveAttribute("r", "9");

    const inputNode = container.querySelector(".circuit-node.kind-input")!;
    const pinHit = inputNode.querySelector(".pin-hit")!;
    const portHit = inputNode.querySelector(".port-hit")!;
    expect(pinHit.compareDocumentPosition(portHit) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    const wireHit = container.querySelector(".wire-hit")!;
    expect(wireHit).toHaveAttribute("stroke-width", "44");
    fireEvent.click(wireHit);
    expect(dispatch).toHaveBeenCalledWith({ type: "delete-edge", id: "wire" });
  });

  it("places compact port targets on the same 44px rhythm as their labels", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={vi.fn()}
        graph={{
          nodes: [{ id: "gate", kind: "xor", x: 200, y: 40 }],
          edges: [],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    const gate = container.querySelector(".circuit-node.kind-xor")!;
    const body = gate.querySelector(".node-body")!;
    expect(body).toHaveAttribute("height", "118");

    const ports = [...gate.querySelectorAll(".port-hit")];
    const outputs = ports.filter((port) => port.getAttribute("aria-label")?.includes("输出"));
    const inputs = ports.filter((port) => port.getAttribute("aria-label")?.includes("输入"));
    expect(outputs.map((port) => port.getAttribute("cy"))).toEqual(["44"]);
    expect(inputs.map((port) => port.getAttribute("cy"))).toEqual(["44", "88"]);

    const labels = [...gate.querySelectorAll(".port-label")];
    expect(labels.map((label) => label.getAttribute("y"))).toEqual(["47", "91", "47"]);
  });

  it("selects an edge on compact screens and keeps its action bar outside the scroll surface", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={{
          nodes: [
            { id: "input", kind: "input", name: "A", value: 0, x: 40, y: 40 },
            { id: "output", kind: "output", name: "Y", x: 420, y: 40 },
          ],
          edges: [
            {
              id: "wire",
              from: { node: "input", port: "out" },
              to: { node: "output", port: "in" },
            },
          ],
        }}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    fireEvent.click(container.querySelector(".wire-hit")!);
    flush();
    expect(dispatch).not.toHaveBeenCalledWith({ type: "delete-edge", id: "wire" });
    expect(dispatch).toHaveBeenCalledWith({ type: "select-node", id: null });
    const tools = container.querySelector(".circuit-canvas-tools")!;
    expect(tools).toHaveTextContent("已选中 1 条连线");
    expect(container.querySelector(".circuit-canvas-wrap")!.contains(tools)).toBe(false);
    expect(container.querySelector(".wire")).toHaveClass("is-selected");

    fireEvent.click(screen.getByRole("button", { name: "删除连线" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "delete-edge", id: "wire" });
  });

  it("offers delete, collapse and undo actions for a selected component on touch", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const dispatch = vi.fn();
    const { container } = render(() => (
      <CircuitCanvas
        components={{ HalfAdder: halfAdderGraph() }}
        dispatch={dispatch}
        graph={componentGraph}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    expect(container.querySelector(".node-collapse-hit")).toHaveAttribute("width", "44");
    expect(container.querySelector(".node-collapse-hit")).toHaveAttribute("height", "44");
    const portHits = [...container.querySelectorAll(".port-hit")];
    expect(portHits).not.toHaveLength(0);
    for (const hit of portHits) expect(hit).toHaveAttribute("r", "22");
    fireEvent.pointerDown(container.querySelector(".circuit-node")!, {
      clientX: 100,
      clientY: 100,
      pointerId: 1,
      pointerType: "touch",
    });
    flush();

    expect(dispatch).toHaveBeenCalledWith({ type: "select-node", id: "half-adder" });
    fireEvent.click(screen.getByRole("button", { name: "折叠组件" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "toggle-collapse-node", id: "half-adder" });
    fireEvent.click(screen.getByRole("button", { name: "撤销" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "undo" });
    fireEvent.click(screen.getByRole("button", { name: "删除元件" }));
    expect(dispatch).toHaveBeenCalledWith({ type: "delete-nodes", ids: ["half-adder"] });
  });

  it("ignores a second pointer while the first is editing", () => {
    vi.stubGlobal("matchMedia", () => Object.assign(new EventTarget(), { matches: true }));
    const dispatch = vi.fn();
    const graph: CircuitGraph = {
      nodes: [
        { id: "input", kind: "input", name: "A", value: 0, x: 40, y: 40 },
        { id: "gate", kind: "not", x: 220, y: 40 },
      ],
      edges: [],
    };
    const { container } = render(() => (
      <CircuitCanvas
        components={{}}
        dispatch={dispatch}
        graph={graph}
        pendingWire={null}
        portValues={{}}
        selectedNodeId={null}
      />
    ));

    const nodes = container.querySelectorAll(".circuit-node");
    fireEvent.pointerDown(nodes[0], {
      clientX: 60,
      clientY: 60,
      pointerId: 1,
      pointerType: "touch",
    });
    fireEvent.pointerDown(nodes[1], {
      clientX: 260,
      clientY: 60,
      pointerId: 2,
      pointerType: "touch",
    });

    const selectedIds = dispatch.mock.calls
      .map(([action]) => action)
      .filter((action) => action.type === "select-node")
      .map((action) => action.id);
    expect(selectedIds).toEqual(["input"]);
  });
});
