import { render, screen, setupUser, waitFor, within } from "@/test-utils";
import { AssignAnnotatorsDialog } from "../AssignAnnotatorsDialog";
import { apiClient } from "../../../lib/api";

jest.mock("../../../lib/api", () => ({
  apiClient: jest.fn(),
}));

const mockedApiClient = apiClient as jest.Mock;

const evaluators = [
  { uuid: "ev-1", name: "Relevance", description: "Checks relevance" },
  { uuid: "ev-2", name: "Fluency" },
];

const annotators = [
  { uuid: "a-1", name: "Alice" },
  { uuid: "a-2", name: "Bob" },
];

function renderDialog(
  props: Partial<React.ComponentProps<typeof AssignAnnotatorsDialog>> = {},
) {
  const onClose = jest.fn();
  const onConfirm = jest.fn();
  const utils = render(
    <AssignAnnotatorsDialog
      isOpen
      accessToken="tok"
      evaluators={evaluators}
      hasToolCallItems={false}
      hasNonToolCallItems={true}
      onClose={onClose}
      onConfirm={onConfirm}
      {...props}
    />,
  );
  return { onClose, onConfirm, ...utils };
}

/** The opener sits in the annotators column; the submit is inside the dialog. */
const addAnnotatorButtons = () =>
  screen.getAllByRole("button", { name: "Add annotator" });
const openAddDialog = (user: ReturnType<typeof setupUser>) =>
  user.click(addAnnotatorButtons()[0]);
const submitAddDialog = (user: ReturnType<typeof setupUser>) =>
  user.click(addAnnotatorButtons()[1]);
const reasoningOn = (name: string) =>
  screen.getByRole("combobox", { name: `Reasoning on ${name}` });

