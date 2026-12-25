/**
 * Header actions on the evaluator page.
 *
 * Covers the three controls next to the evaluator name: the pencil that opens
 * the name/description form, the "Edit" button that opens the judge prompt
 * form, and the bin that deletes the evaluator and returns to the list.
 * The page chrome and the judge model picker are stubbed so only the header
 * and its dialogs run.
 */
import React from "react";
import { render, screen, waitFor, setupUser, within } from "@/test-utils";

const push = jest.fn();
let searchParams = new URLSearchParams();
const back = jest.fn();

jest.mock("next/navigation", () => ({
  __esModule: true,
  useRouter: () => ({ push, replace: jest.fn(), back, prefetch: jest.fn() }),
  usePathname: () => "/evaluators/eval-1",
  useSearchParams: () => searchParams,
  useParams: () => ({ uuid: "eval-1" }),
  redirect: jest.fn(),
  notFound: jest.fn(),
}));

jest.mock("../../../../../components/AppLayout", () => ({
  AppLayout: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useHideFloatingButton: () => {},
}));

// Reaches out to OpenRouter for the model list; not part of the header.
jest.mock("../../../../../components/agent-tabs/LLMSelectorModal", () => ({
  LLMSelectorModal: () => null,
}));

jest.mock("../../../../../hooks", () => ({
  ...jest.requireActual("../../../../../hooks"),
  useAccessToken: () => "test-token",
  // The model list makes requests of its own, which would use up the answers
  // each test lines up for the page.
  useOpenRouterModels: () => ({ providers: [], availability: null }),
}));
let mockModelAvailability: unknown = null;
jest.mock("../../../../../hooks/useModelAvailability", () => ({
  useModelAvailability: () => mockModelAvailability,
}));

const toastError = jest.fn();

jest.mock("sonner", () => ({
  __esModule: true,
  toast: { error: (...args: unknown[]) => toastError(...args) },
}));

const deleteEvaluator = jest.fn();
const deleteEvaluatorVersion = jest.fn();

jest.mock("../../../../../lib/evaluatorApi", () => ({
  ...jest.requireActual("../../../../../lib/evaluatorApi"),
  deleteEvaluator: (...args: unknown[]) => deleteEvaluator(...args),
  deleteEvaluatorVersion: (...args: unknown[]) =>
    deleteEvaluatorVersion(...args),
}));

jest.mock(
  "../../../../../components/evaluators/DuplicateEvaluatorButton",
  () => ({
    DuplicateEvaluatorButton: ({
      evaluator,
      onCreated,
    }: {
      evaluator: { name: string };
      onCreated?: (e: { uuid: string; name: string }) => void;
    }) => (
      <button onClick={() => onCreated?.({ uuid: "ev-copy", name: "Copy" })}>
        Duplicate {evaluator.name}
      </button>
    ),
  }),
);

// The trend chart cannot be laid out in jsdom; a stand-in shows which lines
// the Agreement tab asks it to draw.
jest.mock("../../../../../components/charts/AgreementTrendChart", () => ({
  AgreementTrendChart: ({
    points,
    renderHover,
  }: {
    points: {
      key: string;
      label: string;
      agreement: number | null;
      live?: boolean;
    }[];
    renderHover?: (key: string, label: string) => React.ReactNode;
  }) => (
    <div data-testid="trend-chart">
      <span data-testid="trend-points">
        {points
          .map((p) => `${p.label} ${p.agreement}${p.live ? " live" : ""}`)
          .join("; ")}
      </span>
      {points.map((p) => (
        <div key={p.key} data-testid={`hover-${p.key}`}>
          {renderHover?.(p.key, p.label)}
        </div>
      ))}
    </div>
  ),
  TrendHoverBox: ({
    label,
    children,
  }: {
    label: React.ReactNode;
    children: React.ReactNode;
  }) => (
    <div>
      <div data-testid="hover-label">{label}</div>
      {children}
    </div>
  ),
}));

import EvaluatorDetailPage from "../page";

