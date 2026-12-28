import {
  cleanup,
  render,
  screen,
  setupUser,
  waitFor,
  within,
} from "@/test-utils";
import {
  AnnotationJobView,
  jobStatusLabel,
  jobStatusPillClass,
  type AnnotationJobMeta,
} from "../AnnotationJobView";
import { ITEM_PARAM, readUrlParam } from "../valueFilterUrl";
import { isTourActive, runTour } from "../../../lib/onboarding/engine";
import { act } from "@/test-utils";
import { reportError } from "../../../lib/reportError";

function setSearch(search: string) {
  window.history.replaceState(null, "", `/annotate-job/tok${search}`);
}

// jsdom doesn't implement scrollIntoView; the shared conversation renderer
// (TestDetailView, used by LlmItemPane) calls it to keep the latest message
// in view.
beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
});

jest.mock("../../../lib/onboarding/engine", () => ({
  runTour: jest.fn(),
  stopTour: jest.fn(),
  isTourActive: jest.fn(() => false),
}));

// The seen flag this browser stored before the backend kept it on the job.
const TOUR_SEEN_KEY = "calibrate:onboarding:v1:labelling-job:job-1";
const SEEN_AT = "2026-01-01 00:00:00";
// Only the tests about the intro start without having seen it.
let welcomeSeenAt: string | null = SEEN_AT;
beforeEach(() => {
  welcomeSeenAt = SEEN_AT;
  window.localStorage.removeItem(TOUR_SEEN_KEY);
});

const confettiMock = jest.fn();
jest.mock("../../../lib/reportError", () => ({ reportError: jest.fn() }));

jest.mock("canvas-confetti", () => ({
  __esModule: true,
  default: (...args: unknown[]) => confettiMock(...args),
}));

jest.mock("../../../lib/api", () => ({
  getBackendUrl: () => "https://backend.example.com",
}));

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  } as Response;
}

const evaluators = [
  {
    uuid: "ev-1",
    name: "Correctness",
    description: "Is the answer right",
    evaluator_type: "custom",
    output_type: "binary" as const,
  },
  {
    uuid: "ev-2",
    name: "Quality",
    description: "How good",
    evaluator_type: "custom",
    output_type: "rating" as const,
    scale_min: 1,
    scale_max: 5,
  },
];

const evaluatorsWithReasoning = (mode: "optional" | "required" | "hidden") =>
  evaluators.map((ev) => ({ ...ev, reasoning_mode: mode }));

const items = [
  {
    id: 1,
    uuid: "item-1",
    task_id: "task-1",
    payload: { name: "Item One", chat_history: [], agent_response: "hi" },
    created_at: "2024-01-01",
    deleted_at: null,
  },
  {
    id: 2,
    uuid: "item-2",
    task_id: "task-1",
    payload: { name: "Item Two", chat_history: [], agent_response: "bye" },
    created_at: "2024-01-02",
    deleted_at: null,
  },
];

function jobResponse(overrides: Record<string, unknown> = {}) {
  return {
    job: {
      uuid: "job-1",
      status: "pending",
      created_at: "2024-01-01",
      completed_at: null,
      is_public: false,
      view_token: null,
      welcome_seen_at: welcomeSeenAt,
    },
    annotator: { uuid: "ann-1", name: "Alice" },
    task: { uuid: "task-1", name: "My Task", type: "llm" },
    evaluators,
    items,
    annotations: [],
    read_only: false,
    ...overrides,
  };
}

// The progress bar above the questions. jsdom has no screen width, so the page
// is drawn at laptop width unless a test says it is a phone.
const progressBox = (tutorialId: string) =>
  within(
    document.querySelector(`[data-tutorial="${tutorialId}"]`) as HTMLElement,
  );
const aboveQuestions = () => progressBox("job-progress");

describe("jobStatusPillClass / jobStatusLabel", () => {
  it("maps every status to a pill class and label", () => {
    expect(jobStatusLabel("pending")).toBe("Pending");
    expect(jobStatusLabel("in_progress")).toBe("In progress");
    expect(jobStatusLabel("completed")).toBe("Completed");
    expect(jobStatusPillClass("pending")).toContain("gray");
    expect(jobStatusPillClass("in_progress")).toContain("yellow");
    expect(jobStatusPillClass("completed")).toContain("green");
  });
});

