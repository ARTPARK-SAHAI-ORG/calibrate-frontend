import { render, screen, waitFor, within, setupUser } from "@/test-utils";
import { TraceVariablesDialog } from "../TraceVariablesDialog";
import type { EvaluatorData } from "@/lib/evaluatorApi";
import {
  fetchTrace,
  fetchTraces,
  previewTraceVariables,
  type TraceDetail,
  type TraceSummary,
} from "@/lib/tracesApi";

jest.mock("../../../lib/tracesApi", () => ({
  __esModule: true,
  ...jest.requireActual("../../../lib/tracesApi"),
  fetchTraces: jest.fn(),
  fetchTrace: jest.fn(),
  previewTraceVariables: jest.fn(),
}));

const mockFetchTraces = fetchTraces as jest.Mock;
const mockFetchTrace = fetchTrace as jest.Mock;
const mockPreview = previewTraceVariables as jest.Mock;

const LATEST: TraceDetail = {
  uuid: "t1",
  agent_id: "agent-1",
  message_id: null,
  conversation_id: null,
  input: "My child has loose motions",
  output: { response: "Give fluids and ORS" },
  metadata: [
    { key: "expert_answer", value: "Give ORS after every stool" },
    { key: "language", value: "Hindi" },
  ],
  labels: ["pilot", "hindi"],
  created_at: "2026-11-26T10:00:00Z",
  updated_at: "2026-11-26T10:00:00Z",
};

// What the backend reads from LATEST at each part.
const LATEST_PARTS: Record<string, string> = {
  input: "My child has loose motions",
  "output.response": "Give fluids and ORS",
  labels: "pilot, hindi",
  "metadata.expert_answer": "Give ORS after every stool",
  "metadata.language": "Hindi",
};

const FIXED_ROW = "Fixed valueType a value that is the same for every trace";

// The dialog reads the menus' values by sending each part as its own variable;
// any other call is the test on a trace, answered with `answer`.
function answerPreview(answer: { values: unknown[] } = { values: [] }) {
  mockPreview.mockImplementation(
    async (_tok, _agent, _trace, vars: Record<string, string>) =>
      vars.input === "input"
        ? {
            values: Object.keys(vars).map((part) => ({
              variable: part,
              source: part,
              value: LATEST_PARTS[part] ?? null,
            })),
          }
        : answer,
  );
}

const evaluator = (
  traceVariables?: Record<string, string> | null,
  over: Partial<EvaluatorData> = {},
): EvaluatorData => ({
  uuid: "ev-1",
  name: "Agrees with the nurse",
  description: "",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  live_version: { variables: [{ name: "nurse_reply" }, { name: "language" }] },
  trace_variables: traceVariables,
  ...over,
});

function withTraces(latest: TraceDetail | null = LATEST) {
  mockFetchTraces.mockResolvedValue({
    items: latest
      ? [
          {
            uuid: latest.uuid,
            created_at: new Date(Date.now() - 2 * 60_000).toISOString(),
            input_preview: "My child has loose motions",
          },
          {
            uuid: "t2",
            created_at: new Date(Date.now() - 30 * 3600_000).toISOString(),
            input_preview: "Can I give honey?",
          },
        ]
      : [],
  });
  if (latest) mockFetchTrace.mockResolvedValue(latest);
}

beforeEach(() => {
  localStorage.setItem("access_token", "tok");
  mockFetchTraces.mockReset();
  mockFetchTrace.mockReset();
  mockPreview.mockReset();
  answerPreview();
  withTraces();
});
afterEach(() => localStorage.removeItem("access_token"));

function setup({
  evaluators = [evaluator()],
  agentNature = "general",
  onSave = jest.fn().mockResolvedValue(undefined),
  fromTrace,
  title,
}: {
  evaluators?: EvaluatorData[];
  agentNature?: "conversation" | "general";
  onSave?: jest.Mock;
  fromTrace?: TraceSummary;
  title?: string;
} = {}) {
  const onClose = jest.fn();
  const user = setupUser();
  render(
    <TraceVariablesDialog
      agentUuid="agent-1"
      agentNature={agentNature}
      evaluators={evaluators}
      fromTrace={fromTrace}
      title={title}
      onClose={onClose}
      onSave={onSave}
    />,
  );
  return { user, onClose, onSave };
}

