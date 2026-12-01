import type { AccountRole } from "../../shared/auth";

export type AdminClass = { id: string; name: string; inviteCode: string; memberCount: number };

export type AdminUser = {
  id: string;
  studentNo: string;
  name: string;
  role: AccountRole;
  createdAt: string;
  classes: { classId: string; className: string; role: string }[];
};

type ImportRowResult = {
  line: number;
  studentNo: string;
  status: "created" | "exists" | "error";
  error?: string;
};

export type ImportSummary = {
  created: number;
  exists: number;
  failed: number;
  rows: ImportRowResult[];
};
