/**
 * Shared types, selectors, scaffold helpers, and undo/dirty-stage utilities
 * for the calculator lesson state machine. Pure transitions only.
 */

import type { CaseResult } from "../domain/evaluate.ts";
import {
  emptyGraph,
  gateInputPorts,
  gateOutputPorts,
  type Bit,
  type CircuitGraph,
  type CircuitNode,
  type ComponentDef,
  type NodeKind,
  type PortRef,
} from "../domain/graph.ts";
import {
  getStage,
  stagePrerequisites,
  type StageDef,
  type StageLessonStep,
} from "../domain/stages.ts";

export type { SaveStatus } from "../../../shared/lab/contracts.ts";
import {
  markSaveStatus,
  type SaveStatusByStage,
  type SyncConflictByStage,
} from "../../../shared/lab/saveStatus.ts";

/** First failing hidden case, echoed back by the judge for display. */
export type Counterexample = {
  name: string;
  category: string;
  inputs: Record<string, Bit>;
  expected: Record<string, Bit>;
  actual: Record<string, Bit | null>;
};

export type PendingWire = { from: PortRef } | null;

export type RunOutcome = {
  results: CaseResult[];
  score: number;
  total: number;
} | null;

export type JudgeOutcome = {
  score: number;
  total: number;
  passed: boolean;
  categories: Record<string, { passed: number; total: number }>;
  counterexample: Counterexample | null;
  passedStages: number[];
  error: string | null;
  unlockedComponent: string | null;
  /** Library revision after the judgement's own write (null = untouched). */
  componentsRevision: number | null;
  /** Authoritative library after the judgement's write, paired with componentsRevision. */
  unlockedSubmodules: ComponentDef[] | null;
} | null;

export type UndoSnapshot = {
  stageIndex: number;
  graph: CircuitGraph;
  lessonStep?: number;
  unlockedSubmodules?: ComponentDef[];
  drafts?: Record<number, CircuitGraph>;
};

export type ComponentCatalog = Record<string, CircuitGraph | ComponentDef>;

export type CalculatorLessonState = {
  stageIndex: number;
  /** Next mainline stage; optional side challenges never advance this value. */
  currentStage: number;
  /** Stages fully passed, ascending, deduplicated. */
  passedStages: number[];
  /** Local public-test results for each page of a multi-page lesson. */
  lessonStepPasses: Record<number, Record<string, boolean>>;
  guideAcknowledged: boolean;
  unlockedSubmodules: ComponentDef[];
  /** Monotonic server revision of the component library for OCC saves. */
  componentsRevision: number;
  /** Local mutation sequence of the component library. */
  componentsEditSeq: number;
  /** Highest library edit sequence confirmed by an applied save. */
  componentsConfirmedSeq: number;
  /** Invariant: true iff componentsEditSeq > componentsConfirmedSeq. */
  componentsChanged: boolean;
  /** Restorable backup of local components replaced by a server snapshot. */
  conflictedComponents: ComponentDef[] | null;
  /** Draft graph per stage index. */
  drafts: Record<number, CircuitGraph>;
  /** Restorable local drafts replaced by server copies during conflict resolution. */
  conflictedLocalDrafts: Record<number, CircuitGraph>;
  /** Monotonic server revision per stage for OCC saves. */
  draftRevisions: Record<number, number>;
  /** Undo stack of pre-edit snapshots tagged by stage. */
  past: UndoSnapshot[];
  /** Active node drag kept out of undo history until pointer release. */
  nodeMove: { stageIndex: number; nodeId: string; graph: CircuitGraph } | null;
  selectedNodeId: string | null;
  pendingWire: PendingWire;
  saveStatusByStage: SaveStatusByStage;
  /** Stages with an unreconciled sync-error whose retry trigger must stay visible. */
  unresolvedSyncConflicts: SyncConflictByStage;
  runOutcome: RunOutcome;
  judgeOutcome: JudgeOutcome;
  message: string | null;
  nextId: number;
};

