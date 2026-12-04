import type { DatabaseSync } from "node:sqlite";
import { CALCULATOR_STAGES } from "../src/features/calculator/domain/stages.ts";
import { DECODING_STAGES } from "../src/features/decoding/domain/stages.ts";
import { IMAGE_CODING_STAGES } from "../src/features/image-coding/domain/stages.ts";
import { LUNCH_STAGES } from "../src/features/lunch-shift/domain/stages.ts";
import { LOGISTIC_REGRESSION_CORE_STAGES } from "../src/features/logistic-regression/domain/stages.ts";
import { STATS_FOUNDATIONS_STAGES } from "../src/features/stats-foundations/domain/stages.ts";
import {
  LAB_IDS,
  labMetadata,
  type LabId,
  type LabMetadataEntry,
} from "../src/shared/lab/labMetadata.ts";
import type { SessionUser } from "./auth/session.ts";
import { parseJsonColumn, prepareCached } from "./db/client.ts";

export type LabInfo = {
  id: LabId;
  stageCount: number;

  defaultHidden?: boolean;

  defaultOpenClassIds?: readonly string[] | null;
};

export type LabVisibility = {
  hidden: boolean;
  openClassIds: string[] | null;
};

const LAB_SPECS: Record<LabId, Omit<LabInfo, "id">> = {
  calculator: { stageCount: CALCULATOR_STAGES.length },
  decoding: { stageCount: DECODING_STAGES.length },
  "lunch-shift": { stageCount: LUNCH_STAGES.length },
  "stats-foundations": { stageCount: STATS_FOUNDATIONS_STAGES.length },
  "logistic-regression": { stageCount: LOGISTIC_REGRESSION_CORE_STAGES.length },
  "image-coding": { stageCount: IMAGE_CODING_STAGES.length },
};

export const LAB_REGISTRY: LabInfo[] = LAB_IDS.map((id) => {
  const meta: LabMetadataEntry = labMetadata[id];
  return {
    id,
    stageCount: LAB_SPECS[id].stageCount,
    defaultHidden: LAB_SPECS[id].defaultHidden ?? meta.defaultHidden,
    defaultOpenClassIds: LAB_SPECS[id].defaultOpenClassIds ?? meta.defaultOpenClassIds,
  };
});

const LAB_BY_ID = new Map<string, LabInfo>(LAB_REGISTRY.map((l) => [l.id, l]));

const ALL_VISIBILITY_SQL =
  "SELECT lab_id AS id, hidden, open_class_ids AS openClassIds FROM lab_settings";
const ONE_VISIBILITY_SQL =
  "SELECT hidden, open_class_ids AS openClassIds FROM lab_settings WHERE lab_id = ?";
const UPSERT_VISIBILITY_SQL = `INSERT INTO lab_settings (lab_id, hidden, open_class_ids) VALUES (?, ?, ?)
     ON CONFLICT (lab_id) DO UPDATE SET
       hidden = excluded.hidden,
       open_class_ids = excluded.open_class_ids,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
const MEMBER_CLASS_IDS_SQL = "SELECT class_id AS classId FROM class_members WHERE user_id = ?";
const ALL_CLASS_SWITCHES_SQL =
  "SELECT lab_id AS labId, class_id AS classId, open FROM lab_class_settings";
const LAB_CLASS_SWITCHES_SQL =
  "SELECT class_id AS classId, open FROM lab_class_settings WHERE lab_id = ?";
const ONE_CLASS_SWITCH_SQL =
  "SELECT open FROM lab_class_settings WHERE lab_id = ? AND class_id = ?";
const UPSERT_CLASS_SWITCH_SQL = `INSERT INTO lab_class_settings (lab_id, class_id, open) VALUES (?, ?, ?)
     ON CONFLICT (lab_id, class_id) DO UPDATE SET
       open = excluded.open,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;

export function labInfo(id: string | undefined): LabInfo | undefined {
  return id ? LAB_BY_ID.get(id) : undefined;
}

function visibilityRows(db: DatabaseSync): Map<string, LabVisibility> {
  const rows = prepareCached(db, ALL_VISIBILITY_SQL).all() as {
    id: string;
    hidden: number;
    openClassIds: string | null;
  }[];
  const map = new Map<string, LabVisibility>();
  for (const row of rows) {
    map.set(row.id, {
      hidden: row.hidden === 1,
      openClassIds: parseJsonColumn<string[] | null>(row.openClassIds, null),
    });
  }
  return map;
}

function defaultVisibility(labId: string): LabVisibility {
  const lab = LAB_BY_ID.get(labId);
  const defaultOpenClassIds = lab?.defaultOpenClassIds;
  return {
    hidden: lab?.defaultHidden ?? false,
    openClassIds: defaultOpenClassIds == null ? null : [...defaultOpenClassIds],
  };
}

function labVisibility(db: DatabaseSync, labId: string): LabVisibility {
  const row = prepareCached(db, ONE_VISIBILITY_SQL).get(labId) as
    { hidden: number; openClassIds: string | null } | undefined;
  if (!row) return defaultVisibility(labId);
  return {
    hidden: row.hidden === 1,
    openClassIds: parseJsonColumn<string[] | null>(row.openClassIds, null),
  };
}

