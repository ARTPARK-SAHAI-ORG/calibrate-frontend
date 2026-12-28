/**
 * A connection agent with custom fields can run a text simulation: it can be
 * picked for the simulation, and "Text Simulation" in the Launch menu starts
 * a text run.
 */
import React from "react";
import { render, screen, waitFor, setupUser } from "@/test-utils";

jest.mock("next/navigation", () => ({
  __esModule: true,
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    prefetch: jest.fn(),
  }),
  usePathname: () => "/simulations/sim-1",
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({ uuid: "sim-1" }),
  redirect: jest.fn(),
  notFound: jest.fn(),
}));

jest.mock("../../../../../components/AppLayout", () => ({
  AppLayout: ({
    children,
    headerActions,
  }: {
    children: React.ReactNode;
    headerActions?: React.ReactNode;
  }) => (
    <>
      {headerActions}
      {children}
    </>
  ),
  useHideFloatingButton: () => {},
}));

jest.mock("../../../../../hooks", () => ({
  ...jest.requireActual("../../../../../hooks"),
  useAccessToken: () => "test-token",
  useUsesOwnProviderKeys: () => false,
  useOpenRouterModels: () => ({ providers: [], availability: null }),
}));

// The real window lists the library; the page only needs an evaluator chosen.
jest.mock("../../../../../components/agent-tabs/AddEvaluatorsDialog", () => ({
  AddEvaluatorsDialog: ({
    isOpen,
    onAdd,
  }: {
    isOpen: boolean;
    onAdd: (uuids: string[]) => void;
  }) =>
    isOpen ? (
      <button onClick={() => onAdd(["e-1"])}>Add Goal Completion</button>
    ) : null,
}));
jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
import { toast } from "sonner";

import SimulationDetailPage from "../page";

const BACKEND = "https://api.example.com";
const originalFetch = global.fetch;
const originalBackendUrl = process.env.NEXT_PUBLIC_BACKEND_URL;

const ok = (body: unknown) => ({
  ok: true,
  status: 200,
  json: async () => body,
});

const GOAL = {
  uuid: "e-1",
  name: "Goal Completion",
  description: "",
  evaluator_type: "conversation",
  created_at: "2024-01-01",
  updated_at: "2024-01-01",
};

const AGENT = {
  uuid: "agent-1",
  name: "Clinic Bot",
  type: "connection",
  connection_verified: true,
  has_default_inputs: true,
};

let fetchMock: jest.Mock;

/** Adds the one evaluator a new simulation needs, through the Add evaluators window. */
const addGoalCompletion = async (user: ReturnType<typeof setupUser>) => {
  await user.click(screen.getByRole("button", { name: "Add evaluators" }));
  await user.click(
    await screen.findByRole("button", { name: "Add Goal Completion" }),
  );
};

beforeEach(() => {
  process.env.NEXT_PUBLIC_BACKEND_URL = BACKEND;
  fetchMock = jest.fn(async (url: string, init?: RequestInit) => {
    const path = url.replace(BACKEND, "");
    if (path === "/simulations/sim-1" && init?.method === "GET")
      return ok({
        uuid: "sim-1",
        name: "Clinic",
        created_at: "2024-01-01",
        updated_at: "2024-01-01",
      });
    if (path === "/simulations/sim-1" && init?.method === "PUT") return ok({});
    if (path === "/simulations/sim-1/run") return ok({ task_id: "run-1" });
    if (path === "/agents") return ok([AGENT]);
    if (path.startsWith("/evaluators")) return ok([GOAL]);
    if (path === "/personas")
      return ok([{ uuid: "p-1", name: "Anxious parent", description: "" }]);
    if (path === "/scenarios")
      return ok([{ uuid: "s-1", name: "Book a visit", description: "" }]);
    return ok([]);
  });
  global.fetch = fetchMock as unknown as typeof fetch;
});

afterEach(() => {
  global.fetch = originalFetch;
  process.env.NEXT_PUBLIC_BACKEND_URL = originalBackendUrl;
});

it("picks a connection agent with custom fields and launches a text simulation", async () => {
  const user = setupUser();
  render(<SimulationDetailPage />);

  await user.click(
    await screen.findByRole("button", {
      name: "Choose an agent for this simulation",
    }),
  );
  await user.click(await screen.findByText("Clinic Bot"));

  await user.click(screen.getByText("Choose one or more personas"));
  await user.click(await screen.findByText("Anxious parent"));
  await user.click(screen.getByText("Choose one or more scenarios"));
  await user.click(await screen.findByText("Book a visit"));
  await addGoalCompletion(user);

  await user.click(screen.getByRole("button", { name: "Create" }));
  await user.click(await screen.findByRole("button", { name: "Launch" }));

  const text = screen.getByRole("button", { name: "Text Simulation" });
  expect(text).toBeEnabled();
  await user.click(text);

  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith(
      `${BACKEND}/simulations/sim-1/run`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ type: "text" }),
      }),
    ),
  );
});

