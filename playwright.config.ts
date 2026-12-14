import { defineConfig } from "@playwright/test";
export default defineConfig({ testDir: "./browser-tests", timeout: 60000,
  use: { baseURL: "http://127.0.0.1:3000", headless: true, locale: "en-US" },
  webServer: { command: "npm run start -- --hostname 127.0.0.1 --port 3000", url: "http://127.0.0.1:3000/research",
    reuseExistingServer: !process.env.CI, timeout: 120000 } });
