import {
  gateInputPorts,
  gateOutputPorts,
  inputPinNames,
  outputPinNames,
  type Bit,
  type CircuitGraph,
  type CircuitNode,
} from "./graph.ts";

const MAX_DEPTH = 8;

export type EvalError =
  | { kind: "cycle"; detail: string }
  | { kind: "unresolved"; detail: string }
  | { kind: "depth"; detail: string };

export type EvalResult = {
  outputs: Record<string, Bit | null>;

  pins: Record<string, Bit | null>;

  portValues: Record<string, Bit | null>;
  error: EvalError | null;
};

const OP_INPUT = 0;
const OP_CONST = 1;
const OP_OUTPUT = 2;
const OP_COMPONENT = 3;
const OP_AND = 4;
const OP_OR = 5;
const OP_XOR = 6;
const OP_NAND = 7;
const OP_NOR = 8;
const OP_NOT = 9;
const OP_BUFFER = 10;
const OP_UNKNOWN = 11;

function opOf(kind: string): number {
  switch (kind) {
    case "input":
      return OP_INPUT;
    case "const":
      return OP_CONST;
    case "output":
      return OP_OUTPUT;
    case "component":
      return OP_COMPONENT;
    case "and":
      return OP_AND;
    case "or":
      return OP_OR;
    case "xor":
      return OP_XOR;
    case "nand":
      return OP_NAND;
    case "nor":
      return OP_NOR;
    case "not":
      return OP_NOT;
    case "buffer":
      return OP_BUFFER;
    default:
      return OP_UNKNOWN;
  }
}

type CompiledComponentSlot = {
  nodeIndex: number;
  compiled: CompiledGraph | null;
  inWires: Int32Array;
  outWires: Int32Array;
  outPortNames: string[];
};

type CompiledGraph = {
  nodes: CircuitNode[];
  ops: Uint8Array;
  outWire: Int32Array;
  inWire0: Int32Array;
  inWire1: Int32Array;
  inputNodes: { nodeIndex: number; name: string; defaultVal: Bit; outWire: number }[];
  constNodes: { value: Bit; outWire: number }[];
  outputNodes: { key: string; inWire: number }[];
  componentNodes: CompiledComponentSlot[];
  componentByNode: Map<number, CompiledComponentSlot>;
  wirePortKeys: string[];
  wireCount: number;
  copySrc: Int32Array;
  copyDst: Int32Array;
  nodeCopyStart: Int32Array;
  nodeCopyEnd: Int32Array;
  topoOrder: Int32Array | null;
  inPinNames: string[];
  outPinNames: string[];
  memo: Map<number, Int8Array> | null;
  wireBuf: Int8Array;
  compileError: EvalError | null;
};

type CacheEntry = {
  nodesLen: number;
  edgesLen: number;
  components: Record<string, CircuitGraph>;
  compKeysLen: number;
  compiled: CompiledGraph;
};

const graphCompileCache = new WeakMap<CircuitGraph, CacheEntry>();

function getOrCompile(
  graph: CircuitGraph,
  components: Record<string, CircuitGraph>,
  depth: number,
  localCache: Map<CircuitGraph, CompiledGraph>,
): CompiledGraph {
  const local = localCache.get(graph);
  if (local) return local;

  if (depth === 0) {
    const cached = graphCompileCache.get(graph);
    const compKeysLen = Object.keys(components).length;
    if (
      cached &&
      cached.nodesLen === graph.nodes.length &&
      cached.edgesLen === graph.edges.length &&
      cached.components === components &&
      cached.compKeysLen === compKeysLen
    ) {
      return cached.compiled;
    }
    const compiled = compileGraph(graph, components, depth, localCache);
    if (!compiled.compileError) {
      graphCompileCache.set(graph, {
        nodesLen: graph.nodes.length,
        edgesLen: graph.edges.length,
        components,
        compKeysLen,
        compiled,
      });
    }
    return compiled;
  }

  const compiled = compileGraph(graph, components, depth, localCache);
  localCache.set(graph, compiled);
  return compiled;
}