export type CalculatorLessonAction =
  | {
      type: "load-project";
      currentStage: number;
      passedStages: number[];
      guideAcknowledged?: boolean;
      unlockedSubmodules: ComponentDef[];
      drafts: Record<number, CircuitGraph>;
      draftRevisions?: Record<number, number>;
      componentsRevision?: number;
      stageIndex?: number;
      forceStage?: boolean;
      isReset?: boolean;
      draftNotice?: string;
    }
  | { type: "select-stage"; stageIndex: number; force?: boolean }
  | { type: "select-lesson-step"; stepIndex: number; force?: boolean }
  | { type: "undo" }
  | { type: "start-node-move"; id: string }
  | { type: "finish-node-move" }
  | { type: "add-node"; kind: NodeKind; name?: string; value?: Bit; x: number; y: number }
  | {
      type: "componentize-selection";
      selectedIds: string[];
      name: string;
      inputNames: string[];
      outputNames: string[];
      inputPortKeys?: string[];
      outputPortKeys?: string[];
    }
  | {
      type: "edit-custom-component";
      name: string;
      /** New component name; omitted or equal to `name` keeps the old name. */
      newName?: string;
      inputNames: string[];
      outputNames: string[];
      inputPortKeys?: string[];
      outputPortKeys?: string[];
    }
  | { type: "expand-component"; id: string }
  | { type: "toggle-collapse-node"; id: string }
  | { type: "delete-custom-component"; name: string }
  | { type: "move-node"; id: string; x: number; y: number }
  | { type: "select-node"; id: string | null }
  | { type: "delete-node"; id: string }
  | { type: "delete-nodes"; ids: string[] }
  | { type: "toggle-input"; id: string }
  | { type: "start-wire"; from: PortRef }
  | { type: "complete-wire"; to: PortRef }
  | { type: "cancel-wire" }
  | { type: "delete-edge"; id: string }
  | { type: "reset-stage" }
  | { type: "run-public-tests" }
  | { type: "mark-saving"; stageIndex: number }
  | {
      type: "mark-saved";
      stageIndex: number;
      revision?: number;
      componentsRevision?: number;
      /** Library edit sequence carried by the confirming save request. */
      componentsSeq?: number;
    }
  | { type: "mark-save-error"; stageIndex: number }
  | { type: "mark-save-sync-error"; stageIndex: number }
  | {
      type: "resolve-save-conflict";
      stageIndex: number;
      /** Server draft for the stage; absent falls back to the stage scaffold. */
      draft?: CircuitGraph;
      revision?: number;
      unlockedSubmodules?: ComponentDef[];
      componentsRevision?: number;
    }
  | { type: "restore-conflict-draft"; stageIndex: number }
  | { type: "discard-conflict-draft"; stageIndex: number }
  | {
      type: "judge-result";
      /** Stage index captured at submission dispatch time. */
      stageIndex: number;
      outcome: NonNullable<JudgeOutcome>;
    }
  | { type: "acknowledge-full-adder-guide" }
  | { type: "dismiss-message" };

const MAX_UNDO = 50;

export function graphOf(state: CalculatorLessonState, stageIndex = state.stageIndex): CircuitGraph {
  return state.drafts[stageIndex] ?? emptyGraph();
}

export function stageOf(state: CalculatorLessonState): StageDef | undefined {
  return getStage(state.stageIndex);
}

export function lessonStepIndex(state: CalculatorLessonState): number {
  return graphOf(state).lesson?.step ?? 0;
}

export function activeLessonStep(state: CalculatorLessonState): StageLessonStep | undefined {
  const steps = stageOf(state)?.steps;
  if (!steps?.length) return undefined;
  return steps[Math.min(Math.max(lessonStepIndex(state), 0), steps.length - 1)];
}

export function isLessonStepPassed(state: CalculatorLessonState, stepIndex: number): boolean {
  const step = stageOf(state)?.steps?.[stepIndex];
  return Boolean(step && state.lessonStepPasses[state.stageIndex]?.[step.id]);
}