describe("AnnotationJobView", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("shows a loading state, then the job", async () => {
    let resolveFn: (v: Response) => void = () => {};
    fetchMock.mockReturnValue(
      new Promise((resolve) => {
        resolveFn = resolve;
      }),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    expect(screen.getByText("Loading")).toBeInTheDocument();
    resolveFn(jsonResponse(jobResponse()));
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "https://backend.example.com/public/annotation-jobs/tok",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("uses the viewer-token endpoint for public-readonly mode", async () => {
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public-readonly" />);
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "https://backend.example.com/public/annotation-jobs/view/tok",
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("says the link does not work, with no code on screen", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 404));
    render(<AnnotationJobView token="bad-tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("This link does not work")).toBeInTheDocument(),
    );
    expect(screen.queryByText("404")).not.toBeInTheDocument();
  });

  it("shows an error state for other non-ok statuses", async () => {
    fetchMock.mockResolvedValue(jsonResponse({}, 500));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Request failed (500)")).toBeInTheDocument(),
    );
  });

  it("shows an error state when fetch throws", async () => {
    fetchMock.mockRejectedValue(new Error("network down"));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("network down")).toBeInTheDocument(),
    );
  });

  it("does nothing when token is empty", () => {
    render(<AnnotationJobView token="" mode="public" />);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("calls onLoaded with the job meta once loaded", async () => {
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    const onLoaded = jest.fn();
    render(<AnnotationJobView token="tok" mode="public" onLoaded={onLoaded} />);
    await waitFor(() => expect(onLoaded).toHaveBeenCalled());
    const meta: AnnotationJobMeta = onLoaded.mock.calls[0][0];
    expect(meta.task).toEqual({ uuid: "task-1", name: "My Task", type: "llm" });
    expect(meta.annotator).toEqual({ uuid: "ann-1", name: "Alice" });
    expect(meta.jobStatus).toBe("pending");
    expect(meta.evaluators).toEqual([
      { uuid: "ev-1", name: "Correctness" },
      { uuid: "ev-2", name: "Quality" },
    ]);
    expect(meta.job).toEqual({
      uuid: "job-1",
      is_public: false,
      view_token: null,
    });
  });

  it("starts on the first incomplete item in write mode", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          annotations: [
            {
              uuid: "a1",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: "ev-1",
              value: { value: true },
              created_at: "",
              updated_at: "",
            },
            {
              uuid: "a2",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: "ev-2",
              value: { value: 3 },
              created_at: "",
              updated_at: "",
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );
    // item-1 has both evaluators saved, so it starts on item-2.
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
  });

  it("always starts on item 1 in admin / read-only mode even with incomplete items", async () => {
    fetchMock.mockResolvedValue(jsonResponse(jobResponse({ read_only: true })));
    render(<AnnotationJobView token="tok" mode="admin" fillViewport={false} />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );
    // Admin mode hides the top task header row.
    expect(screen.queryByText("My Task")).not.toBeInTheDocument();
  });

  it("navigates with Previous/Next and the sidebar item buttons", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled();

    const sidebarButtons = screen.getAllByLabelText(/^Item 2/);
    await user.click(sidebarButtons[0]);
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
  });

  it("keeps the address bar pointed at whichever item is open", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );
    expect(readUrlParam(ITEM_PARAM)).toBe("item-1");

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
    expect(readUrlParam(ITEM_PARAM)).toBe("item-2");
  });

  it("reopens the item named in the address bar on reload, in every mode", async () => {
    setSearch(`?${ITEM_PARAM}=item-2`);
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 2 of 2")).toBeInTheDocument(),
    );
  });

  it("falls back to the default start item when the address bar names one no longer in the job", async () => {
    setSearch(`?${ITEM_PARAM}=item-missing`);
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );
  });

  it("shows 'No items in this job.' when there are no items", async () => {
    fetchMock.mockResolvedValue(jsonResponse(jobResponse({ items: [] })));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("No items in this job.")).toBeInTheDocument(),
    );
  });

  it("shows a rating question's options by name alone only when the job hides the scores", async () => {
    const named = {
      ...evaluators[1],
      scale_min: 1,
      scale_max: 3,
      output_config: {
        scale: ["Not an emergency", "Unclear", "Emergency"].map((name, i) => ({
          value: i + 1,
          name,
        })),
      },
    };
    const optionNames = async (showRatingScores?: boolean) => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            job: { ...jobResponse().job, show_rating_scores: showRatingScores },
            evaluators: [named],
          }),
        ),
      );
      const view = render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByText("My Task");
      const names = screen
        .getAllByRole("button")
        .map((b) => b.textContent ?? "")
        .filter((t) => /emergency|Unclear/i.test(t));
      view.unmount();
      return names;
    };
    expect(await optionNames(false)).toEqual([
      "Not an emergency",
      "Unclear",
      "Emergency",
    ]);
    const withNumbers = ["1Not an emergency", "2Unclear", "3Emergency"];
    expect(await optionNames()).toEqual(withNumbers);
    expect(await optionNames(true)).toEqual(withNumbers);
  });

  it("disables Submit until every evaluator is answered, then submits and advances", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );

    const submitButton = () =>
      screen.getByRole("button", { name: "Submit & Next" });

    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: ["ev-1", "ev-2"], count: 2, status: "pending" }),
    );
    await user.click(submitButton());

    await waitFor(() =>
      expect(screen.getByText("Item 2 of 2")).toBeInTheDocument(),
    );
    const postCall = fetchMock.mock.calls[1];
    expect(postCall[0]).toBe(
      "https://backend.example.com/public/annotation-jobs/tok/annotations",
    );
    const body = JSON.parse(postCall[1].body);
    expect(body.item_id).toBe("item-1");
    expect(body.annotations).toEqual([
      { evaluator_id: "ev-1", value: { value: true } },
      { evaluator_id: "ev-2", value: { value: 3 } },
    ]);
  });

  it("includes reasoning in the submitted payload when provided", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(jobResponse({ items: [items[0]] })),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));
    await user.type(
      screen.getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements")[0],
      "Solid answer",
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: [], count: 1, status: "completed" }),
    );
    await user.click(screen.getByRole("button", { name: "Mark as complete" }));

    await waitFor(() => expect(confettiMock).toHaveBeenCalled());
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    const ev1 = body.annotations.find(
      (a: { evaluator_id: string }) => a.evaluator_id === "ev-1",
    );
    expect(ev1.value.reasoning).toBe("Solid answer");
  });

  it("shows the completed badge and does not refire confetti on later renders", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({ job: { ...jobResponse().job, status: "completed" } }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Completed")).toBeInTheDocument(),
    );
    // Job already loaded as completed (not a transition), so no confetti.
    expect(confettiMock).not.toHaveBeenCalled();
  });

  it("shows the save-failed error on a 400 save response", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(jobResponse({ items: [items[0]] })),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(jsonResponse({}, 400));
    await user.click(screen.getByRole("button", { name: "Mark as complete" }));

    await waitFor(() =>
      expect(screen.getByText("Save failed (400)")).toBeInTheDocument(),
    );
  });

  it("shows a generic save-failed error on other non-ok statuses", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(jobResponse({ items: [items[0]] })),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(jsonResponse({}, 500));
    await user.click(screen.getByRole("button", { name: "Mark as complete" }));

    await waitFor(() =>
      expect(screen.getByText("Save failed (500)")).toBeInTheDocument(),
    );
  });

  it("shows 'Update' for an already-saved item and re-saves it", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        jobResponse({
          items: [items[0]],
          annotations: [
            {
              uuid: "a1",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: "ev-1",
              value: { value: true },
              created_at: "",
              updated_at: "",
            },
            {
              uuid: "a2",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: "ev-2",
              value: { value: 4 },
              created_at: "",
              updated_at: "",
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Update" }),
      ).toBeInTheDocument(),
    );

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: [], count: 1, status: "pending" }),
    );
    await user.click(screen.getByRole("button", { name: "Update" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("shows 'Update', not 'Mark as complete', when an answer on the last finished item changes", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        jobResponse({
          items: [items[0]],
          annotations: [
            {
              uuid: "a1",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: "ev-1",
              value: { value: true },
              created_at: "",
              updated_at: "",
            },
            {
              uuid: "a2",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: "ev-2",
              value: { value: 4 },
              created_at: "",
              updated_at: "",
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Update" }),
      ).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "3" }));
    expect(screen.getByRole("button", { name: "Update" })).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Mark as complete" }),
    ).not.toBeInTheDocument();
  });

  it("only sends a changed item comment, not an unchanged one", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        jobResponse({
          items: [items[0]],
          annotations: [
            {
              uuid: "c1",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: null,
              value: { comment: "existing note" },
              created_at: "",
              updated_at: "",
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );
    expect(screen.getByText("existing note")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: [], count: 1, status: "pending" }),
    );
    await user.click(screen.getByRole("button", { name: "Mark as complete" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(
      body.annotations.some(
        (a: { evaluator_id: string | null }) => a.evaluator_id === null,
      ),
    ).toBe(false);
  });

  it("sends an item comment change alongside evaluator answers", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(
      jsonResponse(jobResponse({ items: [items[0]] })),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("My Task")).toBeInTheDocument(),
    );

    await user.type(
      screen.getByPlaceholderText("Add any notes about this item"),
      "A note",
    );
    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: [], count: 1, status: "pending" }),
    );
    await user.click(screen.getByRole("button", { name: "Mark as complete" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    const commentEntry = body.annotations.find(
      (a: { evaluator_id: string | null }) => a.evaluator_id === null,
    );
    expect(commentEntry.value.comment).toBe("A note");
  });

  it("renders read-only evaluator cards and item comment in admin mode", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          read_only: true,
          items: [items[0]],
          annotations: [
            {
              uuid: "a1",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: "ev-1",
              value: { value: true, reasoning: "great" },
              created_at: "",
              updated_at: "",
            },
            {
              uuid: "c1",
              job_id: "job-1",
              item_id: "item-1",
              evaluator_id: null,
              value: { comment: "admin note" },
              created_at: "",
              updated_at: "",
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="admin" fillViewport={false} />);
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    // Read mode: no write buttons, no Submit button rendered.
    expect(
      screen.queryByRole("button", { name: "Correct" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Submit & Next" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("admin note")).toBeInTheDocument();
  });

  it("hides the comments block in read-only mode when there is no comment", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(jobResponse({ read_only: true, items: [items[0]] })),
    );
    render(<AnnotationJobView token="tok" mode="admin" fillViewport={false} />);
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    expect(screen.queryByText("Comments")).not.toBeInTheDocument();
  });

  it("shows a message when a task has no evaluators", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(jobResponse({ evaluators: [], items: [items[0]] })),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(
        screen.getByText("No evaluators are attached to this task."),
      ).toBeInTheDocument(),
    );
  });

  it("shows an unsupported-evaluator-type message for unknown output types", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          evaluators: [
            {
              uuid: "ev-3",
              name: "Weird",
              description: null,
              evaluator_type: "custom",
              output_type: "text",
            },
          ],
          items: [items[0]],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(
        screen.getByText("Unsupported evaluator type (text)"),
      ).toBeInTheDocument(),
    );
  });

  it.each([
    ["public", 1],
    ["admin", 0],
    ["public-readonly", 0],
  ] as const)(
    "in %s mode draws %i divider between the columns",
    async (mode, dividers) => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      render(<AnnotationJobView token="tok" mode={mode} />);
      await waitFor(() =>
        expect(screen.getByText("Correctness")).toBeInTheDocument(),
      );
      expect(
        screen.queryAllByRole("separator", { name: "Resize the columns" }),
      ).toHaveLength(dividers);
    },
  );

  it("renders the STT pane side-by-side layout for stt tasks", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          task: { uuid: "task-1", name: "STT Task", type: "stt" },
          items: [
            {
              id: 1,
              uuid: "item-1",
              task_id: "task-1",
              payload: {
                reference_transcript: "hello world",
                predicted_transcript: "hello word",
              },
              created_at: "2024-01-01",
              deleted_at: null,
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("hello world")).toBeInTheDocument(),
    );
    expect(screen.getByText("hello word")).toBeInTheDocument();
  });

  it("renders the TTS item pane with text and an audio player", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          task: { uuid: "task-1", name: "TTS Task", type: "tts" },
          items: [
            {
              id: 1,
              uuid: "item-1",
              task_id: "task-1",
              payload: {
                name: "Clip 1",
                text: "hello world",
                audio_path: "https://example.com/a.wav",
              },
              created_at: "2024-01-01",
              deleted_at: null,
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("hello world")).toBeInTheDocument(),
    );
    expect(screen.getByText("Generated audio")).toBeInTheDocument();
    expect(screen.getByLabelText("Play")).toBeInTheDocument();
  });

  it("falls back to a raw JSON payload dump for unknown task types", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          task: { uuid: "task-1", name: "Mystery Task", type: "mystery" },
          items: [
            {
              id: 1,
              uuid: "item-1",
              task_id: "task-1",
              payload: { foo: "bar" },
              created_at: "2024-01-01",
              deleted_at: null,
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item payload")).toBeInTheDocument(),
    );
    expect(screen.getByText(/"foo": "bar"/)).toBeInTheDocument();
  });

  it("auto-submits an answered item when the annotator jumps to another item instead of clicking Submit", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: ["ev-1", "ev-2"], count: 2, status: "pending" }),
    );
    // Jump straight to item 2 via the index list, never touching Submit & Next.
    const item2Buttons = screen.getAllByLabelText(/^Item 2/);
    await user.click(item2Buttons[0]);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const body = JSON.parse(fetchMock.mock.calls[1][1].body);
    expect(body.item_id).toBe("item-1");
    expect(body.annotations).toEqual([
      { evaluator_id: "ev-1", value: { value: true } },
      { evaluator_id: "ev-2", value: { value: 3 } },
    ]);
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
  });

  it("also auto-submits when leaving via the Next button", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: ["ev-1", "ev-2"], count: 2, status: "pending" }),
    );
    await user.click(screen.getByRole("button", { name: "Next" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(JSON.parse(fetchMock.mock.calls[1][1].body).item_id).toBe("item-1");
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
  });

  it("warns before leaving a partially-answered item and stays on cancel", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    // Answer only one of the two evaluators, then try to move on.
    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText("Review incomplete")).toBeInTheDocument();
    // Still on item 1, nothing saved.
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Stay" }));
    expect(screen.queryByText("Review incomplete")).not.toBeInTheDocument();
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("leaves a partially-answered item without saving when confirmed", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "Next" }));
    await user.click(
      screen.getByRole("button", { name: "Leave without saving" }),
    );

    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
    // Still just the initial GET — the partial answer was never sent.
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("warns before leaving when only a comment was typed", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    await user.type(
      screen.getByPlaceholderText("Add any notes about this item"),
      "work in progress",
    );
    await user.click(screen.getByRole("button", { name: "Next" }));

    expect(screen.getByText("Review incomplete")).toBeInTheDocument();
  });

  it("does not re-save an already-submitted item when navigating away", async () => {
    const user = setupUser();
    const ann = (item: string, ev: string, value: unknown) => ({
      uuid: `${item}-${ev}`,
      job_id: "job-1",
      item_id: item,
      evaluator_id: ev,
      value: { value },
      created_at: "",
      updated_at: "",
    });
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        jobResponse({
          annotations: [
            ann("item-1", "ev-1", true),
            ann("item-1", "ev-2", 3),
            ann("item-2", "ev-1", true),
            ann("item-2", "ev-2", 4),
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  describe("editing and removing saved answers", () => {
    const ann = (item: string, ev: string, value: unknown) => ({
      uuid: `${item}-${ev}`,
      job_id: "job-1",
      item_id: item,
      evaluator_id: ev,
      value: { value },
      created_at: "",
      updated_at: "",
    });
    // item-1 saved as Correct / 3; item-2 untouched.
    const savedItemOne = [
      ann("item-1", "ev-1", true),
      ann("item-1", "ev-2", 3),
    ];
    const postBody = () =>
      JSON.parse(fetchMock.mock.calls[fetchMock.mock.calls.length - 1][1].body);

    async function renderJob(overrides: Record<string, unknown> = {}) {
      setSearch(`?${ITEM_PARAM}=item-1`);
      fetchMock.mockResolvedValueOnce(
        jsonResponse(jobResponse({ annotations: savedItemOne, ...overrides })),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
    }
    afterEach(() => setSearch(""));

    it("stays on the item after Update and keeps it finished when an optional answer is removed", async () => {
      const user = setupUser();
      await renderJob({
        evaluators: [evaluators[0], { ...evaluators[1], is_optional: true }],
      });

      await user.click(screen.getByRole("button", { name: "3" }));
      // Not saved yet, so the item reads as started rather than finished.
      expect(
        screen.getAllByRole("button", { name: "Item 1 (in progress)" }).length,
      ).toBeGreaterThan(0);

      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: [], count: 1, status: "in_progress" }),
      );
      await user.click(screen.getByRole("button", { name: "Update" }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));

      await waitFor(() =>
        expect(
          screen.getAllByRole("button", { name: "Item 1 (completed)" }).length,
        ).toBeGreaterThan(0),
      );
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    });

    it("sends a null value for a removed saved answer and unmarks the item", async () => {
      const user = setupUser();
      await renderJob();
      expect(
        screen.getAllByRole("button", { name: "Item 1 (completed)" }).length,
      ).toBeGreaterThan(0);

      await user.click(screen.getByRole("button", { name: "Correct" }));
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: [], count: 1, status: "in_progress" }),
      );
      await user.click(screen.getByRole("button", { name: "Update" }));

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(postBody().annotations).toEqual([
        { evaluator_id: "ev-1", value: null },
        { evaluator_id: "ev-2", value: { value: 3 } },
      ]);
      await waitFor(() =>
        expect(
          screen.queryByRole("button", { name: "Item 1 (completed)" }),
        ).not.toBeInTheDocument(),
      );
      // The rating is still answered, so the item reads as started.
      expect(
        screen.getAllByRole("button", { name: "Item 1 (in progress)" }).length,
      ).toBeGreaterThan(0);
    });

    it("marks an item in progress once one of its answers is picked", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
      expect(
        screen.queryByRole("button", { name: "Item 1 (in progress)" }),
      ).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Correct" }));

      const started = screen.getAllByRole("button", {
        name: "Item 1 (in progress)",
      });
      await user.hover(started[0]);
      // The hover text names only the state, not the item again.
      expect(await screen.findByText("In progress")).toBeInTheDocument();
      expect(
        screen.queryByText("Item 1 (in progress)"),
      ).not.toBeInTheDocument();
    });

    it("asks before discarding a removed answer and puts it back on Discard", async () => {
      const user = setupUser();
      await renderJob();
      await user.click(screen.getByRole("button", { name: "Correct" }));
      await user.click(screen.getByRole("button", { name: "Next" }));

      expect(screen.getByText("Discard your changes?")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Discard changes" }));

      expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      // Back to what was saved, so item 1 is finished again.
      expect(
        screen.getAllByRole("button", { name: "Item 1 (completed)" }).length,
      ).toBeGreaterThan(0);
    });

    it("does not ask for reasoning on answers put back by Discard", async () => {
      const user = setupUser();
      await renderJob({ evaluators: evaluatorsWithReasoning("required") });
      await user.click(screen.getByRole("button", { name: "5" }));
      await user.click(screen.getByRole("button", { name: "Next" }));
      await user.click(screen.getByRole("button", { name: "Discard changes" }));
      await user.click(screen.getByRole("button", { name: "Previous" }));
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();

      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: [], count: 2, status: "in_progress" }),
      );
      await user.click(screen.getByRole("button", { name: "Update" }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(postBody().annotations).toContainEqual({
        evaluator_id: "ev-2",
        value: { value: 3 },
      });
    });

    it("keeps a changed answer on Stay and saves it only on Update", async () => {
      const user = setupUser();
      await renderJob();
      await user.click(screen.getByRole("button", { name: "5" }));
      await user.click(screen.getByRole("button", { name: "Next" }));

      expect(screen.getByText("Discard your changes?")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Stay" }));
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);

      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: [], count: 2, status: "in_progress" }),
      );
      await user.click(screen.getByRole("button", { name: "Update" }));
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(postBody().annotations).toContainEqual({
        evaluator_id: "ev-2",
        value: { value: 5 },
      });
    });

    it("drops the Completed pill when a save reopens a completed job", async () => {
      const user = setupUser();
      await renderJob({
        job: { ...jobResponse().job, status: "completed" },
        annotations: [
          ...savedItemOne,
          ann("item-2", "ev-1", true),
          ann("item-2", "ev-2", 4),
        ],
      });
      expect(screen.getByText("Completed")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Correct" }));
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: [], count: 1, status: "in_progress" }),
      );
      await user.click(screen.getByRole("button", { name: "Update" }));

      await waitFor(() =>
        expect(screen.queryByText("Completed")).not.toBeInTheDocument(),
      );
    });

    it("treats a saved answer with no value as unanswered", async () => {
      await renderJob({
        annotations: [ann("item-1", "ev-1", null), ann("item-1", "ev-2", 3)],
      });
      expect(
        screen.queryByRole("button", { name: "Item 1 (completed)" }),
      ).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Update" })).toBeEnabled();
      expect(screen.getByText("1 of 2 answered")).toBeInTheDocument();
    });
  });

  it("keeps the annotator on the item and shows an error if the auto-save fails", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Correct" }));
    await user.click(screen.getByRole("button", { name: "3" }));

    fetchMock.mockResolvedValueOnce(jsonResponse({}, 500));
    await user.click(screen.getByRole("button", { name: "Next" }));

    await waitFor(() =>
      expect(screen.getByText("Save failed (500)")).toBeInTheDocument(),
    );
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
  });

  describe("admin value filter", () => {
    const ann = (item: string, ev: string, value: unknown) => ({
      uuid: `${item}-${ev}`,
      job_id: "job-1",
      item_id: item,
      evaluator_id: ev,
      value: { value },
      created_at: "",
      updated_at: "",
    });

    // item-1: Correct / 3, item-2: Wrong / 5.
    const annotations = [
      ann("item-1", "ev-1", true),
      ann("item-1", "ev-2", 3),
      ann("item-2", "ev-1", false),
      ann("item-2", "ev-2", 5),
    ];

    const renderAdmin = async (
      overrides: Record<string, unknown> = {},
      itemCount = 2,
    ) => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({ read_only: true, annotations, ...overrides }),
        ),
      );
      const user = setupUser();
      render(
        <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
      );
      await waitFor(() =>
        expect(screen.getByText(`Item 1 of ${itemCount}`)).toBeInTheDocument(),
      );
      return user;
    };

    // Open the filter bar's panel, pick an evaluator, then tick one value.
    const addFilter = async (
      user: ReturnType<typeof setupUser>,
      evaluatorName: string,
      valueLabel: string,
    ) => {
      await user.click(screen.getByRole("button", { name: "+ Add filter" }));
      // The row in the panel reads "<name> ›".
      await user.click(
        screen.getByRole("button", { name: `${evaluatorName} ›` }),
      );
      await user.click(screen.getByRole("button", { name: valueLabel }));
    };

    const queryAddFilter = () =>
      screen.queryByRole("button", { name: "+ Add filter" });

    it("does not show the filter in the annotator view", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
      expect(queryAddFilter()).not.toBeInTheDocument();
    });

    it("does not show the filter before anything has been labelled", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(jobResponse({ read_only: true, annotations: [] })),
      );
      render(
        <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
      );
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
      expect(queryAddFilter()).not.toBeInTheDocument();
    });

    it("does not show the filter on the shared read-only link", async () => {
      // That viewer sees the job as it was labelled, with no controls of
      // their own — the filter belongs to whoever owns the task.
      fetchMock.mockResolvedValue(
        jsonResponse(jobResponse({ read_only: true, annotations })),
      );
      render(
        <AnnotationJobView
          token="tok"
          mode="public-readonly"
          fillViewport={false}
        />,
      );
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
      expect(queryAddFilter()).not.toBeInTheDocument();
    });

    it("narrows the item strip to items scored a picked rating", async () => {
      const user = await renderAdmin();
      await addFilter(user, "Quality", "5");

      expect(
        screen.getByRole("button", { name: "Quality is 5" }),
      ).toBeInTheDocument();
      expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
      // Only item-2 matched, and it keeps its original number.
      expect(screen.getAllByLabelText(/^Item 2/)).toHaveLength(1);
      expect(screen.queryByLabelText(/^Item 1/)).not.toBeInTheDocument();
      expect(screen.getByText("Item Two")).toBeInTheDocument();
    });

    it("narrows the item strip on a binary evaluator's verdict", async () => {
      const user = await renderAdmin();
      await addFilter(user, "Correctness", "Wrong");

      expect(
        screen.getByRole("button", { name: "Correctness is Wrong" }),
      ).toBeInTheDocument();
      expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
      expect(screen.getAllByLabelText(/^Item 2/)).toHaveLength(1);
    });

    it("keeps only the items matching every filter when two are on", async () => {
      // item-3 is the only one that is both Correct and scored 5.
      const thirdItem = {
        id: 3,
        uuid: "item-3",
        task_id: "task-1",
        payload: { name: "Item Three", chat_history: [], agent_response: "yo" },
        created_at: "2024-01-03",
        deleted_at: null,
      };
      const user = await renderAdmin(
        {
          items: [...items, thirdItem],
          annotations: [
            ...annotations,
            ann("item-3", "ev-1", true),
            ann("item-3", "ev-2", 5),
          ],
        },
        3,
      );

      await addFilter(user, "Correctness", "Correct");
      // Correct alone still leaves item-1 and item-3.
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();

      await addFilter(user, "Quality", "5");
      expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
      expect(screen.getByText("Item Three")).toBeInTheDocument();
      expect(screen.getAllByLabelText(/^Item 3/)).toHaveLength(1);
      expect(screen.queryByLabelText(/^Item 1/)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/^Item 2/)).not.toBeInTheDocument();
    });

    it("says nothing matches when no item has the picked value", async () => {
      const user = await renderAdmin();
      await addFilter(user, "Quality", "4");

      expect(
        screen.getByText("No items match this filter."),
      ).toBeInTheDocument();
      expect(screen.getByText("Item 0 of 0")).toBeInTheDocument();
    });

    it("restores the full list when the filter tag is removed", async () => {
      const user = await renderAdmin();
      await addFilter(user, "Quality", "5");
      expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();

      await user.click(
        screen.getByRole("button", { name: "Remove Quality is 5" }),
      );
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
      expect(screen.getAllByLabelText(/^Item 1/)).toHaveLength(1);
      expect(screen.getByText("Item One")).toBeInTheDocument();
    });

    it("shows Clear all only once two filters are on and drops both", async () => {
      const user = await renderAdmin();
      await addFilter(user, "Correctness", "Wrong");
      expect(
        screen.queryByRole("button", { name: "Clear all" }),
      ).not.toBeInTheDocument();

      await addFilter(user, "Quality", "5");
      await user.click(screen.getByRole("button", { name: "Clear all" }));

      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
      expect(
        screen.queryByText("Correctness is Wrong"),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Quality is 5")).not.toBeInTheDocument();
    });
  });

  describe("reporting the items on screen", () => {
    // The filter row is the only thing that draws this strip. Its own class
    // list is what tells it apart from the rows around it.
    const filterStrips = () =>
      document.querySelectorAll("div.py-2\\.5.flex-wrap");

    const ann = (item: string, ev: string, value: unknown) => ({
      uuid: `${item}-${ev}`,
      job_id: "job-1",
      item_id: item,
      evaluator_id: ev,
      value: { value },
      created_at: "",
      updated_at: "",
    });

    it("reports every item when nothing is filtered out", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const onVisibleItemsChange = jest.fn();
      render(
        <AnnotationJobView
          token="tok"
          mode="public"
          onVisibleItemsChange={onVisibleItemsChange}
        />,
      );
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
      expect(
        onVisibleItemsChange.mock.calls
          .at(-1)![0]
          .map((it: { uuid: string }) => it.uuid),
      ).toEqual(["item-1", "item-2"]);
    });

    it("reports the narrowed list when a filter is applied", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            read_only: true,
            annotations: [ann("item-1", "ev-2", 3), ann("item-2", "ev-2", 5)],
          }),
        ),
      );
      const onVisibleItemsChange = jest.fn();
      const user = setupUser();
      render(
        <AnnotationJobView
          token="tok"
          mode="admin"
          fillViewport={false}
          onVisibleItemsChange={onVisibleItemsChange}
        />,
      );
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "+ Add filter" }));
      await user.click(screen.getByRole("button", { name: "Quality ›" }));
      await user.click(screen.getByRole("button", { name: "5" }));

      expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
      expect(
        onVisibleItemsChange.mock.calls
          .at(-1)![0]
          .map((it: { uuid: string }) => it.uuid),
      ).toEqual(["item-2"]);
    });

    it("draws no filter strip in the annotator view", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      render(
        <AnnotationJobView
          token="tok"
          mode="public"
          onVisibleItemsChange={jest.fn()}
        />,
      );
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
      expect(filterStrips()).toHaveLength(0);
    });
  });

  describe("optional evaluators", () => {
    // ev-2 (the rating) is optional here; ev-1 stays required.
    const withOptionalRating = (overrides: Record<string, unknown> = {}) =>
      jobResponse({
        evaluators: [evaluators[0], { ...evaluators[1], is_optional: true }],
        items: [items[0]],
        ...overrides,
      });

    it("submits with the optional evaluator left blank and omits it from the request", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(jsonResponse(withOptionalRating()));
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );
      expect(screen.getByText("Optional")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Correct" }));
      const submitButton = screen.getByRole("button", {
        name: "Mark as complete",
      });
      expect(submitButton).toBeEnabled();

      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: ["ev-1"], count: 1, status: "pending" }),
      );
      await user.click(submitButton);
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      const body = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(body.annotations).toEqual([
        { evaluator_id: "ev-1", value: { value: true } },
      ]);
    });

    it("still blocks submitting while a required evaluator is blank", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(jsonResponse(withOptionalRating()));
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );

      // Answering only the optional one does not unblock it.
      await user.click(screen.getByRole("button", { name: "3" }));
      fetchMock.mockClear();
      await user.click(
        screen.getByRole("button", { name: "Mark as complete" }),
      );
      expect(fetchMock).not.toHaveBeenCalled();
      expect(
        screen.getByText("This question needs an answer"),
      ).toBeInTheDocument();
    });

    it("shows a skipped optional evaluator in the admin view, without Not answered while a required one is blank", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(withOptionalRating({ read_only: true })),
      );
      render(
        <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
      );
      await waitFor(() =>
        expect(screen.getByText("Correctness")).toBeInTheDocument(),
      );
      expect(screen.getByText("Quality")).toBeInTheDocument();
      expect(screen.queryByText("Not answered")).not.toBeInTheDocument();
    });

    it("says Not answered on a skipped optional evaluator once the required one is answered", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          withOptionalRating({
            read_only: true,
            annotations: [
              {
                item_id: items[0].uuid,
                evaluator_id: "ev-1",
                value: { value: true },
              },
            ],
          }),
        ),
      );
      render(
        <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
      );
      await waitFor(() =>
        expect(screen.getByText("Quality")).toBeInTheDocument(),
      );
      expect(screen.getAllByText("Not answered")).toHaveLength(1);
    });

    it("still shows an optional evaluator the annotator did answer", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          withOptionalRating({
            read_only: true,
            annotations: [
              {
                item_id: items[0].uuid,
                evaluator_id: "ev-2",
                value: { value: 3 },
              },
            ],
          }),
        ),
      );
      render(
        <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
      );
      await waitFor(() =>
        expect(screen.getByText("Correctness")).toBeInTheDocument(),
      );
      expect(screen.getByText("Quality")).toBeInTheDocument();
      expect(screen.queryByText("Not answered")).not.toBeInTheDocument();
    });

    it("asks before leaving an optional answer added to a row that was already submitted", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          withOptionalRating({
            items,
            annotations: [
              {
                item_id: items[0].uuid,
                evaluator_id: "ev-1",
                value: { value: true },
              },
            ],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );

      // Item 1 is already saved with only its required evaluator answered,
      // so the view opens on item 2. Go back to item 1, answer the optional
      // evaluator there, and move on: the annotator is asked, so the new
      // answer is never dropped without them knowing.
      await user.click(screen.getAllByLabelText(/^Item 1/)[0]);
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );
      await user.click(screen.getByRole("button", { name: "3" }));
      await user.click(screen.getAllByLabelText(/^Item 2/)[0]);

      expect(screen.getByText("Discard your changes?")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it("does not mark rows finished before anything is saved when every evaluator is optional", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            evaluators: evaluators.map((ev) => ({
              ...ev,
              is_optional: true,
            })),
            items: [items[0]],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );
      // "Update" is the label for a row already saved. Nothing is saved yet.
      expect(
        screen.queryByRole("button", { name: "Update" }),
      ).not.toBeInTheDocument();
    });

    it("moves to the next item without saving when nothing was answered", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          jobResponse({
            evaluators: evaluators.map((ev) => ({ ...ev, is_optional: true })),
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "Submit & Next" }));

      expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });

  describe("comments and reasoning job settings", () => {
    const singleItemJob = (job: Record<string, unknown> = {}) =>
      jobResponse({
        items: [items[0]],
        job: { ...jobResponse().job, ...job },
      });
    const singleItemJobWithReasoning = (
      mode: "optional" | "required" | "hidden",
    ) =>
      jobResponse({
        items: [items[0]],
        evaluators: evaluatorsWithReasoning(mode),
      });

    it("keeps the comments box and asks for an optional reason only once answered when both settings are absent", async () => {
      fetchMock.mockResolvedValue(jsonResponse(singleItemJob()));
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );
      expect(
        screen.getByPlaceholderText("Add any notes about this item"),
      ).toBeInTheDocument();
      expect(
        screen.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
      ).not.toBeInTheDocument();
      await setupUser().click(screen.getByRole("button", { name: "Correct" }));
      expect(screen.getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements")).toHaveLength(
        1,
      );
    });

    it("hides the comments box when the job has comments switched off", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(singleItemJob({ comments_enabled: false })),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );
      expect(
        screen.queryByPlaceholderText("Add any notes about this item"),
      ).not.toBeInTheDocument();
      expect(screen.queryByText("Comments (optional)")).not.toBeInTheDocument();
      // The reasons are untouched by this setting.
      await setupUser().click(screen.getByRole("button", { name: "Correct" }));
      expect(
        screen.getByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
      ).toBeInTheDocument();
    });

    it("keeps the comments box when the job explicitly switches comments on", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(singleItemJob({ comments_enabled: true })),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );
      expect(
        screen.getByPlaceholderText("Add any notes about this item"),
      ).toBeInTheDocument();
    });

    it("hides the reasoning box on labels that hide reasoning", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(singleItemJobWithReasoning("hidden")),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );
      expect(
        screen.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
      ).not.toBeInTheDocument();
      // The comments box is untouched by this setting.
      expect(
        screen.getByPlaceholderText("Add any notes about this item"),
      ).toBeInTheDocument();
    });

    it("marks a reasoning box as required once its label is answered", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValue(
        jsonResponse(singleItemJobWithReasoning("required")),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );
      expect(
        screen.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Correct" }));
      expect(screen.getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements")).toHaveLength(
        1,
      );
      expect(
        screen.queryByText("Reasoning (optional)"),
      ).not.toBeInTheDocument();
    });

    it("marks each empty reasoning box instead of only warning at the top", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(
        jsonResponse(singleItemJobWithReasoning("required")),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "Correct" }));
      await user.click(screen.getByRole("button", { name: "3" }));
      await user.click(
        screen.getByRole("button", { name: "Mark as complete" }),
      );

      // Both boxes are marked, and nothing was sent.
      expect(
        screen.getAllByText("Add your reasoning for this score"),
      ).toHaveLength(2);
      screen
        .getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements")
        .forEach((box) => expect(box.className).toContain("border-red-500"));
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // Typing in one clears its own mark and leaves the other marked.
      const boxes = screen.getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements");
      await user.type(boxes[0], "It is right");
      expect(
        screen.getAllByText("Add your reasoning for this score"),
      ).toHaveLength(1);
      expect(boxes[0].className).not.toContain("border-red-500");

      // Still refused while the second one is empty.
      await user.click(
        screen.getByRole("button", { name: "Mark as complete" }),
      );
      expect(fetchMock).toHaveBeenCalledTimes(1);

      await user.type(
        screen.getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements")[1],
        "Reads well",
      );
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: ["ev-1", "ev-2"], count: 2, status: "pending" }),
      );
      await user.click(
        screen.getByRole("button", { name: "Mark as complete" }),
      );

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(
        screen.queryByText("Add your reasoning for this score"),
      ).not.toBeInTheDocument();
      const body = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(body.annotations).toEqual([
        {
          evaluator_id: "ev-1",
          value: { value: true, reasoning: "It is right" },
        },
        { evaluator_id: "ev-2", value: { value: 3, reasoning: "Reads well" } },
      ]);
    });

    it("offers to leave without saving when reasoning is missing", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          jobResponse({ evaluators: evaluatorsWithReasoning("required") }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "Correct" }));
      await user.click(screen.getByRole("button", { name: "3" }));
      await user.click(screen.getByRole("button", { name: "Next" }));

      // The annotator is not trapped: they are told why and can move on.
      expect(
        screen.getByText(
          "This item cannot be saved yet because some labels still need reasoning. If you leave, your answers will not be saved.",
        ),
      ).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      await user.click(
        screen.getByRole("button", { name: "Leave without saving" }),
      );
      expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
    });

    it("does not demand reasoning for a label that arrived already answered", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          jobResponse({
            items: [items[0]],
            evaluators: evaluatorsWithReasoning("required"),
            annotations: [
              {
                uuid: "a-1",
                job_id: "job-1",
                item_id: "item-1",
                evaluator_id: "ev-1",
                value: { value: true },
                created_at: "2024-01-01T00:00:00Z",
                updated_at: "2024-01-01T00:00:00Z",
              },
            ],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );

      // The annotator answers the remaining label and explains only that one.
      await user.click(screen.getByRole("button", { name: "3" }));
      await user.type(
        screen.getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements")[1],
        "Reads well",
      );
      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: ["ev-1", "ev-2"], count: 2, status: "pending" }),
      );
      await user.click(
        screen.getByRole("button", { name: "Mark as complete" }),
      );

      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      expect(
        screen.queryByText("Add your reasoning for this score"),
      ).not.toBeInTheDocument();
    });

    it("skips a blank optional evaluator instead of demanding reasoning for it", async () => {
      const user = setupUser();
      fetchMock.mockResolvedValueOnce(
        jsonResponse(
          jobResponse({
            evaluators: [
              { ...evaluators[0], reasoning_mode: "required" },
              {
                ...evaluators[1],
                is_optional: true,
                reasoning_mode: "required",
              },
            ],
            items: [items[0]],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await waitFor(() =>
        expect(screen.getByText("My Task")).toBeInTheDocument(),
      );

      await user.click(screen.getByRole("button", { name: "Correct" }));
      await user.type(
        screen.getAllByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements")[0],
        "Because",
      );

      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: ["ev-1"], count: 1, status: "pending" }),
      );
      await user.click(
        screen.getByRole("button", { name: "Mark as complete" }),
      );
      await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      const body = JSON.parse(fetchMock.mock.calls[1][1].body);
      expect(body.annotations).toEqual([
        { evaluator_id: "ev-1", value: { value: true, reasoning: "Because" } },
      ]);
    });

    it("still shows saved reasoning in the read-only view when reasoning is hidden", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            read_only: true,
            items: [items[0]],
            evaluators: evaluatorsWithReasoning("hidden"),
            annotations: [
              {
                uuid: "a1",
                job_id: "job-1",
                item_id: "item-1",
                evaluator_id: "ev-1",
                value: { value: true, reasoning: "written earlier" },
                created_at: "",
                updated_at: "",
              },
            ],
          }),
        ),
      );
      render(
        <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
      );
      await waitFor(() =>
        expect(screen.getByText("Correctness")).toBeInTheDocument(),
      );
      expect(
        screen.getByRole("button", { name: "See reasoning" }),
      ).toBeInTheDocument();
    });

    describe("a different reasoning setting on each label", () => {
      const REASONING_ERROR = "Add your reasoning for this score";
      const cardOf = (name: string) =>
        within(screen.getByText(name).closest(".p-3") as HTMLElement);
      const saveButton = () =>
        screen.getByRole("button", { name: /Mark as complete|Update/ });

      async function renderLabels(overrides: Record<string, unknown>) {
        fetchMock.mockResolvedValueOnce(
          jsonResponse(jobResponse({ items: [items[0]], ...overrides })),
        );
        render(<AnnotationJobView token="tok" mode="public" />);
        await waitFor(() =>
          expect(screen.getByText("My Task")).toBeInTheDocument(),
        );
      }

      const annotation = (ev: string, value: unknown, reasoning?: string) => ({
        uuid: `a-${ev}`,
        job_id: "job-1",
        item_id: "item-1",
        evaluator_id: ev,
        value: { value, ...(reasoning ? { reasoning } : {}) },
        created_at: "",
        updated_at: "",
      });

      it("shows each label its own box and refuses a save only for the required one", async () => {
        const user = setupUser();
        await renderLabels({
          evaluators: [
            { ...evaluators[0], reasoning_mode: "required" },
            { ...evaluators[1], reasoning_mode: "optional" },
            {
              ...evaluators[1],
              uuid: "ev-3",
              name: "Tone",
              scale_min: 6,
              scale_max: 8,
              reasoning_mode: "hidden",
            },
          ],
        });

        const required = cardOf("Correctness");
        const optional = cardOf("Quality");
        const hidden = cardOf("Tone");
        expect(
          required.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
        ).not.toBeInTheDocument();
        expect(
          optional.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
        ).not.toBeInTheDocument();
        expect(hidden.queryByText(/^Reasoning/)).not.toBeInTheDocument();
        expect(
          hidden.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
        ).not.toBeInTheDocument();

        await user.click(required.getByRole("button", { name: "Correct" }));
        await user.click(optional.getByRole("button", { name: "3" }));
        await user.click(hidden.getByRole("button", { name: "7" }));
        await user.click(saveButton());

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(required.getByText(REASONING_ERROR)).toBeInTheDocument();
        expect(optional.queryByText(REASONING_ERROR)).not.toBeInTheDocument();
        expect(hidden.queryByText(REASONING_ERROR)).not.toBeInTheDocument();

        await user.type(
          required.getByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
          "It is right",
        );
        fetchMock.mockResolvedValueOnce(
          jsonResponse({ saved: [], count: 3, status: "pending" }),
        );
        await user.click(saveButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(JSON.parse(fetchMock.mock.calls[1][1].body).annotations).toEqual(
          [
            {
              evaluator_id: "ev-1",
              value: { value: true, reasoning: "It is right" },
            },
            { evaluator_id: "ev-2", value: { value: 3 } },
            { evaluator_id: "ev-3", value: { value: 7 } },
          ],
        );
      });

      it("does not ask for reasoning on an uploaded label unticked and ticked again", async () => {
        const user = setupUser();
        await renderLabels({
          evaluators: evaluatorsWithReasoning("required"),
          annotations: [annotation("ev-1", true), annotation("ev-2", 3)],
        });

        const correct = cardOf("Correctness").getByRole("button", {
          name: "Correct",
        });
        await user.click(correct);
        await user.click(correct);

        fetchMock.mockResolvedValueOnce(
          jsonResponse({ saved: [], count: 2, status: "pending" }),
        );
        await user.click(saveButton());

        await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
        expect(screen.queryByText(REASONING_ERROR)).not.toBeInTheDocument();
      });

      it("refuses a save when saved reasoning on a required label is cleared", async () => {
        const user = setupUser();
        await renderLabels({
          evaluators: evaluatorsWithReasoning("required"),
          annotations: [
            annotation("ev-1", true, "Written earlier"),
            annotation("ev-2", 3, "Also earlier"),
          ],
        });

        await user.clear(
          cardOf("Correctness").getByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
        );
        await user.click(saveButton());

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(
          cardOf("Correctness").getByText(REASONING_ERROR),
        ).toBeInTheDocument();
      });

      it("refuses a save when the score of an uploaded label with no reasoning changes", async () => {
        const user = setupUser();
        await renderLabels({
          evaluators: evaluatorsWithReasoning("required"),
          annotations: [annotation("ev-1", true), annotation("ev-2", 3)],
        });

        await user.click(cardOf("Quality").getByRole("button", { name: "5" }));
        await user.click(saveButton());

        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(
          cardOf("Quality").getByText(REASONING_ERROR),
        ).toBeInTheDocument();
        expect(
          cardOf("Correctness").queryByText(REASONING_ERROR),
        ).not.toBeInTheDocument();
      });

      it("drops the reasoning error when the uploaded score is put back", async () => {
        const user = setupUser();
        await renderLabels({
          evaluators: evaluatorsWithReasoning("required"),
          annotations: [annotation("ev-1", true), annotation("ev-2", 3)],
        });

        await user.click(cardOf("Quality").getByRole("button", { name: "5" }));
        await user.click(saveButton());
        expect(
          cardOf("Quality").getByText(REASONING_ERROR),
        ).toBeInTheDocument();

        await user.click(cardOf("Quality").getByRole("button", { name: "3" }));

        expect(
          cardOf("Quality").queryByText(REASONING_ERROR),
        ).not.toBeInTheDocument();
      });
    });
  });

  it("shows the item description when the payload has one", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          items: [
            {
              ...items[0],
              payload: { ...items[0].payload, description: "Some context" },
            },
          ],
        }),
      ),
    );
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    const heading = await screen.findByRole("button", { name: "View more details" });
    expect(screen.queryByText("Some context")).not.toBeInTheDocument();
    await user.click(heading);
    expect(screen.getByText("Some context")).toBeInTheDocument();
  });

  it("shows the item's metadata when it carries some", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          items: [
            {
              ...items[0],
              metadata: [
                { key: "source", value: "support-chat" },
                { key: "language", value: "hindi" },
              ],
            },
          ],
        }),
      ),
    );
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await user.click(
      await screen.findByRole("button", { name: "View more details" }),
    );
    expect(screen.getByText("source")).toBeInTheDocument();
    expect(screen.getByText("support-chat")).toBeInTheDocument();
    expect(screen.getByText("language")).toBeInTheDocument();
    expect(screen.getByText("hindi")).toBeInTheDocument();
  });

  it.each([
    ["an empty list", { ...items[0], metadata: [] }],
    ["no metadata field", items[0]],
  ])("shows no metadata heading for an item with %s", async (_label, item) => {
    fetchMock.mockResolvedValue(jsonResponse(jobResponse({ items: [item] })));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Item One")).toBeInTheDocument(),
    );
    expect(screen.queryByText("Metadata")).not.toBeInTheDocument();
  });
});

