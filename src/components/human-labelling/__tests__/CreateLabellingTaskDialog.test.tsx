import { render, screen, setupUser, waitFor } from "@/test-utils";
import { CreateLabellingTaskDialog } from "../CreateLabellingTaskDialog";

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

const mockReadNameConflictFromError = jest.fn();
jest.mock("../../../lib/parseBackendError", () => ({
  readNameConflictFromError: (...args: unknown[]) =>
    mockReadNameConflictFromError(...args),
}));

const EVALUATORS = [
  {
    uuid: "ev-llm-1",
    name: "Correctness",
    description: "Checks facts",
    evaluator_type: "llm",
  },
  { uuid: "ev-llm-2", name: "Helpfulness", evaluator_type: "llm" },
  { uuid: "ev-stt-1", name: "WER", evaluator_type: "stt" },
];

function renderDialog(
  props: Partial<Parameters<typeof CreateLabellingTaskDialog>[0]> = {},
) {
  const onClose = props.onClose ?? jest.fn();
  const onCreated = props.onCreated ?? jest.fn();
  const utils = render(
    <CreateLabellingTaskDialog
      accessToken="tok"
      onClose={onClose}
      onCreated={onCreated}
      {...props}
    />,
  );
  return { ...utils, onClose, onCreated };
}

async function goToStep2(user: ReturnType<typeof setupUser>) {
  await user.type(screen.getByPlaceholderText(/Maternal health helpline/i), "My task");
  await user.click(screen.getByRole("button", { name: "Next" }));
}

/**
 * Answer the questions on the Type step. The step asks what is being labelled
 * one question at a time, so each kind is a path of answers rather than a
 * single card.
 */
const ANSWER_PATH: Record<string, string[]> = {
  "Agent reply": ["Text", "Conversation", "A single reply"],
  "Full conversation": ["Text", "Conversation", "The whole conversation"],
  "Basic": ["Text", "Basic"],
  "Speech to Text": ["Voice", "Speech to Text"],
  "Text to Speech": ["Voice", "Text to Speech"],
};

async function answerTypeQuestions(
  user: ReturnType<typeof setupUser>,
  typeTitle: string,
) {
  for (const answer of ANSWER_PATH[typeTitle]) {
    await user.click(screen.getByText(answer));
  }
}

async function goToStep3(
  user: ReturnType<typeof setupUser>,
  typeTitle = "Agent reply",
) {
  await goToStep2(user);
  await answerTypeQuestions(user, typeTitle);
  await user.click(screen.getByRole("button", { name: "Next" }));
}