export function lessonStepUnlockLimit(state: CalculatorLessonState): number {
  const steps = stageOf(state)?.steps;
  if (!steps?.length) return 0;
  if (state.passedStages.includes(state.stageIndex)) return steps.length - 1;
  const firstIncomplete = steps.findIndex((_, index) => !isLessonStepPassed(state, index));
  return firstIncomplete === -1 ? steps.length - 1 : firstIncomplete;
}

export function canSubmitLesson(state: CalculatorLessonState): boolean {
  const steps = stageOf(state)?.steps;
  if (!steps?.length) return true;
  return (
    state.passedStages.includes(state.stageIndex) ||
    steps.every((_, index) => isLessonStepPassed(state, index))
  );
}

export function isStageUnlocked(state: CalculatorLessonState, stageIndex: number): boolean {
  const stage = getStage(stageIndex);
  if (!stage) return false;
  return stagePrerequisites(stage).every((index) => state.passedStages.includes(index));
}

export function componentMap(state: CalculatorLessonState): Record<string, CircuitGraph> {
  return Object.fromEntries(state.unlockedSubmodules.map((s) => [s.name, s.graph]));
}

/** Keep custom-component metadata available to the canvas for explicit port ordering. */
export function componentCatalog(state: CalculatorLessonState): Record<string, ComponentDef> {
  return Object.fromEntries(
    state.unlockedSubmodules.map((component) => [component.name, component]),
  );
}

function emptyScaffold(inputs: readonly string[], outputs: readonly string[]): CircuitGraph {
  const nodes: CircuitNode[] = [];
  inputs.forEach((name, index) => {
    nodes.push({ id: `in-${name}`, kind: "input", name, value: 0, x: 40, y: 40 + index * 46 });
  });
  outputs.forEach((name, index) => {
    nodes.push({ id: `out-${name}`, kind: "output", name, x: 720, y: 40 + index * 46 });
  });
  return { nodes, edges: [] };
}

export function scaffoldLessonStep(stageIndex: number, stepIndex: number): CircuitGraph {
  const step = getStage(stageIndex)?.steps?.[stepIndex];
  return step ? emptyScaffold(step.inputs, step.outputs) : emptyGraph();
}

/** A stage starts with its required pins placed at fixed contract positions. */
export function scaffoldGraph(stageIndex: number): CircuitGraph {
  const stage = getStage(stageIndex);
  if (!stage) return emptyGraph();
  if (stage.steps?.length) {
    const steps = stage.steps.map((step) => emptyScaffold(step.inputs, step.outputs));
    return { ...steps[0], lesson: { step: 0, steps } };
  }
  return emptyScaffold(stage.inputs, stage.outputs);
}

export function createCalculatorLessonState(stageIndex = 1): CalculatorLessonState {
  return {
    stageIndex,
    currentStage: stageIndex,
    passedStages: [],
    lessonStepPasses: {},
    guideAcknowledged: false,
    unlockedSubmodules: [],
    componentsRevision: 0,
    componentsEditSeq: 0,
    componentsConfirmedSeq: 0,
    componentsChanged: false,
    conflictedComponents: null,
    drafts: { [stageIndex]: scaffoldGraph(stageIndex) },
    conflictedLocalDrafts: {},
    draftRevisions: {},
    past: [],
    nodeMove: null,
    selectedNodeId: null,
    pendingWire: null,
    saveStatusByStage: {},
    unresolvedSyncConflicts: {},
    runOutcome: null,
    judgeOutcome: null,
    message: null,
    nextId: 1,
  };
}

/**
 * Snap contract pins to the current scaffold slot order only if every pin
 * still sits on an original scaffold slot (no manual pin drag occurred).
 */
