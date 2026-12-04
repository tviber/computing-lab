import type { Hono } from "hono";
import type { LabId } from "../../src/shared/lab/labMetadata.ts";
import type { AppVariables } from "../http/context.ts";
import { calculatorRoutes } from "./calculator.ts";
import { decodingRoutes } from "./decoding.ts";
import { imageCodingRoutes } from "./imageCoding.ts";
import { lunchShiftRoutes } from "./lunchShift.ts";
import { logisticRegressionRoutes } from "./logisticRegression.ts";
import { statsFoundationsRoutes } from "./statsFoundations.ts";

export const LAB_ROUTES: Record<LabId, () => Hono<{ Variables: AppVariables }>> = {
  calculator: calculatorRoutes,
  decoding: decodingRoutes,
  "lunch-shift": lunchShiftRoutes,
  "stats-foundations": statsFoundationsRoutes,
  "logistic-regression": logisticRegressionRoutes,
  "image-coding": imageCodingRoutes,
};