describe("AnnotationJobView expected tool calls", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("shows the expected tool call's name and arguments", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          items: [
            {
              ...items[0],
              is_tool_call: true,
              payload: {
                ...items[0].payload,
                expected_tool_calls: [
                  {
                    tool: "book_appointment",
                    arguments: {
                      city: { match_type: "exact", value: "Bengaluru" },
                    },
                  },
                ],
              },
            },
          ],
        }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Expected answer")).toBeInTheDocument(),
    );
    expect(screen.getByText("book_appointment")).toBeInTheDocument();
    expect(screen.getByText("city")).toBeInTheDocument();
    expect(screen.getByText("Bengaluru")).toBeInTheDocument();
  });

  it("shows no heading for an item without expected tool calls", async () => {
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    expect(screen.queryByText("Expected answer")).not.toBeInTheDocument();
  });
});

// A task can hold both kinds of row. Which evaluators a row is answered by
// depends on the row, not on the task.
describe("AnnotationJobView picks the evaluators per row", () => {
  const TOOL_CALL_EVALUATOR = {
    uuid: "ev-tool",
    name: "Tool call correctness",
    description: "Did the agent call the right tool",
    evaluator_type: "tool-call",
    output_type: "binary" as const,
  };

  const mixedJob = (over: Record<string, unknown> = {}) =>
    jobResponse({
      evaluators: [...evaluators, TOOL_CALL_EVALUATOR],
      items: [
        { ...items[0], is_tool_call: true },
        { ...items[1], is_tool_call: false },
      ],
      ...over,
    });

  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  it("shows only the tool call evaluator on a tool-call row", async () => {
    fetchMock.mockResolvedValue(jsonResponse(mixedJob()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Tool call correctness")).toBeInTheDocument(),
    );
    expect(screen.queryByText("Correctness")).not.toBeInTheDocument();
    expect(screen.queryByText("Quality")).not.toBeInTheDocument();
  });

  it("saves a tool-call row from its own evaluator alone", async () => {
    // The save used to walk the task's whole evaluator list. On a tool-call
    // row the AI judges had no answer, so it gave up and nothing was sent.
    const user = setupUser();
    fetchMock.mockResolvedValueOnce(jsonResponse(mixedJob()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Tool call correctness")).toBeInTheDocument(),
    );

    await user.click(screen.getByRole("button", { name: "Correct" }));
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ saved: [], count: 1, status: "in_progress" }),
    );
    await user.click(
      screen.getByRole("button", { name: /Submit & Next|Mark as complete/ }),
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    const post = fetchMock.mock.calls.find(
      ([url, opts]) =>
        typeof url === "string" &&
        url.endsWith("/annotations") &&
        (opts as RequestInit | undefined)?.method === "POST",
    );
    expect(post).toBeTruthy();
    const body = JSON.parse((post![1] as RequestInit).body as string);
    expect(body.annotations).toHaveLength(1);
    expect(body.annotations[0].evaluator_id).toBe("ev-tool");
    expect(body.annotations[0].value.value).toBe(true);
  });

  it("hides the tool call evaluator on every other row", async () => {
    const user = setupUser();
    fetchMock.mockResolvedValue(jsonResponse(mixedJob()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("Tool call correctness")).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    await waitFor(() =>
      expect(screen.getByText("Correctness")).toBeInTheDocument(),
    );
    expect(screen.getByText("Quality")).toBeInTheDocument();
    expect(screen.queryByText("Tool call correctness")).not.toBeInTheDocument();
  });
});

describe("AnnotationJobView message versions", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.clearAllMocks();
    fetchMock = jest.fn();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  const withVersions = {
    ...items[0],
    payload: {
      name: "Item One",
      chat_history: [
        {
          role: "user",
          content: "hello",
          label: "English",
          versions: { Hindi: "namaste" },
        },
      ],
      agent_response: "hi",
    },
  };

  it("shows every version with no switch to hide them", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(jobResponse({ items: [withVersions] })),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await waitFor(() =>
      expect(screen.getByText("namaste")).toBeInTheDocument(),
    );
    expect(screen.queryByText("All versions")).not.toBeInTheDocument();
    expect(screen.queryByText("Default only")).not.toBeInTheDocument();
  });

  describe("guiding the labeller through the questions", () => {
    const itemWithDetails = {
      ...items[0],
      payload: { ...items[0].payload, description: "A mother asks" },
    };

    it("numbers the questions and counts the answers as they are given", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByLabelText("Question 1 of 2");
      expect(screen.getByLabelText("Question 2 of 2")).toBeInTheDocument();
      expect(screen.getByText("0 of 2 answered")).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Correct" }));
      expect(screen.getByText("1 of 2 answered")).toBeInTheDocument();
    });

    it("fills the green bar as questions are answered", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByLabelText("Question 1 of 2");
      expect(
        aboveQuestions().queryByRole("progressbar", {
          name: "Questions answered",
        }),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Correct" }));
      const bar = aboveQuestions().getByRole("progressbar", {
        name: "Questions answered",
      });
      expect(bar).toHaveAttribute("aria-valuenow", "1");
      expect(bar.firstElementChild).toHaveStyle({ width: "50%" });
      expect(aboveQuestions().getByText("1/2")).toBeInTheDocument();
    });

    it("keeps the question number and its button agreeing while a required reason is missing", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            evaluators: evaluators.map((ev) => ({
              ...ev,
              reasoning_mode: "required",
            })),
          }),
        ),
      );
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await user.click(await screen.findByRole("button", { name: "Correct" }));
      expect(screen.getByLabelText("Question 1 of 2")).not.toHaveClass(
        "bg-foreground",
      );
      expect(
        screen.getByRole("button", { name: "Go to question 1" }),
      ).not.toHaveClass("bg-foreground");
    });

    it("disables the save button when a row has nothing to answer and nothing to save", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            items: [{ ...items[0], is_tool_call: true }],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      expect(
        await screen.findByRole("button", { name: /Mark as complete/ }),
      ).toBeDisabled();
    });

    it("says every question is answered in place of the count", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByLabelText("Question 1 of 2");
      expect(
        aboveQuestions().getByText("Answer the questions below"),
      ).toBeInTheDocument();
      expect(aboveQuestions().queryByText("0/2")).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Correct" }));
      expect(aboveQuestions().getByText("1/2")).toBeInTheDocument();
      expect(
        aboveQuestions().queryByText("Answer the questions below"),
      ).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "3" }));
      expect(
        aboveQuestions().getByText("All questions answered"),
      ).toBeInTheDocument();
      expect(aboveQuestions().queryByText("2/2")).not.toBeInTheDocument();
    });

    it("says the same when the item has one question", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(jobResponse({ evaluators: [evaluators[0]] })),
      );
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await user.click(await screen.findByRole("button", { name: "Correct" }));
      expect(
        aboveQuestions().getByText("All questions answered"),
      ).toBeInTheDocument();
    });

    describe("on a phone", () => {
      beforeEach(() => {
        window.matchMedia = ((query: string) => ({
          matches: true,
          media: query,
          addEventListener: () => {},
          removeEventListener: () => {},
        })) as unknown as typeof window.matchMedia;
      });
      afterEach(() => {
        delete (window as { matchMedia?: unknown }).matchMedia;
      });

      it("opens an agent reply with the questions down, and counts the answers once they are open", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await user.click(
          await screen.findByRole("button", { name: "Label this item" }),
        );
        expect(screen.getByText("0 of 2 answered")).toBeInTheDocument();
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Correct" }));
        expect(screen.getByText("1 of 2 answered")).toBeInTheDocument();
        expect(
          screen.getByRole("button", { name: "Submit & Next" }),
        ).toBeInTheDocument();
      });

      it("offers the labeller their own labels on an item already finished", async () => {
        const saved = (evaluator: string, value: boolean | number) => ({
          uuid: `a-${evaluator}`,
          job_id: "job-1",
          item_id: "item-1",
          evaluator_id: evaluator,
          value: { value },
          created_at: "",
          updated_at: "",
        });
        fetchMock.mockResolvedValue(
          jsonResponse(
            jobResponse({
              annotations: [saved("ev-1", true), saved("ev-2", 3)],
            }),
          ),
        );
        // A labeller opens on the first unfinished item, so name the finished one.
        setSearch("?item=item-1");
        render(<AnnotationJobView token="tok" mode="public" />);
        expect(
          await screen.findByRole("button", { name: "See your labels" }),
        ).toBeInTheDocument();
      });

      it("says labelling can continue once some questions are answered and hidden", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await user.click(
          await screen.findByRole("button", { name: "Label this item" }),
        );
        await user.click(screen.getByRole("button", { name: "Correct" }));
        await user.click(
          screen.getByRole("button", { name: "Hide the questions" }),
        );
        expect(screen.queryByText("1 of 2 answered")).not.toBeInTheDocument();
        await user.click(
          screen.getByRole("button", { name: "Continue labelling" }),
        );
        expect(screen.getByText("1 of 2 answered")).toBeInTheDocument();
      });

      it("opens a whole conversation with the questions down, so it is read first", async () => {
        fetchMock.mockResolvedValue(
          jsonResponse(
            jobResponse({
              task: { uuid: "task-1", name: "Calls", type: "conversation" },
              items: [
                {
                  ...items[0],
                  payload: {
                    name: "Call One",
                    transcript: [
                      { role: "user", content: "Hello" },
                      { role: "assistant", content: "Hi there" },
                    ],
                  },
                },
              ],
            }),
          ),
        );
        render(<AnnotationJobView token="tok" mode="public" />);
        expect(
          await screen.findByRole("button", { name: "Label this item" }),
        ).toBeInTheDocument();
        expect(screen.queryByText("0 of 2 answered")).not.toBeInTheDocument();
      });

      it("opens the next whole conversation at its start, wherever the last one was left", async () => {
        const call = (n: number) => ({
          ...items[0],
          id: n,
          uuid: `item-${n}`,
          payload: {
            name: `Call ${n}`,
            transcript: [
              { role: "user", content: `Hello from call ${n}` },
              { role: "assistant", content: "Hi there" },
            ],
          },
        });
        fetchMock.mockResolvedValue(
          jsonResponse(
            jobResponse({
              task: { uuid: "task-1", name: "Calls", type: "conversation" },
              items: [call(1), call(2)],
            }),
          ),
        );
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        const main = (await screen.findByText("Hello from call 1")).closest(
          "main",
        ) as HTMLElement;
        Object.defineProperty(main, "scrollHeight", {
          configurable: true,
          value: 900,
        });
        // Read to the end with the questions open, then go on.
        await user.click(
          screen.getByRole("button", { name: "Label this item" }),
        );
        expect(main.scrollTop).toBe(900);
        await user.click(screen.getByRole("button", { name: "Next item" }));
        await screen.findByText("Hello from call 2");
        expect(main.scrollTop).toBe(0);
      });

      it("offers the answers, and no save button, to someone only reading them", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(
          <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
        );
        await user.click(
          await screen.findByRole("button", { name: "See the answers" }),
        );
        expect(
          screen.queryByRole("button", { name: "Submit & Next" }),
        ).not.toBeInTheDocument();
      });

      it("says so when the job has no items", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse({ items: [] })));
        render(<AnnotationJobView token="tok" mode="public" />);
        expect(
          await screen.findByText("No items in this job."),
        ).toBeInTheDocument();
      });

      it("moves between items with the arrows at the bottom", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await screen.findByText("Item 1 of 2");
        expect(
          screen.getByRole("button", { name: "Previous item" }),
        ).toBeDisabled();
        await user.click(screen.getByRole("button", { name: "Next item" }));
        expect(await screen.findByText("Item 2 of 2")).toBeInTheDocument();
      });

      it("starts the walkthrough from the item, with the questions down", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await user.click(
          await screen.findByRole("button", { name: "Label this item" }),
        );
        expect(screen.getByText("0 of 2 answered")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "About this job" }));
        await user.click(screen.getByRole("button", { name: "How this works" }));
        await user.click(await screen.findByRole("button", { name: "Begin" }));
        expect(
          screen.getByRole("button", { name: "Label this item" }),
        ).toBeInTheDocument();
      });

      it("keeps the saved answers apart for someone only reading them", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(
          <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
        );
        await user.click(
          await screen.findByRole("button", { name: "See the answers" }),
        );
        // The box holding both answers is the one that spaces them.
        let box = (await screen.findByText("Correctness")).parentElement!;
        while (!box.textContent?.includes("Quality")) box = box.parentElement!;
        expect(box).toHaveClass("space-y-3");
      });

      it("opens About this job from the i button, and How this works from there", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await user.click(
          await screen.findByRole("button", { name: "About this job" }),
        );
        expect(screen.getByText("Items to label")).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "How this works" }));
        expect(
          await screen.findByRole("dialog", {
            name: "Welcome to your labelling task",
          }),
        ).toBeInTheDocument();
      });
    });

    it("stops pull-down-to-reload on the labeller's own page, and only there", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const root = document.documentElement.style;
      const before = root.overscrollBehaviorY;
      const { unmount } = render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByText("Item One");
      expect(root.overscrollBehaviorY).toBe("none");
      expect(document.body.style.overscrollBehaviorY).toBe("none");
      unmount();
      expect(root.overscrollBehaviorY).toBe(before);
      render(
        <AnnotationJobView token="tok" mode="admin" fillViewport={false} />,
      );
      await screen.findByText("Item One");
      expect(root.overscrollBehaviorY).toBe(before);
    });

    describe("the list of items", () => {
      it("opens from the numbers column and goes to the item picked", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await screen.findByText("Item One");
        await user.click(
          screen.getByRole("button", { name: "Open the list of items" }),
        );
        const list = screen.getByRole("dialog", { name: "List of items" });
        await user.click(within(list).getByLabelText(/^Item 2/));
        expect(await screen.findByText("Item Two")).toBeInTheDocument();
        expect(
          screen.queryByRole("dialog", { name: "List of items" }),
        ).not.toBeInTheDocument();
      });

      it("leaves the arrow keys to the list while it is open", async () => {
        fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await screen.findByText("Item One");
        await user.click(
          screen.getByRole("button", { name: "Open the list of items" }),
        );
        await user.keyboard("{ArrowDown}");
        expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
      });

      it("narrows the numbers and Next to what the list shows, keeping the open item and its number", async () => {
        const three = [
          ...items,
          { ...items[1], id: 3, uuid: "item-3", payload: { name: "Item Three", chat_history: [], agent_response: "ok" } },
        ];
        fetchMock.mockResolvedValue(jsonResponse(jobResponse({ items: three })));
        const user = setupUser();
        render(<AnnotationJobView token="tok" mode="public" />);
        await screen.findByText("Item One");
        await user.click(
          screen.getByRole("button", { name: "Open the list of items" }),
        );
        await user.type(screen.getByPlaceholderText("Search items"), "Three");
        await user.click(
          screen.getByRole("button", { name: "Close the list of items" }),
        );
        // Item 1 stays open and keeps its number; only item 3 is listed.
        expect(screen.getByText("Item 1 of 3")).toBeInTheDocument();
        expect(screen.queryByLabelText(/^Item 2/)).not.toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Next" }));
        expect(await screen.findByText("Item 3 of 3")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
      });
    });

    it("steps through the items with the up and down arrows, but not while typing", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByText("Item One");
      await user.keyboard("{ArrowUp}");
      expect(screen.getByText("Item One")).toBeInTheDocument();
      await user.keyboard("{ArrowDown}");
      await screen.findByText("Item Two");
      await user.keyboard("{ArrowDown}");
      expect(screen.getByText("Item Two")).toBeInTheDocument();
      await user.keyboard("{ArrowUp}");
      await screen.findByText("Item One");
      await user.keyboard("{ArrowDown}");
      await screen.findByText("Item Two");
      await user.click(
        screen.getByPlaceholderText("Add any notes about this item"),
      );
      await user.keyboard("{ArrowUp}");
      expect(screen.getByText("Item Two")).toBeInTheDocument();
    });

    it("fills the bar across the job as items are saved, not as they are answered", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      const bar = await screen.findByRole("progressbar", {
        name: "Items done",
      });
      expect(bar).toHaveAttribute("aria-valuenow", "0");

      await user.click(screen.getByRole("button", { name: "Correct" }));
      await user.click(screen.getByRole("button", { name: "3" }));
      expect(bar).toHaveAttribute("aria-valuenow", "0");

      fetchMock.mockResolvedValueOnce(
        jsonResponse({ saved: ["ev-1", "ev-2"], count: 2, status: "pending" }),
      );
      await user.click(screen.getByRole("button", { name: "Submit & Next" }));
      await waitFor(() => expect(bar).toHaveAttribute("aria-valuenow", "1"));
      expect(bar.firstElementChild).toHaveStyle({ width: "50%" });
    });

    it("shows no bar across the job to someone only reading it", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(jobResponse({ read_only: true })),
      );
      render(<AnnotationJobView token="tok" mode="admin" />);
      await screen.findByText("Correctness");
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    });

    it("gives each question a button that goes to it and fills in once answered, in a colour that does not read as a verdict", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      const { container } = render(
        <AnnotationJobView token="tok" mode="public" />,
      );
      const second = await screen.findByRole("button", {
        name: "Go to question 2",
      });
      const scroll = jest.mocked(Element.prototype.scrollIntoView);
      scroll.mockClear();
      await user.click(second);
      expect(scroll.mock.contexts).toEqual([
        container.querySelector("#question-ev-2"),
      ]);
      expect(second).not.toHaveClass("bg-foreground");
      await user.click(screen.getByRole("button", { name: "3" }));
      expect(second).toHaveClass("bg-foreground");
      expect(second).not.toHaveClass("bg-green-600");
    });

    it("draws no question buttons for an item with one question", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(jobResponse({ evaluators: [evaluators[0]] })),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByText("Correctness");
      expect(
        screen.queryByRole("button", { name: "Go to question 1" }),
      ).not.toBeInTheDocument();
    });

    it("sends Submit to the first question left, marks those left, and clears each as it is answered", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      const { container } = render(
        <AnnotationJobView token="tok" mode="public" />,
      );
      await screen.findByText("0 of 2 answered");
      fetchMock.mockClear();
      const scroll = jest.mocked(Element.prototype.scrollIntoView);
      scroll.mockClear();

      await user.click(screen.getByRole("button", { name: "Submit & Next" }));
      expect(fetchMock).not.toHaveBeenCalled();
      expect(scroll.mock.contexts).toEqual([
        container.querySelector("#question-ev-1"),
      ]);
      expect(screen.getAllByText("This question needs an answer")).toHaveLength(
        2,
      );

      await user.click(screen.getByRole("button", { name: "Correct" }));
      expect(screen.getAllByText("This question needs an answer")).toHaveLength(
        1,
      );
    });

    it("opens an item already started on its first required question left", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            annotations: [
              {
                uuid: "a1",
                job_id: "job-1",
                item_id: "item-1",
                evaluator_id: "ev-1",
                value: { value: true },
                created_at: "",
                updated_at: "",
              },
            ],
          }),
        ),
      );
      const scroll = jest.mocked(Element.prototype.scrollIntoView);
      scroll.mockClear();
      const { container } = render(
        <AnnotationJobView token="tok" mode="public" />,
      );
      await screen.findByText("1 of 2 answered");
      expect(scroll.mock.contexts).toContain(
        container.querySelector("#question-ev-2"),
      );
    });

    const toolCallItem = (payload: Record<string, unknown>) => ({
      ...items[0],
      is_tool_call: true,
      payload: {
        ...items[0].payload,
        agent_response: "",
        expected_tool_calls: [{ tool: "book_visit", arguments: {} }],
        ...payload,
      },
    });
    const toolEvaluator = {
      ...evaluators[0],
      evaluator_type: "tool-call",
    };

    it("heads a tool call the agent made as its answer, in the item column above the expected one", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            evaluators: [toolEvaluator],
            items: [
              toolCallItem({
                actual_tool_calls: [{ tool: "send_sms", arguments: {} }],
              }),
            ],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      const answer = await screen.findByText("Agent's answer");
      const expected = screen.getByText("Expected answer");
      expect(
        answer.compareDocumentPosition(expected) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Collapse parameters" }),
      ).not.toBeInTheDocument();
    });

    it("heads a reply in words the agent gave in place of a tool call as its answer too", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            evaluators: [toolEvaluator],
            items: [
              toolCallItem({
                agent_response: "Call us",
                actual_tool_calls: [],
              }),
            ],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      expect(await screen.findByText("Agent's answer")).toBeInTheDocument();
    });

    it("outlines the first question left, and moves on as it is answered", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      const { container } = render(
        <AnnotationJobView token="tok" mode="public" />,
      );
      await screen.findByText("Correctness");
      const first = container.querySelector("#question-ev-1 > div");
      const second = container.querySelector("#question-ev-2 > div");
      expect(first).toHaveClass("ring-foreground/60");
      expect(second).not.toHaveClass("ring-foreground/60");
      await user.click(screen.getByRole("button", { name: "Correct" }));
      expect(first).not.toHaveClass("ring-foreground/60");
      expect(second).toHaveClass("ring-foreground/60");
    });

    it("clears the red marks when the labeller moves to another item", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByText("0 of 2 answered");
      await user.click(screen.getByRole("button", { name: "Submit & Next" }));
      await user.click(screen.getByRole("button", { name: "Next" }));
      await screen.findByText("Item Two");
      expect(
        screen.queryByText("This question needs an answer"),
      ).not.toBeInTheDocument();
    });

    it("does not move a read-only reader to a question", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            read_only: true,
            annotations: [
              {
                uuid: "a1",
                job_id: "job-1",
                item_id: "item-1",
                evaluator_id: "ev-1",
                value: { value: true },
                created_at: "",
                updated_at: "",
              },
            ],
          }),
        ),
      );
      const scroll = jest.mocked(Element.prototype.scrollIntoView);
      scroll.mockClear();
      const { container } = render(
        <AnnotationJobView token="tok" mode="admin" />,
      );
      await screen.findByText("Correctness");
      expect(scroll.mock.contexts).not.toContain(
        container.querySelector("#question-ev-2"),
      );
    });

    it("orders the item details, then the questions, then the comments", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(jobResponse({ items: [itemWithDetails] })),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      const details = await screen.findByText("View more details");
      const question = screen.getByLabelText("Question 1 of 2");
      const comments = screen.getByText("Comments (optional)");
      expect(
        details.compareDocumentPosition(question) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(
        question.compareDocumentPosition(comments) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("does not count an answer as finished until it has its required reason", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            evaluators: evaluators.map((ev) => ({
              ...ev,
              reasoning_mode: "required",
            })),
          }),
        ),
      );
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      await screen.findByText("0 of 2 answered");
      await user.click(screen.getByRole("button", { name: "Correct" }));
      expect(screen.getByText("0 of 2 answered")).toBeInTheDocument();
      await user.type(
        screen.getAllByPlaceholderText(/why did you pick this answer/i)[0],
        "Because",
      );
      expect(screen.getByText("1 of 2 answered")).toBeInTheDocument();
    });

    it("counts an answer that arrived saved with no reason, since the save accepts it", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            evaluators: evaluators.map((ev) => ({
              ...ev,
              reasoning_mode: "required",
            })),
            annotations: [
              {
                uuid: "a1",
                job_id: "job-1",
                item_id: "item-1",
                evaluator_id: "ev-1",
                value: { value: true },
                created_at: "",
                updated_at: "",
              },
            ],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="public" />);
      expect(await screen.findByText("1 of 2 answered")).toBeInTheDocument();
    });

    it("starts each item from the top of the right column", async () => {
      fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
      const user = setupUser();
      render(<AnnotationJobView token="tok" mode="public" />);
      const pane = (await screen.findByLabelText("Question 1 of 2")).closest(
        ".overflow-y-auto",
      ) as HTMLElement;
      pane.scrollTop = 400;
      await user.click(screen.getByRole("button", { name: "Next" }));
      await screen.findByText("Item Two");
      expect(pane.scrollTop).toBe(0);
    });

    it("keeps a comment above the answers for someone only reading them", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            read_only: true,
            annotations: [
              {
                item_id: "item-1",
                evaluator_id: null,
                value: { comment: "A note" },
              },
            ],
          }),
        ),
      );
      render(<AnnotationJobView token="tok" mode="admin" />);
      const comment = await screen.findByText("A note");
      expect(
        comment.compareDocumentPosition(screen.getByText("Correctness")) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it("gives no guidance to someone only reading the answers", async () => {
      fetchMock.mockResolvedValue(
        jsonResponse(jobResponse({ read_only: true })),
      );
      render(<AnnotationJobView token="tok" mode="admin" />);
      await screen.findByText("Correctness");
      expect(screen.queryByText(/answered$/)).not.toBeInTheDocument();
      expect(screen.queryByLabelText(/^Question 1/)).not.toBeInTheDocument();
    });
  });
});

