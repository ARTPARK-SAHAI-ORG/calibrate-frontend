import { act, render, screen, waitFor, setupUser } from "@/test-utils";
jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));
import { toast } from "sonner";
import { useConfigureTraceValues } from "../useConfigureTraceValues";
import type { EvaluatorData } from "@/lib/evaluatorApi";

const fetchAgentEvaluators = jest.fn();
const saveEvaluatorTraceVariables = jest.fn();
jest.mock("../../../lib/evaluatorApi", () => ({
  fetchAgentEvaluators: (...args: unknown[]) => fetchAgentEvaluators(...args),
  saveEvaluatorTraceVariables: (...args: unknown[]) =>
    saveEvaluatorTraceVariables(...args),
}));
jest.mock("../../../lib/tracesApi", () => ({
  fetchTraces: () => Promise.resolve({ total: 0, items: [] }),
}));
const reportError = jest.fn();
jest.mock("../../../lib/reportError", () => ({
  reportError: (...args: unknown[]) => reportError(...args),
}));

const evaluator = (
  uuid: string,
  traceVariables: Record<string, string> | null,
): EvaluatorData =>
  ({
    uuid,
    name: uuid,
    description: "",
    evaluator_type: "llm-general",
    live_version: { variables: [{ name: "reply" }] },
    trace_variables: traceVariables,
  }) as EvaluatorData;

const onRefresh = jest.fn();

function Harness({ accessToken = "token" }: { accessToken?: string | null }) {
  const { button, dialog, configure, loadingFor, isOpen } =
    useConfigureTraceValues({
      agentUuid: "agent-1",
      agentNature: "general",
      accessToken,
      onRefresh,
    });
  return (
    <>
      {button}
      <button type="button" onClick={() => configure("needs-two")}>
        Only needs-two
      </button>
      <button type="button" onClick={() => configure("needs-one")}>
        Only needs-one
      </button>
      <p data-testid="loading-for">{String(loadingFor)}</p>
      <p data-testid="is-open">{String(isOpen)}</p>
      {dialog}
    </>
  );
}

const configureNow = () =>
  screen.getByRole("button", { name: "Configure now" });
const dialogTitle = () =>
  screen.queryByRole("heading", { name: "Configure for traces" });
const source = () => screen.findByRole("button", { name: "Source for reply" });

async function pick(user: ReturnType<typeof setupUser>, option: string) {
  await user.click(await source());
  await user.click(screen.getByRole("option", { name: new RegExp(`^${option}(?! ID)`) }));
}

// With one evaluator the dialog does not name it, so the save says which it was.
async function saveAndExpect(
  user: ReturnType<typeof setupUser>,
  uuid: string,
) {
  saveEvaluatorTraceVariables.mockResolvedValue(undefined);
  await pick(user, "Input");
  await user.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() =>
    expect(saveEvaluatorTraceVariables).toHaveBeenCalledWith(
      "agent-1",
      uuid,
      { reply: "input" },
      "token",
    ),
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.setItem("access_token", "token");
});
afterEach(() => localStorage.removeItem("access_token"));

it("opens the dialog with only the evaluators still missing values", async () => {
  const user = setupUser();
  fetchAgentEvaluators.mockResolvedValue([
    evaluator("needs-one", null),
    evaluator("finished", { reply: "input" }),
    evaluator("needs-two", null),
  ]);
  render(<Harness />);

  await user.click(configureNow());

  expect(
    await screen.findByRole("heading", { name: "Configure needs-one for traces" }),
  ).toBeInTheDocument();
  expect(fetchAgentEvaluators).toHaveBeenCalledWith("agent-1", "token");

  saveEvaluatorTraceVariables.mockResolvedValue(undefined);
  await pick(user, "Input");
  await user.click(screen.getByRole("button", { name: "Save and next" }));
  expect(
    await screen.findByRole("heading", { name: "Configure needs-two for traces" }),
  ).toBeInTheDocument();
});

it("hands the agent type to the dialog", async () => {
  const user = setupUser();
  fetchAgentEvaluators.mockResolvedValue([evaluator("one", null)]);
  render(<Harness />);

  await user.click(configureNow());

  await user.click(await source());
  const options = screen.getAllByRole("option").map((o) => o.textContent);
  expect(options.some((o) => o?.startsWith("Output"))).toBe(true);
  expect(options.some((o) => o?.startsWith("Agent reply"))).toBe(false);
});

it("keeps the button on screen and busy while loading", async () => {
  const user = setupUser();
  let finish: (list: EvaluatorData[]) => void = () => {};
  fetchAgentEvaluators.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(<Harness />);

  await user.click(configureNow());

  expect(configureNow()).toBeDisabled();
  finish([]);
  await waitFor(() => expect(configureNow()).toBeEnabled());
});

it("shows a message and opens nothing when the fetch fails", async () => {
  const user = setupUser();
  const failure = new Error("offline");
  fetchAgentEvaluators.mockRejectedValue(failure);
  render(<Harness />);

  await user.click(configureNow());

  await waitFor(() =>
    expect(toast.error).toHaveBeenCalledWith("Could not load your evaluators"),
  );
  expect(reportError).toHaveBeenCalledWith(
    "Error fetching agent evaluators:",
    failure,
  );
  expect(dialogTitle()).not.toBeInTheDocument();
  expect(configureNow()).toBeEnabled();
});

