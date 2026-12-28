import { render, screen, setupUser, waitFor } from "@/test-utils";
import { toast } from "sonner";
import { apiClient } from "@/lib/api";
import type { Organization } from "@/lib/orgs";
import type { Preferences } from "@/lib/preferences";
import {
  useTaskWelcomeSettings,
  type TaskWelcomeValues,
} from "../TaskWelcomeSettings";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../../../lib/api", () => ({ apiClient: jest.fn() }));
let mockPrefs: Preferences | null = null;
const mockUpdatePrefs = jest.fn();
jest.mock("../../../lib/preferences", () => ({
  getPreferences: () => mockPrefs,
  updatePreferences: (patch: Partial<Preferences>) => {
    mockUpdatePrefs(patch);
    if (mockPrefs)
      mockPrefs.skip_welcome_defaults_question = {
        ...mockPrefs.skip_welcome_defaults_question,
        ...patch.skip_welcome_defaults_question,
      };
  },
}));
const skipped = (skip_welcome_defaults_question: Record<string, boolean>) => {
  mockPrefs = { theme: null, seen_tours: {}, skip_welcome_defaults_question };
};
// The rich text editor and the preview are tested on their own; a plain box
// stands in for the description here.
jest.mock("../../rich-text/RichText", () => ({
  ...jest.requireActual("../../rich-text/RichText"),
  RichTextEditor: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (v: string) => void;
  }) => (
    <textarea
      aria-label="Welcome description"
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  ),
}));

const updateOrganization = jest.fn();
let workspace: Organization;
jest.mock("../../../hooks/useOrganizations", () => ({
  useOrganizations: () => ({
    organizations: [workspace],
    updateOrganization,
  }),
  useActiveOrgUuid: () => ["org-1", jest.fn()],
}));

const api = apiClient as jest.Mock;
const QUESTION = { name: "Update the default settings?" };

const org = (jobs = {}): Organization => ({
  uuid: "org-1",
  name: "Acme",
  is_personal: false,
  created_by_user_id: "u",
  member_role: "owner",
  created_at: "",
  updated_at: "",
  settings: { labelling_jobs: jobs },
});

function Harness({
  settings,
  onSaved,
}: {
  settings?: Partial<TaskWelcomeValues>;
  onSaved: () => Promise<void>;
}) {
  const { saveButton, content } = useTaskWelcomeSettings({
    task: { uuid: "task-1", name: "Clinic replies", type: "llm", settings },
    accessToken: "tok",
    onSaved,
  });
  return (
    <>
      {saveButton}
      {content}
    </>
  );
}

const heading = () => screen.getByLabelText("Welcome heading");
const saveButton = () => screen.getByRole("button", { name: "Save" });

async function saveNewHeading(onSaved = jest.fn().mockResolvedValue(undefined)) {
  const user = setupUser();
  render(<Harness onSaved={onSaved} />);
  await user.clear(heading());
  await user.type(heading(), "Hello");
  await user.click(saveButton());
  return { user, onSaved };
}

beforeEach(() => {
  jest.clearAllMocks();
  skipped({});
  workspace = org();
  api.mockResolvedValue({});
  updateOrganization.mockResolvedValue(workspace);
});

it("opens on the workspace's values when the task has none", () => {
  workspace = org({ welcome_heading: "From the workspace" });
  render(<Harness onSaved={jest.fn()} />);
  expect(heading()).toHaveValue("From the workspace");
  expect(screen.getByText("Welcome window")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "workspace settings" })).toHaveAttribute(
    "href",
    "/workspace-settings?tab=general",
  );
});

it("opens on the task's own values over the workspace's", () => {
  workspace = org({ welcome_heading: "From the workspace" });
  render(
    <Harness settings={{ welcome_heading: "Task" }} onSaved={jest.fn()} />,
  );
  expect(heading()).toHaveValue("Task");
});

it("keeps Save greyed out until something changes", async () => {
  const user = setupUser();
  render(<Harness onSaved={jest.fn()} />);
  expect(saveButton()).toBeDisabled();
  await user.type(heading(), "!");
  expect(saveButton()).toBeEnabled();
});

it("saves only what differs from the workspace, then reads the task again", async () => {
  const { onSaved } = await saveNewHeading();
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Task settings saved"),
  );
  expect(api).toHaveBeenCalledWith("/annotation-tasks/task-1", "tok", {
    method: "PUT",
    body: {
      settings: {
        welcome_heading: "Hello",
        welcome_description: null,
        show_example_image: null,
      },
    },
  });
  expect(onSaved).toHaveBeenCalled();
});