export function setLabVisibility(
  db: DatabaseSync,
  labId: string,
  update: { hidden: boolean; openClassIds?: string[] | null },
): LabVisibility {
  const next: LabVisibility = {
    hidden: update.hidden,
    openClassIds:
      update.openClassIds === undefined
        ? labVisibility(db, labId).openClassIds
        : update.openClassIds === null
          ? null
          : [...new Set(update.openClassIds)],
  };
  prepareCached(db, UPSERT_VISIBILITY_SQL).run(
    labId,
    next.hidden ? 1 : 0,
    next.openClassIds === null ? null : JSON.stringify(next.openClassIds),
  );
  return next;
}

function memberClassIds(db: DatabaseSync, userId: string): Set<string> {
  const rows = prepareCached(db, MEMBER_CLASS_IDS_SQL).all(userId) as { classId: string }[];
  return new Set(rows.map((row) => row.classId));
}

function labClassSwitches(db: DatabaseSync): Map<string, Map<string, boolean>> {
  const rows = prepareCached(db, ALL_CLASS_SWITCHES_SQL).all() as {
    labId: string;
    classId: string;
    open: number;
  }[];
  const map = new Map<string, Map<string, boolean>>();
  for (const row of rows) {
    let inner = map.get(row.labId);
    if (!inner) {
      inner = new Map<string, boolean>();
      map.set(row.labId, inner);
    }
    inner.set(row.classId, row.open === 1);
  }
  return map;
}

function switchesForLab(db: DatabaseSync, labId: string): Map<string, boolean> {
  const rows = prepareCached(db, LAB_CLASS_SWITCHES_SQL).all(labId) as {
    classId: string;
    open: number;
  }[];
  const map = new Map<string, boolean>();
  for (const row of rows) map.set(row.classId, row.open === 1);
  return map;
}

function labClassSwitch(db: DatabaseSync, labId: string, classId: string): boolean | undefined {
  const row = prepareCached(db, ONE_CLASS_SWITCH_SQL).get(labId, classId) as
    { open: number } | undefined;
  return row === undefined ? undefined : row.open === 1;
}

export function setLabClassOpen(
  db: DatabaseSync,
  labId: string,
  classId: string,
  open: boolean,
): void {
  prepareCached(db, UPSERT_CLASS_SWITCH_SQL).run(labId, classId, open ? 1 : 0);
}

export function canAccessLab(
  db: DatabaseSync,
  labId: string,
  user: SessionUser,
  visibility?: LabVisibility,
): boolean {
  if (user.role === "admin") return true;
  const v = visibility ?? labVisibility(db, labId);
  if (v.hidden) return false;
  if (user.role === "teacher") return true;
  const mine = memberClassIds(db, user.id);
  const switches = switchesForLab(db, labId);

  const openFor = (classId: string) =>
    switches.get(classId) ?? (v.openClassIds === null || v.openClassIds.includes(classId));
  for (const classId of mine) if (openFor(classId)) return true;
  return false;
}

export function isLabOpenToClass(
  db: DatabaseSync,
  labId: string,
  classId: string,
  visibility?: LabVisibility,
): boolean {
  const v = visibility ?? labVisibility(db, labId);
  if (v.hidden) return false;
  return (
    labClassSwitch(db, labId, classId) ??
    (v.openClassIds === null || v.openClassIds.includes(classId))
  );
}

export function labCatalog(
  db: DatabaseSync,
  user: SessionUser,
): (LabInfo & LabVisibility & { visible: boolean; visibleClassIds: string[] })[] {
  const rows = visibilityRows(db);
  const switches = labClassSwitches(db);
  const mine = memberClassIds(db, user.id);
  return LAB_REGISTRY.map((lab) => {
    const v = rows.get(lab.id) ?? defaultVisibility(lab.id);
    let visible: boolean;
    let visibleClassIds: string[];
    if (user.role === "admin") {
      visible = true;
      visibleClassIds = [...mine];
    } else if (v.hidden) {
      visible = false;
      visibleClassIds = [];
    } else {
      const labSwitches = switches.get(lab.id);
      visibleClassIds = [...mine].filter(
        (id) => labSwitches?.get(id) ?? (v.openClassIds === null || v.openClassIds.includes(id)),
      );

      visible = user.role === "teacher" ? true : visibleClassIds.length > 0;
    }
    return { id: lab.id, stageCount: lab.stageCount, ...v, visible, visibleClassIds };
  });
}

export type LabClassGate = {
  classId: string;

  adminAllowed: boolean;

  teacherOpen: boolean;

  open: boolean;
};

export function teacherLabView(
  db: DatabaseSync,
  classIds: string[],
): (LabInfo & LabVisibility & { classes: LabClassGate[] })[] {
  const rows = visibilityRows(db);
  const switches = labClassSwitches(db);
  return LAB_REGISTRY.map((lab) => {
    const v = rows.get(lab.id) ?? defaultVisibility(lab.id);
    const classes = classIds.map((classId) => {
      const adminAllowed = v.openClassIds === null || v.openClassIds.includes(classId);
      const teacherOpen = switches.get(lab.id)?.get(classId) ?? adminAllowed;
      return { classId, adminAllowed, teacherOpen, open: teacherOpen };
    });
    return { id: lab.id, stageCount: lab.stageCount, ...v, classes };
  }).filter((row) => !row.hidden);
}
