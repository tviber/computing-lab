import type { LabProjectPayload } from "../../../shared/lab/contracts.ts";
import type { Bit, CircuitGraph, ComponentDef } from "./graph.ts";

export type CalculatorSubmission = {
  stageIndex: number;
  graph: CircuitGraph;
  components?: ComponentDef[];
};

export type CalculatorTestSummary = {
  categories: Record<string, { passed: number; total: number }>;
  results: { name: string; category: string; passed: boolean }[];

  counterexample: {
    name: string;
    category: string;
    inputs: Record<string, Bit>;
    expected: Record<string, Bit>;
    actual: Record<string, Bit | null>;
  } | null;
  error: string | null;
};

export type CalculatorJudgeResult = {
  score: number;
  total: number;
  passed: boolean;
  testSummary: CalculatorTestSummary;
  submissionId: string;
  currentStage: number;
  passedStages: number[];
  unlockedComponent: string | null;

  componentsRevision: number | null;

  unlockedSubmodules: ComponentDef[] | null;
};

export type CalculatorProjectPayload = LabProjectPayload<CircuitGraph> & {
  unlockedSubmodules: ComponentDef[];
  fullAdderGuideAcknowledged: boolean;
  draftNotices?: string[];
};
