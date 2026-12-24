/**
 * The workspace's defaults for new labelling jobs: the Settings tab that
 * changes them, and the Assign annotators window that starts from them.
 */
import { act, render, screen, setupUser, waitFor, within } from "@/test-utils";
import { toast } from "sonner";
import { AssignAnnotatorsDialog } from "../AssignAnnotatorsDialog";
import { LabellingDefaultsSection } from "../LabellingDefaultsSection";
import { apiClient } from "../../../lib/api";
import type { LabellingDefaults, Organization } from "../../../lib/orgs";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock("../../../lib/api", () => ({
  ...jest.requireActual("../../../lib/api"),
  apiClient: jest.fn(),
}));

let mockOrgs: unknown[] = [];
let mockLoading = false;
const mockUpdate = jest.fn();
jest.mock("../../../hooks", () => ({
  ...jest.requireActual("../../../hooks"),
  useAccessToken: () => "tok",
  useActiveOrgUuid: () => ["org-1", jest.fn()],
  useOrganizations: () => ({
    organizations: mockOrgs,
    isLoading: mockLoading,
    updateOrganization: mockUpdate,
  }),
}));

const workspace = (labelling_jobs?: Partial<LabellingDefaults>) =>
  ({
    uuid: "org-1",
    settings: labelling_jobs && { labelling_jobs },
  }) as unknown as Organization;

const COMMENTS = "Let annotators leave a comment on each item";
const SCORES = "Show the scores for rating-style label options";
const REASONING = "Let annotators add reasoning";
const CALLOUT =
  "Do you want to update the default settings for all labelling jobs to match these settings?";

const radio = (setting: string, name: "Yes" | "No") =>
  within(screen.getByRole("group", { name: setting })).getByRole("radio", {
    name,
  });

/** A save that waits until `finish` is called, then changes the workspace. */
function holdSave() {
  let finish: () => void = () => {};
  mockUpdate.mockImplementation(
    (_uuid, changes) =>
      new Promise<void>((resolve) => {
        finish = () => {
          const before = (mockOrgs[0] as Organization).settings?.labelling_jobs;
          mockOrgs = [
            workspace({ ...before, ...changes.settings.labelling_jobs }),
          ];
          resolve();
        };
      }),
  );
  return () => act(async () => finish());
}

beforeEach(() => {
  jest.clearAllMocks();
  mockUpdate.mockReset();
  mockLoading = false;
  mockOrgs = [workspace()];
  (apiClient as jest.Mock).mockResolvedValue([{ uuid: "a-1", name: "Asha" }]);
});

describe("the Settings tab", () => {
  it("shows what every workspace starts with when nothing is saved", () => {
    render(<LabellingDefaultsSection />);
    expect(radio(COMMENTS, "Yes")).toBeChecked();
    expect(radio(SCORES, "Yes")).toBeChecked();
    expect(screen.getByRole("combobox", { name: REASONING })).toHaveValue(
      "optional",
    );
  });

  it("saves each change at once and locks the settings until it is saved", async () => {
    const finish = holdSave();
    const user = setupUser();
    render(<LabellingDefaultsSection />);

    await user.click(radio(COMMENTS, "No"));
    expect(mockUpdate).toHaveBeenLastCalledWith("org-1", {
      settings: { labelling_jobs: { comments_enabled: false } },
    });
    expect(radio(COMMENTS, "No")).toBeChecked();
    expect(radio(SCORES, "No")).toBeDisabled();
    expect(toast.success).not.toHaveBeenCalled();
    await finish();
    expect(toast.success).toHaveBeenCalledWith("Settings updated", {
      description: undefined,
    });
    expect(radio(COMMENTS, "No")).toBeChecked();

    await user.click(radio(SCORES, "No"));
    expect(mockUpdate).toHaveBeenLastCalledWith("org-1", {
      settings: { labelling_jobs: { show_rating_scores: false } },
    });
    await finish();

    await user.selectOptions(
      screen.getByRole("combobox", { name: REASONING }),
      "Required",
    );
    expect(mockUpdate).toHaveBeenLastCalledWith("org-1", {
      settings: { labelling_jobs: { reasoning_mode: "required" } },
    });
    await finish();
    expect(screen.getByRole("combobox", { name: REASONING })).toHaveValue(
      "required",
    );
  });

  it("goes back to the saved choice and says why when a save fails", async () => {
    mockUpdate.mockRejectedValue(
      new Error('Request failed: 400 - {"detail":"Not allowed"}'),
    );
    const user = setupUser();
    render(<LabellingDefaultsSection />);
    await user.click(radio(COMMENTS, "No"));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Not allowed"),
    );
    expect(radio(COMMENTS, "Yes")).toBeChecked();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows no settings until the workspace is known", () => {
    mockOrgs = [];
    mockLoading = true;
    const { rerender } = render(<LabellingDefaultsSection />);
    expect(screen.queryByRole("radio")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Failed to load the settings"),
    ).not.toBeInTheDocument();
    mockLoading = false;
    rerender(<LabellingDefaultsSection />);
    expect(screen.getByText("Failed to load the settings")).toBeInTheDocument();
  });
});

