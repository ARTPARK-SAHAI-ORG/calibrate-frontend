// Backend-backed workspace-settings flows: rename the workspace (General tab),
// create + revoke an API key (API keys tab), and create a new workspace via the
// sidebar switcher. Exercises useOrganizations, useWorkspaceApiKeys,
// CreateApiKeyDialog, CreateWorkspaceDialog, and the settings tab layout. Run
// with `npm run test:e2e:integration`.
import { test, expect } from "./fixtures";
import { openWorkspaceSettings, waitForOrgReady } from "./helpers";

test.describe("Workspace settings (authenticated, real backend)", () => {
  test("renames the active workspace on the General tab", async ({ page }) => {
    await openWorkspaceSettings(page, "General");

    // The "Name" input is pre-filled with the current name; the Save button
    // in the page header enables once it differs.
    const nameInput = page.getByRole("textbox", { name: "Name" });
    await expect(nameInput).toBeVisible({ timeout: 15000 });
    await nameInput.fill(`E2E WS ${Date.now()}`);
    await page.getByRole("button", { name: "Save", exact: true }).click();

    // Success surfaces a confirmation toast.
    await expect(page.getByText("Workspace settings saved")).toBeVisible({
      timeout: 15000,
    });
  });

  test("the API keys entry in the sidebar menu switches the tab from Members", async ({
    page,
  }) => {
    // Opening API keys while already on this page changes only the part of the
    // address after the "?", which leaves the page itself on screen. The page
    // has to notice that and switch tab; a check that fails if it only ever
    // reads the address when it first opens.
    await openWorkspaceSettings(page, "Members");
    await expect(
      page.getByRole("button", { name: "Invite", exact: true }),
    ).toBeVisible({ timeout: 15000 });

    await page.locator('button[aria-haspopup="menu"]').first().click();
    await page.getByRole("link", { name: "API keys", exact: true }).click();

    await expect(page).toHaveURL(/tab=api-keys/, { timeout: 15000 });
    await expect(
      page.getByRole("button", { name: "Create key" }).first(),
    ).toBeVisible({ timeout: 15000 });
  });

  test("creates then revokes a workspace API key", async ({ page }) => {
    const keyName = `E2E Key ${Date.now()}`;
    await openWorkspaceSettings(page, "API keys");

    await page.getByRole("button", { name: "Create key" }).first().click();
    await expect(
      page.getByRole("heading", { name: "Create API key", exact: true }),
    ).toBeVisible();
    await page.getByPlaceholder("e.g. GitHub Actions").fill(keyName);
    await page
      .getByRole("button", { name: "Create key", exact: true })
      .last()
      .click();

    // Phase 2: the plaintext key is revealed once. Close the dialog.
    await expect(
      page.getByRole("heading", { name: "API key created", exact: true }),
    ).toBeVisible({ timeout: 15000 });
    await page.getByRole("button", { name: "Done" }).click();

    // The key is now listed by name; revoke it.
    const row = page.locator("div.grid, tr").filter({ hasText: keyName });
    await expect(row.first()).toBeVisible({ timeout: 15000 });
    await row.getByRole("button", { name: "Revoke" }).first().click();
    // Confirm in the dialog. Scope to the dialog so we don't also match the
    // row's own "Revoke" button behind it.
    const dialog = page.locator(".fixed.inset-0.z-50");
    await expect(
      dialog.getByRole("heading", { name: "Revoke API key", exact: true }),
    ).toBeVisible();
    await dialog.getByRole("button", { name: "Revoke", exact: true }).click();
  });

  test("the General tab says how the models run in a comparison", async ({
    page,
  }) => {
    await openWorkspaceSettings(page, "General");

    await expect(
      page.getByRole("heading", {
        name: "LLM benchmarking",
      }),
    ).toBeVisible({ timeout: 15000 });

    // The workspace's own choice, as two rows. Reading them is all this
    // checks: saving one is covered by the component tests, and an older
    // backend has no such setting to save.
    await expect(page.getByRole("radio", { name: "Parallel" })).toBeVisible();
    await expect(page.getByRole("radio", { name: "Sequential" })).toBeVisible();
  });

  test("creates a new workspace from the sidebar switcher", async ({
    page,
  }) => {
    await page.goto("/agents");
    await waitForOrgReady(page);
    await page.locator('button[aria-haspopup="menu"]').first().click();
    await expect(page.getByText("Workspaces")).toBeVisible({ timeout: 15000 });

    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(
      page.getByRole("heading", { name: "Create workspace", exact: true }),
    ).toBeVisible();
    await page
      .getByPlaceholder("e.g. Acme Health")
      .fill(`E2E New WS ${Date.now()}`);
    await page
      .getByRole("button", { name: "Create workspace", exact: true })
      .last()
      .click();

    // Creating a workspace closes the dialog (the switcher then reflects it).
    await expect(
      page.getByRole("heading", { name: "Create workspace", exact: true }),
    ).toBeHidden({ timeout: 15000 });
  });
});
