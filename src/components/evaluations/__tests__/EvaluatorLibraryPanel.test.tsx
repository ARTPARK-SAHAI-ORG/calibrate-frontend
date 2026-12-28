import { render, screen, waitFor, setupUser } from "@/test-utils";
import { useState } from "react";
import { within } from "@testing-library/react";
import { EvaluatorLibraryPanel } from "../EvaluatorLibraryPanel";
import {
  fetchAllEvaluators,
  deleteEvaluator,
  type EvaluatorData,
} from "@/lib/evaluatorApi";

jest.mock("../../../hooks", () => ({
  ...jest.requireActual("../../../hooks"),
  useAccessToken: () => "test-token",
}));

jest.mock("../../../lib/evaluatorApi", () => ({
  ...jest.requireActual("../../../lib/evaluatorApi"),
  fetchAllEvaluators: jest.fn(),
  deleteEvaluator: jest.fn(),
  // EvaluatorPreviewModal -> EvaluatorPromptPreview reads this directly.
  fetchEvaluatorDetail: jest.fn(),
}));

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

// The create flow is a whole multi-step sidebar of its own; here we only care
// that the panel opens it and re-reads the list once something is created.
jest.mock("../../evaluators/CreateEvaluatorFlow", () => ({
  CreateEvaluatorFlow: ({
    open,
    onCreated,
  }: {
    open: boolean;
    onCreated: (e: { uuid: string }) => void;
  }) =>
    open ? (
      <button
        data-testid="create-flow"
        onClick={() => onCreated({ uuid: "ev-new" })}
      >
        Finish create
      </button>
    ) : null,
}));

// Duplicate reads the evaluator and opens the create form on its own; here we
// only care that every row offers it and that a finished copy re-reads the
// list.
jest.mock("../../evaluators/DuplicateEvaluatorButton", () => ({
  ...jest.requireActual("../../evaluators/DuplicateEvaluatorButton"),
  DuplicateEvaluatorButton: ({
    evaluator,
    onCreated,
  }: {
    evaluator: { name: string };
    onCreated?: (e: { uuid: string }) => void;
  }) => (
    <button onClick={() => onCreated?.({ uuid: "ev-copy" })}>
      Duplicate {evaluator.name}
    </button>
  ),
}));

const mockFetch = fetchAllEvaluators as jest.MockedFunction<
  typeof fetchAllEvaluators
>;
const mockDelete = deleteEvaluator as jest.MockedFunction<
  typeof deleteEvaluator
>;

const evaluator = (
  uuid: string,
  name: string,
  evaluator_type: EvaluatorData["evaluator_type"],
): EvaluatorData => ({
  uuid,
  name,
  description: `${name} description`,
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  evaluator_type,
});

// Drawn the way the Speech-to-Text page draws it: the page holds the Create
// evaluator button and tells the panel when the form is open.
function PanelInTab(props: {
  evaluatorTypes: React.ComponentProps<
    typeof EvaluatorLibraryPanel
  >["evaluatorTypes"];
  description: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button onClick={() => setOpen(true)}>Create evaluator</button>
      <EvaluatorLibraryPanel
        {...props}
        createOpen={open}
        onCreateOpenChange={setOpen}
      />
    </>
  );
}

beforeEach(() => {
  jest.clearAllMocks();
});

test("offers no Delete on an evaluator that cannot be deleted", async () => {
  mockFetch.mockResolvedValue([
    { ...evaluator("ev-1", "Word accuracy", "stt"), is_protected: true },
    evaluator("ev-2", "Clarity", "stt"),
  ]);

  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  await screen.findByText("Word accuracy");
  // One Delete for Clarity, none for the protected one.
  expect(screen.getAllByRole("button", { name: "Delete" })).toHaveLength(1);
  const protectedRow = screen.getByText("Word accuracy").closest("div");
  expect(protectedRow).not.toBeNull();
});

test("lists only the evaluators of this kind", async () => {
  mockFetch.mockResolvedValue([
    evaluator("ev-1", "Word accuracy", "stt"),
    evaluator("ev-2", "Voice warmth", "tts"),
  ]);

  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  expect(await screen.findByText("Word accuracy")).toBeInTheDocument();
  expect(screen.queryByText("Voice warmth")).not.toBeInTheDocument();
  // View and Delete already say what they do, so neither repeats itself in a
  // hover popup.
  expect(screen.getByRole("button", { name: "View" })).not.toHaveAttribute(
    "title",
  );
  expect(screen.getByRole("button", { name: "Delete" })).not.toHaveAttribute(
    "title",
  );
});

