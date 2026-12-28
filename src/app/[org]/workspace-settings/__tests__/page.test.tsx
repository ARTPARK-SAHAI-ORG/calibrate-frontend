/**
 * The workspace settings page: Members opens first, and the General tab holds
 * the workspace's own settings, saved by one Save button in the page header.
 *
 * The page's hooks are mocked so the test drives one workspace and watches the
 * save call, the same way the workspace switcher test does.
 */
import React from "react";
import { render, screen, setupUser, waitFor } from "@/test-utils";
import type { Organization } from "@/lib/orgs";
import WorkspaceSettingsPage from "../page";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
import { toast } from "sonner";

jest.mock("../../../../components/AppLayout", () => ({
  AppLayout: ({
    children,
    headerActions,
  }: {
    children: React.ReactNode;
    headerActions?: React.ReactNode;
  }) => (
    <>
      <header>{headerActions}</header>
      {children}
    </>
  ),
  useHideFloatingButton: () => {},
}));

const updateOrganizationMock = jest.fn();
let mockOrganizations: Organization[] = [];

jest.mock("../../../../hooks", () => ({
  __esModule: true,
  useAccessToken: () => "token-1",
  useActiveOrgUuid: () => ["org-1", jest.fn()],
  useOrganizations: () => ({
    organizations: mockOrganizations,
    isLoading: false,
    updateOrganization: updateOrganizationMock,
  }),
  useOrgMembers: () => ({
    members: [],
    isLoading: false,
    error: null,
    refetch: jest.fn(),
    addMember: jest.fn(),
    removeMember: jest.fn(),
  }),
  useWorkspaceApiKeys: () => ({
    apiKeys: [],
    isLoading: false,
    error: null,
    refetch: jest.fn(),
    createApiKey: jest.fn(),
    revokeApiKey: jest.fn(),
  }),
  useOrgLimits: () => ({
    uses_own_provider_keys: false,
    max_chat_replies_per_day: null,
  }),
  seedOrgsCache: jest.fn(),
}));

function makeOrg(overrides: Partial<Organization> = {}): Organization {
  return {
    uuid: "org-1",
    name: "Acme Health",
    is_personal: false,
    created_by_user_id: "user-1",
    member_role: "owner",
    created_at: "2024-01-01T00:00:00Z",
    updated_at: "2024-01-01T00:00:00Z",
    ...overrides,
  };
}

/** Land on the General tab, the way a shared link does. */
function openSettingsTab() {
  window.history.replaceState(null, "", "?tab=general");
  render(<WorkspaceSettingsPage />);
}

beforeEach(() => {
  mockOrganizations = [makeOrg()];
  updateOrganizationMock.mockReset();
  (toast.success as jest.Mock).mockReset();
});

it("opens the General tab from the address", () => {
  openSettingsTab();

  expect(
    screen.getByRole("heading", {
      name: "LLM benchmarking",
    }),
  ).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Parallel" })).toBeChecked();
});

it("has a General tab that opens from a click", async () => {
  const user = setupUser();
  window.history.replaceState(null, "", "/");
  render(<WorkspaceSettingsPage />);

  await user.click(screen.getByRole("button", { name: "General" }));

  expect(
    screen.getByRole("heading", {
      name: "LLM benchmarking",
    }),
  ).toBeInTheDocument();
});

it("opens on the Members tab, with the name kept to General", () => {
  window.history.replaceState(null, "", "/");
  render(<WorkspaceSettingsPage />);

  expect(screen.getByRole("button", { name: "Invite" })).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
});

it("saves the General tab from the Save button in the header", async () => {
  const user = setupUser();
  updateOrganizationMock.mockResolvedValue(makeOrg({ name: "Acme Clinics" }));
  openSettingsTab();

  const nameInput = screen.getByRole("textbox", { name: "Name" });
  expect(nameInput).toHaveValue("Acme Health");
  await user.clear(nameInput);
  await user.type(nameInput, "Acme Clinics");
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(updateOrganizationMock).toHaveBeenCalledWith(
    "org-1",
    expect.objectContaining({ name: "Acme Clinics" }),
  );
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Workspace settings saved"),
  );
});

it("shows the Save button on the General tab only", async () => {
  const user = setupUser();
  openSettingsTab();
  // Nothing has changed yet, the welcome description editor included.
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Members" }));
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

it("keeps what was typed on the General tab while another tab is open", async () => {
  const user = setupUser();
  openSettingsTab();

  const nameInput = screen.getByRole("textbox", { name: "Name" });
  await user.clear(nameInput);
  await user.type(nameInput, "Acme Clinics");
  await user.click(screen.getByRole("button", { name: "Members" }));
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "General" }));

  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue(
    "Acme Clinics",
  );
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});