const EVALUATOR = {
  uuid: "eval-1",
  name: "Refund policy",
  description: "Checks the reply follows the refund policy",
  data_type: "text",
  kind: "single",
  output_type: "binary",
  owner_user_id: "user-1",
  slug: null,
  live_version_id: "ver-1",
  live_version_index: 0,
  evaluator_type: "llm",
  versions: [
    {
      uuid: "ver-1",
      version_number: 1,
      judge_model: "openai/gpt-4o",
      system_prompt: "Grade the reply",
      output_config: null,
      variables: null,
      created_at: "2026-07-15T10:00:00Z",
    },
    {
      uuid: "ver-2",
      version_number: 2,
      judge_model: "anthropic/claude-sonnet-4",
      system_prompt: "Grade the reply strictly",
      output_config: null,
      variables: null,
      created_at: "2026-07-16T10:00:00Z",
    },
  ],
};

const originalFetch = global.fetch;

function mockEvaluator(overrides: Record<string, unknown> = {}) {
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => ({ ...EVALUATOR, ...overrides }),
  }) as unknown as typeof fetch;
}

// jsdom reports a single history entry. Most tests stand for a reader who
// arrived from another page in the app, so give them one to go back to.
function setHistoryLength(value: number) {
  Object.defineProperty(window.history, "length", {
    configurable: true,
    value,
  });
}

beforeEach(() => {
  process.env.NEXT_PUBLIC_BACKEND_URL = "http://localhost:8000";
  setHistoryLength(2);
  window.sessionStorage.clear();
  mockEvaluator();
});

afterEach(() => {
  // Every test in this file reads the same fake address. Clearing it here,
  // rather than at the end of the test that sets it, keeps a failure from
  // leaving ?edit=1 on for the tests that follow.
  searchParams = new URLSearchParams();
  global.fetch = originalFetch;
  jest.clearAllMocks();
});

// Tool call correctness is judged by an AI judge like any other evaluator, so a
// new version of it keeps its prompt and model. Saving one without them would
// turn the judge off.
const TOOL_CALL_EVALUATOR = {
  ...EVALUATOR,
  name: "Tool call correctness",
  evaluator_type: "tool-call",
  versions: [
    {
      uuid: "ver-1",
      version_number: 1,
      judge_model: "openai/gpt-4.1",
      system_prompt: "Check the tool calls",
      output_config: {
        scale: [
          { value: true, name: "Correct", description: "Right tool call." },
          { value: false, name: "Wrong", description: "Wrong tool call." },
        ],
      },
      variables: null,
      created_at: "2026-07-15T10:00:00Z",
    },
  ],
};

function mockToolCallSave() {
  const fetchMock = jest
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      status: 200,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => TOOL_CALL_EVALUATOR,
    })
    .mockResolvedValue({
      ok: true,
      status: 201,
      headers: new Headers({ "content-type": "application/json" }),
      json: async () => ({ uuid: "ver-2" }),
    });
  global.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
}

function versionPost(fetchMock: jest.Mock) {
  return fetchMock.mock.calls.find(
    ([url, init]) =>
      typeof url === "string" &&
      url.includes("/versions") &&
      (init as RequestInit | undefined)?.method === "POST",
  );
}

describe("a new version of a tool call evaluator", () => {
  it("asks for the prompt and model, filled in from the live version", async () => {
    const user = setupUser();
    mockEvaluator(TOOL_CALL_EVALUATOR);
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    expect(screen.getByText("Judge prompt")).toBeInTheDocument();
    expect(screen.getByText("Judge model")).toBeInTheDocument();
    expect(
      screen.getByDisplayValue("Check the tool calls"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /openai\/gpt-4\.1/ }),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("Correct")).toBeInTheDocument();
    expect(
      screen.getByText(
        "New tests will use this prompt version after it is created",
      ),
    ).toBeInTheDocument();
  });

  it("saves the prompt and model with the labels", async () => {
    const user = setupUser();
    const fetchMock = mockToolCallSave();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.click(
      screen.getByRole("button", {
        name: /Create and mark live|Create version/,
      }),
    );

    await waitFor(() => expect(versionPost(fetchMock)).toBeTruthy());
    const body = JSON.parse(
      (versionPost(fetchMock)![1] as RequestInit).body as string,
    );
    expect(body.judge_model).toBe("openai/gpt-4.1");
    expect(body.system_prompt).toBe("Check the tool calls");
    expect(body.output_config.scale).toHaveLength(2);
  });

  it("does not save with the prompt left empty", async () => {
    const user = setupUser();
    const fetchMock = mockToolCallSave();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.clear(screen.getByDisplayValue("Check the tool calls"));
    await user.click(
      screen.getByRole("button", {
        name: /Create and mark live|Create version/,
      }),
    );

    expect(versionPost(fetchMock)).toBeUndefined();
  });
});

