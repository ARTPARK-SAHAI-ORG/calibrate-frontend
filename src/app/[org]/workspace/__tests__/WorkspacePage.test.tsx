/**
 * The Your workspace page: Members opens first, and the Settings tab holds
 * the workspace's own settings, saved by one Save button in the page header.
 *
 * The page's hooks are mocked so the test drives one workspace and watches the
 * save call, the same way the workspace switcher test does.
 */
import React from "react";
import { act, render, screen, setupUser, waitFor } from "@/test-utils";
import type { Organization } from "@/lib/orgs";
import WorkspacePage from "../WorkspacePage";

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

jest.mock("../../../../components/workspace/ProviderKeysSection", () => ({
  ProviderKeysSection: () => <p>Provider keys section</p>,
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

/** Land on the Settings tab, the way a shared link does. */
function openSettingsTab() {
  window.history.replaceState(null, "", "/workspace/settings");
  render(<WorkspacePage />);
}

beforeEach(() => {
  mockOrganizations = [makeOrg()];
  updateOrganizationMock.mockReset();
  (toast.success as jest.Mock).mockReset();
});

it("opens the Settings tab from the address", () => {
  openSettingsTab();

  expect(
    screen.getByRole("heading", {
      name: "LLM benchmarking",
    }),
  ).toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "Parallel" })).toBeChecked();
});

it("has a Settings tab that opens from a click", async () => {
  const user = setupUser();
  window.history.replaceState(null, "", "/");
  render(<WorkspacePage />);

  await user.click(screen.getByRole("button", { name: "Settings" }));

  expect(
    screen.getByRole("heading", {
      name: "LLM benchmarking",
    }),
  ).toBeInTheDocument();
});

it("opens on the Members tab, with the name kept to Settings", () => {
  window.history.replaceState(null, "", "/");
  render(<WorkspacePage />);

  expect(screen.getByRole("button", { name: "Invite" })).toBeInTheDocument();
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
});

it("saves the Settings tab from the Save button in the header", async () => {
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
    expect(toast.success).toHaveBeenCalledWith("Settings saved"),
  );
});

it("shows the Save button on the Settings tab only", async () => {
  const user = setupUser();
  openSettingsTab();
  // Nothing has changed yet, the welcome description editor included.
  expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Members" }));
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

it("keeps what was typed on the Settings tab while another tab is open", async () => {
  const user = setupUser();
  openSettingsTab();

  const nameInput = screen.getByRole("textbox", { name: "Name" });
  await user.clear(nameInput);
  await user.type(nameInput, "Acme Clinics");
  await user.click(screen.getByRole("button", { name: "Members" }));
  expect(screen.queryByRole("textbox", { name: "Name" })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Settings" }));

  expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue(
    "Acme Clinics",
  );
  expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

const ORG = "8f3c1a2b-4d5e-4f60-8a1b-2c3d4e5f6a7b";

it.each([
  ["/workspace", "Invite"],
  ["/workspace/members", "Invite"],
  ["/workspace/api-keys", "No API keys yet"],
  ["/workspace/byok", "Provider keys section"],
  [`/${ORG}/workspace/settings`, "LLM benchmarking"],
  ["/workspace/nonsense", "Invite"],
])("opens %s on the tab it names", (path, shown) => {
  window.history.replaceState(null, "", path);
  render(<WorkspacePage />);

  expect(screen.getByText(shown)).toBeInTheDocument();
});

it("puts the clicked tab in the address, keeping the workspace and the query", async () => {
  const user = setupUser();
  window.history.replaceState(null, "", `/${ORG}/workspace?from=email`);
  const entries = window.history.length;
  render(<WorkspacePage />);

  await user.click(
    screen.getByRole("button", { name: "Bring your own keys (BYOK)" }),
  );

  expect(window.location.pathname).toBe(`/${ORG}/workspace/byok`);
  expect(window.location.search).toBe("?from=email");
  expect(window.history.length).toBe(entries);
  expect(screen.getByText("Provider keys section")).toBeInTheDocument();
});

it("follows the address when the back button changes it", () => {
  window.history.replaceState(null, "", "/workspace/members");
  render(<WorkspacePage />);

  act(() => {
    window.history.replaceState(null, "", "/workspace/api-keys");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });

  expect(screen.getByText("No API keys yet")).toBeInTheDocument();
});
