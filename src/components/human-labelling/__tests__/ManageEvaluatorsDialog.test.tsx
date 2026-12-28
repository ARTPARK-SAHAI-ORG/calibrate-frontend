import { fireEvent } from "@testing-library/react";
import { render, screen, setupUser, waitFor, waitOutTooltipDelay } from "@/test-utils";
import { ManageEvaluatorsDialog } from "../ManageEvaluatorsDialog";

// Making an evaluator is its own journey with its own tests; here only the
// handing back of the created one matters.
jest.mock("../../evaluators/CreateEvaluatorFlow", () => ({
  CreateEvaluatorFlow: ({
    open,
    onCreated,
    useCaseTypes,
  }: {
    open: boolean;
    onCreated: (evaluator: unknown) => void;
    useCaseTypes?: string[];
  }) =>
    open ? (
      <div data-testid="create-evaluator-flow">
        <span data-testid="create-evaluator-types">
          {(useCaseTypes ?? []).join(",")}
        </span>
        <button
          type="button"
          onClick={() => onCreated({ uuid: "ev-made", name: "Made just now" })}
        >
          finish creating
        </button>
      </div>
    ) : null,
}));

const mockApiClient = jest.fn();
jest.mock("../../../lib/api", () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
  unwrapList: (data: unknown) => {
    if (Array.isArray(data)) return data;
    if (
      data &&
      typeof data === "object" &&
      Array.isArray((data as { items?: unknown }).items)
    ) {
      return (data as { items: unknown[] }).items;
    }
    return [];
  },
}));

const EVALUATORS = [
  {
    uuid: "ev-1",
    name: "Correctness",
    description: "Checks facts",
    evaluator_type: "llm",
  },
  { uuid: "ev-2", name: "Helpfulness", evaluator_type: "llm" },
  { uuid: "ev-3", name: "Tone", evaluator_type: "llm" },
  { uuid: "ev-4", name: "WER", evaluator_type: "stt" },
];

function renderDialog(
  props: Partial<Parameters<typeof ManageEvaluatorsDialog>[0]> = {},
) {
  const onClose = props.onClose ?? jest.fn();
  const onSaved = props.onSaved ?? jest.fn();
  const utils = render(
    <ManageEvaluatorsDialog
      accessToken="tok"
      taskUuid="task-1"
      currentEvaluatorIds={["ev-1", "ev-2"]}
      currentOptionalIds={[]}
      onClose={onClose}
      onSaved={onSaved}
      {...props}
    />,
  );
  return { ...utils, onClose, onSaved };
}

// Names appear both in the left catalogue (inside a <label>) and, when
// selected, in the right ordered column (a plain <div>). Scope to the left
// catalogue checkbox for interactions.
function catalogueCheckbox(name: string): HTMLInputElement {
  const label = screen
    .getAllByText(name)
    .map((el) => el.closest("label"))
    .find((el): el is HTMLLabelElement => el !== null);
  if (!label) throw new Error(`No catalogue label found for "${name}"`);
  return label.querySelector("input[type=checkbox]") as HTMLInputElement;
}

// The "Optional" checkbox lives inside the right-column card, which is the
// draggable wrapper around the evaluator name.
function optionalCheckbox(name: string): HTMLInputElement {
  const card = screen
    .getAllByText(name)
    .map((el) => el.closest("div[draggable]"))
    .find((el): el is HTMLElement => el !== null);
  if (!card) throw new Error(`No selected card found for "${name}"`);
  return card.querySelector("input[type=checkbox]") as HTMLInputElement;
}

async function waitForCatalogueLoaded() {
  await waitFor(() =>
    expect(catalogueCheckbox("Correctness")).toBeInTheDocument(),
  );
}