describe("AnnotationJobView intro and walkthrough", () => {
  let fetchMock: jest.Mock;
  const introName = "Welcome to your labelling task";
  const runTourMock = jest.mocked(runTour);
  const isTourActiveMock = jest.mocked(isTourActive);

  beforeEach(() => {
    jest.clearAllMocks();
    welcomeSeenAt = null;
    fetchMock = jest.fn().mockResolvedValue(jsonResponse(jobResponse()));
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  const welcomeSeenCalls = () =>
    fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith("/public/annotation-jobs/tok/welcome-seen"),
    );

  it("opens on a labeller's first visit, and Skip tells the backend", async () => {
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    expect(
      await screen.findByRole("dialog", { name: introName }),
    ).toBeInTheDocument();
    expect(welcomeSeenCalls()).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(
      screen.queryByRole("dialog", { name: introName }),
    ).not.toBeInTheDocument();
    expect(runTourMock).not.toHaveBeenCalled();
    expect(welcomeSeenCalls()).toEqual([
      [
        "https://backend.example.com/public/annotation-jobs/tok/welcome-seen",
        expect.objectContaining({ method: "POST" }),
      ],
    ]);
  });

  it("does not open once the backend says the intro was seen", async () => {
    welcomeSeenAt = SEEN_AT;
    fetchMock.mockResolvedValue(jsonResponse(jobResponse()));
    render(<AnnotationJobView token="tok" mode="public" />);
    await screen.findByText("Correctness");
    expect(
      screen.queryByRole("dialog", { name: introName }),
    ).not.toBeInTheDocument();
    expect(welcomeSeenCalls()).toHaveLength(0);
  });

  it("does not open when this browser saw it before, and tells the backend once", async () => {
    window.localStorage.setItem(TOUR_SEEN_KEY, "skipped");
    render(<AnnotationJobView token="tok" mode="public" />);
    await screen.findByText("Correctness");
    expect(
      screen.queryByRole("dialog", { name: introName }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(welcomeSeenCalls()).toHaveLength(1));
  });

  it("tells the backend when the walkthrough is skipped or finished", async () => {
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await user.click(await screen.findByRole("button", { name: "Begin" }));
    expect(welcomeSeenCalls()).toHaveLength(0);
    act(() => runTourMock.mock.calls[0][0].onSeen?.());
    expect(welcomeSeenCalls()).toHaveLength(1);
  });

  it("reports a failed save of the seen intro and shows nothing", async () => {
    const reportSpy = jest.mocked(reportError);
    fetchMock.mockImplementation(async (url: string) =>
      url.endsWith("/welcome-seen")
        ? jsonResponse({}, 500)
        : jsonResponse(jobResponse()),
    );
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await user.click(await screen.findByRole("button", { name: "Skip" }));
    await waitFor(() => expect(reportSpy).toHaveBeenCalledTimes(1));
    fetchMock.mockImplementation(async (url: string) => {
      if (url.endsWith("/welcome-seen")) throw new Error("network down");
      return jsonResponse(jobResponse());
    });
    await user.click(screen.getByRole("button", { name: "How this works" }));
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => expect(reportSpy).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("opens the intro when the browser refuses to read its storage", async () => {
    const getItem = jest
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    render(<AnnotationJobView token="tok" mode="public" />);
    expect(
      await screen.findByRole("dialog", { name: introName }),
    ).toBeInTheDocument();
    getItem.mockRestore();
  });

  it("never tells the backend from the admin or read-only views", async () => {
    window.localStorage.setItem(TOUR_SEEN_KEY, "skipped");
    for (const mode of ["admin", "public-readonly"] as const) {
      const view = render(<AnnotationJobView token="tok" mode={mode} />);
      await screen.findByText("Correctness");
      view.unmount();
    }
    expect(welcomeSeenCalls()).toHaveLength(0);
  });

  it("does not open for someone only reading the job, or on a finished job", async () => {
    const reading = render(<AnnotationJobView token="tok" mode="admin" />);
    await screen.findByText("Correctness");
    expect(
      screen.queryByRole("dialog", { name: introName }),
    ).not.toBeInTheDocument();
    reading.unmount();

    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({ job: { ...jobResponse().job, status: "completed" } }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    await screen.findByText("Correctness");
    expect(
      screen.queryByRole("dialog", { name: introName }),
    ).not.toBeInTheDocument();
  });

  it("starts the walkthrough from what this item actually has", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          items: [
            {
              ...items[0],
              payload: { ...items[0].payload, description: "Context" },
            },
          ],
          comments_enabled: true,
          evaluators: [
            { ...evaluators[0], reasoning_mode: "required" },
            evaluators[1],
          ],
        }),
      ),
    );
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await user.click(await screen.findByRole("button", { name: "Begin" }));
    expect(
      screen.queryByRole("dialog", { name: introName }),
    ).not.toBeInTheDocument();
    const titles = runTourMock.mock.calls[0][0].steps.map((step) => step.title);
    expect(titles).toEqual([
      "Read the conversation",
      "Item details",
      "Binary questions",
      "Rating questions",
      "Add a reason",
      "Leave a comment",
      "Check your progress",
      "Items that cannot be rated",
      "Submit your answers",
    ]);
  });

  it("leaves the lowest and highest out of the rating step only when the job hides the scores", async () => {
    const rating = (names: (string | null)[]) => ({
      ...evaluators[1],
      scale_min: 1,
      scale_max: 3,
      output_config: {
        scale: names.map((name, i) => ({ value: i + 1, name })),
      },
    });
    const ratingStep = async (
      names: (string | null)[],
      showRatingScores?: boolean,
    ) => {
      runTourMock.mockClear();
      fetchMock.mockResolvedValue(
        jsonResponse(
          jobResponse({
            job: { ...jobResponse().job, show_rating_scores: showRatingScores },
            evaluators: [rating(names)],
          }),
        ),
      );
      const user = setupUser();
      const view = render(<AnnotationJobView token="tok" mode="public" />);
      await user.click(await screen.findByRole("button", { name: "Begin" }));
      const step = runTourMock.mock.calls[0][0].steps.find(
        (s) => s.title === "Rating questions",
      );
      view.unmount();
      return step?.description;
    };
    const named = ["Not an emergency", "Unclear", "Emergency"];
    const withEnds =
      "Select the right rating. 1 is the lowest and 3 is the highest. Click it again to unselect it.";
    expect(await ratingStep(named, false)).toBe(
      "Select the right rating. Click it again to unselect it.",
    );
    expect(await ratingStep(named)).toBe(withEnds);
    expect(await ratingStep(named, true)).toBe(withEnds);
    expect(
      await ratingStep(["Not an emergency", null, "Emergency"], false),
    ).toBe(withEnds);
  });

  it("uses the tool-call steps on a tool-call item, and the tool-call intro when every item is one", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          evaluators: [{ ...evaluators[0], evaluator_type: "tool-call" }],
          items: [{ ...items[0], is_tool_call: true }],
        }),
      ),
    );
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    expect(await screen.findByText("Is the answer right?")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Begin" }));
    expect(runTourMock.mock.calls[0][0].steps[0].title).toBe(
      "Compare the two answers",
    );
  });

  it.each([
    ["stt", "Do they match?"],
    ["tts", "Does the audio match?"],
    ["conversation", "Was the agent polite?"],
    ["llm-general", "Is the output correct?"],
  ])("shows a %s job its own intro", async (type, question) => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({ task: { uuid: "task-1", name: "My Task", type } }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    expect(await screen.findByText(question)).toBeInTheDocument();
  });

  it("shows a question answered with its reason box for the reason step, saving nothing", async () => {
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({
          evaluators: evaluators.map((ev) => ({
            ...ev,
            reasoning_mode: "optional",
          })),
        }),
      ),
    );
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await user.click(await screen.findByRole("button", { name: "Begin" }));
    const step = runTourMock.mock.calls[0][0].steps.find(
      (s) => s.title === "Add a reason",
    );
    expect(
      screen.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
    ).not.toBeInTheDocument();
    fetchMock.mockClear();

    await act(async () => {
      await step?.prepare?.();
    });
    expect(
      screen.getByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
    ).toBeInTheDocument();
    expect(document.querySelector(step?.anchor ?? "")).toContainElement(
      screen.getByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
    );
    expect(screen.getByRole("button", { name: /Correct/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      aboveQuestions().getByRole("progressbar", { name: "Questions answered" }),
    ).toHaveAttribute("aria-valuenow", "1");

    act(() => step?.leave?.());
    expect(screen.getByText("0 of 2 answered")).toBeInTheDocument();
    expect(
      screen.queryByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements"),
    ).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clears the red marks from an earlier Submit when the walkthrough starts", async () => {
    welcomeSeenAt = SEEN_AT;
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await user.click(
      await screen.findByRole("button", { name: "Submit & Next" }),
    );
    expect(screen.getAllByText("This question needs an answer")).toHaveLength(
      2,
    );
    await user.click(screen.getByRole("button", { name: "How this works" }));
    await user.click(screen.getByRole("button", { name: "Begin" }));
    expect(
      screen.queryByText("This question needs an answer"),
    ).not.toBeInTheDocument();
  });

  it("marks the comment box for the walkthrough even on a job with no evaluators", async () => {
    welcomeSeenAt = SEEN_AT;
    fetchMock.mockResolvedValue(jsonResponse(jobResponse({ evaluators: [] })));
    const { container } = render(
      <AnnotationJobView token="tok" mode="public" />,
    );
    await screen.findByText("Comments (optional)");
    expect(
      container.querySelector('[data-tutorial="job-comments"]'),
    ).toHaveTextContent("Comments (optional)");
  });

  it("opens from the intro when How this works in the top row is pressed", async () => {
    welcomeSeenAt = SEEN_AT;
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await user.click(
      await screen.findByRole("button", { name: "How this works" }),
    );
    expect(screen.getByRole("dialog", { name: introName })).toBeInTheDocument();
    expect(runTourMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Begin" }));
    expect(runTourMock.mock.calls[0][0].id).toBe("labelling-job:job-1");
    expect(runTourMock.mock.calls[0][0].showStepCount).toBe(true);
  });

  it("opens again on a different job after one was skipped", async () => {
    window.localStorage.setItem(TOUR_SEEN_KEY, "skipped");
    fetchMock.mockResolvedValue(
      jsonResponse(
        jobResponse({ job: { ...jobResponse().job, uuid: "job-2" } }),
      ),
    );
    render(<AnnotationJobView token="tok" mode="public" />);
    expect(
      await screen.findByRole("dialog", { name: introName }),
    ).toBeInTheDocument();
    window.localStorage.removeItem(
      "calibrate:onboarding:v1:labelling-job:job-2",
    );
  });

  it("keeps the arrow keys from moving items while the intro or walkthrough is up", async () => {
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode="public" />);
    await screen.findByRole("dialog", { name: introName });
    await user.keyboard("{ArrowDown}");
    expect(screen.getByText("Item One")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Skip" }));
    isTourActiveMock.mockReturnValueOnce(true);
    await user.keyboard("{ArrowDown}");
    expect(screen.getByText("Item One")).toBeInTheDocument();
  });
});