test("shows the empty state with a create action when there are none", async () => {
  mockFetch.mockResolvedValue([evaluator("ev-2", "Voice warmth", "tts")]);

  const user = setupUser();
  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  expect(await screen.findByText("No evaluators yet")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Create evaluator" }));
  expect(screen.getByTestId("create-flow")).toBeInTheDocument();
});

test("re-reads the list after an evaluator is created", async () => {
  mockFetch.mockResolvedValue([]);
  const user = setupUser();
  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  await screen.findByText("No evaluators yet");
  await user.click(screen.getByRole("button", { name: "Create evaluator" }));
  await user.click(screen.getByTestId("create-flow"));

  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
});

test("deletes an evaluator after confirmation", async () => {
  mockFetch.mockResolvedValue([evaluator("ev-1", "Word accuracy", "stt")]);
  mockDelete.mockResolvedValue(undefined as never);

  const user = setupUser();
  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  await user.click(await screen.findByRole("button", { name: "Delete" }));
  // The row and the confirmation dialog both have a "Delete" button; the
  // dialog's is the one added last.
  const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
  await user.click(deleteButtons[deleteButtons.length - 1]);

  await waitFor(() =>
    expect(mockDelete).toHaveBeenCalledWith("ev-1", "test-token"),
  );
  await waitFor(() =>
    expect(screen.queryByText("Word accuracy")).not.toBeInTheDocument(),
  );
});

test("keeps the dialog open and says what failed when a delete fails", async () => {
  mockFetch.mockResolvedValue([evaluator("ev-1", "Word accuracy", "stt")]);
  mockDelete.mockRejectedValue(new Error("Evaluator is in use"));

  const user = setupUser();
  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  await user.click(await screen.findByRole("button", { name: "Delete" }));
  // The row and the confirmation dialog both have a "Delete" button; the
  // dialog's is the one added last.
  const deleteButtons = screen.getAllByRole("button", { name: "Delete" });
  await user.click(deleteButtons[deleteButtons.length - 1]);

  expect(await screen.findByText("Evaluator is in use")).toBeInTheDocument();
  expect(screen.getByText("Word accuracy")).toBeInTheDocument();
});

test("offers a retry when the list cannot be loaded", async () => {
  mockFetch.mockRejectedValueOnce(new Error("Network down"));
  mockFetch.mockResolvedValueOnce([evaluator("ev-1", "Word accuracy", "stt")]);

  const user = setupUser();
  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  expect(await screen.findByText("Network down")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Retry" }));
  expect(await screen.findByText("Word accuracy")).toBeInTheDocument();
});

test("lists every kind it is given", async () => {
  mockFetch.mockResolvedValue([
    evaluator("ev-1", "Reply correctness", "llm"),
    evaluator("ev-2", "Output correctness", "llm-general"),
    evaluator("ev-3", "Voice warmth", "tts"),
  ]);

  render(
    <PanelInTab
      evaluatorTypes={["llm", "llm-general"]}
      description="Judge replies"
    />,
  );

  expect(await screen.findByText("Reply correctness")).toBeInTheDocument();
  expect(screen.getByText("Output correctness")).toBeInTheDocument();
  expect(screen.queryByText("Voice warmth")).not.toBeInTheDocument();
});

test("narrows the list by the search box", async () => {
  mockFetch.mockResolvedValue([
    evaluator("ev-1", "Word accuracy", "stt"),
    evaluator("ev-2", "Number reading", "stt"),
  ]);

  const user = setupUser();
  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  await screen.findByText("Word accuracy");
  await user.type(screen.getByPlaceholderText("Search evaluators"), "number");

  expect(screen.queryByText("Word accuracy")).not.toBeInTheDocument();
  expect(screen.getByText("Number reading")).toBeInTheDocument();

  await user.clear(screen.getByPlaceholderText("Search evaluators"));
  await user.type(screen.getByPlaceholderText("Search evaluators"), "zzz");
  expect(
    screen.getByText("No evaluators match your search."),
  ).toBeInTheDocument();
});

test("draws the page header when it is the whole page", async () => {
  mockFetch.mockResolvedValue([evaluator("ev-1", "Word accuracy", "stt")]);
  const user = setupUser();

  render(
    <EvaluatorLibraryPanel
      evaluatorTypes={["stt"]}
      title="Evaluators"
      description="Score transcripts"
    />,
  );

  expect(
    await screen.findByRole("heading", { name: "Evaluators", level: 1 }),
  ).toBeInTheDocument();
  // Its own Create evaluator button opens the form.
  await user.click(screen.getByRole("button", { name: "Create evaluator" }));
  expect(screen.getByTestId("create-flow")).toBeInTheDocument();
});

// The same table the agent Evaluators tab draws: clicking it, or View, opens
// how the evaluator judges over the list, with a link to its own page.
test.each([
  ["the row itself", "Open Word accuracy"],
  ["View", "View"],
])(
  "opens the evaluator preview from %s, linking to the evaluator page",
  async (_where, buttonName) => {
    mockFetch.mockResolvedValue([evaluator("ev-1", "Word accuracy", "stt")]);
    const user = setupUser();

    render(
      <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
    );

    await user.click(await screen.findByRole("button", { name: buttonName }));

    expect(
      await screen.findByRole("heading", { name: "Word accuracy", level: 2 }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute(
      "href",
      "/evaluators/ev-1",
    );

    await user.click(screen.getByRole("button", { name: "Close preview" }));
    expect(
      screen.queryByRole("heading", { name: "Word accuracy", level: 2 }),
    ).not.toBeInTheDocument();
  },
);

test("every row offers Duplicate, and a finished copy re-reads the list", async () => {
  mockFetch.mockResolvedValue([
    evaluator("ev-1", "Word accuracy", "stt"),
    // Pre-built, so it cannot be deleted, but it can still be copied.
    { ...evaluator("ev-2", "Clarity", "stt"), is_protected: true },
  ]);
  const user = setupUser();

  render(
    <PanelInTab evaluatorTypes={["stt"]} description="Score transcripts" />,
  );

  expect(
    await screen.findByRole("button", { name: "Duplicate Clarity" }),
  ).toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Duplicate Word accuracy" }),
  );

  await waitFor(() => expect(mockFetch).toHaveBeenCalledTimes(2));
});

describe("deleting several evaluators at once", () => {
  const fetchMock = jest.fn();
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.NEXT_PUBLIC_BACKEND_URL = "http://backend";
    global.fetch = fetchMock as unknown as typeof fetch;
    fetchMock.mockReset();
    mockFetch.mockResolvedValue([
      evaluator("ev-1", "Word accuracy", "stt"),
      evaluator("ev-2", "Number reading", "stt"),
      evaluator("ev-3", "Number order", "stt"),
      { ...evaluator("ev-4", "Clarity", "stt"), is_protected: true },
    ]);
  });
  afterEach(() => {
    global.fetch = originalFetch;
  });

  const confirm = async (user: ReturnType<typeof setupUser>, heading: string) =>
    user.click(
      within(screen.getByText(heading).parentElement!).getByRole("button", {
        name: "Delete",
      }),
    );

  async function openPanel() {
    const user = setupUser();
    render(<PanelInTab evaluatorTypes={["stt"]} description="Score" />);
    await screen.findByText("Word accuracy");
    return user;
  }

  test("deletes the ticked ones in one call and drops their rows", async () => {
    fetchMock.mockResolvedValue({ ok: true, status: 200 });
    const user = await openPanel();
    await user.click(
      screen.getByRole("button", { name: "Select Word accuracy" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Select Number order" }),
    );
    await user.click(
      screen.getByRole("button", { name: "Delete selected (2)" }),
    );
    expect(
      screen.getByText(
        "Permanently deleting these 2 evaluators will remove them from everywhere they are used and cannot be undone.",
      ),
    ).toBeInTheDocument();
    await confirm(user, "Delete 2 evaluators");

    await waitFor(() =>
      expect(screen.queryByText("Word accuracy")).not.toBeInTheDocument(),
    );
    expect(screen.queryByText("Number order")).not.toBeInTheDocument();
    expect(screen.getByText("Number reading")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("http://backend/evaluators/bulk-delete");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual({ evaluator_ids: ["ev-1", "ev-3"] });
  });

  test("tick all covers only what the search shows, never a protected one", async () => {
    const user = await openPanel();
    const all = () =>
      screen.getByRole("button", { name: "Select all evaluators" });
    await user.click(all());
    // Four on screen, one of which cannot be deleted.
    expect(
      screen.getByRole("button", { name: "Delete selected (3)" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Select Clarity" }),
    ).toHaveAttribute("aria-disabled", "true");

    await user.type(screen.getByPlaceholderText("Search evaluators"), "number");
    expect(
      screen.getByRole("button", { name: "Delete selected (2)" }),
    ).toBeInTheDocument();
  });

  test("says on hover why an evaluator cannot be ticked", async () => {
    const user = await openPanel();
    await user.hover(screen.getByRole("button", { name: "Select Clarity" }));
    expect(
      await screen.findByText("This evaluator cannot be deleted"),
    ).toBeInTheDocument();
  });

  test.each([
    [
      500,
      "Could not delete these evaluators. Nothing was deleted. Please try again.",
    ],
    [
      404,
      "One of these evaluators no longer exists, so nothing was deleted. Reload the page and try again.",
    ],
  ])(
    "names the one ticked, and keeps it when the call fails with %s",
    async (status, message) => {
      fetchMock.mockResolvedValue({
        ok: false,
        status,
        json: async () => ({ detail: "Evaluator not found" }),
      });
      const user = await openPanel();
      await user.click(
        screen.getByRole("button", { name: "Select Word accuracy" }),
      );
      await user.click(
        screen.getByRole("button", { name: "Delete selected (1)" }),
      );
      expect(
        screen.getByText(
          'Permanently deleting "Word accuracy" will remove it from everywhere it is used and cannot be undone.',
        ),
      ).toBeInTheDocument();
      await confirm(user, "Delete evaluator");

      expect(await screen.findByRole("alert")).toHaveTextContent(message);
      expect(screen.getByText("Word accuracy")).toBeInTheDocument();
    },
  );
});