const source = (name: string) =>
  screen.getByRole("button", { name: `Source for ${name}` });
const keyList = (name: string) =>
  screen.getByRole("button", { name: `Metadata key list for ${name}` });
const keyInput = (name: string) =>
  screen.getByLabelText(`Metadata key for ${name}`);
const button = (name: string) => screen.getByRole("button", { name });
const options = () =>
  screen.getAllByRole("option").map((o) => o.textContent);
const code = () => screen.getByTestId("trace-send-code");
const highlighted = () =>
  Array.from(code().querySelectorAll("[data-highlighted]")).map(
    (l) => l.textContent,
  );
const loaded = () => screen.findByRole("button", { name: "Source for nurse_reply" });

async function pick(
  user: ReturnType<typeof setupUser>,
  control: HTMLElement,
  optionName: string,
) {
  await user.click(control);
  await user.click(
    within(screen.getByRole("listbox")).getByRole("option", {
      name: new RegExp(`^${optionName}`),
    }),
  );
}

it("lists every part of a trace with its value in the latest trace", async () => {
  const { user } = setup();
  await loaded();
  await waitFor(() => expect(mockFetchTrace).toHaveBeenCalledWith("tok", "t1"));
  // A general agent has no conversation or message ID to ask for.
  await waitFor(() =>
    expect(mockPreview).toHaveBeenCalledWith("tok", "agent-1", "t1", {
      input: "input",
      "output.response": "output.response",
      "output.tool_calls": "output.tool_calls",
      "feedback.comment": "feedback.comment",
      labels: "labels",
      "metadata.expert_answer": "metadata.expert_answer",
      "metadata.language": "metadata.language",
    }),
  );
  expect(mockPreview).toHaveBeenCalledTimes(1);

  await user.click(source("nurse_reply"));

  expect(screen.getByText("Trace fields")).toBeInTheDocument();
  await user.hover(screen.getByRole("img", { name: "About Trace fields" }));
  // It covers Fixed value, so clicks have to reach the option under it.
  expect(
    (await screen.findByText("Values from your latest trace")).closest(
      ".pointer-events-none",
    ),
  ).not.toBeNull();
  expect(options()).toEqual([
    FIXED_ROW,
    "InputMy child has loose motions",
    "OutputGive fluids and ORS",
    "Tool callsNot in the latest trace",
    "User feedback commentNot in the latest trace",
    "Labelspilot, hindi",
    "Metadataexpert_answer, language",
  ]);
  for (const note of screen.getAllByText("Not in the latest trace")) {
    expect(note).toHaveClass("italic");
  }
});

it("lists a conversation agent's parts by their names for it", async () => {
  const { user } = setup({ agentNature: "conversation" });
  await loaded();
  await waitFor(() =>
    expect(mockPreview).toHaveBeenCalledWith(
      "tok",
      "agent-1",
      "t1",
      expect.objectContaining({ conversation_id: "conversation_id" }),
    ),
  );
  await user.click(source("nurse_reply"));

  expect(
    screen.getAllByRole("option").map((o) => o.firstChild?.firstChild?.textContent),
  ).toEqual([
    "Fixed value",
    "Conversation",
    "Agent reply",
    "Tool calls",
    "User feedback comment",
    "Labels",
    "Conversation ID",
    "Message ID",
    "Metadata",
  ]);
});

it("says what the user feedback comment and metadata hold on hovering their icons", async () => {
  const { user } = setup();
  await loaded();
  await user.click(source("nurse_reply"));

  const icons = screen.getAllByRole("img", { name: /^About (?!Trace)/ });
  expect(icons.map((i) => i.getAttribute("aria-label"))).toEqual([
    "About User feedback comment",
    "About Metadata",
  ]);
  await user.hover(icons[0]);
  expect(
    await screen.findByText(
      "The comment given by the user along with the feedback for the trace",
    ),
  ).toBeInTheDocument();
  await user.hover(icons[1]);
  expect(
    await screen.findByText("A field your code sent in the trace's metadata"),
  ).toBeInTheDocument();
});

