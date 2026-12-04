export function normalizeBasePath(value: string | undefined): string {
  const raw = (value ?? "").split(/[?#]/)[0].trim() || "/";
  if (raw === "/") return "/";
  return `/${raw.replace(/^\/+|\/+$/g, "")}`;
}

export function basePathForVite(value: string | undefined): string {
  const trimmed = (value ?? "").trim();

  if (trimmed === "./" || trimmed === ".") return "./";
  const base = normalizeBasePath(value);
  return base === "/" ? "/" : `${base}/`;
}

export function basePathPrefix(value: string | undefined): string {
  const base = normalizeBasePath(value);
  return base === "/" ? "" : base;
}

export function resolveRuntimeBasePath(configuredBasePath: string): string {
  const location = (globalThis as { location?: { pathname: string } }).location;
  if (configuredBasePath === "/" || !location) return configuredBasePath;
  const pathname = location.pathname;
  const isConfiguredPath =
    pathname === configuredBasePath || pathname.startsWith(`${configuredBasePath}/`);
  return isConfiguredPath ? configuredBasePath : "/";
}