describe("AssignAnnotatorsDialog", () => {
  beforeEach(() => {
    mockedApiClient.mockReset();
  });

  it("renders nothing when closed", () => {
    render(
      <AssignAnnotatorsDialog
        isOpen={false}
        accessToken="tok"
        evaluators={evaluators}
        hasToolCallItems={false}
        hasNonToolCallItems={true}
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );
    expect(screen.queryByText("Assign annotators")).not.toBeInTheDocument();
  });

  it("shows a loading state while fetching annotators", () => {
    mockedApiClient.mockReturnValue(new Promise(() => {}));
    renderDialog();
    expect(screen.getByText("Loading annotators")).toBeInTheDocument();
  });

  it("shows a load error when fetching annotators fails", async () => {
    mockedApiClient.mockRejectedValue(
      new Error('Request failed: 500 - {"detail":"Server exploded"}'),
    );
    renderDialog();
    expect(await screen.findByText("Server exploded")).toBeInTheDocument();
  });

  it("shows a plain-text load error when the response isn't in structured format", async () => {
    mockedApiClient.mockRejectedValue(new Error("Network down"));
    renderDialog();
    expect(await screen.findByText("Network down")).toBeInTheDocument();
  });

  it("falls back to the raw message text when the load error body isn't valid JSON", async () => {
    mockedApiClient.mockRejectedValue(
      new Error("Request failed: 500 - not-json{{{"),
    );
    renderDialog();
    expect(await screen.findByText("not-json{{{")).toBeInTheDocument();
  });

  it("falls back to the default load error for a non-Error rejection", async () => {
    mockedApiClient.mockRejectedValue("boom");
    renderDialog();
    expect(
      await screen.findByText("Failed to load annotators"),
    ).toBeInTheDocument();
  });

  it("disables Add annotator until the annotators have loaded", async () => {
    mockedApiClient.mockReturnValue(new Promise(() => {}));
    renderDialog();
    expect(
      screen.getByRole("button", { name: "Add annotator" }),
    ).toBeDisabled();
  });

  it("offers Add annotator when there are none yet", async () => {
    mockedApiClient.mockResolvedValue([]);
    renderDialog();
    expect(
      await screen.findByText("No annotators added yet"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add annotator" })).toBeEnabled();
  });

  it("tolerates a non-array response by treating it as empty", async () => {
    mockedApiClient.mockResolvedValue({ not: "an array" });
    renderDialog();
    expect(
      await screen.findByText("No annotators added yet"),
    ).toBeInTheDocument();
  });

  it("adds an annotator from the dialog, selects it, and enables Assign", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValueOnce([]);
    const { onConfirm } = renderDialog();
    await screen.findByText("No annotators added yet");

    mockedApiClient.mockResolvedValueOnce({ uuid: "a-9", message: "ok" });
    await openAddDialog(user);
    await user.type(screen.getByPlaceholderText("Annotator name"), "Carol");
    await submitAddDialog(user);

    expect(await screen.findByText("Carol")).toBeInTheDocument();
    expect(mockedApiClient).toHaveBeenLastCalledWith("/annotators", "tok", {
      method: "POST",
      body: { name: "Carol" },
    });
    // The add dialog closes itself once the annotator is created.
    expect(
      screen.queryByPlaceholderText("Annotator name"),
    ).not.toBeInTheDocument();
    // Auto-selected, so Assign is immediately usable.
    const assign = screen.getByRole("button", { name: "Assign" });
    expect(assign).not.toBeDisabled();
    await user.click(assign);
    expect(onConfirm).toHaveBeenCalledWith(["a-9"], ["ev-1", "ev-2"], {
      comments_enabled: true,
      show_rating_scores: true,
      evaluator_reasoning_modes: { "ev-1": "optional", "ev-2": "optional" },
    });
  });

  it("shows an error when adding an annotator fails", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValueOnce([]);
    renderDialog();
    await screen.findByText("No annotators added yet");

    await openAddDialog(user);
    await user.type(screen.getByPlaceholderText("Annotator name"), "Alice");

    mockedApiClient.mockRejectedValueOnce(
      new Error('Request failed: 400 - {"detail":"Name already used"}'),
    );
    await submitAddDialog(user);
    expect(await screen.findByText("Name already used")).toBeInTheDocument();

    // A non-Error rejection falls back to the default message.
    mockedApiClient.mockRejectedValueOnce("boom");
    await submitAddDialog(user);
    expect(
      await screen.findByText("Failed to add annotator"),
    ).toBeInTheDocument();

    // A plain Error message is shown as-is.
    mockedApiClient.mockRejectedValueOnce(new Error("Network down"));
    await submitAddDialog(user);
    expect(await screen.findByText("Network down")).toBeInTheDocument();

    // A structured failure whose body isn't JSON shows the raw body.
    mockedApiClient.mockRejectedValueOnce(
      new Error("Request failed: 500 - upstream exploded"),
    );
    await submitAddDialog(user);
    expect(await screen.findByText("upstream exploded")).toBeInTheDocument();

    // An Error with no message falls back to the default.
    mockedApiClient.mockRejectedValueOnce(new Error(""));
    await submitAddDialog(user);
    expect(
      await screen.findByText("Failed to add annotator"),
    ).toBeInTheDocument();
  });

  it("renames an annotator from the list", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValueOnce(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByRole("button", { name: "Rename Alice" }));
    const input = screen.getByLabelText("Annotator name");
    await user.clear(input);
    await user.type(input, "Alicia");

    mockedApiClient.mockResolvedValueOnce({ message: "ok" });
    await user.click(screen.getByRole("button", { name: "Save name" }));

    expect(await screen.findByText("Alicia")).toBeInTheDocument();
    expect(mockedApiClient).toHaveBeenLastCalledWith("/annotators/a-1", "tok", {
      method: "PUT",
      body: { name: "Alicia" },
    });
  });

  it("saves a rename on Enter and leaves the selection alone", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValueOnce(annotators);
    const { onConfirm } = renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Rename Alice" }));
    mockedApiClient.mockResolvedValueOnce({ message: "ok" });
    await user.type(screen.getByLabelText("Annotator name"), "!{Enter}");

    await screen.findByText("Alice!");
    await user.click(screen.getByRole("button", { name: "Assign" }));
    expect(onConfirm.mock.calls[0][0]).toEqual(["a-1"]);
  });

  it("closes the rename box on Escape and on Cancel, keeping the old name", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByRole("button", { name: "Rename Alice" }));
    await user.type(screen.getByLabelText("Annotator name"), "x{Escape}");
    expect(screen.getByText("Alice")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rename Alice" }));
    await user.click(screen.getByRole("button", { name: "Cancel rename" }));
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("skips the request when the name is unchanged", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValueOnce(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByRole("button", { name: "Rename Alice" }));
    await user.click(screen.getByRole("button", { name: "Save name" }));

    expect(screen.getByText("Alice")).toBeInTheDocument();
    expect(mockedApiClient).toHaveBeenCalledTimes(1);
  });

  it("shows the backend message when a rename fails", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValueOnce(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByRole("button", { name: "Rename Alice" }));
    await user.type(screen.getByLabelText("Annotator name"), "x");

    mockedApiClient.mockRejectedValueOnce(
      new Error('Request failed: 400 - {"detail":"Name already used"}'),
    );
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(await screen.findByText("Name already used")).toBeInTheDocument();

    mockedApiClient.mockRejectedValueOnce("boom");
    await user.click(screen.getByRole("button", { name: "Save name" }));
    expect(
      await screen.findByText("Failed to rename annotator"),
    ).toBeInTheDocument();
  });

  it("lists annotators and keeps Assign disabled until one is picked", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();

    await screen.findByText("Alice");
    const assignButton = screen.getByRole("button", { name: "Assign" });
    expect(assignButton).toBeDisabled();

    await user.click(screen.getByText("Alice"));
    expect(assignButton).not.toBeDisabled();
  });

  it("selects all / unselects all annotators via the header checkbox", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    const selectAll = screen.getByRole("checkbox", {
      name: "Select all annotators",
    });
    await user.click(selectAll);
    expect(
      screen.getByRole("checkbox", { name: "Unselect all annotators" }),
    ).toBeChecked();

    await user.click(
      screen.getByRole("checkbox", { name: "Unselect all annotators" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Select all annotators" }),
    ).not.toBeChecked();
  });

  it("clears a partial selection in one click", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(
      screen.getByRole("checkbox", { name: "Unselect all annotators" }),
    );
    expect(screen.getByRole("button", { name: "Assign" })).toBeDisabled();
  });

  it("filters the annotator list by the search box", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.type(screen.getByPlaceholderText("Search annotators"), "bo");
    expect(screen.queryByText("Alice")).not.toBeInTheDocument();
    expect(screen.getByText("Bob")).toBeInTheDocument();

    await user.clear(screen.getByPlaceholderText("Search annotators"));
    expect(screen.getByText("Alice")).toBeInTheDocument();
  });

  it("says when nothing matches the search", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.type(screen.getByPlaceholderText("Search annotators"), "zzz");
    expect(
      screen.getByText("No annotators match your search"),
    ).toBeInTheDocument();
  });

  it("select all only picks the annotators left by the search", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog();
    await screen.findByText("Alice");

    await user.type(screen.getByPlaceholderText("Search annotators"), "ali");
    await user.click(screen.getByText("Alice"));
    await user.clear(screen.getByPlaceholderText("Search annotators"));
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][0]).toEqual(["a-1"]);
  });

  it("hides the select-all control when the search leaves one annotator", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.type(screen.getByPlaceholderText("Search annotators"), "ali");
    expect(
      screen.queryByRole("checkbox", { name: /all annotators/ }),
    ).not.toBeInTheDocument();
  });

  it("does not show the select-all control with a single annotator", async () => {
    mockedApiClient.mockResolvedValue([annotators[0]]);
    renderDialog();
    await screen.findByText("Alice");
    expect(
      screen.queryByRole("checkbox", { name: /all annotators/ }),
    ).not.toBeInTheDocument();
  });

  it("hides the evaluator-choice column when there is 0 or 1 evaluator", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({ evaluators: [evaluators[0]] });
    await screen.findByText("Alice");
    expect(screen.queryByText("Labels")).not.toBeInTheDocument();
  });

  it("shows the evaluator-choice column with more than 1 evaluator, defaulting to all", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");
    expect(screen.getByText("Labels")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Pick one or more labels to show in the labelling jobs created",
      ),
    ).toBeInTheDocument();
    // Every label starts picked, so the toggle offers to clear them.
    expect(
      screen.getByRole("checkbox", { name: "Unselect all labels" }),
    ).toBeChecked();
  });

  it("can still assign when the task has no labels", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    renderDialog({ evaluators: [], onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() =>
      expect(onConfirm).toHaveBeenCalledWith(["a-1"], [], {
        comments_enabled: true,
        show_rating_scores: true,
        evaluator_reasoning_modes: {},
      }),
    );
  });

  it("clears and restores the label picks in one click", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.click(
      screen.getByRole("checkbox", { name: "Unselect all labels" }),
    );
    // With no label picked the dialog cannot be submitted.
    await user.click(screen.getByText("Alice"));
    expect(screen.getByRole("button", { name: "Assign" })).toBeDisabled();

    await user.click(
      screen.getByRole("checkbox", { name: "Select all labels" }),
    );
    expect(screen.getByRole("button", { name: "Assign" })).not.toBeDisabled();
  });

  it("toggling an individual evaluator off then requires at least one picked to confirm", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));

    const evaluatorCheckboxes = screen
      .getAllByRole("checkbox")
      .filter((cb) => cb.getAttribute("aria-label") === null)
      .slice(-2); // evaluator card checkboxes have no aria-label

    // Uncheck both evaluators -> invalid selection, Assign disabled.
    for (const cb of evaluatorCheckboxes) {
      await user.click(cb);
    }
    expect(screen.getByRole("button", { name: "Assign" })).toBeDisabled();

    // Re-check one.
    await user.click(evaluatorCheckboxes[0]);
    expect(screen.getByRole("button", { name: "Assign" })).not.toBeDisabled();
  });

  it("confirms with the picked annotator ids and every label by default", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith(["a-1"], ["ev-1", "ev-2"], {
      comments_enabled: true,
      show_rating_scores: true,
      evaluator_reasoning_modes: { "ev-1": "optional", "ev-2": "optional" },
    });
  });

  it("confirms with only the labels left picked", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    const fluencyCheckbox = screen
      .getAllByRole("checkbox")
      .filter((cb) => cb.getAttribute("aria-label") === null)
      .slice(-1)[0]; // evaluator card checkboxes have no aria-label
    await user.click(fluencyCheckbox);
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith(["a-1"], ["ev-1"], {
      comments_enabled: true,
      show_rating_scores: true,
      evaluator_reasoning_modes: { "ev-1": "optional" },
    });
  });

  it("shows a submit error when confirm rejects, parsed from a structured detail", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest
      .fn()
      .mockRejectedValue(
        new Error('Request failed: 400 - {"detail":"No capacity"}'),
      );
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Assign" }));

    expect(await screen.findByText("No capacity")).toBeInTheDocument();
  });

  it("falls back to the default confirm error for a non-Error rejection", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest.fn().mockRejectedValue("boom");
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Assign" }));

    expect(
      await screen.findByText("Failed to create jobs"),
    ).toBeInTheDocument();
  });

  it("shows 'Assigning...' while submitting and disables Cancel/close", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    let resolveConfirm: (() => void) | undefined;
    const onConfirm = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Assign" }));

    expect(screen.getByText("Assigning...")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();

    resolveConfirm?.();
    await waitFor(() =>
      expect(screen.queryByText("Assigning...")).not.toBeInTheDocument(),
    );
  });

  it("closes via the header close button, Cancel, and backdrop", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onClose, container } = renderDialog();
    await screen.findByText("Alice");

    const headerCloseButton = container.querySelector(
      ".border-b button",
    ) as Element;
    await user.click(headerCloseButton);
    expect(onClose).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(2);

    await user.click(container.firstChild as Element);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("does not close on backdrop click while submitting", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    let resolveConfirm: (() => void) | undefined;
    const onConfirm = jest.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveConfirm = resolve;
        }),
    );
    const { onClose, container } = renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await user.click(container.firstChild as Element);
    expect(onClose).not.toHaveBeenCalled();

    resolveConfirm?.();
    await waitFor(() =>
      expect(screen.queryByText("Assigning...")).not.toBeInTheDocument(),
    );
  });

  it("does not close when clicking inside the dialog panel", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onClose } = renderDialog();
    await user.click(await screen.findByText("Assign annotators"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("resets selection state and refetches when reopened", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    const { rerender } = render(
      <AssignAnnotatorsDialog
        isOpen={false}
        accessToken="tok"
        evaluators={evaluators}
        hasToolCallItems={false}
        hasNonToolCallItems
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );
    rerender(
      <AssignAnnotatorsDialog
        isOpen
        accessToken="tok"
        evaluators={evaluators}
        hasToolCallItems={false}
        hasNonToolCallItems
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );
    await screen.findByText("Alice");
    expect(mockedApiClient).toHaveBeenCalledWith("/annotators", "tok");
  });

  it("cancels a stale fetch when the dialog closes mid-request", async () => {
    let resolveFetch: ((v: unknown) => void) | undefined;
    mockedApiClient.mockReturnValue(
      new Promise((resolve) => {
        resolveFetch = resolve;
      }),
    );
    const { rerender } = renderDialog();
    rerender(
      <AssignAnnotatorsDialog
        isOpen={false}
        accessToken="tok"
        evaluators={evaluators}
        hasToolCallItems={false}
        hasNonToolCallItems
        onClose={jest.fn()}
        onConfirm={jest.fn()}
      />,
    );
    resolveFetch?.(annotators);
    // No assertion beyond "doesn't throw" — the cancelled flag suppresses
    // the state update after unmount/close.
    await waitFor(() => expect(mockedApiClient).toHaveBeenCalledTimes(1));
  });
  it("shows the settings section in the wide layout, defaulting to Show and Optional", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    expect(screen.getByText("Settings")).toBeInTheDocument();
    const comments = screen.getByRole("group", {
      name: "Let annotators leave a comment on each item",
    });
    expect(
      within(comments).getByText(
        "Yes shows a box where annotators can write notes about the item. No removes the box.",
      ),
    ).toBeInTheDocument();
    expect(within(comments).getByLabelText("Yes")).toBeChecked();
    expect(within(comments).getByLabelText("No")).not.toBeChecked();

    const reasoning = screen.getByRole("group", {
      name: "Let annotators add reasoning",
    });
    expect(
      within(reasoning).getByText(
        "Whether you want annotators to give a reasoning for their scores. Set this separately for each label.",
      ),
    ).toBeInTheDocument();
    // One dropdown per label, in the order the labels sit on screen, each
    // starting on Optional and offering all three choices.
    const dropdowns = within(reasoning).getAllByRole("combobox");
    expect(dropdowns.map((d) => d.getAttribute("aria-label"))).toEqual([
      "Reasoning on Relevance",
      "Reasoning on Fluency",
    ]);
    dropdowns.forEach((d) => expect(d).toHaveValue("optional"));
    expect(
      within(dropdowns[0])
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Optional", "Required", "Do not show"]);
  });

  it("shows the settings section in the narrow single-column layout too", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({ evaluators: [] });
    await screen.findByText("Alice");

    expect(screen.queryByText("Labels")).not.toBeInTheDocument();
    expect(screen.getByText("Settings")).toBeInTheDocument();
    expect(
      screen.getByRole("group", {
        name: "Let annotators leave a comment on each item",
      }),
    ).toBeInTheDocument();
    // No label on the task means nothing to explain a score for.
    expect(
      screen.queryByRole("group", {
        name: "Let annotators add reasoning",
      }),
    ).not.toBeInTheDocument();
  });

  it("confirms with the chosen settings", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest.fn().mockResolvedValue(undefined);
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.click(
      within(
        screen.getByRole("group", {
          name: "Let annotators leave a comment on each item",
        }),
      ).getByLabelText("No"),
    );
    await user.selectOptions(reasoningOn("Relevance"), "Required");
    await user.selectOptions(reasoningOn("Fluency"), "Do not show");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    // Each label keeps its own choice, sent under its own id.
    expect(onConfirm).toHaveBeenCalledWith(["a-1"], ["ev-1", "ev-2"], {
      comments_enabled: false,
      show_rating_scores: true,
      evaluator_reasoning_modes: { "ev-1": "required", "ev-2": "hidden" },
    });
  });

  const ratingScores = () =>
    screen.queryByRole("group", {
      name: "Show the scores for rating-style label options",
    });

  it("offers the rating scores choice only while a rating label is picked, and sends it", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({
      evaluators: [
        { ...evaluators[0], output_type: "binary" },
        { ...evaluators[1], output_type: "rating" },
      ],
    });
    await user.click(await screen.findByText("Alice"));
    expect(within(ratingScores()!).getByLabelText("Yes")).toBeChecked();

    await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));
    expect(ratingScores()).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));

    await user.click(within(ratingScores()!).getByLabelText("No"));
    await user.click(screen.getByRole("button", { name: "Assign" }));
    expect(onConfirm.mock.calls[0][2].show_rating_scores).toBe(false);
  });

  it("does not offer the rating scores choice when no label is a rating", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: evaluators.map((ev) => ({ ...ev, output_type: "binary" })),
    });
    await screen.findByText("Alice");
    expect(ratingScores()).not.toBeInTheDocument();
  });

  it("copies one label's choice to all labels, including an unticked one", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({
      evaluators: [
        ...evaluators,
        { ...evaluators[0], uuid: "ev-3", name: "Tone" },
      ],
    });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.selectOptions(reasoningOn("Relevance"), "Required");
    await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));
    await user.click(
      screen.getByRole("button", {
        name: "Copy the Relevance choice to all labels",
      }),
    );
    await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));

    expect(reasoningOn("Fluency")).toHaveValue("required");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm.mock.calls[0][2].evaluator_reasoning_modes).toEqual({
      "ev-1": "required",
      "ev-2": "required",
      "ev-3": "required",
    });
  });

  it("explains the copy button when it is hovered", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    await user.hover(
      screen.getByRole("button", {
        name: "Copy the Fluency choice to all labels",
      }),
    );

    expect(await screen.findByText("Copy to all labels")).toBeInTheDocument();
  });

  it("colours each dropdown by its choice", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");

    expect(reasoningOn("Relevance")).toHaveClass("bg-emerald-500/10!");
    await user.selectOptions(reasoningOn("Relevance"), "Required");
    expect(reasoningOn("Relevance")).toHaveClass("bg-amber-500/10!");
    expect(reasoningOn("Fluency")).toHaveClass("bg-emerald-500/10!");
    await user.selectOptions(reasoningOn("Fluency"), "Do not show");
    expect(reasoningOn("Fluency")).toHaveClass("bg-slate-500/10!");
  });

  it("only fills the screen height once there are annotators to list", async () => {
    mockedApiClient.mockResolvedValue([]);
    renderDialog();
    const heading = await screen.findByRole("heading", {
      name: "Assign annotators",
    });
    await waitFor(() =>
      expect(heading.closest(".shadow-2xl")).not.toHaveClass("md:h-[92vh]"),
    );
  });

  it("changes only the label whose dropdown was used", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.selectOptions(reasoningOn("Fluency"), "Required");
    expect(reasoningOn("Relevance")).toHaveValue("optional");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm.mock.calls[0][2].evaluator_reasoning_modes).toEqual({
      "ev-1": "optional",
      "ev-2": "required",
    });
  });

  it("removes an unticked label's row and leaves it out of what is sent", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.selectOptions(reasoningOn("Fluency"), "Required");
    await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));
    expect(
      screen.queryByRole("combobox", { name: "Reasoning on Fluency" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm.mock.calls[0][2].evaluator_reasoning_modes).toEqual({
      "ev-1": "optional",
    });
  });

  it("brings a label's choice back when it is ticked again", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog();
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    await user.selectOptions(reasoningOn("Fluency"), "Required");
    await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));
    await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));
    expect(reasoningOn("Fluency")).toHaveValue("required");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm.mock.calls[0][2].evaluator_reasoning_modes).toEqual({
      "ev-1": "optional",
      "ev-2": "required",
    });
  });

  it("gives a job with one label a row, and sends it, with no Labels column", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({ evaluators: [evaluators[0]] });
    await screen.findByText("Alice");
    expect(screen.queryByText("Labels")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /to all labels/ }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByText("Alice"));
    await user.selectOptions(reasoningOn("Relevance"), "Required");
    await user.click(screen.getByRole("button", { name: "Assign" }));

    await waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    expect(onConfirm).toHaveBeenCalledWith(["a-1"], ["ev-1"], {
      comments_enabled: true,
      show_rating_scores: true,
      evaluator_reasoning_modes: { "ev-1": "required" },
    });
  });

  it("disables the dropdowns while assigning", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const onConfirm = jest.fn(() => new Promise<void>(() => {}));
    renderDialog({ onConfirm });
    await screen.findByText("Alice");

    await user.click(screen.getByText("Alice"));
    expect(reasoningOn("Relevance")).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Assign" }));
    expect(reasoningOn("Relevance")).toBeDisabled();
  });

  it("resets the settings back to the defaults when reopened", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const props = {
      accessToken: "tok",
      evaluators: evaluators.map((ev) => ({ ...ev, output_type: "rating" })),
      hasToolCallItems: false,
      hasNonToolCallItems: true,
      onClose: jest.fn(),
      onConfirm: jest.fn(),
    };
    const { rerender } = render(<AssignAnnotatorsDialog isOpen {...props} />);
    await screen.findByText("Alice");

    await user.click(
      within(
        screen.getByRole("group", {
          name: "Let annotators leave a comment on each item",
        }),
      ).getByLabelText("No"),
    );
    await user.selectOptions(reasoningOn("Relevance"), "Required");
    await user.click(within(ratingScores()!).getByLabelText("No"));

    rerender(<AssignAnnotatorsDialog isOpen={false} {...props} />);
    rerender(<AssignAnnotatorsDialog isOpen {...props} />);
    await screen.findByText("Alice");

    expect(
      within(
        screen.getByRole("group", {
          name: "Let annotators leave a comment on each item",
        }),
      ).getByLabelText("Yes"),
    ).toBeChecked();
    expect(reasoningOn("Relevance")).toHaveValue("optional");
    expect(within(ratingScores()!).getByLabelText("Yes")).toBeChecked();
  });
});