describe("changing only the order and colours of the options", () => {
  const json = (body: unknown, status = 200) => ({
    ok: status < 400,
    status,
    headers: new Headers({ "content-type": "application/json" }),
    json: async () => body,
    text: async () => JSON.stringify(body),
  });
  const [version] = TOOL_CALL_EVALUATOR.versions;
  const moveSecondRowUp = async (user: ReturnType<typeof setupUser>) => {
    await user.click(await screen.findByRole("button", { name: "Edit" }));
    screen.getAllByRole("button", { name: /Drag to change/ })[1].focus();
    await user.keyboard("{ArrowUp}");
  };
  const note =
    "Only the order and colours changed, so this saves to the current version";

  it("saves to the current version instead of making a new one", async () => {
    const user = setupUser();
    const [yes, no] = version.output_config.scale;
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce(json(TOOL_CALL_EVALUATOR))
      .mockResolvedValue(
        json({ ...version, output_config: { scale: [no, yes] } }),
      );
    global.fetch = fetchMock as unknown as typeof fetch;
    render(<EvaluatorDetailPage />);

    await moveSecondRowUp(user);
    expect(screen.getByText(note)).toBeInTheDocument();
    expect(screen.queryByText(/Summary of change/)).toBeNull();
    expect(screen.queryByRole("checkbox")).toBeNull();
    await user.click(screen.getByRole("button", { name: "Save changes" }));

    await waitFor(() => expect(screen.queryByText("Judge prompt")).toBeNull());
    const [url, init] = fetchMock.mock.calls.at(-1)!;
    expect(url).toContain("/evaluators/eval-1/versions/ver-1/scale-display");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body)).toEqual({
      scale: [{ value: false }, { value: true }],
    });
    // The page behind shows the new order without loading again.
    const badges = screen.getAllByText(/^(True|False)$/);
    expect(badges.map((b) => b.textContent)).toEqual(["False", "True"]);
  });

  it("keeps the window open and says why when the save fails", async () => {
    const user = setupUser();
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(json(TOOL_CALL_EVALUATOR))
      .mockResolvedValue(
        json({ detail: "Not yours" }, 400),
      ) as unknown as typeof fetch;
    render(<EvaluatorDetailPage />);

    await moveSecondRowUp(user);
    await user.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Not yours"));
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it("still makes a new version when the prompt changed too", async () => {
    const user = setupUser();
    mockToolCallSave();
    render(<EvaluatorDetailPage />);

    await moveSecondRowUp(user);
    await user.type(screen.getByDisplayValue("Check the tool calls"), "!");
    expect(screen.queryByText(note)).toBeNull();
    expect(
      screen.getByRole("button", { name: "Create and mark live" }),
    ).toBeInTheDocument();
  });

  it("still makes a new version when starting from an older one", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);
    await user.click(
      await screen.findByRole("button", { name: "Edit, starting from v2" }),
    );
    screen.getAllByRole("button", { name: /Drag to change/ })[1].focus();
    await user.keyboard("{ArrowUp}");
    expect(screen.queryByText(note)).toBeNull();
  });
});

