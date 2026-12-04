import { createEffect, createSignal, type Accessor } from "solid-js";
import { api } from "../api/client";
import { labMetadata } from "./labMetadata";

export type LabVisibility = {
  id: string;
  stageCount: number;

  hidden: boolean;

  openClassIds: string[] | null;

  visible: boolean;

  visibleClassIds: string[];
};

export type TeacherLabClassGate = {
  classId: string;

  adminAllowed: boolean;

  teacherOpen: boolean;

  open: boolean;
};

export type TeacherLabView = Omit<LabVisibility, "visible"> & {
  classes: TeacherLabClassGate[];
};

export const LAB_TITLES: Record<string, string> = Object.fromEntries(
  Object.entries(labMetadata).map(([id, meta]) => [id, meta.title]),
);

export function useLabCatalog(enabled: () => boolean): Accessor<Map<string, LabVisibility> | null> {
  const [catalog, setCatalog] = createSignal<Map<string, LabVisibility> | null>(null);
  createEffect(
    () => enabled(),
    (isEnabled) => {
      if (!isEnabled) return;
      let cancelled = false;
      void api
        .get<{ labs: LabVisibility[] }>("/api/labs")
        .then((payload) => {
          if (!cancelled) setCatalog(new Map(payload.labs.map((lab) => [lab.id, lab])));
        })
        .catch(() => {
          if (!cancelled) setCatalog(new Map());
        });
      return () => {
        cancelled = true;
      };
    },
  );
  return catalog;
}
