import { render, screen, waitFor, within, setupUser } from "@/test-utils";
import { EvaluatorsTabContent } from "../EvaluatorsTabContent";
import { fetchEvaluatorDetail } from "@/lib/evaluatorApi";
import type { EvaluatorData } from "@/lib/evaluatorApi";

// jsdom has no ResizeObserver; EvaluatorPreviewModal's prompt card measures
// its own overflow.
class MockResizeObserver {
  observe() {}
  disconnect() {}
}

beforeAll(() => {
  (
    global as unknown as { ResizeObserver: typeof MockResizeObserver }
  ).ResizeObserver = MockResizeObserver;
});

// The tab only needs a stable access token to kick off its loads.
const mockFetchTraces = jest.fn();
const mockFetchHasTrace = jest.fn();
jest.mock("../../../lib/tracesApi", () => ({
  fetchTraces: (...args: unknown[]) => mockFetchTraces(...args),
  fetchHasTrace: (...args: unknown[]) => mockFetchHasTrace(...args),
}));

jest.mock("../../../hooks", () => ({
  ...jest.requireActual("../../../hooks"),
  useAccessToken: () => "test-token",
}));

// Stub the sub-flows so this test focuses on the tab's own behaviour (list,
// empty state, header actions). Each stub renders a marker only when open.
jest.mock("../AddEvaluatorsDialog", () => ({
  AddEvaluatorsDialog: ({
    isOpen,
    onAdd,
    availableEvaluators,
    onEvaluatorDeleted,
  }: {
    isOpen: boolean;
    onAdd: (ids: string[]) => Promise<void> | void;
    availableEvaluators: EvaluatorData[];
    onEvaluatorDeleted?: (uuid: string) => void;
  }) =>
    isOpen ? (
      <div data-testid="add-dialog">
        <span data-testid="available-evaluator-types">
          {availableEvaluators.map((e) => e.evaluator_type).join(",")}
        </span>
        <span data-testid="available-evaluator-names">
          {availableEvaluators.map((e) => e.name).join(",")}
        </span>
        <button type="button" onClick={() => onAdd(["ev-2"])}>
          Confirm add
        </button>
        <button type="button" onClick={() => onAdd(["ev-2", "ev-3", "ev-4"])}>
          Confirm add three
        </button>
        <button type="button" onClick={() => onEvaluatorDeleted?.("ev-2")}>
          Report deleted
        </button>
      </div>
    ) : null,
}));
jest.mock("../../evaluators/CreateEvaluatorFlow", () => ({
  CreateEvaluatorFlow: ({
    open,
    useCaseTypes,
  }: {
    open: boolean;
    useCaseTypes: string[];
  }) =>
    open ? (
      <div data-testid="create-flow">
        <span data-testid="use-case-types">{useCaseTypes.join(",")}</span>
      </div>
    ) : null,
}));

jest.mock("../../evaluators/DuplicateEvaluatorButton", () => ({
  DuplicateEvaluatorButton: ({
    evaluator,
    onCreated,
  }: {
    evaluator: { name: string };
    onCreated?: (e: EvaluatorData) => void;
  }) => (
    <button
      type="button"
      onClick={() =>
        onCreated?.({ uuid: "ev-copy", name: "Copy" } as EvaluatorData)
      }
    >
      Duplicate {evaluator.name}
    </button>
  ),
}));

const mockFetchAgentEvaluators = jest.fn();
const mockFetchAllEvaluators = jest.fn();
const mockDetach = jest.fn();
const mockDelete = jest.fn();
const mockAttach = jest.fn();
const mockSaveTraceVariables = jest.fn();
jest.mock("../../../lib/evaluatorApi", () => ({
  fetchAgentEvaluators: (...args: unknown[]) =>
    mockFetchAgentEvaluators(...args),
  fetchAllEvaluators: (...args: unknown[]) => mockFetchAllEvaluators(...args),
  addEvaluatorsToAgent: (...args: unknown[]) => mockAttach(...args),
  detachEvaluatorFromAgent: (...args: unknown[]) => mockDetach(...args),
  deleteEvaluator: (...args: unknown[]) => mockDelete(...args),
  saveEvaluatorTraceVariables: (...args: unknown[]) =>
    mockSaveTraceVariables(...args),
  // Mirror the real helpers: owned unless flagged as a built-in default.
  isOwnedEvaluator: (e: EvaluatorData) =>
    typeof e.is_default === "boolean" ? !e.is_default : !!e.owner_user_id,
  isDefaultEvaluator: (e: EvaluatorData) =>
    typeof e.is_default === "boolean" ? e.is_default : !e.owner_user_id,
  canDeleteEvaluator: (e: EvaluatorData) => !e.is_protected,
  deleteEvaluatorWarning: jest.requireActual("../../../lib/evaluatorApi")
    .deleteEvaluatorWarning,
  // EvaluatorPreviewModal -> EvaluatorPromptPreview reads this directly.
  fetchEvaluatorDetail: jest.fn(),
}));