describe("evaluator page header actions", () => {
  it("opens the name and description form from the pencil next to the name", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByLabelText("Edit name and description"));

    expect(
      screen.getByRole("heading", { name: "Edit evaluator" }),
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue("Refund policy")).toBeInTheDocument();
  });

  it("opens the judge prompt form from the Edit button", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByRole("button", { name: "Edit" }));

    expect(screen.getByText("Judge prompt")).toBeInTheDocument();
    // Seeded from the live version rather than starting blank.
    expect(screen.getByDisplayValue("Grade the reply")).toBeInTheDocument();
  });

  it("offers Duplicate and opens the copy once it is created", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(
      await screen.findByRole("button", { name: "Duplicate Refund policy" }),
    );

    expect(push).toHaveBeenCalledWith("/evaluators/ev-copy");
  });

  it("opens the judge prompt form straight away when the address asks for it", async () => {
    searchParams = new URLSearchParams("edit=1");
    render(<EvaluatorDetailPage />);

    expect(await screen.findByText("Judge prompt")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Grade the reply")).toBeInTheDocument();
    // Taken back out, so closing the form and reloading does not reopen it.
    expect(window.location.search).toBe("?tab=prompts");
  });

  it("deletes the evaluator and returns to the page it was opened from", async () => {
    deleteEvaluator.mockResolvedValue(undefined);
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByLabelText("Delete evaluator"));
    expect(
      screen.getByRole("heading", { name: "Delete evaluator" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Are you sure you want to delete "Refund policy"/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(deleteEvaluator).toHaveBeenCalledWith("eval-1", "test-token"),
    );
    // Not the evaluator list, which has no sidebar entry.
    await waitFor(() => expect(back).toHaveBeenCalled());
    expect(push).not.toHaveBeenCalled();
  });

  it("keeps the page open when the delete fails", async () => {
    deleteEvaluator.mockRejectedValue(
      new Error("Evaluator is used by 2 tests"),
    );
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByLabelText("Delete evaluator"));
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(deleteEvaluator).toHaveBeenCalled());
    // The reason the backend gave is shown, not swallowed.
    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Evaluator is used by 2 tests"),
    );
    expect(back).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    // The confirmation stays up so the reader can try again.
    expect(
      screen.getByRole("heading", { name: "Delete evaluator" }),
    ).toBeInTheDocument();
  });
});

describe("a judge model that cannot be used", () => {
  afterEach(() => {
    mockModelAvailability = null;
  });

  it("says so under the current version, and how to move off it", async () => {
    // OpenRouter no longer lists the current version's model.
    mockModelAvailability = {
      models: new Map([["anthropic/claude-sonnet-4", { expiresOn: null }]]),
      privacyAllowed: null,
    };
    render(<EvaluatorDetailPage />);
    expect(
      await screen.findByText(
        "This model is no longer available. Pick another model.",
      ),
    ).toBeInTheDocument();
  });

  it("says nothing while the model list has not loaded", async () => {
    render(<EvaluatorDetailPage />);
    await screen.findByText("Grade the reply");
    expect(screen.queryByText(/no longer available/)).toBeNull();
  });
});

