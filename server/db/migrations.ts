import type { DatabaseSync } from "node:sqlite";
import { parseJsonColumn } from "./json.ts";

export const MIN_SUPPORTED_SCHEMA_VERSION = 1;

export const SCHEMA_VERSION = 30;

export interface MigrationStep {
  targetVersion: number;
  apply(db: DatabaseSync): void;
}

function hasColumn(db: DatabaseSync, table: string, column: string): boolean {
  const rows = db.prepare(`SELECT name FROM pragma_table_info('${table}')`).all() as {
    name: string;
  }[];
  return rows.some((row) => row.name === column);
}

function shiftLogisticRegressionStageMap(raw: string): string {
  const parsed = parseJsonColumn<Record<string, unknown>>(raw, {});
  const shifted: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    const num = Number(key);
    const nextKey = Number.isInteger(num) && num >= 1 && num <= 5 ? String(num + 1) : key;
    shifted[nextKey] = value;
  }
  return JSON.stringify(shifted);
}

export const MIGRATION_STEPS: readonly MigrationStep[] = [
  {

    targetVersion: 2,
    apply(db) {
      if (!hasColumn(db, "student_projects", "passed_stages")) {
        db.exec("ALTER TABLE student_projects ADD COLUMN passed_stages TEXT NOT NULL DEFAULT '[]'");
      }
    },
  },
  {

    targetVersion: 3,
    apply(db) {
      if (!hasColumn(db, "users", "role")) {
        db.exec(
          "ALTER TABLE users ADD COLUMN role TEXT NOT NULL DEFAULT 'user' " +
            "CHECK (role IN ('admin', 'teacher', 'user'))",
        );
      }
      db.exec(
        "UPDATE users SET role = 'teacher' " +
          "WHERE id IN (SELECT user_id FROM class_members WHERE role = 'teacher')",
      );
    },
  },
  {

    targetVersion: 4,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS task_sheets (
        id            TEXT PRIMARY KEY,
        owner_user_id TEXT NOT NULL REFERENCES users (id),
        title         TEXT NOT NULL,
        description   TEXT NOT NULL DEFAULT '',
        schema_json   TEXT NOT NULL,
        status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
        created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`);
      db.exec(`CREATE TABLE IF NOT EXISTS task_assignments (
        id          TEXT PRIMARY KEY,
        sheet_id    TEXT REFERENCES task_sheets (id) ON DELETE SET NULL,
        class_id    TEXT NOT NULL REFERENCES classes (id),
        assigned_by TEXT NOT NULL REFERENCES users (id),
        title       TEXT NOT NULL,
        schema_json TEXT NOT NULL,
        due_at      TEXT,
        archived    INTEGER NOT NULL DEFAULT 0,
        created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`);
      db.exec(`CREATE TABLE IF NOT EXISTS task_responses (
        id             TEXT PRIMARY KEY,
        assignment_id  TEXT NOT NULL REFERENCES task_assignments (id),
        user_id        TEXT NOT NULL REFERENCES users (id),
        answers_json   TEXT NOT NULL DEFAULT '{}',
        auto_score     REAL,
        auto_total     REAL,
        grading_json   TEXT,
        review_json    TEXT,
        reviewed_by    TEXT,
        reviewed_at    TEXT,
        final_score    REAL,
        final_total    REAL,
        status         TEXT NOT NULL DEFAULT 'in_progress'
                       CHECK (status IN ('in_progress', 'submitted', 'reviewed', 'returned')),
        submitted_at   TEXT,
        updated_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        UNIQUE (assignment_id, user_id)
      )`);
      db.exec("CREATE INDEX IF NOT EXISTS idx_task_sheets_owner ON task_sheets (owner_user_id)");
      db.exec(
        "CREATE INDEX IF NOT EXISTS idx_task_assignments_class ON task_assignments (class_id)",
      );
      db.exec(
        "CREATE INDEX IF NOT EXISTS idx_task_assignments_sheet ON task_assignments (sheet_id)",
      );
      db.exec("CREATE INDEX IF NOT EXISTS idx_task_responses_user ON task_responses (user_id)");
    },
  },
  {

    targetVersion: 5,
    apply(db) {
      db.exec(`CREATE INDEX IF NOT EXISTS idx_submissions_user_stage
        ON submissions (user_id, lab_id, stage_index, submitted_at DESC)`);
    },
  },
  {

    targetVersion: 6,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS lab_settings (
        lab_id     TEXT PRIMARY KEY,
        hidden     INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      )`);
    },
  },
  {

    targetVersion: 7,
    apply(db) {
      if (!hasColumn(db, "lab_settings", "open_class_ids")) {
        db.exec("ALTER TABLE lab_settings ADD COLUMN open_class_ids TEXT");
      }
    },
  },
  {

    targetVersion: 8,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS lab_class_settings (
        lab_id     TEXT NOT NULL,
        class_id   TEXT NOT NULL REFERENCES classes (id),
        open       INTEGER NOT NULL DEFAULT 1,
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (lab_id, class_id)
      )`);
    },
  },
  {

    targetVersion: 9,
    apply(db) {
      db.exec(`CREATE TABLE IF NOT EXISTS cpu_guided_first_answers (
        project_id  TEXT NOT NULL REFERENCES student_projects (id) ON DELETE CASCADE,
        stage_index INTEGER NOT NULL CHECK (stage_index > 0),
        prompt_id   TEXT NOT NULL,
        option_index INTEGER NOT NULL CHECK (option_index >= 0),
        recorded_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        PRIMARY KEY (project_id, stage_index, prompt_id)
      )`);
    },
  },
  {

    targetVersion: 10,
    apply(db) {
      db.exec(
        "UPDATE student_projects SET passed_stages='[]', current_stage=1, draft_graph='{}' " +
          "WHERE lab_id='cpu'",
      );
      db.exec("DELETE FROM submissions WHERE lab_id='cpu'");
      db.exec(
        "DELETE FROM cpu_guided_first_answers WHERE project_id IN " +
          "(SELECT id FROM student_projects WHERE lab_id='cpu')",
      );
    },
  },
  {

    targetVersion: 11,
    apply(db) {
      if (!hasColumn(db, "student_projects", "draft_revisions")) {
        db.exec(
          "ALTER TABLE student_projects ADD COLUMN draft_revisions TEXT NOT NULL DEFAULT '{}'",
        );
      }
    },
  },
  {

    targetVersion: 12,
    apply(db) {
      db.exec(
        "UPDATE student_projects SET passed_stages='[]', current_stage=1, " +
          "draft_graph='{}', draft_revisions='{}' WHERE lab_id='lunch-shift'",
      );
      db.exec("DELETE FROM submissions WHERE lab_id='lunch-shift'");
    },
  },
  {

    targetVersion: 13,
    apply(db) {
      db.exec("DELETE FROM submissions WHERE lab_id='lunch-shift' AND stage_index=5");

      db.exec(
        "UPDATE student_projects SET " +
          "passed_stages=(SELECT json_group_array(value) FROM json_each(passed_stages) " +
          "WHERE value != 5), " +
          "draft_graph=json_remove(draft_graph, '$.\"5\"'), " +
          "draft_revisions=json_remove(draft_revisions, '$.\"5\"'), " +
          "current_stage=(SELECT COALESCE(MIN(j.value), 6) FROM json_each('[1,2,3,4,5]') j " +
          "WHERE j.value NOT IN " +
          "(SELECT value FROM json_each(passed_stages) WHERE value != 5)) " +
          "WHERE lab_id='lunch-shift'",
      );
    },
  },
  {

    targetVersion: 14,
    apply(db) {
      db.exec("DELETE FROM submissions WHERE lab_id='lunch-shift' AND stage_index=5");
      db.exec(
        "UPDATE student_projects SET " +
          "passed_stages=(SELECT json_group_array(value) FROM json_each(passed_stages) " +
          "WHERE value != 5), " +
          "draft_graph=json_remove(draft_graph, '$.\"5\"'), " +
          "draft_revisions=json_remove(draft_revisions, '$.\"5\"'), " +
          "current_stage=(SELECT COALESCE(MIN(j.value), 6) FROM json_each('[1,2,3,4,5]') j " +
          "WHERE j.value NOT IN " +
          "(SELECT value FROM json_each(passed_stages) WHERE value != 5)) " +
          "WHERE lab_id='lunch-shift'",
      );
    },
  },
  {

    targetVersion: 15,
    apply(db) {
      db.exec("DELETE FROM submissions WHERE lab_id='lunch-shift' AND stage_index IN (2, 4)");
      db.exec(
        "UPDATE student_projects SET " +
          "passed_stages=(SELECT json_group_array(value) FROM json_each(passed_stages) " +
          "WHERE value NOT IN (2, 4)), " +
          "draft_graph=json_remove(draft_graph, '$.\"2\"', '$.\"4\"'), " +
          "draft_revisions=json_remove(draft_revisions, '$.\"2\"', '$.\"4\"'), " +
          "current_stage=(SELECT COALESCE(MIN(j.value), 6) FROM json_each('[1,2,3,4,5]') j " +
          "WHERE j.value NOT IN " +
          "(SELECT value FROM json_each(passed_stages) WHERE value NOT IN (2, 4))) " +
          "WHERE lab_id='lunch-shift'",
      );
    },
  },
  {

    targetVersion: 16,
    apply(db) {
      db.exec("DELETE FROM submissions WHERE lab_id='lunch-shift' AND stage_index = 3");
      db.exec(
        "UPDATE student_projects SET " +
          "passed_stages=(SELECT json_group_array(value) FROM json_each(passed_stages) " +
          "WHERE value != 3), " +
          "draft_graph=json_remove(draft_graph, '$.\"3\"'), " +
          "draft_revisions=json_remove(draft_revisions, '$.\"3\"'), " +
          "current_stage=(SELECT COALESCE(MIN(j.value), 6) FROM json_each('[1,2,3,4,5]') j " +
          "WHERE j.value NOT IN " +
          "(SELECT value FROM json_each(passed_stages) WHERE value != 3)) " +
          "WHERE lab_id='lunch-shift'",
      );
    },
  },
  {

    targetVersion: 17,
    apply(db) {
      db.exec(
        "UPDATE submissions SET stage_index = stage_index + 1 " +
          "WHERE lab_id = 'ml-intro' AND stage_index BETWEEN 1 AND 5",
      );
      const projects = db
        .prepare(
          "SELECT id, passed_stages, draft_graph, draft_revisions FROM student_projects " +
            "WHERE lab_id = 'ml-intro'",
        )
        .all() as {
        id: string;
        passed_stages: string;
        draft_graph: string;
        draft_revisions: string;
      }[];
      const updateStmt = db.prepare(
        "UPDATE student_projects SET passed_stages = ?, current_stage = ?, draft_graph = ?, draft_revisions = ? " +
          "WHERE id = ?",
      );
      for (const row of projects) {
        const shiftedPassed = Array.from(
          new Set(
            parseJsonColumn<number[]>(row.passed_stages, [])
              .filter((n) => Number.isInteger(n) && n >= 1 && n <= 5)
              .map((n) => n + 1),
          ),
        ).sort((a, b) => a - b);
        let nextStage = 7;
        for (let stage = 1; stage <= 6; stage += 1) {
          if (!shiftedPassed.includes(stage)) {
            nextStage = stage;
            break;
          }
        }
        updateStmt.run(
          JSON.stringify(shiftedPassed),
          nextStage,
          shiftLogisticRegressionStageMap(row.draft_graph),
          shiftLogisticRegressionStageMap(row.draft_revisions),
          row.id,
        );
      }
    },
  },
  {

    targetVersion: 18,
    apply(db) {
      if (!hasColumn(db, "student_projects", "project_generation")) {
        db.exec(
          "ALTER TABLE student_projects ADD COLUMN project_generation INTEGER NOT NULL DEFAULT 0",
        );
      }
    },
  },
  {

    targetVersion: 19,
    apply(db) {
      db.exec(`
        UPDATE submissions SET stage_index = 7 WHERE lab_id = 'ml-intro' AND stage_index = 5;
        UPDATE submissions SET stage_index = 5
        WHERE lab_id = 'ml-intro' AND stage_index = 6 AND passed = 1;
      `);
      const projects = db
        .prepare(
          `SELECT id, passed_stages, draft_graph, draft_revisions
         FROM student_projects WHERE lab_id = 'ml-intro'`,
        )
        .all() as {
        id: string;
        passed_stages: string;
        draft_graph: string;
        draft_revisions: string;
      }[];
      const update = db.prepare(
        `UPDATE student_projects
         SET passed_stages = ?, current_stage = ?, draft_graph = ?, draft_revisions = ?,
             project_generation = project_generation + 1
         WHERE id = ?`,
      );
      for (const project of projects) {
        const oldPassed = parseJsonColumn<number[]>(project.passed_stages, []);
        const passed = [1, 2, 3, 4].filter((index) => oldPassed.includes(index));
        if (oldPassed.includes(6)) passed.push(5);
        const drafts = parseJsonColumn<Record<string, unknown>>(project.draft_graph, {});
        const revisions = parseJsonColumn<Record<string, unknown>>(project.draft_revisions, {});
        delete drafts[5];
        delete drafts[6];
        delete revisions[5];
        delete revisions[6];
        const next = [1, 2, 3, 4, 5].find((index) => !passed.includes(index)) ?? 6;
        update.run(
          JSON.stringify(passed),
          next,
          JSON.stringify(drafts),
          JSON.stringify(revisions),
          project.id,
        );
      }
    },
  },
  {

    targetVersion: 20,
    apply(db) {
      db.exec(`
        UPDATE student_projects SET lab_id = 'logistic-regression' WHERE lab_id = 'ml-intro';
        UPDATE submissions SET lab_id = 'logistic-regression' WHERE lab_id = 'ml-intro';
        UPDATE lab_settings SET lab_id = 'logistic-regression' WHERE lab_id = 'ml-intro';
        UPDATE lab_class_settings SET lab_id = 'logistic-regression' WHERE lab_id = 'ml-intro';
      `);
    },
  },
  {

    targetVersion: 21,
    apply(db) {
      db.exec(`
        UPDATE student_projects
        SET draft_graph = json_remove(draft_graph, '$."5"', '$."6"')
        WHERE lab_id = 'logistic-regression' AND json_valid(draft_graph);
        UPDATE student_projects
        SET draft_revisions = json_remove(draft_revisions, '$."5"', '$."6"')
        WHERE lab_id = 'logistic-regression' AND json_valid(draft_revisions);
        UPDATE submissions
        SET snapshot_graph = json_remove(snapshot_graph, '$.probeText')
        WHERE lab_id = 'logistic-regression' AND stage_index BETWEEN 5 AND 7
          AND json_valid(snapshot_graph);
      `);
    },
  },
  {

    targetVersion: 22,
    apply(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS calculator_full_adder_guide_acknowledgements (
          user_id TEXT PRIMARY KEY NOT NULL REFERENCES users (id) ON DELETE CASCADE
        );
      `);
    },
  },
  {

    targetVersion: 23,
    apply(db) {
      db.exec("DELETE FROM submissions WHERE lab_id='lunch-shift' AND stage_index = 1");
      db.exec(
        "UPDATE student_projects SET " +
          "passed_stages=(SELECT json_group_array(value) FROM json_each(passed_stages) " +
          "WHERE value != 1), " +
          "draft_graph=json_remove(draft_graph, '$.\"1\"'), " +
          "draft_revisions=json_remove(draft_revisions, '$.\"1\"'), " +
          "current_stage=(SELECT COALESCE(MIN(j.value), 6) FROM json_each('[1,2,3,4,5]') j " +
          "WHERE j.value NOT IN " +
          "(SELECT value FROM json_each(passed_stages) WHERE value != 1)), " +
          "project_generation=project_generation + 1 " +
          "WHERE lab_id='lunch-shift' AND (" +
          "EXISTS (SELECT 1 FROM json_each(passed_stages) WHERE value = 1) " +
          "OR json_type(draft_graph, '$.\"1\"') IS NOT NULL " +
          "OR json_type(draft_revisions, '$.\"1\"') IS NOT NULL)",
      );
    },
  },
  {

    targetVersion: 24,
    apply(db) {
      db.exec(`
        DELETE FROM submissions WHERE lab_id = 'lunch-shift';
        UPDATE student_projects SET
          current_stage = 1, passed_stages = '[]',
          draft_graph = CASE WHEN json_valid(draft_graph)
            THEN json_remove(draft_graph, '$."1"', '$."2"', '$."4"', '$."5"') ELSE '{}' END,
          draft_revisions = '{}', project_generation = project_generation + 1
        WHERE lab_id = 'lunch-shift';
      `);
    },
  },
  {

    targetVersion: 25,
    apply(db) {
      db.exec("DELETE FROM submissions WHERE lab_id = 'decoding' AND stage_index NOT IN (1, 2, 3)");
      const projects = db
        .prepare(
          `SELECT id, passed_stages, draft_graph, draft_revisions
           FROM student_projects WHERE lab_id = 'decoding'`,
        )
        .all() as {
        id: string;
        passed_stages: string;
        draft_graph: string;
        draft_revisions: string;
      }[];
      const update = db.prepare(
        `UPDATE student_projects
         SET passed_stages = ?, current_stage = ?, draft_graph = ?, draft_revisions = ?,
             project_generation = project_generation + 1
         WHERE id = ?`,
      );
      for (const project of projects) {
        const oldPassed = parseJsonColumn<unknown>(project.passed_stages, []);
        const passed = [1, 2, 3].filter(
          (index) => Array.isArray(oldPassed) && oldPassed.includes(index),
        );
        const oldDrafts = parseJsonColumn<Record<string, unknown> | null>(project.draft_graph, {});
        const oldRevisions = parseJsonColumn<Record<string, unknown> | null>(
          project.draft_revisions,
          {},
        );
        const drafts: Record<string, unknown> = {};
        const revisions: Record<string, unknown> = {};
        for (const index of [1, 2, 3]) {
          const draft = oldDrafts?.[index];
          if (draft !== undefined) {
            if (draft && typeof draft === "object" && !Array.isArray(draft)) {
              const retained = { ...draft } as Record<string, unknown>;
              delete retained.conceptAnswers;
              drafts[index] = retained;
            } else drafts[index] = draft;
          }
          if (oldRevisions?.[index] !== undefined) revisions[index] = oldRevisions[index];
        }
        update.run(
          JSON.stringify(passed),
          [1, 2, 3].find((index) => !passed.includes(index)) ?? 4,
          JSON.stringify(drafts),
          JSON.stringify(revisions),
          project.id,
        );
      }
    },
  },
  {

    targetVersion: 26,
    apply(db) {
      db.exec(`
        DELETE FROM submissions WHERE lab_id = 'decoding';
        UPDATE student_projects SET
          current_stage = 1,
          passed_stages = '[]',
          draft_graph = '{}',
          draft_revisions = '{}',
          project_generation = project_generation + 1
        WHERE lab_id = 'decoding';
      `);
    },
  },
  {

    targetVersion: 27,
    apply(db) {
      db.exec(`
        DELETE FROM submissions
        WHERE lab_id = 'decoding' AND stage_index = 6;
        UPDATE student_projects SET
          passed_stages = (
            SELECT COALESCE(json_group_array(value), '[]')
            FROM json_each(passed_stages)
            WHERE value != 6
          ),
          current_stage = (
            SELECT COALESCE(MIN(j.value), 6)
            FROM json_each('[1,2,3,4,5]') j
            WHERE j.value NOT IN (
              SELECT value FROM json_each(passed_stages) WHERE value != 6
            )
          ),
          draft_graph = json_remove(draft_graph, '$."6"'),
          draft_revisions = json_remove(draft_revisions, '$."6"'),
          project_generation = project_generation + 1
        WHERE lab_id = 'decoding'
          AND (
            EXISTS (SELECT 1 FROM json_each(passed_stages) WHERE value = 6)
            OR json_type(draft_graph, '$."6"') IS NOT NULL
            OR json_type(draft_revisions, '$."6"') IS NOT NULL
          );
      `);
    },
  },
  {

    targetVersion: 28,
    apply(db) {
      db.exec(`
        DELETE FROM submissions WHERE lab_id = 'logistic-regression';
        UPDATE student_projects SET
          current_stage = 1, passed_stages = '[]',
          unlocked_submodules = '[]',
          draft_graph = '{}', draft_revisions = '{}',
          project_generation = project_generation + 1
        WHERE lab_id = 'logistic-regression';
      `);
    },
  },
  {

    targetVersion: 29,
    apply(db) {
      db.exec(`
        DELETE FROM submissions
        WHERE lab_id = 'logistic-regression' AND stage_index BETWEEN 5 AND 7;

        UPDATE student_projects SET
          passed_stages = COALESCE((
            SELECT json_group_array(value)
            FROM (
              SELECT value
              FROM json_each(student_projects.passed_stages)
              WHERE CAST(value AS INTEGER) BETWEEN 1 AND 4
              ORDER BY CAST(value AS INTEGER)
            )
          ), '[]'),
          current_stage = COALESCE((
            SELECT MIN(value)
            FROM json_each('[1,2,3,4]') j
            WHERE value NOT IN (
              SELECT CAST(value AS INTEGER)
              FROM json_each(student_projects.passed_stages)
              WHERE CAST(value AS INTEGER) BETWEEN 1 AND 4
            )
          ), 5),
          draft_graph = json_remove(draft_graph, '$."5"', '$."6"', '$."7"'),
          draft_revisions = json_remove(draft_revisions, '$."5"', '$."6"', '$."7"'),
          project_generation = project_generation + 1
        WHERE lab_id = 'logistic-regression';
      `);
    },
  },
  {

    targetVersion: 30,
    apply(db) {
      if (!hasColumn(db, "submissions", "attempt_no")) {
        db.exec("ALTER TABLE submissions ADD COLUMN attempt_no INTEGER NOT NULL DEFAULT 1");
      }
      if (!hasColumn(db, "submissions", "kc_evidence")) {
        db.exec("ALTER TABLE submissions ADD COLUMN kc_evidence TEXT NOT NULL DEFAULT '[]'");
      }
      db.exec(`
        CREATE TABLE IF NOT EXISTS hint_events (
          id          TEXT PRIMARY KEY,
          project_id  TEXT NOT NULL REFERENCES student_projects (id) ON DELETE CASCADE,
          user_id     TEXT NOT NULL REFERENCES users (id) ON DELETE CASCADE,
          lab_id      TEXT NOT NULL,
          stage_index INTEGER NOT NULL CHECK (stage_index > 0),
          level       INTEGER NOT NULL CHECK (level > 0),
          opened_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        );
        CREATE INDEX IF NOT EXISTS idx_hint_events_project_stage
          ON hint_events (project_id, stage_index);
        CREATE INDEX IF NOT EXISTS idx_hint_events_lab_user
          ON hint_events (lab_id, user_id, stage_index);
        CREATE INDEX IF NOT EXISTS idx_submissions_study
          ON submissions (user_id, lab_id, stage_index, attempt_no DESC);
      `);
      db.exec(`
        UPDATE submissions SET attempt_no = (
          SELECT COUNT(*) FROM submissions earlier
          WHERE earlier.project_id = submissions.project_id
            AND earlier.stage_index = submissions.stage_index
            AND (
              earlier.submitted_at < submissions.submitted_at
              OR (
                earlier.submitted_at = submissions.submitted_at
                AND earlier.id <= submissions.id
              )
            )
        );
      `);
    },
  },
];