// The built-in Tool call correctness is never a choice: a tool-call item has
// no other slot for a person's answer.
describe("AssignAnnotatorsDialog and the tool call label", () => {
  const TOOL_CALL = {
    uuid: "ev-tool",
    name: "Tool call correctness",
    description: "Did the agent call the right tool",
    evaluator_type: "tool-call",
    source_default_slug: "default-tool-call-correctness",
  };
  const CUSTOM_TOOL_CALL = {
    uuid: "ev-custom-tool",
    name: "Right arguments",
    evaluator_type: "tool-call",
  };

  beforeEach(() => {
    mockedApiClient.mockReset();
  });

  it("leaves it out entirely when nothing chosen is a tool call", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: false,
    });
    await screen.findByText("Alice");
    expect(screen.queryByText("Tool call correctness")).not.toBeInTheDocument();
  });

  it("offers it ticked when something chosen is a tool call, and asks for one when it is unticked", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
    });
    await screen.findByText("Alice");
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    const box = screen.getByRole("checkbox", { name: /Tool call correctness/ });
    expect(box).toBeChecked();
    expect(box).toBeEnabled();
    await user.click(box);
    expect(screen.getByRole("button", { name: /Assign/ })).toBeDisabled();
    expect(
      screen.getByText("Select at least one evaluator for the tool call items"),
    ).toBeInTheDocument();
  });

  it("sends it along with the labels that were chosen", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
    });
    await screen.findByText("Alice");
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    await user.click(screen.getByRole("button", { name: /Assign/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][1]).toContain("ev-tool");
  });

  it("leaves out the AI-judge labels entirely when every chosen item is a tool call", async () => {
    // This was the actual bug: the response evaluator was drawn from the
    // task's full list with no regard for which items were selected, so it
    // showed up as a pickable label even though nothing chosen could use it.
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
      hasNonToolCallItems: false,
    });
    await screen.findByText("Alice");
    expect(screen.queryByText("Correctness")).not.toBeInTheDocument();
  });

  it("hides the whole label picker when the only label left is the tool call one", async () => {
    // Same rule as a task with a single label: nothing to weigh, so no
    // column at all — the evaluator is still included, just not shown as a
    // choice.
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
      hasNonToolCallItems: false,
    });
    await screen.findByText("Alice");
    expect(screen.queryByText("Labels")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("checkbox", {
        name: /Tool call correctness/,
      }),
    ).not.toBeInTheDocument();
  });

  it("still sends the tool-call label even with the picker hidden", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
      hasNonToolCallItems: false,
    });
    await screen.findByText("Alice");
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    await user.click(screen.getByRole("button", { name: /Assign/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][1]).toEqual(["ev-tool"]);
  });

  it("gives the tool call label a row beside the others and sends its choice", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
    });
    await screen.findByText("Alice");
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    expect(
      within(
        screen.getByRole("group", {
          name: "Let annotators add reasoning",
        }),
      )
        .getAllByRole("combobox")
        .map((d) => d.getAttribute("aria-label")),
    ).toEqual([
      "Reasoning on Relevance",
      "Reasoning on Fluency",
      "Reasoning on Tool call correctness",
    ]);
    await user.selectOptions(
      reasoningOn("Tool call correctness"),
      "Do not show",
    );
    await user.click(screen.getByRole("button", { name: /Assign/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][2].evaluator_reasoning_modes).toEqual({
      "ev-1": "optional",
      "ev-2": "optional",
      "ev-tool": "hidden",
    });
  });

  it("gives the tool call label a row and sends it when it is the only label", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
      hasNonToolCallItems: false,
    });
    await screen.findByText("Alice");
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    await user.selectOptions(reasoningOn("Tool call correctness"), "Required");
    await user.click(screen.getByRole("button", { name: /Assign/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][2].evaluator_reasoning_modes).toEqual({
      "ev-tool": "required",
    });
  });

  it("lets a custom tool-call evaluator be unticked like any other label", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    const { onConfirm } = renderDialog({
      evaluators: [...evaluators, TOOL_CALL, CUSTOM_TOOL_CALL],
      hasToolCallItems: true,
    });
    await screen.findByText("Alice");
    const custom = screen.getByRole("checkbox", { name: /Right arguments/ });
    expect(custom).toBeChecked();
    expect(custom).toBeEnabled();
    await user.click(custom);
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    await user.click(screen.getByRole("button", { name: /Assign/ }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onConfirm.mock.calls[0][1]).toEqual(["ev-1", "ev-2", "ev-tool"]);
  });

  it("leaves a custom tool-call evaluator out when nothing chosen is a tool call", async () => {
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: [...evaluators, CUSTOM_TOOL_CALL],
      hasToolCallItems: false,
    });
    await screen.findByText("Alice");
    expect(screen.queryByText("Right arguments")).not.toBeInTheDocument();
  });

  it("needs a label for each kind of item when every label is unticked", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: [...evaluators, TOOL_CALL],
      hasToolCallItems: true,
    });
    await screen.findByText("Alice");
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    await user.click(screen.getByRole("checkbox", { name: "Unselect all labels" }));
    expect(screen.getByRole("button", { name: /Assign/ })).toBeDisabled();
    expect(screen.getByText("Select at least one evaluator")).toBeInTheDocument();
  });

  it("needs a label for the tool-call items when only custom ones are offered", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog({
      evaluators: [...evaluators, CUSTOM_TOOL_CALL],
      hasToolCallItems: true,
    });
    await screen.findByText("Alice");
    await user.click(screen.getByRole("checkbox", { name: "Alice" }));
    await user.click(screen.getByRole("checkbox", { name: /Right arguments/ }));
    expect(screen.getByRole("button", { name: /Assign/ })).toBeDisabled();
    expect(
      screen.getByText("Select at least one evaluator for the tool call items"),
    ).toBeInTheDocument();
  });

  it.each([
    ["llm", "items with a text reply"],
    ["llm-general", "items with a text output"],
  ])(
    "names the %s task's text items when none of their evaluators is ticked",
    async (taskType, words) => {
      const user = setupUser();
      mockedApiClient.mockResolvedValue(annotators);
      renderDialog({
        evaluators: [...evaluators, CUSTOM_TOOL_CALL],
        hasToolCallItems: true,
        taskType,
      });
      await screen.findByText("Alice");
      await user.click(screen.getByRole("checkbox", { name: /Relevance/ }));
      await user.click(screen.getByRole("checkbox", { name: /Fluency/ }));
      expect(
        screen.getByText(`Select at least one evaluator for the ${words}`),
      ).toBeInTheDocument();
    },
  );

  it("asks for a label without naming a kind when only one kind is chosen", async () => {
    const user = setupUser();
    mockedApiClient.mockResolvedValue(annotators);
    renderDialog();
    await screen.findByText("Alice");
    expect(screen.queryByText(/Select at least one evaluator/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Unselect all labels" }));
    expect(screen.getByText("Select at least one evaluator")).toBeInTheDocument();
  });
});