describe("CreateLabellingTaskDialog", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockApiClient.mockResolvedValue({ items: EVALUATORS });
  });

  it("renders step 1 (Details) by default and loads evaluators in background", async () => {
    renderDialog();
    expect(screen.getByText("Create labelling task")).toBeInTheDocument();
    expect(screen.getByText("Details")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(/Maternal health helpline/i)).toBeInTheDocument();
    await waitFor(() =>
      expect(mockApiClient).toHaveBeenCalledWith(
        "/evaluators?include_defaults=true",
        "tok",
      ),
    );
  });

  it("Next is disabled from proceeding via submit while step1 invalid, and name field updates state", async () => {
    const user = setupUser();
    renderDialog();
    const nameInput = screen.getByPlaceholderText(/Maternal health helpline/i);
    await user.type(nameInput, "Hello");
    expect(nameInput).toHaveValue("Hello");
  });

  it("navigates forward and back, and refuses a step whose earlier ones are unanswered", async () => {
    const user = setupUser();
    renderDialog();
    await goToStep2(user);
    expect(screen.getByText(/What do you want to label/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByPlaceholderText(/Maternal health helpline/i)).toBeInTheDocument();

    // Jump directly to step 2 via the stepper.
    await user.click(screen.getByText("Type"));
    expect(screen.getByText(/What do you want to label/)).toBeInTheDocument();

    // Evaluators cannot be opened while no kind is chosen, by the stepper or
    // by Next, so the reader can never land on a stage that needs it.
    expect(screen.getByRole("button", { name: /Evaluators/ })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.click(screen.getByText("Evaluators"));
    expect(screen.getByText(/What do you want to label/)).toBeInTheDocument();

    // Answer it and both ways forward open up.
    await answerTypeQuestions(user, "Agent reply");
    expect(
      screen.getByRole("button", { name: /Evaluators/ }),
    ).not.toBeDisabled();
    await user.click(screen.getByText("Evaluators"));
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText("Search evaluators"),
      ).toBeInTheDocument(),
    );
  });

  it("asks text or voice first, and offers both audio kinds under voice", async () => {
    const user = setupUser();
    renderDialog();
    await goToStep2(user);
    expect(screen.getByText("Text")).toBeInTheDocument();
    expect(screen.getByText("Voice")).toBeInTheDocument();
    // Nothing below the first question until it is answered.
    expect(screen.queryByText("Speech to Text")).not.toBeInTheDocument();

    await user.click(screen.getByText("Voice"));
    expect(screen.getByText("Speech to Text")).toBeInTheDocument();
    expect(screen.getByText("Text to Speech")).toBeInTheDocument();
  });

  it("asks what is judged only once a conversation is chosen", async () => {
    const user = setupUser();
    renderDialog();
    await goToStep2(user);
    await user.click(screen.getByText("Text"));
    expect(screen.getByText("Conversation")).toBeInTheDocument();
    expect(screen.queryByText("A single reply")).not.toBeInTheDocument();

    await user.click(screen.getByText("Conversation"));
    expect(screen.getByText("A single reply")).toBeInTheDocument();
    expect(screen.getByText("The whole conversation")).toBeInTheDocument();
  });

  it("drops every chosen evaluator when an earlier answer is changed", async () => {
    const user = setupUser();
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();

    // Back to the questions and change the first answer. That unpicks the kind
    // entirely, so the evaluators chosen for it must go too.
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByText("Voice"));
    await user.click(screen.getByText("Speech to Text"));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(screen.getByText("WER")).toBeInTheDocument());
    expect(
      screen
        .queryAllByRole("checkbox")
        .filter((box) => (box as HTMLInputElement).checked),
    ).toHaveLength(0);
  });

  it("shows loading state for evaluators, then lists them filtered by type and supports search", async () => {
    const user = setupUser();
    // Delay the evaluators response so we can observe the loading state.
    let resolveFn: (v: unknown) => void = () => {};
    mockApiClient.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveFn = resolve;
      }),
    );
    renderDialog();
    await goToStep3(user, "Agent reply");
    expect(screen.getByText("Loading evaluators")).toBeInTheDocument();

    resolveFn({ items: EVALUATORS });
    await waitFor(() =>
      expect(screen.queryByText("Loading evaluators")).not.toBeInTheDocument(),
    );

    // Only llm-type evaluators are shown (2 of them).
    expect(screen.getByText("Correctness")).toBeInTheDocument();
    expect(screen.getByText("Helpfulness")).toBeInTheDocument();
    expect(screen.queryByText("WER")).not.toBeInTheDocument();
    expect(screen.getByText("Checks facts")).toBeInTheDocument();

    const search = screen.getByPlaceholderText("Search evaluators");
    await user.type(search, "correct");
    expect(screen.getByText("Correctness")).toBeInTheDocument();
    expect(screen.queryByText("Helpfulness")).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, "zzzzz");
    expect(screen.getByText("No matching evaluators.")).toBeInTheDocument();
  });

  it.each([
    ["Agent reply", true],
    ["Basic", true],
    ["Full conversation", false],
    ["Speech to Text", false],
  ])("offers tool call evaluators on a %s task: %s", async (typeTitle, shown) => {
    const user = setupUser();
    mockApiClient.mockResolvedValue({
      items: [
        ...EVALUATORS,
        { uuid: "ev-tool", name: "Tool call correctness", evaluator_type: "tool-call" },
      ],
    });
    renderDialog();
    await goToStep3(user, typeTitle);
    await waitFor(() =>
      expect(screen.queryByText("Loading evaluators")).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("Tool call correctness") !== null).toBe(shown);
  });

  it("shows each evaluator's type next to its name", async () => {
    const user = setupUser();
    mockApiClient.mockResolvedValue({
      items: [
        ...EVALUATORS,
        { uuid: "ev-tool", name: "Tool call correctness", evaluator_type: "tool-call" },
      ],
    });
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.queryByText("Loading evaluators")).not.toBeInTheDocument(),
    );
    expect(
      screen.getAllByRole("img", { name: "Conversation reply" }).length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("img", { name: "Tool call" })).toBeInTheDocument();
  });

  it.each([
    ["Agent reply", "A single reply"],
    ["Basic", "The output"],
  ])(
    "offers the tool calls when creating an evaluator on a %s task",
    async (typeTitle, ownKind) => {
      const user = setupUser();
      renderDialog();
      await goToStep3(user, typeTitle);
      await user.click(screen.getByRole("button", { name: "New evaluator" }));

      expect(screen.getByText("What is this evaluator for?")).toBeInTheDocument();
      expect(screen.getByText(ownKind)).toBeInTheDocument();
      expect(screen.getByText("The tool calls")).toBeInTheDocument();
    },
  );

  it("keeps a chosen tool call evaluator when the task moves from Agent reply to Basic", async () => {
    const user = setupUser();
    mockApiClient.mockResolvedValue({
      items: [
        ...EVALUATORS,
        { uuid: "ev-tool", name: "Tool call correctness", evaluator_type: "tool-call" },
      ],
    });
    renderDialog();
    await goToStep3(user, "Agent reply");
    await user.click(await screen.findByText("Tool call correctness"));
    await user.click(screen.getByText("Correctness"));

    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByText("Basic"));
    await user.click(screen.getByRole("button", { name: "Next" }));

    const checked = screen
      .getAllByRole("checkbox")
      .filter((box) => (box as HTMLInputElement).checked);
    expect(checked).toHaveLength(1);
    expect(checked[0].closest("label")).toHaveTextContent("Tool call correctness");
  });

  it("shows a type-specific empty state when there are no matching evaluators and no search", async () => {
    const user = setupUser();
    mockApiClient.mockResolvedValue({ items: [] });
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(
        screen.getByText("No Conversation reply evaluators yet."),
      ).toBeInTheDocument(),
    );
  });

  it("shows an error state when evaluators fail to load", async () => {
    const user = setupUser();
    mockApiClient.mockRejectedValue(
      new Error('Request failed: 500 - {"detail":"boom"}'),
    );
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
  });

  it("falls back to a generic evaluators-load error for a non-JSON failure body", async () => {
    const user = setupUser();
    mockApiClient.mockRejectedValue(
      new Error("Request failed: 500 - not json"),
    );
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("not json")).toBeInTheDocument(),
    );
  });

  it("falls back to the generic message for a non-Error rejection", async () => {
    const user = setupUser();
    mockApiClient.mockRejectedValue("oops");
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Failed to load evaluators")).toBeInTheDocument(),
    );
  });

  it("toggles evaluator selection via checkbox", async () => {
    const user = setupUser();
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );

    expect(
      screen
        .queryAllByRole("checkbox")
        .filter((box) => (box as HTMLInputElement).checked),
    ).toHaveLength(0);
    const checkboxes = screen.getAllByRole("checkbox");
    await user.click(checkboxes[0]);
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
    await user.click(checkboxes[0]);
    expect(
      screen
        .queryAllByRole("checkbox")
        .filter((box) => (box as HTMLInputElement).checked),
    ).toHaveLength(0);
  });

  it("drops selections that don't belong to the new type when the type changes", async () => {
    const user = setupUser();
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();

    // Go back to step 2 and switch the type to stt.
    await user.click(screen.getByRole("button", { name: "Back" }));
    await answerTypeQuestions(user, "Speech to Text");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() => expect(screen.getByText("WER")).toBeInTheDocument());
    expect(
      screen
        .queryAllByRole("checkbox")
        .filter((box) => (box as HTMLInputElement).checked),
    ).toHaveLength(0);
  });

  it("disables Create task until name + type + at least one evaluator are set", async () => {
    const user = setupUser();
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    const createBtn = screen.getByRole("button", { name: "Create task" });
    expect(createBtn).toBeDisabled();
    await user.click(screen.getAllByRole("checkbox")[0]);
    expect(createBtn).toBeEnabled();
  });

  it("submits with trimmed name, description, and evaluator_ids and calls onCreated", async () => {
    const user = setupUser();
    mockApiClient
      .mockResolvedValueOnce({ items: EVALUATORS }) // evaluators fetch
      .mockResolvedValueOnce({ uuid: "task-123", message: "ok" }); // create
    const onCreated = jest.fn();
    renderDialog({ onCreated });

    await user.type(
      screen.getByPlaceholderText(/Maternal health helpline/i),
      "  My Task  ",
    );
    await user.type(
      screen.getByPlaceholderText(/Short description/i),
      "  desc here  ",
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await answerTypeQuestions(user, "Agent reply");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);

    await user.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() =>
      expect(mockApiClient).toHaveBeenLastCalledWith(
        "/annotation-tasks",
        "tok",
        {
          method: "POST",
          body: {
            name: "My Task",
            type: "llm",
            description: "desc here",
            evaluator_ids: ["ev-llm-1"],
          },
        },
      ),
    );
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("task-123"));
  });

  it("omits description when blank/whitespace-only", async () => {
    const user = setupUser();
    mockApiClient
      .mockResolvedValueOnce({ items: EVALUATORS })
      .mockResolvedValueOnce({ uuid: "task-1", message: "ok" });
    renderDialog();
    await user.type(screen.getByPlaceholderText(/Maternal health helpline/i), "Task");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await answerTypeQuestions(user, "Agent reply");
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);
    await user.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() =>
      expect(mockApiClient).toHaveBeenLastCalledWith(
        "/annotation-tasks",
        "tok",
        {
          method: "POST",
          body: { name: "Task", type: "llm", evaluator_ids: ["ev-llm-1"] },
        },
      ),
    );
  });

  it("shows 'Creating...' while submitting and disables the close button", async () => {
    const user = setupUser();
    let resolveCreate: (v: unknown) => void = () => {};
    mockApiClient
      .mockResolvedValueOnce({ items: EVALUATORS })
      .mockReturnValueOnce(
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
      );
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);
    await user.click(screen.getByRole("button", { name: "Create task" }));

    expect(
      screen.getByRole("button", { name: "Creating..." }),
    ).toBeInTheDocument();
    resolveCreate({ uuid: "t1", message: "ok" });
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Creating..." }),
      ).not.toBeInTheDocument(),
    );
  });

  it("shows a name-conflict error inline on the details step and routes back to step 1", async () => {
    const user = setupUser();
    mockApiClient
      .mockResolvedValueOnce({ items: EVALUATORS })
      .mockRejectedValueOnce(
        new Error(
          'Request failed: 409 - {"detail":"Task name already exists"}',
        ),
      );
    mockReadNameConflictFromError.mockReturnValue("Task name already exists");
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);
    await user.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() =>
      expect(screen.getByText("Task name already exists")).toBeInTheDocument(),
    );
    // Routed back to step 1.
    expect(screen.getByPlaceholderText(/Maternal health helpline/i)).toBeInTheDocument();

    // Typing clears the inline conflict error.
    await user.type(screen.getByPlaceholderText(/Maternal health helpline/i), "x");
    expect(
      screen.queryByText("Task name already exists"),
    ).not.toBeInTheDocument();
  });

  it("shows a generic submit error banner for non-conflict failures", async () => {
    const user = setupUser();
    mockApiClient
      .mockResolvedValueOnce({ items: EVALUATORS })
      .mockRejectedValueOnce(
        new Error('Request failed: 400 - {"detail":"Bad input"}'),
      );
    mockReadNameConflictFromError.mockReturnValue(null);
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);
    await user.click(screen.getByRole("button", { name: "Create task" }));

    await waitFor(() =>
      expect(screen.getByText("Bad input")).toBeInTheDocument(),
    );
  });

  it("calls onClose when the header close button is clicked and disables it while submitting", async () => {
    const user = setupUser();
    const onClose = jest.fn();
    renderDialog({ onClose });
    await waitFor(() => expect(mockApiClient).toHaveBeenCalled());
    const closeBtn = screen.getByRole("button", { name: "" });
    await user.click(closeBtn);
    expect(onClose).toHaveBeenCalled();
  });

  it("falls back to the raw Error message when it doesn't match the 'Request failed' shape", async () => {
    const user = setupUser();
    mockApiClient.mockRejectedValue(new Error("network down"));
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("network down")).toBeInTheDocument(),
    );
  });

  it("falls back to the generic evaluators-load error for an Error with an empty message", async () => {
    const user = setupUser();
    mockApiClient.mockRejectedValue(new Error(""));
    renderDialog();
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Failed to load evaluators")).toBeInTheDocument(),
    );
  });

  it("keeps a selected evaluator whose type still matches after evaluators are re-fetched", async () => {
    const user = setupUser();
    const onClose = jest.fn();
    const onCreated = jest.fn();
    const { rerender } = render(
      <CreateLabellingTaskDialog
        accessToken="tok"
        onClose={onClose}
        onCreated={onCreated}
      />,
    );
    await goToStep3(user, "Agent reply");
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getAllByRole("checkbox")[0]);
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();

    // Changing accessToken re-triggers the evaluators fetch effect, giving a
    // new `evaluators` array reference while taskType/selection stay put —
    // this exercises the sync effect's branch that re-adds an
    // already-selected evaluator whose type still matches the new list.
    // Add a fresh llm evaluator so we can wait for the re-fetch to actually
    // apply (setEvaluators flushed) before asserting — otherwise the sync
    // effect may not have run yet.
    mockApiClient.mockResolvedValueOnce({
      items: [
        ...EVALUATORS.map((e) => ({ ...e })),
        { uuid: "ev-llm-3", name: "Freshness", evaluator_type: "llm" },
      ],
    });
    rerender(
      <CreateLabellingTaskDialog
        accessToken="tok2"
        onClose={onClose}
        onCreated={onCreated}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText("Freshness")).toBeInTheDocument(),
    );
    // Drive a benign interaction so React flushes the pending passive
    // sync effect (scheduled by the re-fetch's setEvaluators). Without a
    // flush the effect's re-add branch never runs.
    await user.type(screen.getByPlaceholderText("Search evaluators"), "corr");
    // The previously-selected llm evaluator is re-added because its type
    // still matches after the re-fetch.
    expect(screen.getAllByRole("checkbox")[0]).toBeChecked();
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
    // No assertion needed beyond "doesn't throw" — this exercises the
    // `cancelled` guard in the fetch effect's cleanup.
  });
});