function realignScaffoldPins(graph: CircuitGraph, scaffold: CircuitGraph): CircuitGraph {
  const canonical = new Map(
    scaffold.nodes.map((node) => [`${node.kind}:${node.name ?? ""}`, node]),
  );
  const slots = new Map<string, Set<string>>();
  for (const node of scaffold.nodes) {
    const set = slots.get(node.kind) ?? new Set<string>();
    set.add(`${node.x},${node.y}`);
    slots.set(node.kind, set);
  }
  const pins = graph.nodes.filter((node) => node.kind === "input" || node.kind === "output");
  if (pins.length === 0) return graph;
  const untouched = pins.every(
    (node) =>
      canonical.has(`${node.kind}:${node.name ?? ""}`) &&
      slots.get(node.kind)?.has(`${node.x},${node.y}`),
  );
  if (!untouched) return graph;
  let changed = false;
  const nodes = graph.nodes.map((node) => {
    if (node.kind !== "input" && node.kind !== "output") return node;
    const target = canonical.get(`${node.kind}:${node.name ?? ""}`);
    if (!target || (node.x === target.x && node.y === target.y)) return node;
    changed = true;
    return { ...node, x: target.x, y: target.y };
  });
  return changed ? { ...graph, nodes } : graph;
}

function withContractPins(
  graph: CircuitGraph,
  inputs: readonly string[],
  outputs: readonly string[],
): CircuitGraph {
  const scaffold = emptyScaffold(inputs, outputs);
  if (graph.nodes.length === 0) return scaffold;
  const names = new Set(
    graph.nodes.filter((n) => n.kind === "input" || n.kind === "output").map((n) => n.name),
  );
  const missing = scaffold.nodes.filter((n) => !names.has(n.name));
  const merged = missing.length === 0 ? graph : { ...graph, nodes: [...graph.nodes, ...missing] };
  return realignScaffoldPins(merged, scaffold);
}

function withLessonScaffold(graph: CircuitGraph, stage: StageDef): CircuitGraph {
  const steps = stage.steps ?? [];
  const stored = graph.lesson?.steps ?? [];
  const nextSteps = steps.map((step, index) => {
    const source = stored[index] ?? (index === 0 && !graph.lesson ? graph : emptyGraph());
    return withContractPins(source, step.inputs, step.outputs);
  });
  if (nextSteps.length === 0) return graph;
  const active = Math.min(Math.max(graph.lesson?.step ?? 0, 0), nextSteps.length - 1);
  return { ...nextSteps[active], lesson: { step: active, steps: nextSteps } };
}

/** Ensure the stage's required pins exist even in a restored draft. */
export function withScaffold(graph: CircuitGraph, stageIndex: number): CircuitGraph {
  const stage = getStage(stageIndex);
  if (stage?.steps?.length) return withLessonScaffold(graph, stage);
  if (!stage) return graph;
  return withContractPins(graph, stage.inputs, stage.outputs);
}

function numericPortName(name: string): { prefix: string; index: number } | null {
  const match = /^(.*?)(\d+)$/.exec(name);
  return match ? { prefix: match[1], index: Number(match[2]) } : null;
}

/** Keep numbered component ports low-to-high while preserving named ports. */
function orderComponentPorts(names: string[]): string[] {
  return names
    .map((name, originalIndex) => ({ name, originalIndex, numeric: numericPortName(name) }))
    .sort((left, right) => {
      if (!left.numeric && !right.numeric) return left.originalIndex - right.originalIndex;
      if (!left.numeric) return 1;
      if (!right.numeric) return -1;
      if (left.numeric.prefix !== right.numeric.prefix) {
        return left.originalIndex - right.originalIndex;
      }
      return left.numeric.index - right.numeric.index;
    })
    .map(({ name }) => name);
}

function componentPortsOf(
  node: CircuitNode,
  components: ComponentCatalog,
  direction: "in" | "out",
): string[] {
  const definition = components[node.name ?? ""];
  const graph = definition && "graph" in definition ? definition.graph : definition;
  if (!graph) return [];
  const kind = direction === "in" ? "input" : "output";
  const names = graph.nodes
    .filter((n) => n.kind === kind)
    .map((n) => n.name ?? "")
    .filter(Boolean);
  return definition && "graph" in definition && definition.custom
    ? names
    : orderComponentPorts(names);
}