it("is headed Configure for traces when given no title", async () => {
  setup();
  expect(
    await screen.findByRole("heading", { name: "Configure for traces" }),
  ).toBeInTheDocument();
});

it("uses the title it is given as its heading", async () => {
  setup({ title: "Fill in the evaluator values" });
  expect(
    await screen.findByRole("heading", { name: "Fill in the evaluator values" }),
  ).toBeInTheDocument();
});

it("offers the latest trace's metadata keys, and a typed key under Other key", async () => {
  const { user, onSave } = setup();
  await loaded();
  await waitFor(() => expect(mockFetchTrace).toHaveBeenCalled());

  await pick(user, source("nurse_reply"), "Metadata");
  expect(keyList("nurse_reply")).toHaveTextContent("Choose a key");

  await user.click(keyList("nurse_reply"));
  expect(options()).toEqual([
    "expert_answerGive ORS after every stool",
    "languageHindi",
    "Other key",
  ]);
  await user.click(screen.getByRole("option", { name: /^expert_answer/ }));
  expect(keyList("nurse_reply")).toHaveTextContent("expert_answer");

  await pick(user, source("language"), "Metadata");
  await pick(user, keyList("language"), "Other key");
  expect(keyList("language")).toHaveTextContent("Other key");
  expect(keyInput("language")).toHaveAttribute(
    "placeholder",
    "Type a metadata key",
  );
  expect(button("Next")).toBeDisabled();

  await user.type(keyInput("language"), "lang");
  expect(button("Next")).toBeEnabled();

  answerPreview();
  await user.click(button("Next"));
  await user.click(button("Save"));
  expect(onSave).toHaveBeenCalledWith("ev-1", {
    nurse_reply: "metadata.expert_answer",
    language: "metadata.lang",
  });
});

it("asks for a typed key when the latest trace has no metadata", async () => {
  withTraces({ ...LATEST, metadata: null });
  const { user } = setup();
  await loaded();
  await waitFor(() => expect(mockFetchTrace).toHaveBeenCalled());

  await pick(user, source("nurse_reply"), "Metadata");

  expect(
    screen.queryByRole("button", { name: "Metadata key list for nurse_reply" }),
  ).not.toBeInTheDocument();
  expect(keyInput("nurse_reply")).toBeInTheDocument();
});

it("keeps Next off until every variable has a value, and a key for Metadata", async () => {
  const { user } = setup();
  await loaded();
  expect(button("Next")).toBeDisabled();
  expect(
    screen.getByRole("button", { name: /Test on a trace/ }),
  ).toBeDisabled();

  await pick(user, source("nurse_reply"), "Output");
  expect(button("Next")).toBeDisabled();

  await pick(user, source("language"), "Metadata");
  expect(button("Next")).toBeDisabled();

  await pick(user, keyList("language"), "language");
  expect(button("Next")).toBeEnabled();
});

it("shows the metadata entries the code must send, with the latest trace's values", async () => {
  const { user } = setup();
  await loaded();
  await waitFor(() => expect(mockFetchTrace).toHaveBeenCalled());

  expect(code()).toHaveTextContent('"response": "..."');
  expect(code()).toHaveTextContent('"tool_calls": [...]');
  expect(code()).not.toHaveTextContent("metadata");
  expect(highlighted()).toEqual([]);

  await pick(user, source("nurse_reply"), "Metadata");
  await pick(user, keyList("nurse_reply"), "language");
  await pick(user, source("language"), "Metadata");
  await pick(user, keyList("language"), "Other key");
  await user.type(keyInput("language"), "district");

  expect(highlighted()).toEqual([
    '    "metadata": [',
    '      {"key": "language", "value": "Hindi"},',
    '      {"key": "district", "value": "..."}',
    "    ]",
  ]);

  await user.click(button("JavaScript"));
  expect(highlighted()[1]).toBe('      { key: "language", value: "Hindi" },');
});