function compileGraph(
  graph: CircuitGraph,
  components: Record<string, CircuitGraph>,
  depth: number,
  localCache: Map<CircuitGraph, CompiledGraph>,
): CompiledGraph {
  const nodes = graph.nodes;
  const n = nodes.length;
  const ops = new Uint8Array(n);
  const outWire = new Int32Array(n).fill(-1);
  const inWire0 = new Int32Array(n).fill(-1);
  const inWire1 = new Int32Array(n).fill(-1);
  const nodeIndexById = new Map<string, number>();
  for (let i = 0; i < n; i += 1) {
    nodeIndexById.set(nodes[i].id, i);
    ops[i] = opOf(nodes[i].kind);
  }

  const wirePortKeys: string[] = [];
  const portToWire = new Map<string, number>();
  const allocWire = (nodeId: string, port: string): number => {
    const key = `${nodeId}#${port}`;
    const existing = portToWire.get(key);
    if (existing !== undefined) return existing;
    const idx = wirePortKeys.length;
    wirePortKeys.push(key);
    portToWire.set(key, idx);
    return idx;
  };

  const inputNodes: CompiledGraph["inputNodes"] = [];
  const constNodes: CompiledGraph["constNodes"] = [];
  const outputNodes: CompiledGraph["outputNodes"] = [];
  const componentNodes: CompiledComponentSlot[] = [];
  const componentByNode = new Map<number, CompiledComponentSlot>();
  let compileError: EvalError | null = null;

  for (let i = 0; i < n; i += 1) {
    const node = nodes[i];
    const op = ops[i];
    if (op === OP_INPUT) {
      const w = allocWire(node.id, "out");
      outWire[i] = w;
      inputNodes.push({
        nodeIndex: i,
        name: node.name ?? "",
        defaultVal: node.value ?? 0,
        outWire: w,
      });
    } else if (op === OP_CONST) {
      const w = allocWire(node.id, "out");
      outWire[i] = w;
      constNodes.push({ value: node.value ?? 1, outWire: w });
    } else if (op === OP_OUTPUT) {
      outputNodes.push({ key: node.name ?? node.id, inWire: -1 });
    } else if (op === OP_COMPONENT) {
      const defGraph = components[node.name ?? ""];
      if (!defGraph) {
        const slot: CompiledComponentSlot = {
          nodeIndex: i,
          compiled: null,
          inWires: new Int32Array(0),
          outWires: new Int32Array(0),
          outPortNames: [],
        };
        componentNodes.push(slot);
        componentByNode.set(i, slot);
      } else {
        let subCompiled: CompiledGraph | null = null;
        if (depth + 1 > MAX_DEPTH) {
          compileError = { kind: "depth", detail: "component nesting too deep" };
        } else {
          subCompiled = getOrCompile(defGraph, components, depth + 1, localCache);
          if (subCompiled.compileError && !compileError) {
            compileError = subCompiled.compileError;
          }
        }
        const inPins = subCompiled ? subCompiled.inPinNames : inputPinNames(defGraph);
        const outPins = subCompiled ? subCompiled.outPinNames : outputPinNames(defGraph);
        const cOutWires = new Int32Array(outPins.length);
        for (let p = 0; p < outPins.length; p += 1) {
          cOutWires[p] = allocWire(node.id, outPins[p]);
        }
        const slot: CompiledComponentSlot = {
          nodeIndex: i,
          compiled: subCompiled,
          inWires: new Int32Array(inPins.length).fill(-1),
          outWires: cOutWires,
          outPortNames: outPins,
        };
        componentNodes.push(slot);
        componentByNode.set(i, slot);
      }
    } else {
      const outPorts = gateOutputPorts(node);
      if (outPorts.length > 0) {
        outWire[i] = allocWire(node.id, outPorts[0]);
      }
    }
  }

  const adj: number[][] = Array.from({ length: n }, () => []);
  const outCopyByNode: [number, number][][] = Array.from({ length: n }, () => []);
  const inDegree = new Int32Array(n);

  const outputNodeSlot = new Map<number, number>();
  let outIdx = 0;
  for (let i = 0; i < n; i += 1) {
    if (ops[i] === OP_OUTPUT) {
      outputNodeSlot.set(i, outIdx);
      outIdx += 1;
    }
  }

  for (const edge of graph.edges) {
    const fromIdx = nodeIndexById.get(edge.from.node);
    const toIdx = nodeIndexById.get(edge.to.node);
    if (fromIdx === undefined || toIdx === undefined) continue;

    const srcWire = allocWire(edge.from.node, edge.from.port);
    const dstWire = allocWire(edge.to.node, edge.to.port);
    outCopyByNode[fromIdx].push([srcWire, dstWire]);

    adj[fromIdx].push(toIdx);
    inDegree[toIdx] += 1;

    const toOp = ops[toIdx];
    if (toOp === OP_OUTPUT) {
      if (edge.to.port === "in") {
        inWire0[toIdx] = dstWire;
        const slotIdx = outputNodeSlot.get(toIdx)!;
        outputNodes[slotIdx].inWire = dstWire;
      }
    } else if (toOp === OP_COMPONENT) {
      const slot = componentByNode.get(toIdx)!;
      if (slot.compiled) {
        const pinIdx = slot.compiled.inPinNames.indexOf(edge.to.port);
        if (pinIdx >= 0) slot.inWires[pinIdx] = dstWire;
      }
    } else {
      const inPorts = gateInputPorts(nodes[toIdx]);
      if (inPorts[0] === edge.to.port) inWire0[toIdx] = dstWire;
      else if (inPorts[1] === edge.to.port) inWire1[toIdx] = dstWire;
    }
  }

  let totalCopies = 0;
  for (let i = 0; i < n; i += 1) totalCopies += outCopyByNode[i].length;
  const copySrc = new Int32Array(totalCopies);
  const copyDst = new Int32Array(totalCopies);
  const nodeCopyStart = new Int32Array(n);
  const nodeCopyEnd = new Int32Array(n);
  let copyPos = 0;
  for (let i = 0; i < n; i += 1) {
    nodeCopyStart[i] = copyPos;
    const list = outCopyByNode[i];
    for (let k = 0; k < list.length; k += 1) {
      copySrc[copyPos] = list[k][0];
      copyDst[copyPos] = list[k][1];
      copyPos += 1;
    }
    nodeCopyEnd[i] = copyPos;
  }

  const queue = new Int32Array(n);
  let head = 0;
  let tail = 0;
  for (let i = 0; i < n; i += 1) {
    if (inDegree[i] === 0) queue[tail++] = i;
  }
  const topo = new Int32Array(n);
  let topoLen = 0;
  while (head < tail) {
    const u = queue[head++];
    topo[topoLen++] = u;
    const neighbors = adj[u];
    for (let k = 0; k < neighbors.length; k += 1) {
      const v = neighbors[k];
      inDegree[v] -= 1;
      if (inDegree[v] === 0) queue[tail++] = v;
    }
  }

  const topoOrder = topoLen === n ? topo : null;
  const inPinNames = inputPinNames(graph);
  const outPinNames = outputPinNames(graph);
  const wireCount = wirePortKeys.length;

  return {
    nodes,
    ops,
    outWire,
    inWire0,
    inWire1,
    inputNodes,
    constNodes,
    outputNodes,
    componentNodes,
    componentByNode,
    wirePortKeys,
    wireCount,
    copySrc,
    copyDst,
    nodeCopyStart,
    nodeCopyEnd,
    topoOrder,
    inPinNames,
    outPinNames,
    memo: topoOrder && inPinNames.length <= 12 && !compileError ? new Map() : null,
    wireBuf: new Int8Array(wireCount),
    compileError,
  };
}