describe("the versions and the one on screen", () => {
  it("opens on the current version and shows only its details", async () => {
    render(<EvaluatorDetailPage />);

    // v1 is the current one, so its prompt is what the reader sees.
    expect(await screen.findByText("Grade the reply")).toBeInTheDocument();
    expect(screen.queryByText("Grade the reply strictly")).toBeNull();
    // Both versions are listed to switch between.
    expect(screen.getByRole("button", { name: /^v1/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^v2/ })).toBeInTheDocument();
  });

  it("shows a version's details when it is picked from the list", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByRole("button", { name: /^v2/ }));

    expect(screen.getByText("Grade the reply strictly")).toBeInTheDocument();
    expect(screen.queryByText("Grade the reply")).toBeNull();
    // The version that is not current can be made current from its details.
    expect(
      screen.getByRole("button", { name: "Mark as current" }),
    ).toBeInTheDocument();
  });

  it("starts the judge prompt form from the version whose Edit was used", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    // v2 is not the current version, so its prompt is not on screen yet.
    await user.click(await screen.findByLabelText("Edit, starting from v2"));

    // The form is seeded from v2, not from the current version.
    expect(
      screen.getByDisplayValue("Grade the reply strictly"),
    ).toBeInTheDocument();
  });

  it("makes a version the current one from its own row", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    // Only the version that is not current offers this.
    const markButtons = await screen.findAllByLabelText("Mark as current");
    expect(markButtons).toHaveLength(1);

    await user.click(markButtons[0]);

    await waitFor(() =>
      expect(
        (global.fetch as jest.Mock).mock.calls.some(
          ([url, init]) =>
            String(url).endsWith("/evaluators/eval-1/versions/live") &&
            JSON.parse(String(init.body)).version_uuid === "ver-2",
        ),
      ).toBe(true),
    );
  });

  it("opens on the newest version when none is marked current", async () => {
    mockEvaluator({ live_version_id: null, live_version_index: null });
    render(<EvaluatorDetailPage />);

    expect(
      await screen.findByText("Grade the reply strictly"),
    ).toBeInTheDocument();
  });
});

describe("deleting a version", () => {
  it("offers the bin only on versions that are not the current one", async () => {
    render(<EvaluatorDetailPage />);

    const bins = await screen.findAllByLabelText(/^Delete v/);
    expect(bins).toHaveLength(1);
    expect(bins[0]).toHaveAttribute("aria-label", "Delete v2");
  });

  it("deletes the version and takes it off the list", async () => {
    const user = setupUser();
    deleteEvaluatorVersion.mockResolvedValue(undefined);
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByLabelText("Delete v2"));
    await user.click(await screen.findByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(deleteEvaluatorVersion).toHaveBeenCalledWith(
        "eval-1",
        "ver-2",
        "test-token",
      ),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("Delete v2")).not.toBeInTheDocument(),
    );
    // The details fall back to the current version.
    expect(screen.getByText("Grade the reply")).toBeInTheDocument();
  });

  it("says why when the version cannot be deleted", async () => {
    const user = setupUser();
    deleteEvaluatorVersion.mockRejectedValue(
      new Error(
        "Cannot delete the live version. Set another version live first.",
      ),
    );
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByLabelText("Delete v2"));
    await user.click(await screen.findByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Cannot delete the live version. Set another version live first.",
      ),
    );
    expect(screen.getByLabelText("Delete v2")).toBeInTheDocument();
  });
});

describe("getting back out of the page", () => {
  it("goes back to wherever the reader came from", async () => {
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByRole("button", { name: "Back" }));

    expect(back).toHaveBeenCalled();
    // The evaluator list has no sidebar entry, so the page never links to it.
    expect(screen.queryByRole("link", { name: "Evaluators" })).toBeNull();
  });

  it("does not draw Back when the tab was opened straight on this address", async () => {
    // The evaluator previews open this page in a new tab, and a new tab has
    // no earlier page, so Back would do nothing at all. The sidebar is still
    // there to get anywhere.
    setHistoryLength(1);
    render(<EvaluatorDetailPage />);

    await screen.findByRole("heading", { name: "Refund policy" });
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });
});

describe("deleting with nowhere to go back to", () => {
  it("leaves the page instead of stranding the reader in the confirmation", async () => {
    // A tab opened straight on this address has no earlier page.
    setHistoryLength(1);
    deleteEvaluator.mockResolvedValue(undefined);
    const user = setupUser();
    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByLabelText("Delete evaluator"));
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(push).toHaveBeenCalledWith("/agents"));
    expect(back).not.toHaveBeenCalled();
  });
});