it("opens again on the saved choices", async () => {
  setup({
    evaluators: [
      evaluator({
        nurse_reply: "metadata.expert_answer",
        language: "metadata.lang_code",
      }),
    ],
  });
  await loaded();
  await waitFor(() => expect(mockFetchTrace).toHaveBeenCalled());

  expect(source("nurse_reply")).toHaveTextContent("Metadata");
  expect(keyList("nurse_reply")).toHaveTextContent("expert_answer");
  // A saved key the latest trace does not have is typed.
  expect(keyList("language")).toHaveTextContent("Other key");
  expect(keyInput("language")).toHaveValue("lang_code");
  expect(button("Next")).toBeEnabled();
});

it("still shows a saved value this agent's list does not offer", async () => {
  const { user } = setup({
    evaluators: [evaluator({ nurse_reply: "message_id", language: "labels" })],
  });
  await loaded();

  expect(source("nurse_reply")).toHaveTextContent("Message ID");
  await user.click(source("nurse_reply"));
  expect(screen.getAllByRole("option").at(-1)).toHaveTextContent("Message ID");
});

describe("with no traces", () => {
  beforeEach(() => withTraces(null));

  it("is one step, with no callout and no stepper, and saves", async () => {
    const { user, onSave, onClose } = setup();
    await loaded();

    expect(
      screen.queryByText(/Applies to new traces only/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText("Test on a trace")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Next" })).not.toBeInTheDocument();
    expect(button("Save")).toBeDisabled();

    await user.click(source("nurse_reply"));
    expect(screen.getByText("Trace fields")).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: "About Trace fields" }),
    ).not.toBeInTheDocument();
    // With no trace to read, each part says what it is, in full.
    expect(options()).toEqual([
      FIXED_ROW,
      "InputThe input sent to the agent",
      "OutputThe agent's output for the input",
      "Tool callsThe tools called by the agent",
      "User feedback commentThe user's feedback comment on the reply, if any",
      "LabelsThe labels on the trace",
      "MetadataA field in the trace's metadata",
    ]);
    expect(screen.getByText("The input sent to the agent")).not.toHaveClass(
      "truncate",
    );
    await user.click(screen.getByRole("option", { name: /^Input/ }));
    await pick(user, source("language"), "Metadata");
    await user.type(keyInput("language"), " lang ");
    await user.click(button("Save"));

    expect(onSave).toHaveBeenCalledWith("ev-1", {
      nurse_reply: "input",
      language: "metadata.lang",
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(mockFetchTrace).not.toHaveBeenCalled();
  });

  it("is one step too when the traces cannot be loaded", async () => {
    mockFetchTraces.mockRejectedValue(new Error("down"));
    setup();
    await loaded();
    expect(button("Save")).toBeInTheDocument();
  });
});

describe("testing on a trace", () => {
  const chosen = { nurse_reply: "metadata.expert_answer", language: "metadata.language" };

  it("shows what the evaluator gets from the chosen trace", async () => {
    answerPreview({
      values: [
        { variable: "nurse_reply", source: chosen.nurse_reply, value: "Give honey" },
        { variable: "language", source: chosen.language, value: "Tamil" },
      ],
    });
    const { user } = setup({ evaluators: [evaluator(chosen)] });
    await loaded();

    expect(
      screen.getByText("Applies to new traces only. Existing traces are not scored again."),
    ).toBeInTheDocument();
    await user.click(button("Next"));

    // Nothing is chosen until the user picks a trace.
    expect(button("Select a trace")).toHaveTextContent("Choose a trace");
    expect(
      screen.queryByText("What the evaluator will be given from this trace"),
    ).not.toBeInTheDocument();
    expect(mockPreview).toHaveBeenCalledTimes(1);

    // The latest trace was already read, so it is not asked for again.
    await pick(user, button("Select a trace"), "Input My child has loose motions");
    expect(
      await screen.findByText("Give ORS after every stool"),
    ).toBeInTheDocument();
    expect(screen.getByText("Hindi")).toBeInTheDocument();
    expect(mockPreview).toHaveBeenCalledTimes(1);
    expect(button("Select a trace")).toHaveTextContent(
      "InputMy child has loose motions2 min ago",
    );

    await pick(user, button("Select a trace"), "Input Can I give honey");
    expect(await screen.findByText("Give honey")).toBeInTheDocument();
    expect(mockPreview).toHaveBeenLastCalledWith("tok", "agent-1", "t2", chosen);
    expect(button("Select a trace")).toHaveTextContent("Yesterday");
  });

  it("warns about a value the trace does not have", async () => {
    answerPreview({
      values: [
        { variable: "nurse_reply", source: "labels", value: null },
        { variable: "language", source: chosen.language, value: null },
      ],
    });
    const { user } = setup({
      evaluators: [evaluator({ nurse_reply: "labels", language: chosen.language })],
    });
    await loaded();
    await user.click(button("Next"));
    await pick(user, button("Select a trace"), "Input Can I give honey");

    expect(
      await screen.findByText("This trace has no labels"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/This trace has no metadata entry called/),
    ).toHaveTextContent("This trace has no metadata entry called language");
    expect(
      screen.getByText(/This evaluator will not score traces like this one/),
    ).toHaveTextContent(
      "This evaluator will not score traces like this one. Send the labels in each trace and a language entry in each trace's metadata, or go back to the first step and choose a different value.",
    );

    await user.click(button("Back"));
    expect(source("nurse_reply")).toHaveTextContent("Labels");
  });

  it("shows a failed save at the top and stays open", async () => {
    answerPreview();
    const { user, onClose } = setup({
      evaluators: [evaluator(chosen)],
      onSave: jest.fn().mockRejectedValue(new Error("Unknown trace value")),
    });
    await loaded();
    await user.click(button("Next"));
    await user.click(button("Save"));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Unknown trace value");
    expect(
      alert.compareDocumentPosition(screen.getByText("Select a trace")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
    expect(button("Save")).toBeEnabled();
  });

  it("says a general error when the failure has no message", async () => {
    answerPreview();
    const { user } = setup({
      evaluators: [evaluator(chosen)],
      onSave: jest.fn().mockRejectedValue("nope"),
    });
    await loaded();
    await user.click(button("Next"));
    await user.click(button("Save"));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Failed to save trace values",
    );
  });
});

it("cannot be closed while saving, and closes from the header or outside", async () => {
  withTraces(null);
  let finish = () => {};
  const { user, onClose } = setup({
    evaluators: [evaluator({ nurse_reply: "input", language: "labels" })],
    onSave: jest.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    ),
  });
  await loaded();
  expect(screen.getAllByRole("button", { name: "Close" })).toHaveLength(1);

  await user.click(button("Save"));
  expect(button("Saving...")).toBeDisabled();
  expect(button("Close")).toBeDisabled();

  finish();
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));

  const backdrop = screen
    .getByRole("heading", { name: "Configure for traces" })
    .closest(".fixed") as HTMLElement;
  await user.click(backdrop);
  await user.click(button("Close"));
  expect(onClose).toHaveBeenCalledTimes(3);
});