it("says so in an alert when the first Create is refused", async () => {
  const alert = jest.spyOn(window, "alert").mockImplementation(() => {});
  const put = fetchMock.getMockImplementation()!;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) =>
    url.endsWith("/simulations/sim-1") && init?.method === "PUT"
      ? { ok: false, status: 500, json: async () => ({}) }
      : put(url, init),
  );
  const user = setupUser();
  render(<SimulationDetailPage />);
  await user.click(
    await screen.findByRole("button", {
      name: "Choose an agent for this simulation",
    }),
  );
  await user.click(await screen.findByText("Clinic Bot"));
  await user.click(screen.getByText("Choose one or more personas"));
  await user.click(await screen.findByText("Anxious parent"));
  await user.click(screen.getByText("Choose one or more scenarios"));
  await user.click(await screen.findByText("Book a visit"));
  await addGoalCompletion(user);
  await user.click(screen.getByRole("button", { name: "Create" }));

  await waitFor(() =>
    expect(alert).toHaveBeenCalledWith("Failed to update simulation"),
  );
  expect(screen.getByRole("button", { name: "Create" })).toBeInTheDocument();
  alert.mockRestore();
});

describe("a simulation that is already set up", () => {
  // The PUT is answered only when the test says so, to see the button while
  // the request is going.
  let answerPut: (response: unknown) => void;

  beforeEach(() => {
    jest.mocked(toast.success).mockClear();
    jest.mocked(toast.error).mockClear();
    fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
      const path = url.replace(BACKEND, "");
      if (path === "/simulations/sim-1" && init?.method === "GET")
        return ok({
          uuid: "sim-1",
          name: "Clinic",
          created_at: "2024-01-01",
          updated_at: "2024-01-01",
          agent: {
            uuid: "agent-1",
            name: "Clinic Bot",
            type: "connection",
            config: { connection_verified: true },
          },
          personas: [{ uuid: "p-1", name: "Anxious parent", description: "" }],
          scenarios: [{ uuid: "s-1", name: "Book a visit", description: "" }],
          evaluators: [GOAL],
        });
      if (path === "/simulations/sim-1" && init?.method === "PUT")
        return new Promise((resolve) => {
          answerPut = resolve;
        });
      if (path === "/agents") return ok([AGENT]);
      if (path.startsWith("/evaluators")) return ok([GOAL]);
      if (path.startsWith("/evaluators")) return ok([GOAL]);
      if (path === "/personas")
        return ok([
          { uuid: "p-1", name: "Anxious parent", description: "" },
          { uuid: "p-2", name: "Calm caller", description: "" },
        ]);
      if (path === "/scenarios")
        return ok([{ uuid: "s-1", name: "Book a visit", description: "" }]);
      return ok([]);
    });
  });

  const addCalmCaller = async (user: ReturnType<typeof setupUser>) => {
    await user.click(await screen.findByText("Anxious parent"));
    await user.click(await screen.findByText("Calm caller"));
  };

  it("shows the setup as editable controls, with Save greyed out until a change", async () => {
    const user = setupUser();
    render(<SimulationDetailPage />);

    const save = await screen.findByRole("button", { name: "Save" });
    expect(save).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Add evaluators" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Create evaluator" }),
    ).toBeInTheDocument();

    expect(screen.getByRole("button", { name: "Launch" })).toBeEnabled();

    await addCalmCaller(user);
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
    // A run uses the saved setup, so Launch waits for the save.
    expect(screen.getByRole("button", { name: "Launch" })).toBeDisabled();
  });

  it("sends the changed setup, stays loading until the backend answers, then says it saved", async () => {
    const user = setupUser();
    render(<SimulationDetailPage />);
    await screen.findByRole("button", { name: "Save" });
    await addCalmCaller(user);
    await user.click(screen.getByRole("button", { name: "Save" }));

    const put = fetchMock.mock.calls.find(
      ([, init]) => (init as RequestInit | undefined)?.method === "PUT",
    );
    expect(JSON.parse((put![1] as RequestInit).body as string)).toEqual({
      name: "Clinic",
      agent_uuid: "agent-1",
      persona_uuids: ["p-1", "p-2"],
      scenario_uuids: ["s-1"],
      evaluators: [{ evaluator_uuid: "e-1" }],
    });
    expect(screen.getByRole("button", { name: /Saving/ })).toBeDisabled();
    expect(toast.success).not.toHaveBeenCalled();

    answerPut(ok({}));

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Simulation saved"),
    );
    // What is on screen is now what is saved.
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows the backend's reason when the save is refused", async () => {
    const user = setupUser();
    render(<SimulationDetailPage />);
    await screen.findByRole("button", { name: "Save" });
    await addCalmCaller(user);
    await user.click(screen.getByRole("button", { name: "Save" }));

    answerPut({
      ok: false,
      status: 400,
      json: async () => ({ detail: "Persona p-2 not found" }),
    });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Persona p-2 not found"),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Save" })).toBeEnabled();
  });
});