describe("ManageEvaluatorsDialog", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApiClient.mockResolvedValue({ items: EVALUATORS });
  });

  it("refuses to save a task with tool call items and no tool call evaluator, and says so", async () => {
    const user = setupUser();
    const onSaved = jest.fn();
    mockApiClient.mockResolvedValue({
      items: [
        ...EVALUATORS,
        {
          uuid: "ev-tc",
          name: "Tool call correctness",
          evaluator_type: "tool-call",
        },
        { uuid: "ev-tc-2", name: "Booking calls", evaluator_type: "tool-call" },
      ],
    });
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-tc"],
      hasToolCallItems: true,
      onSaved,
    });
    await waitForCatalogueLoaded();
    const message = "Select at least one evaluator for the tool call items";

    const box = catalogueCheckbox("Tool call correctness");
    expect(box).not.toBeDisabled();
    await user.click(box);
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    mockApiClient.mockClear();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText(message)).toBeInTheDocument();
    expect(mockApiClient).not.toHaveBeenCalled();

    await user.click(catalogueCheckbox("Booking calls"));
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    mockApiClient.mockResolvedValue({ message: "ok" });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it("shows each evaluator's type next to its name", async () => {
    mockApiClient.mockResolvedValue({
      items: [
        ...EVALUATORS,
        {
          uuid: "ev-tc",
          name: "Tool call correctness",
          evaluator_type: "tool-call",
        },
      ],
    });
    renderDialog({ currentEvaluatorIds: ["ev-tc"] });
    await waitForCatalogueLoaded();
    expect(
      screen.getAllByRole("img", { name: "Conversation reply" }).length,
    ).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("img", { name: "Tool call" }).length,
    ).toBeGreaterThan(0);
  });

  it("refuses to save a task with text items and only tool call evaluators, and says so", async () => {
    const user = setupUser();
    const onSaved = jest.fn();
    mockApiClient.mockResolvedValue({
      items: [
        ...EVALUATORS,
        { uuid: "ev-tc", name: "Tool call correctness", evaluator_type: "tool-call" },
      ],
    });
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-tc"],
      hasToolCallItems: true,
      hasNonToolCallItems: true,
      onSaved,
    });
    await waitForCatalogueLoaded();
    await user.click(catalogueCheckbox("Correctness"));
    mockApiClient.mockClear();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      screen.getByText("Select at least one evaluator for the items with a text reply"),
    ).toBeInTheDocument();
    expect(mockApiClient).not.toHaveBeenCalled();
    expect(onSaved).not.toHaveBeenCalled();
  });

  it("does not refuse a save over an evaluator missing from the loaded list", async () => {
    const user = setupUser();
    const onSaved = jest.fn();
    mockApiClient.mockResolvedValue({ items: EVALUATORS });
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-gone"],
      hasToolCallItems: true,
      hasNonToolCallItems: true,
      onSaved,
    });
    await waitForCatalogueLoaded();
    await user.click(catalogueCheckbox("Helpfulness"));
    mockApiClient.mockResolvedValue({ message: "ok" });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it("lets a task with no tool call items save without a tool call evaluator", async () => {
    const user = setupUser();
    const onSaved = jest.fn();
    mockApiClient.mockResolvedValue({
      items: [
        ...EVALUATORS,
        {
          uuid: "ev-tc",
          name: "Tool call correctness",
          evaluator_type: "tool-call",
        },
      ],
    });
    renderDialog({ currentEvaluatorIds: ["ev-1", "ev-tc"], onSaved });
    await waitForCatalogueLoaded();
    await user.click(catalogueCheckbox("Tool call correctness"));
    mockApiClient.mockResolvedValue({ message: "ok" });
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it("renders with a generic subtitle when no taskType is given, and fetches evaluators", async () => {
    renderDialog();
    expect(screen.getByText("Manage evaluators")).toBeInTheDocument();
    expect(
      screen.getByText("Choose evaluators to align with humans"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(mockApiClient).toHaveBeenCalledWith(
        "/evaluators?include_defaults=true",
        "tok",
      ),
    );
  });

  it("shows the same subtitle whatever the task type is", async () => {
    renderDialog({ taskType: "llm" });
    expect(
      screen.getByText("Choose evaluators to align with humans"),
    ).toBeInTheDocument();
    // The kind of evaluator is no longer named anywhere in the header.
    expect(screen.queryByText("Agent reply")).not.toBeInTheDocument();
  });

  it("makes an evaluator without leaving, and starts it ticked", async () => {
    const user = setupUser();
    renderDialog({ taskType: "llm" });
    await waitForCatalogueLoaded();

    await user.click(screen.getByRole("button", { name: "New evaluator" }));
    // Any row of an llm task can be a tool call, so both kinds are offered.
    expect(screen.getByTestId("create-evaluator-types").textContent).toBe(
      "llm,tool-call",
    );

    await user.click(screen.getByRole("button", { name: "finish creating" }));

    expect(
      screen.queryByTestId("create-evaluator-flow"),
    ).not.toBeInTheDocument();
    // Two were already chosen, and the new one joins them.
    expect(screen.getByText("3 selected")).toBeInTheDocument();
    expect(screen.getAllByText("Made just now").length).toBeGreaterThan(0);
  });

  it("offers only the task's own kind when creating on an stt task", async () => {
    const user = setupUser();
    renderDialog({ taskType: "stt" });
    await waitFor(() => expect(screen.getByText("WER")).toBeInTheDocument());

    await user.click(screen.getByRole("button", { name: "New evaluator" }));
    expect(screen.getByTestId("create-evaluator-types").textContent).toBe(
      "stt",
    );
  });

  it("stays open while the new evaluator form is clicked", async () => {
    const user = setupUser();
    const { onClose } = renderDialog({ taskType: "llm" });
    await waitForCatalogueLoaded();

    await user.click(screen.getByRole("button", { name: "New evaluator" }));
    await user.click(screen.getByTestId("create-evaluator-types"));

    expect(onClose).not.toHaveBeenCalled();
  });

  it("initializes selection/order from currentEvaluatorIds and shows the count", async () => {
    renderDialog();
    expect(screen.getByText("2 selected")).toBeInTheDocument();
    await waitForCatalogueLoaded();
    // Both selected evaluators render in the right column too (duplicated
    // with the left catalogue), so each name appears twice.
    expect(screen.getAllByText("Correctness")).toHaveLength(2);
    expect(screen.getAllByText("Helpfulness")).toHaveLength(2);
  });

  it("shows a loading state while evaluators load", async () => {
    let resolveFn: (v: unknown) => void = () => {};
    mockApiClient.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFn = resolve;
      }),
    );
    renderDialog();
    expect(screen.getByText("Loading evaluators")).toBeInTheDocument();
    resolveFn({ items: EVALUATORS });
    await waitFor(() =>
      expect(screen.queryByText("Loading evaluators")).not.toBeInTheDocument(),
    );
  });

  it("shows an error state when evaluators fail to load", async () => {
    mockApiClient.mockRejectedValue(
      new Error('Request failed: 500 - {"detail":"boom"}'),
    );
    renderDialog();
    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
  });

  it("falls back to a generic message for a non-Error rejection", async () => {
    mockApiClient.mockRejectedValue("oops");
    renderDialog();
    await waitFor(() =>
      expect(screen.getByText("Failed to load evaluators")).toBeInTheDocument(),
    );
  });

  it("filters the left catalogue by taskType and by search", async () => {
    const user = setupUser();
    renderDialog({ taskType: "llm", currentEvaluatorIds: [] });
    await waitForCatalogueLoaded();
    expect(screen.queryByText("WER")).not.toBeInTheDocument();

    const search = screen.getByPlaceholderText("Search evaluators");
    await user.type(search, "tone");
    expect(screen.getByText("Tone")).toBeInTheDocument();
    expect(screen.queryByText("Correctness")).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "zzz");
    expect(screen.getByText("No matching evaluators.")).toBeInTheDocument();
  });

  it.each([
    ["llm", true],
    ["llm-general", true],
    ["conversation", false],
    ["stt", false],
  ] as const)(
    "offers tool call evaluators on a %s task: %s",
    async (taskType, shown) => {
      mockApiClient.mockResolvedValue({
        items: [
          ...EVALUATORS,
          {
            uuid: "ev-5",
            name: "Tool call correctness",
            evaluator_type: "tool-call",
          },
          { uuid: "ev-6", name: "Whole chat", evaluator_type: taskType },
        ],
      });
      renderDialog({ taskType, currentEvaluatorIds: [] });
      await waitFor(() =>
        expect(screen.getByText("Whole chat")).toBeInTheDocument(),
      );
      expect(screen.queryByText("Tool call correctness") !== null).toBe(shown);
    },
  );

  it("shows a type-specific empty state and a generic one depending on taskType", async () => {
    mockApiClient.mockResolvedValue({ items: [] });
    const { rerender } = renderDialog({ taskType: "llm" });
    await waitFor(() =>
      expect(
        screen.getByText("No Conversation reply evaluators yet."),
      ).toBeInTheDocument(),
    );
    rerender(
      <ManageEvaluatorsDialog
        accessToken="tok"
        taskUuid="task-1"
        currentEvaluatorIds={[]}
        currentOptionalIds={[]}
        onClose={jest.fn()}
        onSaved={jest.fn()}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText("No evaluators yet.")).toBeInTheDocument(),
    );
  });

  it("toggles an evaluator on: adds it to the right column, updates counts, and enables Save", async () => {
    const user = setupUser();
    renderDialog({ currentEvaluatorIds: ["ev-1"] });
    await waitForCatalogueLoaded();

    await user.click(catalogueCheckbox("Helpfulness"));

    expect(screen.getByText("2 selected")).toBeInTheDocument();
    expect(screen.getByText("+1 to add")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("toggles an evaluator off: removes it, shows 'to remove' count, and blocks save at zero", async () => {
    const user = setupUser();
    renderDialog({ currentEvaluatorIds: ["ev-1"] });
    await waitForCatalogueLoaded();

    await user.click(catalogueCheckbox("Correctness"));

    expect(screen.getByText("0 selected")).toBeInTheDocument();
    expect(screen.getByText("−1 to remove")).toBeInTheDocument();
    expect(
      screen.getByText("A task must have at least one evaluator."),
    ).toBeInTheDocument();
    const saveBtn = screen.getByRole("button", { name: "Save changes" });
    expect(saveBtn).toBeDisabled();
    expect(saveBtn).not.toHaveAttribute("title");
    // The hover text is on the wrapper, so it shows even though the button
    // cannot be clicked.
    await user.hover(saveBtn);
    expect(
      await screen.findByText("A task must have at least one evaluator"),
    ).toBeInTheDocument();
  });

  it("says nothing on hover over Save while there is still an evaluator", async () => {
    const user = setupUser();
    renderDialog({ currentEvaluatorIds: ["ev-1"] });
    await waitForCatalogueLoaded();

    await user.click(catalogueCheckbox("Helpfulness"));
    await user.hover(screen.getByRole("button", { name: "Save changes" }));
    await waitOutTooltipDelay();
    expect(
      screen.queryByText("A task must have at least one evaluator"),
    ).not.toBeInTheDocument();
  });

  it("says on hover what the remove button beside a selected evaluator does", async () => {
    const user = setupUser();
    renderDialog({ currentEvaluatorIds: ["ev-1"] });
    await waitForCatalogueLoaded();

    const remove = screen.getByRole("button", { name: "Remove Correctness" });
    expect(remove).not.toHaveAttribute("title");
    await user.hover(remove);
    expect(
      await screen.findByText("Remove from selection"),
    ).toBeInTheDocument();
  });

  it("removes a selected evaluator from the right column via its remove button", async () => {
    const user = setupUser();
    renderDialog({ currentEvaluatorIds: ["ev-1", "ev-2"] });
    await waitForCatalogueLoaded();

    await user.click(
      screen.getByRole("button", { name: "Remove Correctness" }),
    );
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(screen.getByText("−1 to remove")).toBeInTheDocument();
  });

  it("shows the fallback uuid-slice label when a selected id has no matching evaluator loaded", async () => {
    renderDialog({ currentEvaluatorIds: ["ev-unknown-uuid"] });
    await waitFor(() =>
      expect(screen.getByText("1 selected")).toBeInTheDocument(),
    );
    expect(screen.getByText("ev-unkno")).toBeInTheDocument();
  });

  it("falls back to a placeholder aria-label when removing an evaluator with no loaded name", async () => {
    renderDialog({ currentEvaluatorIds: ["ev-unknown-uuid"] });
    await waitFor(() =>
      expect(screen.getByText("1 selected")).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("button", { name: "Remove evaluator" }),
    ).toBeInTheDocument();
  });

  it("has no changes / Save disabled when nothing was touched", async () => {
    renderDialog({ currentEvaluatorIds: ["ev-1", "ev-2"] });
    await waitForCatalogueLoaded();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("saves add + remove in a single PUT of the full desired set, then calls onSaved", async () => {
    const user = setupUser();
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return Promise.resolve({ message: "ok" });
    });
    const onSaved = jest.fn();
    renderDialog({ currentEvaluatorIds: ["ev-1"], onSaved });
    await waitForCatalogueLoaded();

    await user.click(catalogueCheckbox("Helpfulness"));
    await user.click(catalogueCheckbox("Correctness"));

    await user.click(screen.getByRole("button", { name: "Save changes" }));

    // One reconciling call carries both the add (ev-2) and the removal
    // of ev-1 — no per-evaluator POST/DELETE, no separate /order PUT.
    await waitFor(() =>
      expect(mockApiClient).toHaveBeenCalledWith(
        "/annotation-tasks/task-1/evaluators",
        "tok",
        {
          method: "PUT",
          body: { evaluator_ids: ["ev-2"], optional_evaluator_ids: [] },
        },
      ),
    );
    expect(mockApiClient).not.toHaveBeenCalledWith(
      "/annotation-tasks/task-1/evaluators/ev-1",
      "tok",
      { method: "DELETE" },
    );
    expect(mockApiClient).not.toHaveBeenCalledWith(
      "/annotation-tasks/task-1/evaluators/order",
      "tok",
      expect.anything(),
    );
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it("reorders via drag and drop and PUTs the new order as the full set on save (pure reorder, no add/remove)", async () => {
    const user = setupUser();
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return Promise.resolve({ message: "ok" });
    });
    renderDialog({ currentEvaluatorIds: ["ev-1", "ev-2"] });
    await waitForCatalogueLoaded();

    expect(screen.queryByText("Order Changed")).not.toBeInTheDocument();

    // Right-column cards: the chosen evaluators are the draggable rows.
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('div[draggable="true"]'),
    );
    expect(cards.length).toBe(2);

    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: jest.fn(),
    };

    // Drag card 0 (Correctness) onto card 1 (Helpfulness) to swap order.
    fireEvent.dragStart(cards[0], { dataTransfer });
    fireEvent.dragOver(cards[1], { dataTransfer });
    fireEvent.drop(cards[1], { dataTransfer });
    fireEvent.dragEnd(cards[0]);

    expect(screen.getByText("Order Changed")).toBeInTheDocument();
    const saveBtn = screen.getByRole("button", { name: "Save changes" });
    expect(saveBtn).toBeEnabled();

    await user.click(saveBtn);
    await waitFor(() =>
      expect(mockApiClient).toHaveBeenCalledWith(
        "/annotation-tasks/task-1/evaluators",
        "tok",
        {
          method: "PUT",
          body: { evaluator_ids: ["ev-2", "ev-1"], optional_evaluator_ids: [] },
        },
      ),
    );
  });

  it("ignores dragOver before any drag has started, clears the drag-over highlight on dragLeave, and resets on dragEnd", async () => {
    renderDialog({ currentEvaluatorIds: ["ev-1", "ev-2"] });
    await waitForCatalogueLoaded();
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('div[draggable="true"]'),
    );
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: jest.fn(),
    };

    // dragOver with no active drag source is a no-op (dragSourceIdx === null).
    fireEvent.dragOver(cards[1], { dataTransfer });

    fireEvent.dragStart(cards[0], { dataTransfer });
    fireEvent.dragOver(cards[1], { dataTransfer });
    fireEvent.dragLeave(cards[1]);
    fireEvent.dragEnd(cards[0]);
    expect(screen.queryByText("Order Changed")).not.toBeInTheDocument();
  });

  it("ignores a drop onto the same source index (no reorder)", async () => {
    renderDialog({ currentEvaluatorIds: ["ev-1", "ev-2"] });
    await waitForCatalogueLoaded();
    const cards = Array.from(
      document.querySelectorAll<HTMLElement>('div[draggable="true"]'),
    );
    const dataTransfer = {
      effectAllowed: "",
      dropEffect: "",
      setData: jest.fn(),
    };
    fireEvent.dragStart(cards[0], { dataTransfer });
    fireEvent.dragOver(cards[0], { dataTransfer });
    fireEvent.drop(cards[0], { dataTransfer });
    expect(screen.queryByText("Order Changed")).not.toBeInTheDocument();
  });

  it("shows a save error banner on failure and keeps the dialog open", async () => {
    const user = setupUser();
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return Promise.reject(
        new Error('Request failed: 400 - {"detail":"nope"}'),
      );
    });
    renderDialog({ currentEvaluatorIds: ["ev-1"] });
    await waitForCatalogueLoaded();
    await setupUser().click(catalogueCheckbox("Helpfulness"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(screen.getByText("nope")).toBeInTheDocument());
  });

  it("falls back to a generic save-error message for a non-Error rejection", async () => {
    const user = setupUser();
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return Promise.reject("nope");
    });
    renderDialog({ currentEvaluatorIds: ["ev-1"] });
    await waitForCatalogueLoaded();
    await user.click(catalogueCheckbox("Helpfulness"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(
        screen.getByText("Failed to update evaluators"),
      ).toBeInTheDocument(),
    );
  });

  it("closes via the backdrop click and the header X, but ignores both while saving", async () => {
    const user = setupUser();
    let resolveSave: (v: unknown) => void = () => {};
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return new Promise((resolve) => {
        resolveSave = resolve;
      });
    });
    const onClose = jest.fn();
    const { container } = renderDialog({
      currentEvaluatorIds: ["ev-1"],
      onClose,
    });
    await waitForCatalogueLoaded();

    // Clicking inside the panel doesn't close (stopPropagation).
    await user.click(screen.getByText("Manage evaluators"));
    expect(onClose).not.toHaveBeenCalled();

    // Backdrop click closes.
    const backdrop = container.firstChild as HTMLElement;
    await user.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(1);

    // Header close (X) button.
    await user.click(screen.getByRole("button", { name: "" }));
    expect(onClose).toHaveBeenCalledTimes(2);

    // While saving, backdrop click is a no-op.
    await user.click(catalogueCheckbox("Helpfulness"));
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    expect(
      screen.getByRole("button", { name: "Saving..." }),
    ).toBeInTheDocument();
    await user.click(backdrop);
    expect(onClose).toHaveBeenCalledTimes(2);
    resolveSave({ message: "ok" });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Saving..." }),
      ).not.toBeInTheDocument(),
    );
  });

  it("falls back to the raw Error message when it doesn't match the 'Request failed' shape", async () => {
    mockApiClient.mockRejectedValue(new Error("network down"));
    renderDialog();
    await waitFor(() =>
      expect(screen.getByText("network down")).toBeInTheDocument(),
    );
  });

  it("falls back to the raw body when the 'Request failed' body isn't JSON", async () => {
    mockApiClient.mockRejectedValue(
      new Error("Request failed: 500 - not json"),
    );
    renderDialog();
    await waitFor(() =>
      expect(screen.getByText("not json")).toBeInTheDocument(),
    );
  });

  it("marks an evaluator optional, enables Save, and sends it in optional_evaluator_ids", async () => {
    const user = setupUser();
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return Promise.resolve({ message: "ok" });
    });
    renderDialog({ currentEvaluatorIds: ["ev-1", "ev-2"] });
    await waitForCatalogueLoaded();

    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
    await user.click(optionalCheckbox("Helpfulness"));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mockApiClient).toHaveBeenCalledWith(
        "/annotation-tasks/task-1/evaluators",
        "tok",
        {
          method: "PUT",
          body: {
            evaluator_ids: ["ev-1", "ev-2"],
            optional_evaluator_ids: ["ev-2"],
          },
        },
      ),
    );
  });

  it("shows an evaluator passed in currentOptionalIds as already ticked", async () => {
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-2"],
      currentOptionalIds: ["ev-1"],
    });
    await waitForCatalogueLoaded();
    expect(optionalCheckbox("Correctness")).toBeChecked();
    expect(optionalCheckbox("Helpfulness")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();
  });

  it("refuses to save when every evaluator would be optional", async () => {
    const user = setupUser();
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-2"],
      currentOptionalIds: ["ev-1"],
    });
    await waitForCatalogueLoaded();

    await user.click(optionalCheckbox("Helpfulness"));
    expect(
      screen.getByText(
        "At least one evaluator must stay required, so annotators always have something to answer.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeDisabled();

    // Making one required again clears it.
    await user.click(optionalCheckbox("Correctness"));
    expect(
      screen.queryByText(
        "At least one evaluator must stay required, so annotators always have something to answer.",
      ),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("drops an evaluator from optional_evaluator_ids when it is removed", async () => {
    const user = setupUser();
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return Promise.resolve({ message: "ok" });
    });
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-2"],
      currentOptionalIds: ["ev-1"],
    });
    await waitForCatalogueLoaded();

    await user.click(
      screen.getByRole("button", { name: "Remove Correctness" }),
    );

    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mockApiClient).toHaveBeenCalledWith(
        "/annotation-tasks/task-1/evaluators",
        "tok",
        {
          method: "PUT",
          body: { evaluator_ids: ["ev-2"], optional_evaluator_ids: [] },
        },
      ),
    );
  });

  it("keeps the Optional mark when an evaluator is removed and added back", async () => {
    const user = setupUser();
    mockApiClient.mockImplementation((url: string) => {
      if (url === "/evaluators?include_defaults=true") {
        return Promise.resolve({ items: EVALUATORS });
      }
      return Promise.resolve({ message: "ok" });
    });
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-2"],
      currentOptionalIds: ["ev-1"],
    });
    await waitForCatalogueLoaded();

    await user.click(
      screen.getByRole("button", { name: "Remove Correctness" }),
    );
    await user.click(catalogueCheckbox("Correctness"));

    expect(optionalCheckbox("Correctness")).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() =>
      expect(mockApiClient).toHaveBeenCalledWith(
        "/annotation-tasks/task-1/evaluators",
        "tok",
        {
          method: "PUT",
          // Re-added, so it goes to the end of the order, still optional.
          body: {
            evaluator_ids: ["ev-2", "ev-1"],
            optional_evaluator_ids: ["ev-1"],
          },
        },
      ),
    );
  });

  it("enables Save when the only change is taking Optional off", async () => {
    const user = setupUser();
    renderDialog({
      currentEvaluatorIds: ["ev-1", "ev-2"],
      currentOptionalIds: ["ev-1"],
    });
    await waitForCatalogueLoaded();

    await user.click(optionalCheckbox("Correctness"));
    expect(optionalCheckbox("Correctness")).not.toBeChecked();
    expect(screen.getByRole("button", { name: "Save changes" })).toBeEnabled();
  });

  it("cancels the in-flight evaluators fetch on unmount without state updates", async () => {
    let resolveFn: (v: unknown) => void = () => {};
    mockApiClient.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFn = resolve;
      }),
    );
    const { unmount } = renderDialog();
    unmount();
    resolveFn({ items: EVALUATORS });
  });
});