describe("an item that cannot be rated", () => {
  const introless = () => {
    welcomeSeenAt = SEEN_AT;
  };
  const row = (
    item: string,
    evaluator_id: string | null,
    value: Record<string, unknown>,
  ) => ({
    uuid: `${item}-${evaluator_id}`,
    job_id: "job-1",
    item_id: item,
    evaluator_id,
    value,
    created_at: "",
    updated_at: "",
  });
  const mark = (item: string, extra: Record<string, unknown> = {}) =>
    row(item, null, {
      cannot_rate: true,
      cannot_rate_reason: "The recording is silent",
      ...extra,
    });

  let posts: { item_id: string; annotations: unknown[] }[];
  let saveStatus: number;
  const open = async (
    overrides: Record<string, unknown> = {},
    mode: "public" | "admin" | "public-readonly" = "public",
  ) => {
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return jsonResponse(jobResponse(overrides));
      posts.push(JSON.parse(init.body as string));
      return jsonResponse({ job_status: "in_progress" }, saveStatus);
    }) as unknown as typeof fetch;
    const user = setupUser();
    render(<AnnotationJobView token="tok" mode={mode} />);
    await screen.findByText(/^Item \d of 2$/);
    return user;
  };
  const press = (
    user: ReturnType<typeof setupUser>,
    name: string | RegExp,
    root: { getByRole: typeof screen.getByRole } = screen,
  ) => user.click(root.getByRole("button", { name }));
  const dialog = () =>
    within(screen.getByRole("dialog", { name: "Cannot rate this item" }));

  beforeEach(() => {
    posts = [];
    saveStatus = 200;
    introless();
    setSearch("");
  });

  it("asks for reasoning, saves the mark with the comment and none of the answers, and moves on", async () => {
    const user = await open({
      comments_enabled: true,
      evaluators: evaluatorsWithReasoning("required"),
      annotations: [row("item-1", null, { comment: "Odd one" })],
    });
    await press(user, "Correct");
    await press(user, "Cannot rate this item");
    await press(user, "Submit & Next", dialog());
    expect(dialog().getByText("Add your reasoning")).toBeInTheDocument();
    expect(posts).toHaveLength(0);

    await user.type(dialog().getByLabelText(/Reasoning/), " No sound ");
    expect(dialog().queryByText("Add your reasoning")).not.toBeInTheDocument();
    await press(user, "Submit & Next", dialog());
    expect(await screen.findByText("Item 2 of 2")).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(posts).toEqual([
      {
        item_id: "item-1",
        annotations: [
          {
            evaluator_id: null,
            value: {
              comment: "Odd one",
              cannot_rate: true,
              cannot_rate_reason: "No sound",
            },
          },
        ],
      },
    ]);
  });

  it("keeps the dialog and what was typed when the save fails, and marks nothing", async () => {
    saveStatus = 500;
    const user = await open();
    await press(user, "Cannot rate this item");
    await user.type(dialog().getByLabelText(/Reasoning/), "No sound");
    await press(user, "Submit & Next", dialog());
    expect(await dialog().findByRole("alert")).toBeInTheDocument();
    expect(dialog().getByLabelText(/Reasoning/)).toHaveValue("No sound");
    await press(user, "Cancel", dialog());
    expect(
      screen.getByRole("button", { name: "Cannot rate this item" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("opens the dialog without an error left by an earlier save", async () => {
    saveStatus = 500;
    const user = await open({ evaluators: [evaluators[0]] });
    await press(user, "Correct");
    await press(user, "Submit & Next");
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await press(user, "Cannot rate this item");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("opens on the first item that is neither answered nor marked", async () => {
    await open({ annotations: [mark("item-1")] });
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
  });

  it("shows the reasoning in place of the questions, and saves an edit to it", async () => {
    setSearch("?item=item-1");
    const user = await open({ annotations: [mark("item-1")] });
    const box = screen.getByLabelText(/Reasoning/);
    expect(box).toHaveValue("The recording is silent");
    expect(
      screen.queryByRole("button", { name: "Correct" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Cannot rate this item" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Rate this item" }),
    ).toBeInTheDocument();

    await user.clear(box);
    await press(user, "Update");
    expect(screen.getByText("Add your reasoning")).toBeInTheDocument();
    expect(posts).toHaveLength(0);
    await user.type(screen.getByLabelText(/Reasoning/), "Wrong language");
    await press(user, "Update");
    expect(
      await screen.findByRole("button", { name: "Rate this item" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    expect(posts[0].annotations).toEqual([
      {
        evaluator_id: null,
        value: { cannot_rate: true, cannot_rate_reason: "Wrong language" },
      },
    ]);
  });

  it("brings the questions and earlier answers back, and takes the mark off on submit", async () => {
    setSearch("?item=item-1");
    const user = await open({
      annotations: [
        mark("item-1"),
        row("item-1", "ev-1", { value: true }),
        row("item-1", "ev-2", { value: 3 }),
      ],
    });
    await press(user, "Rate this item");
    expect(screen.getByRole("button", { name: "Correct" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(posts).toHaveLength(0);
    await press(user, "Submit & Next");
    expect(await screen.findByText("Item 2 of 2")).toBeInTheDocument();
    expect(posts[0].annotations).toContainEqual({
      evaluator_id: null,
      value: null,
    });
  });

  it("keeps the comment when the mark is taken off", async () => {
    setSearch("?item=item-1");
    const user = await open({
      comments_enabled: true,
      annotations: [
        mark("item-1", { comment: "Odd one" }),
        row("item-1", "ev-1", { value: true }),
        row("item-1", "ev-2", { value: 3 }),
      ],
    });
    await press(user, "Rate this item");
    await press(user, "Submit & Next");
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0].annotations).toContainEqual({
      evaluator_id: null,
      value: { comment: "Odd one" },
    });
  });

  it("asks before leaving an item put back to be rated, and restores the mark on leaving", async () => {
    setSearch("?item=item-1");
    const user = await open({ annotations: [mark("item-1")] });
    await press(user, "Rate this item");
    await press(user, /^Next/);
    expect(
      screen.getByText(/did not press Submit & Next/),
    ).toBeInTheDocument();
    await press(user, /Discard|Leave/);
    expect(await screen.findByText("Item 2 of 2")).toBeInTheDocument();
    await press(user, /^Previous/);
    expect(screen.getByLabelText(/Reasoning/)).toHaveValue(
      "The recording is silent",
    );
    expect(posts).toHaveLength(0);
  });

  it.each(["admin", "public-readonly"] as const)(
    "shows the mark to a reader in %s mode, with nothing to press",
    async (mode) => {
      await open(
        {
          read_only: true,
          annotations: [mark("item-1"), row("item-1", "ev-1", { value: true })],
        },
        mode,
      );
      expect(screen.getByText("The recording is silent")).toBeInTheDocument();
      expect(screen.queryByLabelText(/Reasoning/)).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: /rate this item/i }),
      ).not.toBeInTheDocument();
    },
  );

  it("filters a job by what has been rated and what cannot be", async () => {
    const user = await open(
      {
        read_only: true,
        annotations: [
          mark("item-1"),
          row("item-1", "ev-1", { value: true }),
          row("item-2", "ev-1", { value: true }),
        ],
      },
      "admin",
    );
    const pick = async (name: string) => {
      await press(user, "+ Add filter");
      await press(user, name);
    };
    await pick("Has been rated");
    expect(screen.getByText("Item Two")).toBeInTheDocument();
    expect(window.location.search).toContain("rated");
    await press(user, "Remove Has been rated");
    await pick("Cannot be rated");
    expect(screen.getByText("Item One")).toBeInTheDocument();
    expect(screen.getByText("The recording is silent")).toBeInTheDocument();
    await press(user, "Remove Cannot be rated");
    // Its earlier answer no longer counts, so a score filter skips it.
    await press(user, "+ Add filter");
    await press(user, "Correctness ›");
    await user.click(screen.getAllByRole("button", { name: "Correct" })[0]);
    expect(screen.getByText("Item Two")).toBeInTheDocument();
  });

  it("holds the reasoning in the panel on a phone", async () => {
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      setSearch("?item=item-1");
      const user = await open({ annotations: [mark("item-1")] });
      await press(user, "See your reasoning");
      expect(
        screen.getByRole("heading", { name: "Cannot be rated" }),
      ).toBeInTheDocument();
      expect(screen.getByLabelText(/Reasoning/)).toHaveValue(
        "The recording is silent",
      );
      await press(user, "Rate this item");
      expect(
        screen.getByRole("button", { name: "Cannot rate this item" }),
      ).toBeInTheDocument();
      expect(screen.getByText("0 of 2 answered")).toBeInTheDocument();
      cleanup();
      // A reader sees the heading once, with the reasoning under it.
      await open(
        { read_only: true, annotations: [mark("item-1")] },
        "public-readonly",
      );
      await press(user, "See the reasoning");
      expect(screen.getAllByText("Cannot be rated")).toHaveLength(1);
      expect(screen.getByText("The recording is silent")).toBeInTheDocument();
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });
});

describe("AnnotationJobView workspace branding and welcome", () => {
  const branded = () =>
    jobResponse({
      branding: {
        logo_url: "https://cdn.example.com/logo.png",
        primary_colour: "#2563eb",
      },
      welcome: {
        heading: "Hello from the clinic",
        description: "<p>Hi <strong>there</strong></p>",
        show_example_image: false,
      },
    });
  const wrapperOf = (el: HTMLElement) =>
    el.closest('[style*="--brand"]') as HTMLElement | null;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("wears the workspace colour and logo on a laptop", async () => {
    global.fetch = jest
      .fn()
      .mockResolvedValue(jsonResponse(branded())) as unknown as typeof fetch;
    render(<AnnotationJobView token="tok" mode="public" />);
    const title = await screen.findByRole("heading", { name: "My Task" });
    const wrapper = wrapperOf(title);
    expect(wrapper?.style.getPropertyValue("--brand")).toBe("#2563eb");
    const logo = title.parentElement!.querySelector("img");
    expect(logo).toHaveAttribute("src", "https://cdn.example.com/logo.png");
    expect(logo).toHaveAttribute("alt", "");
    expect(
      screen.getByRole("button", { name: "Submit & Next" }).className,
    ).toContain("var(--brand");
    expect(screen.getByRole("button", { name: /^Item 1/ }).className).toContain(
      "var(--brand",
    );
  });

  it("shows the workspace's welcome, with its formatting and without the example", async () => {
    welcomeSeenAt = null;
    global.fetch = jest
      .fn()
      .mockResolvedValue(jsonResponse(branded())) as unknown as typeof fetch;
    render(<AnnotationJobView token="tok" mode="public" />);
    const intro = await screen.findByRole("dialog", {
      name: "Hello from the clinic",
    });
    expect(within(intro).getByText("there").tagName).toBe("STRONG");
    expect(intro.querySelector(".from-blue-50")).toBeNull();
  });

  it("wears the colour on Label this item on a phone", async () => {
    window.matchMedia = ((query: string) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    try {
      global.fetch = jest
        .fn()
        .mockResolvedValue(jsonResponse(branded())) as unknown as typeof fetch;
      render(<AnnotationJobView token="tok" mode="public" />);
      const button = await screen.findByRole("button", {
        name: "Label this item",
      });
      expect(button.className).toContain("var(--brand");
      expect(wrapperOf(button)?.style.getPropertyValue("--brand")).toBe(
        "#2563eb",
      );
    } finally {
      delete (window as { matchMedia?: unknown }).matchMedia;
    }
  });

  it("looks as before when the backend sends no branding or welcome", async () => {
    welcomeSeenAt = null;
    global.fetch = jest
      .fn()
      .mockResolvedValue(
        jsonResponse(jobResponse()),
      ) as unknown as typeof fetch;
    render(<AnnotationJobView token="tok" mode="public" />);
    const intro = await screen.findByRole("dialog", {
      name: "Welcome to your labelling task",
    });
    expect(intro.querySelector(".from-blue-50")).not.toBeNull();
    const title = screen.getByRole("heading", { name: "My Task" });
    expect(wrapperOf(title)).toBeNull();
    expect(title.parentElement!.querySelector("img")).toBeNull();
  });
});
