import { defineConfig } from "@playwright/test";

const port = Number(process.env.SHOWCASE_PORT ?? 4175);

export default defineConfig({
  testDir: "./tests/showcase",
  testMatch: /.*\.e2e\.ts/,
  timeout: 60_000,
  reporter: "list",
  use: { baseURL: `http://127.0.0.1:${port}`, trace: "retain-on-failure" },
  webServer: {
    command: `bun run vite preview --host 127.0.0.1 --port ${port} --strictPort`,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
  },
});
