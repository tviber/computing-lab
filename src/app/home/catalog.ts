import { APP_LABS, type AppLabEntry } from "../labRegistry";
import {
  LAB_IDS,
  labMetadata,
  type LabCategory,
  type LabId,
  type LabMetadataEntry,
} from "../../shared/lab/labMetadata";

export const HOME_HERO_TITLE = "计算机怎么处理信息？";

export const HOME_FEATURED_LABS = [
  "calculator",
  "image-sampling",
  "lunch-shift",
  "logistic-regression",
] as const satisfies readonly [LabId, ...LabId[]];

export const HOME_CATEGORY_ORDER: readonly LabCategory[] = [
  "computer-architecture",
  "data-encoding",
  "information-systems",
  "artificial-intelligence",
];

export function presentHomeCategories(labs: readonly { category: LabCategory }[]) {
  return HOME_CATEGORY_ORDER.filter((category) => labs.some((lab) => lab.category === category));
}

export type HomeLabDefinition = {
  id: LabId;
  index: number;
  stages: number | null;
  defaultHidden: boolean;
} & LabMetadataEntry;

export const HOME_LABS: readonly HomeLabDefinition[] = LAB_IDS.map((id, index) => {
  const meta: LabMetadataEntry = labMetadata[id];
  const appLab: AppLabEntry = APP_LABS[id];
  return {
    id,
    index: index + 1,
    ...meta,
    stages: appLab.homeProgressStages,
    defaultHidden: meta.defaultHidden ?? false,
  };
});
