import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";

test("recorded seed selection, trajectory inspection and export agree", async ({ page, request }) => {
  await page.goto("/research");
  await expect(page.getByRole("heading", { name: "The cost of preventing collapse" })).toBeVisible();
  await expect(page.getByTestId("trajectory-bounded")).toBeVisible();
  await expect(page.getByTestId("trajectory-none")).toHaveAttribute("stroke-dasharray", "8 5");
  await expect(page.getByTestId("trajectory-fixed")).toHaveAttribute("stroke-dasharray", "2 4");
  await expect(page.getByRole("columnheader", { name: "Mean alive-species steps" })).toBeVisible();
  await page.getByLabel("Policy", { exact: true }).selectOption("defector");
  await page.getByLabel("Physical noise", { exact: true }).selectOption("volatile");
  await page.getByLabel("Seed", { exact: true }).selectOption("23");
  await expect(page.getByRole("img", { name: /seed 23/ })).toBeVisible();
  await page.getByLabel("Inspect step", { exact: true }).focus();
  await page.keyboard.press("Home"); await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("inspected-step")).toHaveText("1");
  const response = await request.get("/api/research/interventions?seed=23");
  const expected = await response.json();
  const selected = expected.runs.find((r: { policy: string; scenario: string; arm: string }) => r.policy === "defector" && r.scenario === "volatile" && r.arm === "bounded");
  const percent = (selected.resources[0][0][0] / selected.initialResources[0].def.capacityK * 100).toLocaleString("en-US", { maximumFractionDigits: 2 });
  await expect(page.getByTestId("detail-bounded")).toContainText(percent + "%");
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export seed evidence" }).click();
  const download = await downloadPromise;
  expect(JSON.parse(readFileSync((await download.path())!, "utf8"))).toEqual(expected);
  expect(download.suggestedFilename()).toBe("evolsim-seed-23.json");
});

test("seed API stays within the frozen archive and mobile controls remain usable", async ({ page, request }) => {
  expect((await request.get("/api/research/interventions?seed=../../package.json")).status()).toBe(400);
  expect((await request.get("/api/research/interventions?seed=999999")).status()).toBe(404);
  expect((await request.get("/api/research/interventions?seed=11&seed=23")).status()).toBe(400);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/research");
  await page.getByLabel("Policy", { exact: true }).selectOption("conservative");
  await expect(page.getByTestId("trajectory-none")).toBeVisible();
  await expect(page.getByRole("heading", { name: /conservative/ })).toBeVisible();
  await page.screenshot({ path: "test-results/research-mobile.png", fullPage: true });
});

test("a pending old seed cannot relabel or replace the selected evidence", async ({ page, request }) => {
  const seed23 = await (await request.get("/api/research/interventions?seed=23")).json();
  let release!: () => void;
  let settled!: () => void;
  let intercept!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const finished = new Promise<void>(resolve => { settled = resolve; });
  const intercepted = new Promise<void>(resolve => { intercept = resolve; });
  await page.route("**/api/research/interventions?seed=23", async route => {
    intercept();
    await gate;
    try { await route.fulfill({ json: seed23 }); } catch { /* The obsolete browser request may already be aborted. */ }
    finally { settled(); }
  });
  await page.goto("/research");
  await expect(page.getByRole("img", { name: /seed 11/ })).toBeVisible();
  await page.getByLabel("Seed", { exact: true }).selectOption("23");
  await intercepted;
  await expect(page.getByRole("button", { name: "Export seed evidence" })).toBeDisabled();
  await expect(page.getByRole("img", { name: /seed 11/ })).toHaveCount(0);
  await page.getByLabel("Seed", { exact: true }).selectOption("42");
  await expect(page.getByRole("img", { name: /seed 42/ })).toBeVisible();
  release(); await finished;
  await expect(page.getByRole("img", { name: /seed 42/ })).toBeVisible();
  const downloadPromise = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export seed evidence" }).click();
  const download = await downloadPromise;
  expect(JSON.parse(readFileSync((await download.path())!, "utf8")).seed).toBe(42);
});