describe("after creating a version", () => {
  it("shows the version that was just created, even when it is not made current", async () => {
    const user = setupUser();
    const withV3 = {
      ...EVALUATOR,
      // v1 stays the current one: the tick box was unticked.
      versions: [
        ...EVALUATOR.versions,
        {
          uuid: "ver-3",
          version_number: 3,
          judge_model: "openai/gpt-4o",
          system_prompt: "Grade the reply gently",
          output_config: null,
          variables: null,
          created_at: "2026-07-17T10:00:00Z",
        },
      ],
    };
    // First load, then the POST, then the reload that follows it.
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => EVALUATOR,
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 201,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => ({ uuid: "ver-3" }),
      })
      .mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => withV3,
      });
    global.fetch = fetchMock as unknown as typeof fetch;

    render(<EvaluatorDetailPage />);

    await user.click(await screen.findByRole("button", { name: "Edit" }));
    await user.click(screen.getByRole("checkbox"));
    await user.click(screen.getByRole("button", { name: "Create version" }));

    // The new v3 is on screen, not the current v1.
    expect(
      await screen.findByText("Grade the reply gently"),
    ).toBeInTheDocument();
    expect(screen.queryByText("Grade the reply strictly")).toBeNull();
  });
});

describe("the Agreement tab", () => {
  it("draws the agreement trend across versions", async () => {
    searchParams = new URLSearchParams("tab=agreement");
    const trend = {
      evaluator_id: "eval-1",
      evaluator_name: "Refund policy",
      bucket: "week",
      days: 90,
      filters: { task_id: null, version_id: null },
      versions: [
        {
          version_id: "ver-1",
          version_number: 1,
          is_live: true,
          current: 0.8,
          pair_count: 4,
          kappa: 0.5,
          kappa_type: "cohen",
        },
      ],
      tasks: [],
    };
    global.fetch = jest.fn((url: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => (String(url).includes("/trend") ? trend : EVALUATOR),
      }),
    ) as unknown as typeof fetch;
    render(<EvaluatorDetailPage />);
    expect(await screen.findByTestId("trend-points")).toHaveTextContent(
      /^v1 0.8 live$/,
    );
    const hover = screen.getByTestId("hover-ver-1");
    expect(within(hover).getByTestId("hover-label")).toHaveTextContent(
      "v1Live",
    );
    expect(hover).toHaveTextContent("80%Kappa0.50");
    // The hover uses the roomier cell, with a larger number than the table.
    expect(within(hover).getByText("80%").className).toContain("text-base");
    // No chance number for this version, so no chance line.
    expect(within(hover).queryByText(/^Chance/)).not.toBeInTheDocument();
    // The chart has no chance marks of its own, so no key explains them.
    expect(
      screen.queryByText("Agreement expected by chance alone"),
    ).not.toBeInTheDocument();
    expect(within(hover).getByTestId("agreement-fill").style.width).toBe("80%");
    expect(
      (global.fetch as jest.Mock).mock.calls.some(([url]) =>
        /\/trend\?$/.test(String(url)),
      ),
    ).toBe(true);
  });

  it("shows the reason in the hover when a version has no kappa", async () => {
    searchParams = new URLSearchParams("tab=agreement");
    const trend = {
      evaluator_id: "eval-1",
      evaluator_name: "Refund policy",
      bucket: "week",
      days: 90,
      filters: { task_id: null, version_id: null },
      versions: [
        {
          version_id: "ver-2",
          version_number: 2,
          is_live: false,
          current: 0.5,
          pair_count: 1,
          kappa: null,
          kappa_type: "cohen",
          kappa_blank_reason: "too_few_items",
          chance_agreement: 0.5,
        },
      ],
      tasks: [],
    };
    global.fetch = jest.fn((url: string) =>
      Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ "content-type": "application/json" }),
        json: async () => (String(url).includes("/trend") ? trend : EVALUATOR),
      }),
    ) as unknown as typeof fetch;
    render(<EvaluatorDetailPage />);
    const hover = await screen.findByTestId("hover-ver-2");
    expect(hover).toHaveTextContent("50%KappaToo few items");
    // The chance is spelled out under the bar.
    expect(within(hover).getByText("Chance 50%")).toBeInTheDocument();
    expect(within(hover).getByTestId("hover-label").textContent).toBe("v2");
    expect(within(hover).getByTestId("chance-tick").style.left).toBe("50%");
  });
});