function evalCompiledNode(
  compiled: CompiledGraph,
  i: number,
  wires: Int8Array,
): { changed: boolean; error: EvalError | null } {
  const op = compiled.ops[i];
  if (op === OP_INPUT || op === OP_CONST || op === OP_OUTPUT) {
    return { changed: false, error: null };
  }

  if (op === OP_COMPONENT) {
    const slot = compiled.componentByNode.get(i)!;
    const sub = slot.compiled;
    if (!sub) return { changed: false, error: null };
    if (sub.compileError) return { changed: false, error: sub.compileError };

    const inWires = slot.inWires;
    const outWires = slot.outWires;
    let subOuts: Int8Array;

    if (sub.memo !== null) {
      let mask = 0;
      for (let p = 0; p < inWires.length; p += 1) {
        const w = inWires[p];
        if (w >= 0 && wires[w] === 1) mask |= 1 << p;
      }
      const cached = sub.memo.get(mask);
      if (cached) {
        subOuts = cached;
      } else {
        const err = runCompiledComponent(sub, inWires, wires);
        if (err) return { changed: false, error: err };
        const snap = new Int8Array(outWires.length);
        const subWires = sub.wireBuf;
        const subOutputs = sub.outputNodes;
        for (let p = 0; p < outWires.length; p += 1) {
          const outPin = slot.outPortNames[p];
          let val = -1;
          for (let o = 0; o < subOutputs.length; o += 1) {
            if (subOutputs[o].key === outPin) {
              const ow = subOutputs[o].inWire;
              val = ow >= 0 ? subWires[ow] : -1;
              break;
            }
          }
          snap[p] = val;
        }
        sub.memo.set(mask, snap);
        subOuts = snap;
      }
    } else {
      const err = runCompiledComponent(sub, inWires, wires);
      if (err) return { changed: false, error: err };
      let changed = false;
      const subWires = sub.wireBuf;
      const subOutputs = sub.outputNodes;
      for (let p = 0; p < outWires.length; p += 1) {
        const outPin = slot.outPortNames[p];
        let val = -1;
        for (let o = 0; o < subOutputs.length; o += 1) {
          if (subOutputs[o].key === outPin) {
            const ow = subOutputs[o].inWire;
            val = ow >= 0 ? subWires[ow] : -1;
            break;
          }
        }
        const dst = outWires[p];
        if (wires[dst] !== val) {
          wires[dst] = val;
          changed = true;
        }
      }
      return { changed, error: null };
    }

    let changed = false;
    for (let p = 0; p < outWires.length; p += 1) {
      const dst = outWires[p];
      const val = subOuts[p];
      if (wires[dst] !== val) {
        wires[dst] = val;
        changed = true;
      }
    }
    return { changed, error: null };
  }

  const w0 = compiled.inWire0[i];
  const w1 = compiled.inWire1[i];
  const a = w0 >= 0 && wires[w0] === 1 ? 1 : 0;
  const b = w1 >= 0 && wires[w1] === 1 ? 1 : 0;
  let next: number;
  switch (op) {
    case OP_AND:
      next = a & b;
      break;
    case OP_OR:
      next = a | b;
      break;
    case OP_XOR:
      next = a ^ b;
      break;
    case OP_NAND:
      next = (a & b) ^ 1;
      break;
    case OP_NOR:
      next = (a | b) ^ 1;
      break;
    case OP_NOT:
      next = a ^ 1;
      break;
    case OP_BUFFER:
      next = a;
      break;
    default:
      next = -1;
  }
  const ow = compiled.outWire[i];
  if (ow >= 0 && wires[ow] !== next) {
    wires[ow] = next;
    return { changed: true, error: null };
  }
  return { changed: false, error: null };
}

