import type { Bit, CircuitGraph } from "../domain/graph";
import type { CalculatorLessonAction, ComponentCatalog, PendingWire } from "../lesson/state";

export type CircuitCanvasProps = {
  graph: CircuitGraph;
  components: ComponentCatalog;
  portValues: Record<string, Bit | null>;
  selectedNodeId: string | null;
  pendingWire: PendingWire;
  dispatch: (action: CalculatorLessonAction) => void;

  readOnly?: boolean;
};