export function portsForNode(
  node: CircuitNode,
  components: ComponentCatalog,
  direction: "in" | "out",
): string[] {
  if (node.kind === "component") return componentPortsOf(node, components, direction);
  return direction === "in" ? gateInputPorts(node) : gateOutputPorts(node);
}

export function appendPast(
  past: CalculatorLessonState["past"],
  snapshot: UndoSnapshot,
): CalculatorLessonState["past"] {
  const next = [...past, snapshot];
  if (next.length > MAX_UNDO) next.splice(0, next.length - MAX_UNDO);
  return next;
}

function circuitLogicKey(graph: CircuitGraph): string {
  const nodes = [...graph.nodes]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((node) => `${node.id}:${node.kind}:${node.name ?? ""}`)
    .join("|");
  const edges = [...graph.edges]
    .sort((left, right) => left.id.localeCompare(right.id))
    .map((edge) => `${edge.id}:${edge.from.node}:${edge.from.port}>${edge.to.node}:${edge.to.port}`)
    .join("|");
  return `${nodes}::${edges}`;
}

export function updateGraph(
  state: CalculatorLessonState,
  update: (graph: CircuitGraph) => CircuitGraph,
  recordHistory = true,
): CalculatorLessonState {
  const before = graphOf(state);
  const updated = update(before);
  if (updated === before) return state;
  const lesson = updated.lesson ?? before.lesson;
  const next = lesson
    ? {
        ...updated,
        lesson: {
          ...lesson,
          steps: lesson.steps.map((step, index) =>
            index === lesson.step ? { nodes: updated.nodes, edges: updated.edges } : step,
          ),
        },
      }
    : updated;
  const lessonStep = lesson ? getStage(state.stageIndex)?.steps?.[lesson.step] : undefined;
  const logicChanged = circuitLogicKey(before) !== circuitLogicKey(next);
  return {
    ...state,
    drafts: { ...state.drafts, [state.stageIndex]: next },
    past: recordHistory
      ? appendPast(state.past, {
          stageIndex: state.stageIndex,
          graph: before,
          unlockedSubmodules: state.unlockedSubmodules,
        })
      : state.past,
    saveStatusByStage: markSaveStatus(state.saveStatusByStage, state.stageIndex, "dirty"),
    lessonStepPasses:
      lessonStep && logicChanged
        ? {
            ...state.lessonStepPasses,
            [state.stageIndex]: {
              ...state.lessonStepPasses[state.stageIndex],
              [lessonStep.id]: false,
            },
          }
        : state.lessonStepPasses,
    runOutcome: null,
    judgeOutcome: null,
  };
}

export function finishNodeMove(state: CalculatorLessonState): CalculatorLessonState {
  const move = state.nodeMove;
  if (!move) return state;
  if (move.stageIndex !== state.stageIndex) return { ...state, nodeMove: null };
  const current = graphOf(state);
  if (current === move.graph) return { ...state, nodeMove: null };
  return {
    ...state,
    nodeMove: null,
    past: appendPast(state.past, {
      stageIndex: state.stageIndex,
      graph: move.graph,
      unlockedSubmodules: state.unlockedSubmodules,
    }),
  };
}

/**
 * Mark every stage whose draft reference changed as dirty, plus `always` so
 * cross-stage component/library mutations are persisted even when the active
 * stage's own graph stayed unchanged.
 */
export function markDirtyStagesChanged(
  byStage: SaveStatusByStage,
  before: Record<number, CircuitGraph>,
  after: Record<number, CircuitGraph>,
  always: number,
): SaveStatusByStage {
  let next = markSaveStatus(byStage, always, "dirty");
  for (const [stage, graph] of Object.entries(after)) {
    const stageIndex = Number(stage);
    if (stageIndex !== always && graph !== before[stageIndex]) {
      next = markSaveStatus(next, stageIndex, "dirty");
    }
  }
  return next;
}