function runCompiledComponent(
  sub: CompiledGraph,
  parentInWires: Int32Array,
  parentWires: Int8Array,
): EvalError | null {
  const wires = sub.wireBuf;
  wires.fill(-1);

  const inNodes = sub.inputNodes;
  for (let k = 0; k < inNodes.length; k += 1) {
    const inp = inNodes[k];
    const pinIdx = sub.inPinNames.indexOf(inp.name);
    const pw = pinIdx >= 0 ? parentInWires[pinIdx] : -1;
    wires[inp.outWire] = pw >= 0 && parentWires[pw] === 1 ? 1 : 0;
  }
  const consts = sub.constNodes;
  for (let k = 0; k < consts.length; k += 1) {
    wires[consts[k].outWire] = consts[k].value;
  }
  return executeWires(sub, wires);
}

function executeWires(compiled: CompiledGraph, wires: Int8Array): EvalError | null {
  if (compiled.compileError) return compiled.compileError;

  const copySrc = compiled.copySrc;
  const copyDst = compiled.copyDst;

  if (compiled.topoOrder !== null) {
    const topo = compiled.topoOrder;
    const nodeCopyStart = compiled.nodeCopyStart;
    const nodeCopyEnd = compiled.nodeCopyEnd;
    const n = topo.length;
    for (let k = 0; k < n; k += 1) {
      const u = topo[k];
      const { error } = evalCompiledNode(compiled, u, wires);
      if (error) return error;
      const start = nodeCopyStart[u];
      const end = nodeCopyEnd[u];
      for (let e = start; e < end; e += 1) {
        wires[copyDst[e]] = wires[copySrc[e]];
      }
    }
    return null;
  }

  const edgeCount = copySrc.length;
  const n = compiled.nodes.length;
  const maxPasses = n * 2 + 8;
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let changed = false;
    for (let i = 0; i < n; i += 1) {
      const res = evalCompiledNode(compiled, i, wires);
      if (res.error) return res.error;
      if (res.changed) changed = true;
    }
    for (let e = 0; e < edgeCount; e += 1) {
      const val = wires[copySrc[e]];
      const dst = copyDst[e];
      if (wires[dst] !== val) {
        wires[dst] = val;
        changed = true;
      }
    }
    if (!changed) return null;
  }
  return { kind: "cycle", detail: "circuit did not settle (feedback loop?)" };
}

