import { Hono } from "hono";
import { jsonError, type AppVariables } from "../http/context.ts";
import { labCatalog } from "../labs.ts";

export function labsRoutes() {
  const app = new Hono<{ Variables: AppVariables }>();

  app.get("/", (c) => {
    const user = c.get("user");
    if (!user) return jsonError(c, 401, "unauthenticated");
    return c.json({ labs: labCatalog(c.get("db"), user) });
  });

  return app;
}