it("does not ask about the workspace when the task matches it", async () => {
  const user = setupUser();
  render(
    <Harness settings={{ welcome_heading: "Task" }} onSaved={jest.fn()} />,
  );
  await user.clear(heading());
  await user.click(saveButton());
  await waitFor(() => expect(toast.success).toHaveBeenCalled());
  expect(api.mock.calls[0][2].body.settings.welcome_heading).toBeNull();
  expect(screen.queryByRole("dialog", QUESTION)).not.toBeInTheDocument();
});

it("shows the backend's reason when the save fails", async () => {
  api.mockRejectedValue(
    new Error('Request failed: 400 - {"detail":"Heading too long"}'),
  );
  await saveNewHeading();
  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("Heading too long"),
  );
  expect(saveButton()).toBeEnabled();
  expect(screen.queryByRole("dialog", QUESTION)).not.toBeInTheDocument();
});

it("asks about the workspace when the task differs, and Only this task leaves it", async () => {
  const { user } = await saveNewHeading();
  expect(
    await screen.findByText("Update the default settings?"),
  ).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Only this task" }));
  expect(screen.queryByRole("dialog", QUESTION)).not.toBeInTheDocument();
  expect(updateOrganization).not.toHaveBeenCalled();
  expect(mockUpdatePrefs).not.toHaveBeenCalled();
});

it("closes on Escape", async () => {
  const { user } = await saveNewHeading();
  await screen.findByRole("dialog", QUESTION);
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", QUESTION)).not.toBeInTheDocument();
  expect(updateOrganization).not.toHaveBeenCalled();
});

it("Update saves the values to the workspace and sets the task to follow it", async () => {
  const { user, onSaved } = await saveNewHeading();
  await screen.findByRole("dialog", QUESTION);
  let finish!: () => void;
  updateOrganization.mockReturnValue(
    new Promise((r) => (finish = () => r(workspace))),
  );
  await user.click(screen.getByRole("button", { name: "Update" }));
  expect(screen.getByRole("button", { name: "Updating..." })).toBeDisabled();
  finish();
  await waitFor(() =>
    expect(toast.success).toHaveBeenCalledWith("Settings updated"),
  );
  expect(updateOrganization).toHaveBeenCalledWith("org-1", {
    settings: {
      labelling_jobs: {
        welcome_heading: "Hello",
        welcome_description: null,
        show_example_image: true,
      },
    },
  });
  expect(api).toHaveBeenLastCalledWith("/annotation-tasks/task-1", "tok", {
    method: "PUT",
    body: {
      settings: {
        welcome_heading: null,
        welcome_description: null,
        show_example_image: null,
      },
    },
  });
  expect(onSaved).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("dialog", QUESTION)).not.toBeInTheDocument();
});

it("keeps the window open when Update fails", async () => {
  const { user } = await saveNewHeading();
  await screen.findByRole("dialog", QUESTION);
  updateOrganization.mockRejectedValue(new Error("offline"));
  await user.click(screen.getByRole("button", { name: "Update" }));
  await waitFor(() => expect(toast.error).toHaveBeenCalledWith("offline"));
  expect(screen.getByRole("dialog", QUESTION)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Update" })).toBeEnabled();
});

it("remembers Do not ask again for this task and stops asking on it", async () => {
  const { user } = await saveNewHeading();
  await screen.findByRole("dialog", QUESTION);
  await user.click(screen.getByLabelText("Do not ask again for this task"));
  await user.click(screen.getByRole("button", { name: "Only this task" }));
  expect(mockUpdatePrefs).toHaveBeenCalledWith({
    skip_welcome_defaults_question: { "task-1": true },
  });

  await user.type(heading(), " again");
  await user.click(saveButton());
  await waitFor(() => expect(toast.success).toHaveBeenCalledTimes(2));
  expect(screen.queryByRole("dialog", QUESTION)).not.toBeInTheDocument();
});

it("still asks while the preferences have not loaded", async () => {
  mockPrefs = null;
  await saveNewHeading();
  expect(await screen.findByRole("dialog", QUESTION)).toBeInTheDocument();
});

it("still asks on a task that has not been told to stop asking", async () => {
  skipped({ "task-2": true });
  await saveNewHeading();
  expect(await screen.findByRole("dialog", QUESTION)).toBeInTheDocument();
});