function evaluateCompiled(
  compiled: CompiledGraph,
  inputValues: Record<string, Bit>,
  includePortValues: boolean,
): EvalResult {
  if (compiled.compileError) {
    return { outputs: {}, pins: {}, portValues: {}, error: compiled.compileError };
  }

  const wires = compiled.wireBuf;
  wires.fill(-1);

  const inNodes = compiled.inputNodes;
  for (let k = 0; k < inNodes.length; k += 1) {
    const inp = inNodes[k];
    const v = inputValues[inp.name];
    wires[inp.outWire] = v !== undefined ? v : inp.defaultVal;
  }
  const consts = compiled.constNodes;
  for (let k = 0; k < consts.length; k += 1) {
    wires[consts[k].outWire] = consts[k].value;
  }

  const error = executeWires(compiled, wires);
  if (error) {
    return { outputs: {}, pins: {}, portValues: {}, error };
  }

  const outputs: Record<string, Bit | null> = {};
  const outNodes = compiled.outputNodes;
  for (let k = 0; k < outNodes.length; k += 1) {
    const o = outNodes[k];
    const v = o.inWire >= 0 ? wires[o.inWire] : -1;
    outputs[o.key] = v === 0 ? 0 : v === 1 ? 1 : null;
  }

  if (!includePortValues) {
    return { outputs, pins: {}, portValues: {}, error: null };
  }

  const pins: Record<string, Bit | null> = {};
  for (let k = 0; k < inNodes.length; k += 1) {
    const inp = inNodes[k];
    const v = wires[inp.outWire];
    pins[inp.name || compiled.nodes[inp.nodeIndex].id] = v === 0 ? 0 : v === 1 ? 1 : null;
  }
  for (let k = 0; k < outNodes.length; k += 1) {
    const o = outNodes[k];
    pins[o.key] = outputs[o.key];
  }

  const portValues: Record<string, Bit | null> = {};
  const keys = compiled.wirePortKeys;
  for (let w = 0; w < keys.length; w += 1) {
    const v = wires[w];
    portValues[keys[w]] = v === 0 ? 0 : v === 1 ? 1 : null;
  }

  return { outputs, pins, portValues, error: null };
}

export function evaluateGraph(
  graph: CircuitGraph,
  inputValues: Record<string, Bit> = {},
  components: Record<string, CircuitGraph> = {},
  depth = 0,
): EvalResult {
  if (depth > MAX_DEPTH) {
    return {
      outputs: {},
      pins: {},
      portValues: {},
      error: { kind: "depth", detail: "component nesting too deep" },
    };
  }
  const compiled = getOrCompile(graph, components, depth, new Map());
  return evaluateCompiled(compiled, inputValues, true);
}

export type CaseResult = {
  name: string;
  category: string;
  passed: boolean;

  inputs: Record<string, Bit>;
  expected: Record<string, Bit>;
  actual: Record<string, Bit | null>;
  error: EvalError | null;
};

export type JudgeCase = {
  name: string;
  category: string;
  inputs: Record<string, Bit>;
  outputs: Record<string, Bit>;
};

export function runCases(
  graph: CircuitGraph,
  cases: JudgeCase[],
  components: Record<string, CircuitGraph>,
): { results: CaseResult[]; score: number; total: number } {
  const compiled = getOrCompile(graph, components, 0, new Map());
  const results: CaseResult[] = new Array(cases.length);
  let score = 0;
  for (let idx = 0; idx < cases.length; idx += 1) {
    const testCase = cases[idx];
    const result = evaluateCompiled(compiled, testCase.inputs, false);
    if (result.error) {
      results[idx] = {
        name: testCase.name,
        category: testCase.category,
        passed: false,
        inputs: testCase.inputs,
        expected: testCase.outputs,
        actual: {},
        error: result.error,
      };
      continue;
    }
    const actual: Record<string, Bit | null> = {};
    let passed = true;
    for (const pin in testCase.outputs) {
      const expected = testCase.outputs[pin];
      const value = result.outputs[pin] ?? null;
      actual[pin] = value;
      if (value !== expected) passed = false;
    }
    if (passed) score += 1;
    results[idx] = {
      name: testCase.name,
      category: testCase.category,
      passed,
      inputs: testCase.inputs,
      expected: testCase.outputs,
      actual,
      error: null,
    };
  }
  return {
    results,
    score,
    total: results.length,
  };
}

export function intToPins(prefix: string, value: number, bits: number): Record<string, Bit> {
  const pins: Record<string, Bit> = {};
  for (let i = 0; i < bits; i += 1) {
    pins[`${prefix}${i}`] = ((value >> i) & 1) as Bit;
  }
  return pins;
}