it("opens nothing and checks again when no evaluator is missing values", async () => {
  const user = setupUser();
  fetchAgentEvaluators.mockResolvedValue([
    evaluator("finished", { reply: "input" }),
  ]);
  render(<Harness />);

  await user.click(configureNow());

  await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  expect(dialogTitle()).not.toBeInTheDocument();
});

it("does nothing without an access token", async () => {
  const user = setupUser();
  render(<Harness accessToken={null} />);

  await user.click(configureNow());

  expect(fetchAgentEvaluators).not.toHaveBeenCalled();
});

it("saves, checks eligibility again after each save, and closes after the last", async () => {
  const user = setupUser();
  fetchAgentEvaluators.mockResolvedValue([
    evaluator("one", null),
    evaluator("two", null),
  ]);
  saveEvaluatorTraceVariables.mockResolvedValue(undefined);
  render(<Harness />);

  await user.click(configureNow());
  await pick(user, "Input");
  await user.click(screen.getByRole("button", { name: "Save and next" }));

  await waitFor(() => expect(onRefresh).toHaveBeenCalledTimes(1));
  expect(saveEvaluatorTraceVariables).toHaveBeenCalledWith(
    "agent-1",
    "one",
    { reply: "input" },
    "token",
  );

  await pick(user, "Labels");
  await user.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() => expect(dialogTitle()).not.toBeInTheDocument());
  expect(onRefresh).toHaveBeenCalledTimes(2);
});

it("does not check eligibility again when a save fails, and stays open", async () => {
  const user = setupUser();
  fetchAgentEvaluators.mockResolvedValue([evaluator("one", null)]);
  saveEvaluatorTraceVariables.mockRejectedValue(new Error("Bad value"));
  render(<Harness />);

  await user.click(configureNow());
  await pick(user, "Input");
  await user.click(screen.getByRole("button", { name: "Save" }));

  expect(await screen.findByRole("alert")).toHaveTextContent("Bad value");
  expect(onRefresh).not.toHaveBeenCalled();
  expect(dialogTitle()).toBeInTheDocument();
});

it("closes from the dialog's header Close button", async () => {
  const user = setupUser();
  fetchAgentEvaluators.mockResolvedValue([evaluator("one", null)]);
  render(<Harness />);

  await user.click(configureNow());
  await screen.findByRole("heading", { name: "Configure for traces" });
  await user.click(screen.getByRole("button", { name: "Close" }));

  expect(dialogTitle()).not.toBeInTheDocument();
});

it("opens the dialog with only the one evaluator asked for, loading for it alone", async () => {
  const user = setupUser();
  let finish: (list: EvaluatorData[]) => void = () => {};
  fetchAgentEvaluators.mockReturnValue(
    new Promise((resolve) => {
      finish = resolve;
    }),
  );
  render(<Harness />);

  await user.click(screen.getByRole("button", { name: "Only needs-two" }));

  expect(screen.getByTestId("loading-for")).toHaveTextContent("needs-two");
  expect(configureNow()).toBeEnabled();
  finish([evaluator("needs-one", null), evaluator("needs-two", null)]);
  await screen.findByRole("heading", { name: "Configure for traces" });
  expect(screen.queryByText(/^Evaluator \d of/)).not.toBeInTheDocument();
  expect(screen.getByTestId("loading-for")).toHaveTextContent("null");
  await saveAndExpect(user, "needs-two");
});

it("counts only the latest click's answer, and keeps loading for it until it lands", async () => {
  const user = setupUser();
  const finishers: ((list: EvaluatorData[]) => void)[] = [];
  fetchAgentEvaluators.mockImplementation(
    () => new Promise((resolve) => finishers.push(resolve)),
  );
  const list = [evaluator("needs-one", null), evaluator("needs-two", null)];
  render(<Harness />);

  await user.click(screen.getByRole("button", { name: "Only needs-one" }));
  await user.click(screen.getByRole("button", { name: "Only needs-two" }));
  await act(async () => finishers[0](list));

  expect(dialogTitle()).not.toBeInTheDocument();
  expect(screen.getByTestId("loading-for")).toHaveTextContent("needs-two");

  finishers[1](list);
  await screen.findByRole("heading", { name: "Configure for traces" });
  expect(screen.queryByText(/^Evaluator \d of/)).not.toBeInTheDocument();
  expect(screen.getByTestId("loading-for")).toHaveTextContent("null");
  expect(screen.getByTestId("is-open")).toHaveTextContent("true");
  await saveAndExpect(user, "needs-two");
});

it("opens the one evaluator asked for even when all its values are already chosen", async () => {
  const user = setupUser();
  fetchAgentEvaluators.mockResolvedValue([
    evaluator("needs-one", { reply: "input" }),
  ]);
  render(<Harness />);

  await user.click(screen.getByRole("button", { name: "Only needs-one" }));

  expect(await screen.findByRole("heading", { name: "Configure for traces" })).toBeInTheDocument();
  expect(onRefresh).not.toHaveBeenCalled();
});
