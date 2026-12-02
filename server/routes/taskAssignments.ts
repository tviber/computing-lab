import { Hono } from "hono";
import { jsonError, requireMembership, type AppVariables } from "../http/context.ts";
import {
  listStudentAssignments,
  registerStudentTaskAssignments,
} from "./taskAssignmentStudentRoutes.ts";
import {
  listTeacherAssignments,
  registerTeacherTaskAssignments,
} from "./taskAssignmentTeacherRoutes.ts";

export { isValidReviewScore } from "./taskAssignmentShared.ts";

export function taskAssignmentRoutes() {
  const app = new Hono<{ Variables: AppVariables }>();

  registerTeacherTaskAssignments(app);
  registerStudentTaskAssignments(app);

  // List assignments. Teachers get submission stats; students get their own
  // status and never see archived ones.
  app.get("/", (c) => {
    const auth = requireMembership(c);
    if ("error" in auth) return jsonError(c, auth.status, auth.error);
    const db = c.get("db");
    const classId = auth.membership.classId;
    return c.json({
      assignments:
        auth.membership.role === "teacher"
          ? listTeacherAssignments(db, classId)
          : listStudentAssignments(db, auth.user.id, classId),
    });
  });

  return app;
}