describe("the Assign annotators window", () => {
  const RATING = { uuid: "ev-1", name: "Tone", output_type: "rating" };
  const BINARY = { uuid: "ev-2", name: "Correct", output_type: "binary" };

  async function open(evaluators = [RATING, BINARY]) {
    const onConfirm = jest.fn();
    render(
      <AssignAnnotatorsDialog
        isOpen
        accessToken="tok"
        evaluators={evaluators}
        hasToolCallItems={false}
        hasNonToolCallItems
        onClose={jest.fn()}
        onConfirm={onConfirm}
      />,
    );
    await screen.findByText("Asha");
    return { onConfirm, user: setupUser() };
  }
  const reasoningOn = (name: string) =>
    screen.getByRole("combobox", { name: `Reasoning on ${name}` });

  it("starts from the defaults and creates the job with them", async () => {
    mockOrgs = [
      workspace({
        comments_enabled: false,
        show_rating_scores: false,
        reasoning_mode: "required",
      }),
    ];
    const { user, onConfirm } = await open();
    expect(radio(COMMENTS, "No")).toBeChecked();
    expect(radio(SCORES, "No")).toBeChecked();
    expect(reasoningOn("Tone")).toHaveValue("required");
    expect(screen.queryByText(CALLOUT)).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: "Asha" }));
    await user.click(screen.getByRole("button", { name: "Assign" }));
    expect(onConfirm).toHaveBeenCalledWith(["a-1"], ["ev-1", "ev-2"], {
      comments_enabled: false,
      show_rating_scores: false,
      evaluator_reasoning_modes: { "ev-1": "required", "ev-2": "required" },
    });
  });

  it("updates the defaults without creating a job, then drops the question", async () => {
    const finish = holdSave();
    const { user, onConfirm } = await open();
    await user.click(radio(COMMENTS, "No"));
    await user.click(radio(SCORES, "No"));
    await user.selectOptions(reasoningOn("Tone"), "Required");
    await user.selectOptions(reasoningOn("Correct"), "Required");
    await user.click(screen.getByRole("button", { name: "Update" }));

    expect(mockUpdate).toHaveBeenCalledWith("org-1", {
      settings: {
        labelling_jobs: {
          comments_enabled: false,
          show_rating_scores: false,
          reasoning_mode: "required",
        },
      },
    });
    expect(screen.getByRole("button", { name: "Updating..." })).toBeDisabled();
    await finish();
    expect(screen.queryByText(CALLOUT)).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Settings updated", {
      description: undefined,
    });
    expect(radio(COMMENTS, "No")).toBeChecked();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("keeps the question and the choices when the update fails", async () => {
    mockUpdate.mockRejectedValue(new Error("offline"));
    const { user } = await open();
    await user.click(radio(COMMENTS, "No"));
    await user.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByText(CALLOUT)).toBeInTheDocument();
    expect(radio(COMMENTS, "No")).toBeChecked();
  });

  it("does not ask when only the reasoning differs between labels", async () => {
    const { user } = await open();
    await user.selectOptions(reasoningOn("Tone"), "Required");
    expect(screen.queryByText(CALLOUT)).not.toBeInTheDocument();
  });

  it("leaves the reasoning default alone, and says so, when labels do not share one", async () => {
    const finish = holdSave();
    const { user } = await open();
    await user.selectOptions(reasoningOn("Tone"), "Required");
    await user.click(radio(COMMENTS, "No"));
    await user.click(screen.getByRole("button", { name: "Update" }));
    expect(mockUpdate).toHaveBeenCalledWith("org-1", {
      settings: { labelling_jobs: { comments_enabled: false } },
    });
    await finish();
    expect(toast.success).toHaveBeenCalledWith("Settings updated", {
      description:
        "Reasoning was not updated because it is not the same for every label",
    });
    expect(reasoningOn("Tone")).toHaveValue("required");
  });

  it("does not ask about the scores once no rating label is selected", async () => {
    const { user } = await open();
    await user.click(radio(SCORES, "No"));
    expect(screen.getByText(CALLOUT)).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Tone/ }));
    expect(screen.queryByText(CALLOUT)).not.toBeInTheDocument();
  });
});