const mockFetchEvaluatorDetail = fetchEvaluatorDetail as jest.Mock;

const evaluator = (over: Partial<EvaluatorData> = {}): EvaluatorData => ({
  uuid: "ev-1",
  name: "Follows Refund Policy",
  description: "Checks the agent honours the refund policy",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  owner_user_id: "user-1",
  output_type: "binary",
  evaluator_type: "llm",
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe("EvaluatorsTabContent", () => {
  it("shows the empty state with add + create actions when nothing is attached", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([]);
    mockFetchAllEvaluators.mockResolvedValue([]);

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    expect(
      await screen.findByText("No evaluators added yet"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Add evaluators" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create evaluator" }),
    ).toBeInTheDocument();
  });

  it("renders attached evaluators as cards", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    expect(
      await screen.findByText("Follows Refund Policy"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "View" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Remove" }),
    ).toBeInTheDocument();
  });

  it("opens the evaluator preview from the View button, and closes it", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);
    mockFetchEvaluatorDetail.mockResolvedValue({
      uuid: "ev-1",
      name: "Follows Refund Policy",
      description: "Checks the agent honours the refund policy",
      output_type: "binary",
      evaluator_type: "llm",
      live_version_index: 0,
      versions: [
        {
          uuid: "v1",
          version_number: 1,
          judge_model: "google/gemini-2.5-flash",
          system_prompt: "Judge whether the refund policy was followed.",
          output_config: null,
          variables: null,
        },
      ],
    });
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(screen.getByRole("button", { name: "View" }));

    expect(
      await screen.findByRole("heading", { name: "Follows Refund Policy", level: 2 }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Judge whether the refund policy was followed."),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Close preview" }));
    expect(
      screen.queryByRole("heading", { name: "Follows Refund Policy", level: 2 }),
    ).not.toBeInTheDocument();
  });

  it("opens the evaluator preview from clicking the card itself", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);
    mockFetchEvaluatorDetail.mockResolvedValue({
      uuid: "ev-1",
      name: "Follows Refund Policy",
      description: "Checks the agent honours the refund policy",
      output_type: "binary",
      evaluator_type: "llm",
      live_version_index: 0,
      versions: [
        {
          uuid: "v1",
          version_number: 1,
          judge_model: "google/gemini-2.5-flash",
          system_prompt: "Judge whether the refund policy was followed.",
          output_config: null,
          variables: null,
        },
      ],
    });
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(
      screen.getByRole("button", { name: "Open Follows Refund Policy" }),
    );

    expect(
      await screen.findByRole("heading", { name: "Follows Refund Policy", level: 2 }),
    ).toBeInTheDocument();
  });

  it("opens the add dialog from the empty-state button", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([]);
    mockFetchAllEvaluators.mockResolvedValue([]);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("No evaluators added yet");
    await user.click(screen.getByRole("button", { name: "Add evaluators" }));
    expect(screen.getByTestId("add-dialog")).toBeInTheDocument();
  });

  it("drops an evaluator deleted from the picker out of the list it offers", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([]);
    mockFetchAllEvaluators.mockResolvedValue([
      evaluator({ uuid: "ev-2", name: "Tone check" }),
      evaluator({ uuid: "ev-3", name: "Policy fit" }),
    ]);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);
    await screen.findByText("No evaluators added yet");
    await user.click(screen.getByRole("button", { name: "Add evaluators" }));
    expect(screen.getByTestId("available-evaluator-names").textContent).toBe(
      "Tone check,Policy fit",
    );

    // Deleted from the workspace: it must not still be on offer, or its row
    // would open nothing and adding it would fail.
    await user.click(screen.getByRole("button", { name: "Report deleted" }));
    expect(screen.getByTestId("available-evaluator-names").textContent).toBe(
      "Policy fit",
    );
  });

  it("detaches an evaluator after confirming the remove dialog", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);
    mockDetach.mockResolvedValue(undefined);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("Remove evaluator")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Also delete this evaluator permanently from my evaluator library/,
      ),
    ).toBeInTheDocument();
    const removeButtons = screen.getAllByRole("button", { name: "Remove" });
    await user.click(removeButtons[removeButtons.length - 1]);

    await waitFor(() =>
      expect(mockDetach).toHaveBeenCalledWith("agent-1", "ev-1", "test-token"),
    );
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it("keeps the remove dialog open and shows the error when detach fails", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);
    mockDetach.mockRejectedValue(new Error("Server unavailable"));
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await screen.findByText("Remove evaluator");

    const removeButtons = screen.getAllByRole("button", { name: "Remove" });
    await user.click(removeButtons[removeButtons.length - 1]);

    // Error is surfaced; the card is still present (dialog didn't close/apply).
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Server unavailable",
    );
    expect(screen.getByText("Follows Refund Policy")).toBeInTheDocument();
  });

  it("offers permanent delete for default (forked) evaluators", async () => {
    // Org defaults are now editable/deletable forks, so the permanent-delete
    // option must be available on them too.
    mockFetchAgentEvaluators.mockResolvedValue([
      evaluator({ owner_user_id: null, is_default: true, name: "Correctness" }),
    ]);
    mockFetchAllEvaluators.mockResolvedValue([
      evaluator({ owner_user_id: null, is_default: true, name: "Correctness" }),
    ]);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Correctness");
    await user.click(screen.getByRole("button", { name: "Remove" }));

    expect(await screen.findByText("Remove evaluator")).toBeInTheDocument();
    expect(
      screen.getByText(
        /Also delete this evaluator permanently from my evaluator library/,
      ),
    ).toBeInTheDocument();
  });

  it("permanently deletes an owned evaluator when the checkbox is checked", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);
    mockDelete.mockResolvedValue(undefined);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(screen.getByRole("button", { name: "Remove" }));
    await user.click(
      screen.getByRole("checkbox", {
        name: /Also delete this evaluator permanently from my evaluator library/,
      }),
    );
    expect(await screen.findByText("Delete evaluator")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(mockDelete).toHaveBeenCalledWith("ev-1", "test-token"),
    );
    expect(mockDetach).not.toHaveBeenCalled();
  });

  it("offers no permanent delete on an evaluator that cannot be deleted", async () => {
    const locked = evaluator({ is_protected: true });
    mockFetchAgentEvaluators.mockResolvedValue([locked]);
    mockFetchAllEvaluators.mockResolvedValue([locked]);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(screen.getByRole("button", { name: "Remove" }));
    // Taking it off this agent is still fine, deleting it is not.
    expect(
      screen.queryByRole("checkbox", {
        name: /Also delete this evaluator permanently from my evaluator library/,
      }),
    ).not.toBeInTheDocument();
  });

  it("opens the create flow from the header", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(screen.getByRole("button", { name: "Create evaluator" }));
    expect(screen.getByTestId("create-flow")).toBeInTheDocument();
  });

  it("shows a load error with retry when fetching evaluators fails", async () => {
    mockFetchAgentEvaluators.mockRejectedValue(new Error("Network down"));
    mockFetchAllEvaluators.mockResolvedValue([]);

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    expect(await screen.findByText("Network down")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
  });

  it("adds selected evaluators via a single POST (add-only)", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator({ uuid: "ev-1" })]);
    mockFetchAllEvaluators.mockResolvedValue([
      evaluator({ uuid: "ev-1" }),
      evaluator({ uuid: "ev-2", name: "Tone check" }),
    ]);
    mockAttach.mockResolvedValue({ linked: ["ev-2"], already_linked: [] });

    const user = setupUser();
    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    await user.click(screen.getByRole("button", { name: "Add evaluators" }));
    await user.click(screen.getByRole("button", { name: "Confirm add" }));

    await waitFor(() =>
      expect(mockAttach).toHaveBeenCalledWith(
        "agent-1",
        ["ev-2"],
        "test-token",
      ),
    );
  });

  it("shows Duplicate on each attached card and attaches the copy once made", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([
      evaluator({ uuid: "ev-1" }),
      evaluator({ uuid: "ev-2", name: "Tone check" }),
    ]);
    mockFetchAllEvaluators.mockResolvedValue([]);
    mockAttach.mockResolvedValue({ linked: ["ev-copy"], already_linked: [] });

    const user = setupUser();
    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Tone check");
    expect(
      screen.getByRole("button", { name: "Duplicate Follows Refund Policy" }),
    ).toBeInTheDocument();
    expect(mockFetchAgentEvaluators).toHaveBeenCalledTimes(1);

    await user.click(
      screen.getByRole("button", { name: "Duplicate Tone check" }),
    );

    await waitFor(() =>
      expect(mockAttach).toHaveBeenCalledWith(
        "agent-1",
        ["ev-copy"],
        "test-token",
      ),
    );
    await waitFor(() =>
      expect(mockFetchAgentEvaluators).toHaveBeenCalledTimes(2),
    );
  });

  it("swaps 'responses' for 'output' in copy for a general agent", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);

    render(
      <EvaluatorsTabContent agentUuid="agent-1" agentNature="general" />,
    );

    await screen.findByText("Follows Refund Policy");
    expect(
      screen.getByText("Evaluators that score the agent’s output and tool calls"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/evaluating the agent.s responses/),
    ).not.toBeInTheDocument();
  });

  it("uses the llm-general and tool-call use-case types for a general agent", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([
      evaluator({ uuid: "ev-1" }),
      evaluator({
        uuid: "ev-2",
        name: "Output check",
        evaluator_type: "llm-general",
      }),
      evaluator({
        uuid: "ev-3",
        name: "Tool call correctness",
        evaluator_type: "tool-call",
      }),
      evaluator({
        uuid: "ev-4",
        name: "Reply check",
        evaluator_type: "llm",
      }),
    ]);
    const user = setupUser();

    render(
      <EvaluatorsTabContent agentUuid="agent-1" agentNature="general" />,
    );

    await screen.findByText("Follows Refund Policy");

    await user.click(screen.getByRole("button", { name: "Create evaluator" }));
    expect(screen.getByTestId("use-case-types").textContent).toBe(
      "llm-general,tool-call",
    );

    await user.click(screen.getByRole("button", { name: "Add evaluators" }));
    // ev-1 is already attached and ev-4 is for a conversation agent.
    expect(screen.getByTestId("available-evaluator-types").textContent).toBe(
      "llm-general,tool-call",
    );
  });

  it("keeps the default (llm and tool-call) use-case types when agentNature is omitted", async () => {
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([
      evaluator({ uuid: "ev-1" }),
      evaluator({
        uuid: "ev-3",
        name: "Tool call correctness",
        evaluator_type: "tool-call",
      }),
      evaluator({
        uuid: "ev-2",
        name: "Output check",
        evaluator_type: "llm-general",
      }),
    ]);
    const user = setupUser();

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    await screen.findByText("Follows Refund Policy");
    expect(
      screen.getByText("Evaluators that score the agent’s responses and tool calls"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Create evaluator" }));
    expect(screen.getByTestId("use-case-types").textContent).toBe(
      "llm,tool-call",
    );

    await user.click(screen.getByRole("button", { name: "Add evaluators" }));
    expect(screen.getByTestId("available-evaluator-types").textContent).toBe(
      "tool-call",
    );
  });
  it("shows the app's own hover text on Remove, and none on View", async () => {
    const user = setupUser();
    mockFetchAgentEvaluators.mockResolvedValue([evaluator()]);
    mockFetchAllEvaluators.mockResolvedValue([evaluator()]);

    render(<EvaluatorsTabContent agentUuid="agent-1" />);

    const remove = await screen.findByRole("button", { name: "Remove" });
    expect(remove).not.toHaveAttribute("title");
    // View says the same thing as its own label, so it has no hover text.
    expect(screen.getByRole("button", { name: "View" })).not.toHaveAttribute(
      "title",
    );

    await user.hover(remove);
    expect(await screen.findByText("Remove from agent")).toBeInTheDocument();
  });

  describe("removing several evaluators at once", () => {
    const three = [
      evaluator({ uuid: "ev-1", name: "Follows Refund Policy" }),
      evaluator({ uuid: "ev-2", name: "Tone check" }),
      evaluator({ uuid: "ev-3", name: "Language check" }),
    ];
    const fetchMock = jest.fn();

    beforeEach(() => {
      process.env.NEXT_PUBLIC_BACKEND_URL = "http://backend";
      global.fetch = fetchMock as unknown as typeof fetch;
      fetchMock.mockReset();
      mockFetchAgentEvaluators.mockResolvedValue(three);
      mockFetchAllEvaluators.mockResolvedValue(three);
    });

    it("shows Remove selected only once something is ticked", async () => {
      const user = setupUser();
      render(<EvaluatorsTabContent agentUuid="agent-1" />);
      await screen.findByText("Tone check");

      expect(screen.getByText("3 evaluators")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /Remove selected/ }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Select Tone check" }));
      // One on a computer (header row) and one on a phone (above the list).
      expect(
        screen.getAllByRole("button", { name: "Remove selected (1)" }),
      ).toHaveLength(2);
    });

    it("ticks every evaluator from the header box, and unticks them again", async () => {
      const user = setupUser();
      render(<EvaluatorsTabContent agentUuid="agent-1" />);
      await screen.findByText("Tone check");

      await user.click(
        screen.getByRole("button", { name: "Select all evaluators" }),
      );
      expect(
        screen.getAllByRole("button", { name: "Remove selected (3)" }),
      ).toHaveLength(2);
      expect(
        screen.getByRole("button", { name: "Select Tone check" }),
      ).toHaveAttribute("aria-pressed", "true");

      await user.click(
        screen.getByRole("button", { name: "Select all evaluators" }),
      );
      expect(
        screen.queryByRole("button", { name: /Remove selected/ }),
      ).not.toBeInTheDocument();
    });

    it("ticking a row does not open the evaluator", async () => {
      const user = setupUser();
      render(<EvaluatorsTabContent agentUuid="agent-1" />);
      await screen.findByText("Tone check");

      await user.click(screen.getByRole("button", { name: "Select Tone check" }));
      expect(
        screen.queryByRole("heading", { name: "Tone check", level: 2 }),
      ).not.toBeInTheDocument();
    });

    it("removes the ticked evaluators in one call and drops their rows", async () => {
      fetchMock.mockResolvedValue({ ok: true, status: 200, json: async () => ({}) });
      const user = setupUser();
      render(<EvaluatorsTabContent agentUuid="agent-1" />);
      await screen.findByText("Tone check");

      await user.click(screen.getByRole("button", { name: "Select Tone check" }));
      await user.click(
        screen.getByRole("button", { name: "Select Language check" }),
      );
      await user.click(
        screen.getAllByRole("button", { name: "Remove selected (2)" })[0],
      );

      expect(screen.getByText("Remove 2 evaluators")).toBeInTheDocument();
      expect(
        screen.getByText(
          "Are you sure you want to remove 2 evaluators from this agent? They will stay in your library and on any other agents that use them.",
        ),
      ).toBeInTheDocument();
      await user.click(
        within(screen.getByText("Remove 2 evaluators").parentElement!).getByRole(
          "button",
          { name: "Remove" },
        ),
      );

      await waitFor(() =>
        expect(screen.queryByText("Tone check")).not.toBeInTheDocument(),
      );
      expect(screen.queryByText("Language check")).not.toBeInTheDocument();
      expect(screen.getByText("Follows Refund Policy")).toBeInTheDocument();
      expect(screen.queryByText("Remove 2 evaluators")).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("http://backend/agents/agent-1/evaluators/bulk-unlink");
      expect(init.method).toBe("POST");
      expect(JSON.parse(init.body)).toEqual({ evaluator_ids: ["ev-2", "ev-3"] });
      expect(mockDetach).not.toHaveBeenCalled();
    });

    it("names the evaluator when only one is ticked", async () => {
      const user = setupUser();
      render(<EvaluatorsTabContent agentUuid="agent-1" />);
      await screen.findByText("Tone check");

      await user.click(screen.getByRole("button", { name: "Select Tone check" }));
      await user.click(
        screen.getAllByRole("button", { name: "Remove selected (1)" })[0],
      );
      expect(screen.getByText("Remove evaluator")).toBeInTheDocument();
      expect(
        screen.getByText(
          'Are you sure you want to remove "Tone check" from this agent? The evaluator will stay in your library and on any other agents that use it.',
        ),
      ).toBeInTheDocument();
    });

    it("keeps the box open and says nothing was removed when the call fails", async () => {
      fetchMock.mockResolvedValue({ ok: false, status: 500, json: async () => ({}) });
      const user = setupUser();
      render(<EvaluatorsTabContent agentUuid="agent-1" />);
      await screen.findByText("Tone check");

      await user.click(screen.getByRole("button", { name: "Select Tone check" }));
      await user.click(
        screen.getByRole("button", { name: "Select Language check" }),
      );
      await user.click(
        screen.getAllByRole("button", { name: "Remove selected (2)" })[0],
      );
      await user.click(
        within(screen.getByText("Remove 2 evaluators").parentElement!).getByRole(
          "button",
          { name: "Remove" },
        ),
      );

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Could not remove these evaluators. Nothing was removed. Please try again.",
      );
      expect(screen.getByText("Remove 2 evaluators")).toBeInTheDocument();
      expect(screen.getByText("Tone check")).toBeInTheDocument();
    });
  });

  describe("choosing trace values", () => {
    const AMBER = "bg-amber-400";
    const configure = () => screen.getByRole("button", { name: "Configure for traces" });
    const setUpButton = async () => {
      await waitFor(() => expect(configure()).toHaveClass(AMBER));
      return configure();
    };
    const pick = async (
      user: ReturnType<typeof setupUser>,
      variable: string,
      option: string,
    ) => {
      await user.click(
        screen.getByRole("button", { name: `Source for ${variable}` }),
      );
      await user.click(screen.getByRole("option", { name: new RegExp(`^${option}(?! ID)`) }));
    };
    const withVariables = (over: Partial<EvaluatorData> = {}) =>
      evaluator({
        live_version: { variables: [{ name: "nurse_reply" }, { name: "ai" }] },
        ...over,
      });
    beforeEach(() => {
      mockFetchTraces.mockReset();
      mockFetchTraces.mockResolvedValue({ total: 1, items: [] });
      mockFetchHasTrace.mockReset();
      mockFetchHasTrace.mockResolvedValue(true);
    });
    const dialogTitle = () =>
      screen.queryByRole("heading", { name: "Configure for traces" });

    it("offers no Configure button on an evaluator that cannot score this agent's traces", async () => {
      mockFetchAgentEvaluators.mockResolvedValue([
        withVariables({ evaluator_type: "llm-general" }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([]);

      render(<EvaluatorsTabContent agentUuid="agent-1" />);

      expect(await screen.findByText("Remove")).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Configure for traces" }),
      ).not.toBeInTheDocument();
    });

    it("does not warn while trace scoring is off", async () => {
      mockFetchAgentEvaluators.mockResolvedValue([withVariables()]);
      mockFetchAllEvaluators.mockResolvedValue([]);

      render(<EvaluatorsTabContent agentUuid="agent-1" />);

      expect(
        await screen.findByRole("button", { name: "Configure for traces" }),
      ).toBeInTheDocument();
      expect(configure()).not.toHaveClass(AMBER);
    });

    it("does not look for traces while trace scoring is off", async () => {
      mockFetchAgentEvaluators.mockResolvedValue([withVariables()]);
      mockFetchAllEvaluators.mockResolvedValue([]);

      render(<EvaluatorsTabContent agentUuid="agent-1" />);

      await screen.findByRole("button", { name: "Configure for traces" });
      expect(mockFetchHasTrace).not.toHaveBeenCalled();
    });

    it("does not warn while the agent has no traces", async () => {
      mockFetchHasTrace.mockResolvedValue(false);
      mockFetchAgentEvaluators.mockResolvedValue([withVariables()]);
      mockFetchAllEvaluators.mockResolvedValue([]);

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);

      await screen.findByRole("button", { name: "Configure for traces" });
      await waitFor(() =>
        expect(mockFetchHasTrace).toHaveBeenCalledWith(
          expect.anything(),
          "agent-1",
          {},
        ),
      );
      expect(configure()).not.toHaveClass(AMBER);
    });

    it("does not warn when the check for traces fails", async () => {
      mockFetchHasTrace.mockRejectedValue(new Error("boom"));
      mockFetchAgentEvaluators.mockResolvedValue([withVariables()]);
      mockFetchAllEvaluators.mockResolvedValue([]);

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);

      await screen.findByRole("button", { name: "Configure for traces" });
      await waitFor(() => expect(mockFetchHasTrace).toHaveBeenCalled());
      expect(configure()).not.toHaveClass(AMBER);
    });

    it("checks for traces again each time the tab is opened", async () => {
      mockFetchHasTrace.mockResolvedValue(false);
      mockFetchAgentEvaluators.mockResolvedValue([withVariables()]);
      mockFetchAllEvaluators.mockResolvedValue([]);

      const { rerender } = render(
        <EvaluatorsTabContent agentUuid="agent-1" traceScoringOn isActive />,
      );
      await screen.findByRole("button", { name: "Configure for traces" });
      await waitFor(() => expect(mockFetchHasTrace).toHaveBeenCalledTimes(1));
      expect(configure()).not.toHaveClass(AMBER);

      rerender(
        <EvaluatorsTabContent
          agentUuid="agent-1"
          traceScoringOn
          isActive={false}
        />,
      );
      mockFetchHasTrace.mockResolvedValue(true);
      rerender(
        <EvaluatorsTabContent agentUuid="agent-1" traceScoringOn isActive />,
      );

      expect(await setUpButton()).toBeInTheDocument();
      expect(mockFetchHasTrace).toHaveBeenCalledTimes(2);
    });

    it("offers the button only on evaluators with variables", async () => {
      mockFetchAgentEvaluators.mockResolvedValue([
        withVariables(),
        evaluator({ uuid: "ev-2", name: "Tone check" }),
        evaluator({
          uuid: "ev-3",
          name: "Empty list",
          live_version: { variables: [] },
        }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([]);

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);

      await screen.findByText("Tone check");
      expect(await setUpButton()).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Configure for traces" })).toHaveLength(1);
    });

    it("warns while any variable has no value, and not once they all do", async () => {
      mockFetchAgentEvaluators.mockResolvedValueOnce([
        withVariables({
          trace_variables: { nurse_reply: "metadata.expert_answer" },
        }),
      ]);
      mockFetchAgentEvaluators.mockResolvedValue([
        withVariables({
          trace_variables: {
            nurse_reply: "metadata.expert_answer",
            ai: "output.response",
          },
        }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([]);
      mockSaveTraceVariables.mockResolvedValue(undefined);
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await user.click(await setUpButton());
      await pick(user, "ai", "Agent reply");
      await user.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() =>
        expect(mockSaveTraceVariables).toHaveBeenCalledWith(
          "agent-1",
          "ev-1",
          { nurse_reply: "metadata.expert_answer", ai: "output.response" },
          "test-token",
        ),
      );
      await waitFor(() => expect(dialogTitle()).not.toBeInTheDocument());
      expect(mockFetchAgentEvaluators).toHaveBeenCalledTimes(2);
      expect(configure()).not.toHaveClass(AMBER);
      expect(screen.getByRole("button", { name: "Configure for traces" })).toBeInTheDocument();
    });

    it("keeps the dialog open with the error when saving fails", async () => {
      mockFetchAgentEvaluators.mockResolvedValue([withVariables()]);
      mockFetchAllEvaluators.mockResolvedValue([]);
      mockSaveTraceVariables.mockRejectedValue(new Error("Bad source"));
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await user.click(await setUpButton());
      await pick(user, "nurse_reply", "Conversation");
      await pick(user, "ai", "Agent reply");
      await user.click(screen.getByRole("button", { name: "Save" }));

      expect(await screen.findByRole("alert")).toHaveTextContent("Bad source");
      expect(dialogTitle()).toBeInTheDocument();
    });

    it("opens the dialog, not the preview, from the button", async () => {
      mockFetchAgentEvaluators.mockResolvedValue([withVariables()]);
      mockFetchAllEvaluators.mockResolvedValue([]);
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await user.click(await setUpButton());

      expect(dialogTitle()).toBeInTheDocument();
      expect(mockFetchEvaluatorDetail).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("button", { name: "Close preview" }),
      ).not.toBeInTheDocument();
    });

    it("opens by itself for the first added evaluator with variables", async () => {
      mockFetchAgentEvaluators.mockResolvedValueOnce([]);
      mockFetchAgentEvaluators.mockResolvedValue([
        evaluator({ uuid: "ev-1", name: "Tone check" }),
        withVariables({ uuid: "ev-2", name: "Agrees with the nurse" }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([
        evaluator({ uuid: "ev-2", name: "Agrees with the nurse" }),
      ]);
      mockAttach.mockResolvedValue({ linked: ["ev-2"], already_linked: [] });
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await screen.findByText("No evaluators added yet");
      await user.click(screen.getByRole("button", { name: "Add evaluators" }));
      await user.click(screen.getByRole("button", { name: "Confirm add" }));

      await screen.findByRole("heading", { name: "Configure for traces" });
      expect(
        screen.getByRole("button", { name: "Source for nurse_reply" }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(mockFetchTraces).toHaveBeenCalledWith("test-token", {
          limit: 20,
          offset: 0,
          agentId: "agent-1",
        }),
      );
    });

    it("steps through every added evaluator still missing values, and skips one already set", async () => {
      mockFetchAgentEvaluators.mockResolvedValueOnce([]);
      mockFetchAgentEvaluators.mockResolvedValue([
        withVariables({ uuid: "ev-2", name: "Agrees with the nurse" }),
        withVariables({
          uuid: "ev-3",
          name: "Already set",
          trace_variables: { nurse_reply: "input", ai: "output.response" },
        }),
        withVariables({ uuid: "ev-4", name: "Uses the guideline" }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([]);
      mockAttach.mockResolvedValue({ linked: [], already_linked: [] });
      mockSaveTraceVariables.mockResolvedValue(undefined);
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await screen.findByText("No evaluators added yet");
      await user.click(screen.getByRole("button", { name: "Add evaluators" }));
      await user.click(
        screen.getByRole("button", { name: "Confirm add three" }),
      );

      await screen.findByRole("heading", {
        name: "Configure Agrees with the nurse for traces",
      });
      expect(screen.getByText("1 of 2")).toBeInTheDocument();

      await pick(user, "nurse_reply", "Conversation");
      await pick(user, "ai", "Agent reply");
      await user.click(screen.getByRole("button", { name: "Save and next" }));

      expect(
        await screen.findByRole("heading", { name: "Configure Uses the guideline for traces" }),
      ).toBeInTheDocument();
    });

    it("does not open after re-adding an evaluator whose values are all set", async () => {
      mockFetchAgentEvaluators.mockResolvedValueOnce([]);
      mockFetchAgentEvaluators.mockResolvedValue([
        withVariables({
          uuid: "ev-2",
          name: "Already set",
          trace_variables: { nurse_reply: "input", ai: "output.response" },
        }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([]);
      mockAttach.mockResolvedValue({ linked: [], already_linked: ["ev-2"] });
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await screen.findByText("No evaluators added yet");
      await user.click(screen.getByRole("button", { name: "Add evaluators" }));
      await user.click(screen.getByRole("button", { name: "Confirm add" }));

      await screen.findByText("Already set");
      expect(dialogTitle()).not.toBeInTheDocument();
    });

    it("closes after saving even when the list then fails to reload", async () => {
      mockFetchAgentEvaluators.mockResolvedValueOnce([withVariables()]);
      mockFetchAgentEvaluators.mockRejectedValue(new Error("boom"));
      mockFetchAllEvaluators.mockResolvedValue([]);
      mockSaveTraceVariables.mockResolvedValue(undefined);
      const errorSpy = jest.spyOn(console, "error").mockImplementation(() => {});
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await user.click(await setUpButton());
      await pick(user, "nurse_reply", "Conversation");
      await pick(user, "ai", "Agent reply");
      await user.click(screen.getByRole("button", { name: "Save" }));

      await waitFor(() => expect(dialogTitle()).not.toBeInTheDocument());
      await waitFor(() =>
        expect(errorSpy).toHaveBeenCalledWith(
          "Error loading agent evaluators:",
          expect.any(Error),
        ),
      );
      errorSpy.mockRestore();
    });

    it("does not open after adding an evaluator without variables", async () => {
      mockFetchAgentEvaluators.mockResolvedValueOnce([]);
      mockFetchAgentEvaluators.mockResolvedValue([
        evaluator({ uuid: "ev-2", name: "Tone check" }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([
        evaluator({ uuid: "ev-2", name: "Tone check" }),
      ]);
      mockAttach.mockResolvedValue({ linked: ["ev-2"], already_linked: [] });
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await screen.findByText("No evaluators added yet");
      await user.click(screen.getByRole("button", { name: "Add evaluators" }));
      await user.click(screen.getByRole("button", { name: "Confirm add" }));

      await screen.findByText("Tone check");
      expect(dialogTitle()).not.toBeInTheDocument();
    });

    it("opens by itself after a created evaluator with variables is attached", async () => {
      mockFetchAgentEvaluators.mockResolvedValueOnce([
        evaluator({ uuid: "ev-1", name: "Tone check" }),
      ]);
      mockFetchAgentEvaluators.mockResolvedValue([
        evaluator({ uuid: "ev-1", name: "Tone check" }),
        withVariables({ uuid: "ev-copy", name: "Copy" }),
      ]);
      mockFetchAllEvaluators.mockResolvedValue([]);
      mockAttach.mockResolvedValue({ linked: ["ev-copy"], already_linked: [] });
      const user = setupUser();

      render(<EvaluatorsTabContent agentUuid="agent-1" traceScoringOn />);
      await user.click(
        await screen.findByRole("button", { name: "Duplicate Tone check" }),
      );

      await screen.findByRole("heading", { name: "Configure for traces" });
    });

    it.each([
      ["the agent has no traces", true, false],
      ["trace scoring is off", false, true],
    ])(
      "does not open by itself when %s",
      async (_label, traceScoringOn, hasTrace) => {
        mockFetchHasTrace.mockResolvedValue(hasTrace);
        mockFetchAgentEvaluators.mockResolvedValueOnce([
          evaluator({ uuid: "ev-1", name: "Tone check" }),
        ]);
        mockFetchAgentEvaluators.mockResolvedValue([
          evaluator({ uuid: "ev-1", name: "Tone check" }),
          withVariables({ uuid: "ev-copy", name: "Copy" }),
        ]);
        mockFetchAllEvaluators.mockResolvedValue([]);
        mockAttach.mockResolvedValue({
          linked: ["ev-copy"],
          already_linked: [],
        });
        const user = setupUser();

        render(
          <EvaluatorsTabContent
            agentUuid="agent-1"
            traceScoringOn={traceScoringOn}
          />,
        );
        await user.click(
          await screen.findByRole("button", { name: "Duplicate Tone check" }),
        );

        await screen.findByText("Copy");
        expect(mockAttach).toHaveBeenCalled();
        expect(dialogTitle()).not.toBeInTheDocument();
      },
    );
  });
});
