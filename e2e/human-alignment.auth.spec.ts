// Backend-backed CRUD for the Human alignment page (`/human-alignment`) and its
// CreateLabellingTaskDialog. Four flows:
//   1. Create a labelling task through the 3-step dialog (Details → Type →
//      Evaluators), then delete it from the Tasks tab.
//   2. Add an annotator, rename it, then remove it from the Annotators tab.
//   3. Tick two tasks and delete them together.
//   4. Search annotators, tick every one shown, and remove them together.
// This page reads/writes under the active workspace (X-Org-UUID), so every
// navigation is followed by waitForOrgReady. Import from ./fixtures for E2E
// coverage. Run with `npm run test:e2e:integration` (needs a backend).
import fs from "node:fs";
import type { APIRequestContext } from "@playwright/test";
import { test, expect } from "./fixtures";
import { waitForOrgReady, workspacePath } from "./helpers";
import { STORAGE_STATE } from "./storage-state";

const BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:8000";

/** One backend call as the signed-in user auth.setup.ts saved. */
async function api<T>(
  request: APIRequestContext,
  path: string,
  body?: unknown,
): Promise<T> {
  const state = JSON.parse(fs.readFileSync(STORAGE_STATE, "utf8")) as {
    cookies?: { name: string; value: string }[];
  };
  const token = state.cookies?.find((c) => c.name === "access_token")?.value;
  const res = await request.fetch(`${BACKEND_URL}${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { Authorization: `Bearer ${token}` },
    ...(body === undefined ? {} : { data: body }),
  });
  expect(res.ok(), `${path} failed: ${await res.text()}`).toBeTruthy();
  return (await res.json()) as T;
}

test.describe("Human alignment page (authenticated, real backend)", () => {
  test("creates a labelling task via the dialog, then deletes it", async ({
    page,
  }) => {
    const name = `E2E Task ${Date.now()}`;

    // Land directly on the Tasks tab (a real tab value, so the page won't
    // auto-switch away from an empty Overview).
    await page.goto("/human-alignment?tab=tasks");
    await waitForOrgReady(page);
    await expect(
      page.getByRole("heading", { name: "Human alignment", exact: true }),
    ).toBeVisible({ timeout: 20000 });

    // Open the create dialog. The header button is always present; on an empty
    // Tasks tab the empty-state action shares the same label, so scope to the
    // first match.
    await page
      .getByRole("button", { name: "Create new labelling task" })
      .first()
      .click();

    const dialog = page.locator(".fixed.inset-0.z-50");
    await expect(
      dialog.getByRole("heading", {
        name: "Create labelling task",
        exact: true,
      }),
    ).toBeVisible({ timeout: 20000 });

    // Step 1 — Details. Only Name is required (placeholder uses an em dash, so
    // match a substring). Then advance.
    await dialog.getByPlaceholder("Maternal health helpline").fill(name);
    await dialog.getByRole("button", { name: "Next", exact: true }).click();

    // Step 2 — Type. The step asks one question at a time, so a reply in a
    // conversation is three answers rather than one card.
    await dialog.getByText("Text", { exact: true }).click();
    await dialog.getByText("Conversation", { exact: true }).click();
    await dialog.getByText("A single reply", { exact: true }).click();
    await dialog.getByRole("button", { name: "Next", exact: true }).click();

    // Step 3 — Evaluators. The dialog fetches /evaluators?include_defaults=true
    // and filters to the chosen type; the built-in llm correctness default
    // means at least one checkbox should appear. Select the first, then create.
    const firstEvaluator = dialog.locator('input[type="checkbox"]').first();
    await expect(firstEvaluator).toBeVisible({ timeout: 20000 });
    await firstEvaluator.check();
    await dialog.getByRole("button", { name: "Create task" }).click();

    // On success onCreated() navigates to the new task's detail route.
    await expect(page).toHaveURL(
      workspacePath(/\/human-alignment\/tasks\/[0-9a-f-]+/),
      {
        timeout: 20000,
      },
    );

    // Back to the Tasks list to verify + delete. The row exposes a titled
    // delete button (aria-label `Delete <name>`) in both desktop and mobile
    // layouts, so scope to the first match.
    const taskPath = new URL(page.url()).pathname;
    await page.goto("/human-alignment?tab=tasks");
    await waitForOrgReady(page);

    // The task name is a real link, so right-click offers "Open in new tab".
    const taskLink = page.getByRole("link", { name, exact: true }).first();
    await expect(taskLink).toHaveAttribute("href", taskPath, {
      timeout: 20000,
    });

    const deleteTaskBtn = page
      .getByRole("button", { name: `Delete ${name}` })
      .first();
    await expect(deleteTaskBtn).toBeVisible({ timeout: 20000 });
    await deleteTaskBtn.click();

    // Confirm in the shared DeleteConfirmationDialog (title → heading,
    // confirmText → button).
    await expect(
      page.getByRole("heading", { name: "Delete labelling task", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Delete", exact: true }).click();

    await expect(
      page.getByRole("button", { name: `Delete ${name}` }),
    ).toHaveCount(0, { timeout: 15000 });
  });

  test("adds an annotator, renames it, then removes it", async ({ page }) => {
    const stamp = Date.now();
    const name = `E2E Annotator ${stamp}`;
    const editedName = `${name} (edited)`;

    await page.goto("/human-alignment?tab=annotators");
    await waitForOrgReady(page);
    await expect(
      page.getByRole("heading", { name: "Human alignment", exact: true }),
    ).toBeVisible({ timeout: 20000 });

    // Add annotator: the header button opens a dialog with the name field.
    await page
      .getByRole("button", { name: "Add annotator", exact: true })
      .click();
    await page.getByPlaceholder("Annotator name").fill(name);
    await page
      .getByRole("button", { name: "Add annotator", exact: true })
      .last()
      .click();

    // The new annotator appears in the list; its per-row rename button carries
    // the name in its aria-label (desktop + mobile, so scope to first).
    const renameBtn = page
      .getByRole("button", { name: `Rename ${name}` })
      .first();
    await expect(renameBtn).toBeVisible({ timeout: 20000 });

    // The annotator name is a real link, so right-click offers "Open in new tab".
    await expect(
      page.getByRole("link", { name, exact: true }).first(),
    ).toHaveAttribute("href", /\/human-alignment\/annotators\/[^/]+$/);

    // Rename: clicking rename swaps the name cell for an autofocused input.
    await renameBtn.click();
    const editInput = page.locator("input:focus");
    await expect(editInput).toBeVisible({ timeout: 15000 });
    await editInput.fill(editedName);
    await page.getByRole("button", { name: "Save name" }).first().click();

    // The edited name now drives the remove button's aria-label.
    const removeBtn = page
      .getByRole("button", { name: `Remove ${editedName}` })
      .first();
    await expect(removeBtn).toBeVisible({ timeout: 20000 });
    await removeBtn.click();

    // Confirm removal (title "Remove annotator" → heading, confirmText
    // "Remove" → button).
    await expect(
      page.getByRole("heading", { name: "Remove annotator", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Remove", exact: true }).click();

    await expect(
      page.getByRole("button", { name: `Remove ${editedName}` }),
    ).toHaveCount(0, { timeout: 15000 });
  });

  test("deletes several ticked tasks at once", async ({ page, request }) => {
    const stamp = Date.now();
    const evaluators = await api<{ items: { uuid: string; evaluator_type?: string }[] }>(
      request,
      "/evaluators?include_defaults=true",
    );
    const evaluator = evaluators.items.find((e) => e.evaluator_type === "llm");
    const names = [`E2E bulk task ${stamp} A`, `E2E bulk task ${stamp} B`];
    for (const name of names) {
      await api(request, "/annotation-tasks", {
        name,
        type: "llm",
        evaluator_ids: [evaluator!.uuid],
      });
    }

    await page.goto("/human-alignment?tab=tasks");
    await waitForOrgReady(page);
    for (const name of names) {
      await page
        .locator(".grid", { has: page.getByRole("link", { name, exact: true }) })
        .getByRole("button", { name: "Select task" })
        .click({ timeout: 20000 });
    }
    await page.getByRole("button", { name: "Delete selected (2)" }).click();
    await expect(
      page.getByRole("heading", { name: "Delete labelling tasks", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Delete 2 labelling tasks? This cannot be undone."),
    ).toBeVisible();
    await page.getByRole("button", { name: "Delete", exact: true }).click();

    await expect(page.getByText("Deleted 2 labelling tasks")).toBeVisible({
      timeout: 15000,
    });
    for (const name of names) {
      await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
  });

  test("removes every annotator the search shows at once", async ({
    page,
    request,
  }) => {
    const stamp = Date.now();
    const names = [`E2E bulk ann ${stamp} A`, `E2E bulk ann ${stamp} B`];
    for (const name of names) {
      await api(request, "/annotators", { name });
    }

    await page.goto("/human-alignment?tab=annotators");
    await waitForOrgReady(page);
    await page.getByPlaceholder("Search annotators").fill(String(stamp));
    await expect(page.getByText("2 annotators", { exact: true })).toBeVisible({
      timeout: 20000,
    });
    await page.getByRole("button", { name: "Select all annotators" }).click();
    await page.getByRole("button", { name: "Remove selected (2)" }).click();
    await expect(
      page.getByRole("heading", { name: "Remove annotators", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Remove", exact: true }).click();

    await expect(page.getByText("Removed 2 annotators")).toBeVisible({
      timeout: 15000,
    });
    for (const name of names) {
      await expect(page.getByRole("link", { name, exact: true })).toHaveCount(0);
    }
  });
});