describe("several evaluators", () => {
  const alpha = () => evaluator(null, { uuid: "a", name: "Alpha" });
  const bravo = () =>
    evaluator({ nurse_reply: "input", language: "labels" }, { uuid: "b", name: "Bravo" });
  const charlie = () =>
    evaluator({ nurse_reply: "input" }, { uuid: "c", name: "Charlie" });

  beforeEach(() => withTraces(null));

  it("shows one at a time, moving to the next missing one after each save", async () => {
    const { user, onSave, onClose } = setup({
      evaluators: [bravo(), alpha(), charlie()],
    });
    await loaded();

    expect(
      screen.getByRole("heading", { name: "Configure Alpha for traces" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2 of 3")).toBeInTheDocument();
    expect(screen.getByLabelText("Bravo")).toHaveClass("bg-teal-500");
    expect(screen.getByLabelText("Alpha")).toHaveClass("bg-foreground");
    expect(screen.getByLabelText("Charlie")).toHaveClass("bg-border");
    expect(source("nurse_reply")).toHaveTextContent("Not set");

    await pick(user, source("nurse_reply"), "Input");
    await pick(user, source("language"), "Labels");
    await user.click(button("Save and next"));

    expect(
      await screen.findByRole("heading", { name: "Configure Charlie for traces" }),
    ).toBeInTheDocument();
    expect(screen.getByText("3 of 3")).toBeInTheDocument();
    expect(onSave).toHaveBeenLastCalledWith("a", {
      nurse_reply: "input",
      language: "labels",
    });
    expect(source("nurse_reply")).toHaveTextContent("Input");
    expect(source("language")).toHaveTextContent("Not set");

    await pick(user, source("language"), "Output");
    await user.click(button("Save"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledTimes(2);
  });
});

it("reads from and tests on the trace it was opened from", async () => {
  const opened = {
    uuid: "t2",
    created_at: new Date(Date.now() - 30 * 3600_000).toISOString(),
    input_preview: "Can I give honey?",
  } as TraceSummary;
  mockFetchTrace.mockResolvedValue({ ...LATEST, uuid: "t2" });
  answerPreview();
  const { user } = setup({
    evaluators: [evaluator({ nurse_reply: "input", language: "labels" })],
    fromTrace: opened,
  });
  await loaded();
  await waitFor(() => expect(mockFetchTrace).toHaveBeenCalledWith("tok", "t2"));

  await user.click(source("nurse_reply"));
  await user.hover(screen.getByRole("img", { name: "About Trace fields" }));
  expect(await screen.findByText("Values from this trace")).toBeInTheDocument();
  expect(options()).toContain("Tool callsNot in this trace");
  expect(screen.queryByText("Not in the latest trace")).not.toBeInTheDocument();
  await user.keyboard("{Escape}");

  await user.click(screen.getByRole("button", { name: "Next" }));
  expect(
    screen.getByRole("button", { name: "Select a trace" }),
  ).toHaveTextContent("Can I give honey?Current trace");
  // Its values were read when the dialog opened, so they are not asked again.
  expect(await screen.findByText("pilot, hindi")).toBeInTheDocument();
  expect(screen.getByText("My child has loose motions", { selector: "p" })).toBeInTheDocument();
  expect(mockPreview).toHaveBeenCalledTimes(1);
});

describe("a fixed value", () => {
  const withDefaults = (traceVariables?: Record<string, string> | null) =>
    evaluator(traceVariables, {
      live_version: {
        variables: [
          { name: "nurse_reply", default: "Give ORS" },
          { name: "language", description: "The language the user spoke" },
          { name: "district" },
        ],
      },
    });
  const fixedBox = (name: string) =>
    document.getElementById(`fixed-value-${name}`) as HTMLTextAreaElement;

  it("starts from the variable's default, or says what to type", async () => {
    const { user } = setup({ evaluators: [withDefaults()] });
    await loaded();

    await pick(user, source("nurse_reply"), "Fixed value");
    expect(source("nurse_reply")).toHaveTextContent("Fixed value");
    expect(
      screen.getByRole("textbox", { name: "Value used for every trace" }),
    ).toBe(fixedBox("nurse_reply"));
    expect(fixedBox("nurse_reply")).toHaveValue("Give ORS");

    await pick(user, source("language"), "Fixed value");
    expect(fixedBox("language")).toHaveValue("");
    expect(fixedBox("language")).toHaveAttribute(
      "placeholder",
      "The language the user spoke",
    );

    await pick(user, source("district"), "Fixed value");
    expect(fixedBox("district")).toHaveAttribute(
      "placeholder",
      "Type a value for {{district}}",
    );
  });

  it("keeps Next and Save off while a box is blank, and saves the text exactly", async () => {
    const { user, onSave } = setup({ evaluators: [withDefaults()] });
    await loaded();
    await pick(user, source("nurse_reply"), "Fixed value");
    await pick(user, source("language"), "Fixed value");
    await pick(user, source("district"), "Labels");
    expect(button("Next")).toBeDisabled();

    await user.type(fixedBox("language"), "   ");
    expect(button("Next")).toBeDisabled();
    expect(
      screen.getByRole("button", { name: /Test on a trace/ }),
    ).toBeDisabled();

    await user.type(fixedBox("language"), "Hindi ");
    expect(button("Next")).toBeEnabled();
    await user.click(button("Next"));
    await user.click(button("Save"));
    expect(onSave).toHaveBeenCalledWith("ev-1", {
      nurse_reply: "fixed:Give ORS",
      language: "fixed:   Hindi ",
      district: "labels",
    });
  });

  it("is chosen again with its text when the dialog reopens", async () => {
    setup({
      evaluators: [
        withDefaults({
          nurse_reply: "fixed:Saved reply",
          language: "labels",
          district: "input",
        }),
      ],
    });
    await loaded();
    expect(source("nurse_reply")).toHaveTextContent("Fixed value");
    expect(fixedBox("nurse_reply")).toHaveValue("Saved reply");
    expect(button("Next")).toBeEnabled();
  });

  it("keeps the typed text when another part is picked and then Fixed value again", async () => {
    const { user } = setup({ evaluators: [withDefaults()] });
    await loaded();
    await pick(user, source("language"), "Fixed value");
    await user.type(fixedBox("language"), "Tamil");
    await pick(user, source("language"), "Labels");
    expect(document.getElementById("fixed-value-language")).toBeNull();

    await pick(user, source("language"), "Fixed value");
    expect(fixedBox("language")).toHaveValue("Tamil");
  });

  it("adds nothing to what the code needs to send", async () => {
    const { user } = setup({ evaluators: [withDefaults()] });
    await loaded();
    await pick(user, source("nurse_reply"), "Fixed value");
    expect(code()).not.toHaveTextContent("metadata");
    expect(highlighted()).toEqual([]);
  });

  it("is shown on the test step without asking the backend about the trace already read", async () => {
    const { user } = setup({
      evaluators: [
        withDefaults({
          nurse_reply: "fixed:Give ORS",
          language: "metadata.language",
          district: "labels",
        }),
      ],
    });
    await loaded();
    await waitFor(() => expect(mockPreview).toHaveBeenCalledTimes(1));
    await user.click(button("Next"));
    await pick(user, button("Select a trace"), "Input My child has loose motions");

    expect(await screen.findByText("Give ORS")).toBeInTheDocument();
    expect(screen.getByText("Hindi")).toBeInTheDocument();
    expect(screen.getByText("pilot, hindi")).toBeInTheDocument();
    expect(mockPreview).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByText(/This evaluator will not score traces like this one/),
    ).not.toBeInTheDocument();
  });

  it("asks the backend about a saved part this agent's list does not offer", async () => {
    answerPreview({
      values: [
        { variable: "district", source: "conversation_id", value: "call-9" },
      ],
    });
    // A general agent's list has no conversation ID, so the first read
    // never asked for it.
    const { user } = setup({
      evaluators: [
        withDefaults({
          nurse_reply: "fixed:Give ORS",
          language: "fixed:Hindi",
          district: "conversation_id",
        }),
      ],
    });
    await loaded();
    await waitFor(() => expect(mockPreview).toHaveBeenCalledTimes(1));
    await user.click(button("Next"));
    await pick(user, button("Select a trace"), "Input My child has loose motions");

    expect(await screen.findByText("call-9")).toBeInTheDocument();
    expect(mockPreview).toHaveBeenLastCalledWith("tok", "agent-1", "t1", {
      district: "conversation_id",
    });
  });

  it("is left out when another trace is asked about", async () => {
    answerPreview({
      values: [{ variable: "district", source: "labels", value: null }],
    });
    const { user } = setup({
      evaluators: [
        withDefaults({
          nurse_reply: "fixed:Give ORS",
          language: "fixed:Hindi",
          district: "labels",
        }),
      ],
    });
    await loaded();
    await user.click(button("Next"));
    await pick(user, button("Select a trace"), "Input Can I give honey");

    expect(await screen.findByText("This trace has no labels")).toBeInTheDocument();
    expect(mockPreview).toHaveBeenLastCalledWith("tok", "agent-1", "t2", {
      district: "labels",
    });
    expect(screen.getByText("Give ORS")).toBeInTheDocument();
    // Only the missing labels are named, never a fixed value.
    expect(
      screen.getByText(/This evaluator will not score traces like this one/),
    ).toHaveTextContent(
      "This evaluator will not score traces like this one. Send the labels in each trace, or go back to the first step and choose a different value.",
    );
  });
});
