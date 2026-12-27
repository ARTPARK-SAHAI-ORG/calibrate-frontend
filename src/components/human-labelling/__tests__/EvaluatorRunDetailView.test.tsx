import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  setupUser,
  within,
  waitOutTooltipDelay,
} from "@/test-utils";

// AnnotationJobView pulls in canvas-confetti and backend API helpers that
// are irrelevant to this presentational view; stub ItemPane with a simple
// marker so ItemDetailPane/EvaluatorRunDetailView tests stay focused on
// their own logic (pagination, filtering, evaluator card rendering).
jest.mock("../AnnotationJobView", () => ({
  __esModule: true,
  ItemPane: ({ item }: { item: { uuid: string } }) => (
    <div data-testid="item-pane">{item.uuid}</div>
  ),
  itemPaneHasOwnPadding: (taskType: string) =>
    taskType === "llm" || taskType === "conversation",
}));

// The evaluator pill row opens EvaluatorPreviewModal, which fetches the
// evaluator's own judging details. Mocked the same way
// EvaluatorPromptPreview.test.tsx and EvaluatorPreviewModal.test.tsx do.
jest.mock("../../../hooks", () => ({
  ...jest.requireActual("../../../hooks"),
  useAccessToken: () => "tok",
}));

jest.mock("../../../lib/evaluatorApi", () => ({
  ...jest.requireActual("../../../lib/evaluatorApi"),
  fetchEvaluatorDetail: jest.fn(),
}));

jest.mock("../../../lib/reportError", () => ({ reportError: jest.fn() }));

import { fetchEvaluatorDetail } from "@/lib/evaluatorApi";

import {
  EvaluatorRunDetailView,
  EvaluatorResultsPane,
  ItemDetailPane,
  evaluatorDisplayName,
  snapshotToItem,
  orderedSnapshotsForRun,
  statusPillClass,
  statusLabel,
  formatAgreement,
  runOutputType,
  valuesComparable,
  valuesMatchOutput,
  computeInterAnnotatorAgreement,
  computeEvaluatorHumanAgreement,
  isBelowFullEvaluatorAgreement,
  summariseEvaluatorRuns,
  agreementExportCell,
  extractEvaluatorVariables,
  exportInputCols,
  serializeMessages,
  extractPayloadInputValues,
  annotatorDisplayName,
  type EvaluatorRunJob,
  type LabellingTaskFull,
  type EvaluatorRunRow,
  type JobEvaluator,
  type HumanAgreementItemEvaluator,
  type HumanAnnotation,
} from "../EvaluatorRunDetailView";

// ---------------------------------------------------------------------------
// Pure helper functions
// ---------------------------------------------------------------------------

describe("evaluatorDisplayName", () => {
  it("prefers the run's own name", () => {
    expect(
      evaluatorDisplayName({ evaluator_id: "abc12345", name: "Own Name" }, {}),
    ).toBe("Own Name");
  });
  it("falls back to the lookup map", () => {
    expect(
      evaluatorDisplayName(
        { evaluator_id: "abc12345" },
        { abc12345: "Looked Up" },
      ),
    ).toBe("Looked Up");
  });
  it("falls back to a truncated uuid when nothing else is available", () => {
    expect(evaluatorDisplayName({ evaluator_id: "abcdefghij" }, {})).toBe(
      "abcdefgh",
    );
  });
  it("ignores blank names", () => {
    expect(
      evaluatorDisplayName(
        { evaluator_id: "abcdefghij", name: "   " },
        { abcdefghij: "Real" },
      ),
    ).toBe("Real");
  });
});

describe("snapshotToItem", () => {
  it("maps a snapshot to an Item shape", () => {
    const item = snapshotToItem({ uuid: "u1", payload: { a: 1 } }, "task-1");
    expect(item).toEqual({
      id: 0,
      uuid: "u1",
      task_id: "task-1",
      payload: { a: 1 },
      created_at: "",
      deleted_at: null,
      metadata: undefined,
    });
  });

  it("carries is_tool_call through", () => {
    expect(
      snapshotToItem({ uuid: "u1", payload: {}, is_tool_call: true }, "task-1")
        .is_tool_call,
    ).toBe(true);
  });
});

describe("orderedSnapshotsForRun", () => {
  const baseJob = (overrides: Partial<EvaluatorRunJob>): EvaluatorRunJob => ({
    uuid: "job1",
    task_id: "task1",
    status: "completed",
    details: null,
    error: null,
    created_at: "",
    updated_at: "",
    completed_at: null,
    runs: [],
    ...overrides,
  });

  it("returns empty array when there are no items", () => {
    expect(orderedSnapshotsForRun(baseJob({ items: [] }))).toEqual([]);
  });

  it("orders by details.item_ids when present", () => {
    const job = baseJob({
      items: [
        { uuid: "b", payload: {} },
        { uuid: "a", payload: {} },
      ],
      details: { item_ids: ["a", "b"] },
    });
    const out = orderedSnapshotsForRun(job);
    expect(out.map((s) => s.uuid)).toEqual(["a", "b"]);
  });

  it("synthesizes a placeholder snapshot for an id missing from items", () => {
    const job = baseJob({
      items: [{ uuid: "a", payload: { x: 1 } }],
      details: { item_ids: ["a", "missing"] },
    });
    const out = orderedSnapshotsForRun(job);
    expect(out).toEqual([
      { uuid: "a", payload: { x: 1 } },
      { uuid: "missing", payload: {} },
    ]);
  });

  it("falls back to run item_id order when no details.item_ids", () => {
    const job = baseJob({
      items: [
        { uuid: "b", payload: {} },
        { uuid: "a", payload: {} },
      ],
      runs: [
        {
          uuid: "r1",
          job_id: "job1",
          item_id: "a",
          evaluator_id: "e1",
          evaluator_version_id: "v1",
          value: null,
          status: "completed",
          created_at: "",
          completed_at: null,
        },
        {
          uuid: "r2",
          job_id: "job1",
          item_id: "b",
          evaluator_id: "e1",
          evaluator_version_id: "v1",
          value: null,
          status: "completed",
          created_at: "",
          completed_at: null,
        },
        {
          uuid: "r3",
          job_id: "job1",
          item_id: "a",
          evaluator_id: "e2",
          evaluator_version_id: "v1",
          value: null,
          status: "completed",
          created_at: "",
          completed_at: null,
        },
      ],
    });
    const out = orderedSnapshotsForRun(job);
    expect(out.map((s) => s.uuid)).toEqual(["a", "b"]);
  });

  it("appends any remaining snapshots not seen via ids/runs", () => {
    const job = baseJob({
      items: [
        { uuid: "a", payload: {} },
        { uuid: "leftover", payload: {} },
      ],
      details: { item_ids: ["a"] },
    });
    const out = orderedSnapshotsForRun(job);
    expect(out.map((s) => s.uuid)).toEqual(["a", "leftover"]);
  });

  it("caps the result at details.item_count", () => {
    const job = baseJob({
      items: [
        { uuid: "a", payload: {} },
        { uuid: "b", payload: {} },
        { uuid: "c", payload: {} },
      ],
      details: { item_count: 2 },
    });
    const out = orderedSnapshotsForRun(job);
    expect(out.map((s) => s.uuid)).toEqual(["a", "b"]);
  });
});

describe("statusPillClass / statusLabel", () => {
  it.each([
    ["completed", "Completed"],
    ["failed", "Failed"],
    ["in_progress", "In progress"],
    ["queued", "Queued"],
  ] as const)("%s maps to a class and label", (status, label) => {
    expect(statusPillClass(status)).toEqual(expect.any(String));
    expect(statusLabel(status)).toBe(label);
  });

  it("statusLabel returns the raw value for an unknown status", () => {
    expect(statusLabel("weird" as never)).toBe("weird");
  });

  it("statusPillClass returns the default class for an unknown status", () => {
    expect(statusPillClass("weird" as never)).toContain("gray");
  });
});

describe("formatAgreement", () => {
  it("renders an em dash for null/undefined", () => {
    expect(formatAgreement(null)).toBe("—");
    expect(formatAgreement(undefined)).toBe("—");
  });
  it("renders a percentage with one decimal", () => {
    expect(formatAgreement(0.856)).toBe("85.6%");
  });
});

describe("runOutputType", () => {
  it("returns binary when run value is boolean", () => {
    const run = { value: { value: true } } as EvaluatorRunRow;
    expect(runOutputType(run)).toBe("binary");
  });
  it("returns rating when run value is a number", () => {
    const run = { value: { value: 3 } } as EvaluatorRunRow;
    expect(runOutputType(run)).toBe("rating");
  });
  it("falls back to evaluator.output_type=rating when run has no value", () => {
    const evaluator = { output_type: "rating" } as JobEvaluator;
    expect(runOutputType(undefined, evaluator)).toBe("rating");
  });
  it("defaults to binary when nothing else applies", () => {
    expect(runOutputType(undefined, null)).toBe("binary");
  });
});

describe("valuesComparable / valuesMatchOutput", () => {
  it("binary: both booleans are comparable", () => {
    expect(valuesComparable(true, false, "binary")).toBe(true);
    expect(valuesComparable(true, 1, "binary")).toBe(false);
  });
  it("rating: both finite numbers are comparable", () => {
    expect(valuesComparable(1, 2, "rating")).toBe(true);
    expect(valuesComparable(1, NaN, "rating")).toBe(false);
    expect(valuesComparable("1", 2, "rating")).toBe(false);
  });
  it("valuesMatchOutput returns false when not comparable", () => {
    expect(valuesMatchOutput(true, 1, "binary")).toBe(false);
  });
  it("valuesMatchOutput returns true only on equality", () => {
    expect(valuesMatchOutput(true, true, "binary")).toBe(true);
    expect(valuesMatchOutput(3, 4, "rating")).toBe(false);
  });
});

describe("computeInterAnnotatorAgreement", () => {
  const mkAnn = (v: unknown): HumanAnnotation => ({
    annotation_id: Math.random().toString(),
    annotator_id: Math.random().toString(),
    annotator_name: null,
    job_id: "j",
    value: { value: v },
    updated_at: "",
  });

  it("returns null with fewer than 2 comparable values", () => {
    expect(computeInterAnnotatorAgreement([mkAnn(true)], "binary")).toBeNull();
  });
  it("computes agreement fraction across pairs", () => {
    const anns = [mkAnn(true), mkAnn(true), mkAnn(false)];
    // pairs: (T,T) agree, (T,F) disagree, (T,F) disagree => 1/3
    expect(computeInterAnnotatorAgreement(anns, "binary")).toBeCloseTo(1 / 3);
  });
  it("filters out non-comparable values before pairing", () => {
    const anns = [mkAnn(true), mkAnn("weird"), mkAnn(false)];
    // only true/false remain comparable -> disagree -> 0
    expect(computeInterAnnotatorAgreement(anns, "binary")).toBe(0);
  });
  it("returns null when no comparable pairs exist", () => {
    const anns = [mkAnn(1), mkAnn(true)];
    expect(computeInterAnnotatorAgreement(anns, "binary")).toBeNull();
  });
});

describe("computeEvaluatorHumanAgreement", () => {
  const mkAnn = (v: unknown): HumanAnnotation => ({
    annotation_id: "a",
    annotator_id: "ann1",
    annotator_name: null,
    job_id: "j",
    value: { value: v },
    updated_at: "",
  });

  it("returns null when nothing is comparable", () => {
    expect(
      computeEvaluatorHumanAgreement([mkAnn("x")], true, "binary"),
    ).toBeNull();
  });
  it("computes fraction aligned with the machine value", () => {
    const anns = [mkAnn(true), mkAnn(false), mkAnn(true)];
    expect(computeEvaluatorHumanAgreement(anns, true, "binary")).toBeCloseTo(
      2 / 3,
    );
  });
});

describe("isBelowFullEvaluatorAgreement", () => {
  it("false when no data", () => {
    expect(isBelowFullEvaluatorAgreement(undefined)).toBe(false);
  });
  it("false when there are no human annotations", () => {
    expect(
      isBelowFullEvaluatorAgreement({
        evaluator_id: "e",
        agreement: 0.5,
        pair_count: 0,
        human_annotations: [],
      }),
    ).toBe(false);
  });
  it("true when agreement is below 1 with annotations present", () => {
    const data: HumanAgreementItemEvaluator = {
      evaluator_id: "e",
      agreement: 0.5,
      pair_count: 1,
      human_annotations: [
        {
          annotation_id: "a",
          annotator_id: "ann",
          annotator_name: null,
          job_id: "j",
          value: { value: true },
          updated_at: "",
        },
      ],
    };
    expect(isBelowFullEvaluatorAgreement(data)).toBe(true);
  });
});

describe("agreementExportCell", () => {
  it("prefers the API value when defined (even null)", () => {
    expect(agreementExportCell(null, 0.5)).toBe("—");
    expect(agreementExportCell(0.75, null)).toBe("75.0%");
  });
  it("falls back to the computed value when API value is undefined", () => {
    expect(agreementExportCell(undefined, 0.25)).toBe("25.0%");
  });
});

describe("extractEvaluatorVariables", () => {
  it("returns {} for non-object payload", () => {
    expect(extractEvaluatorVariables(null)).toEqual({});
    expect(extractEvaluatorVariables("x")).toEqual({});
  });
  it("returns {} when evaluator_variables missing or not an object", () => {
    expect(extractEvaluatorVariables({})).toEqual({});
    expect(extractEvaluatorVariables({ evaluator_variables: "x" })).toEqual({});
  });
  it("flattens string and non-string values, skipping non-object entries", () => {
    const out = extractEvaluatorVariables({
      evaluator_variables: {
        ev1: { a: "hello", b: 5, c: null },
        ev2: "not-an-object",
        ev3: {},
      },
    });
    expect(out).toEqual({ ev1: { a: "hello", b: "5" } });
  });
});

describe("exportInputCols", () => {
  it("returns stt cols", () => {
    expect(exportInputCols("stt")).toEqual([
      "reference_transcript",
      "predicted_transcript",
    ]);
  });
  it("returns tts cols", () => {
    expect(exportInputCols("tts")).toEqual(["text", "audio_path"]);
  });
  it("returns llm cols", () => {
    expect(exportInputCols("llm")).toEqual([
      "conversation_history",
      "agent_response",
      "actual_tool_calls",
      "expected_tool_calls",
    ]);
  });
  it("returns input and output cols for llm-general", () => {
    expect(exportInputCols("llm-general")).toEqual([
      "input",
      "output",
      "actual_tool_calls",
      "expected_tool_calls",
    ]);
  });
  it("returns transcript col for conversation", () => {
    expect(exportInputCols("conversation")).toEqual(["transcript"]);
  });
});

describe("serializeMessages", () => {
  it("serializes plain content messages", () => {
    expect(serializeMessages([{ role: "user", content: "hi" }])).toBe(
      "user: hi",
    );
  });
  it("serializes tool_calls messages", () => {
    const out = serializeMessages([
      {
        role: "assistant",
        tool_calls: [{ function: { name: "lookup", arguments: '{"q":"x"}' } }],
      },
    ]);
    expect(out).toBe('assistant (tool_call): lookup({"q":"x"})');
  });
  it("skips falsy / non-object messages", () => {
    expect(
      serializeMessages([
        null,
        undefined,
        "str",
        { role: "user", content: "ok" },
      ]),
    ).toBe("user: ok");
  });
  it("names a file rather than leaving an empty message", () => {
    expect(
      serializeMessages([
        { role: "user", content: "", file: { type: "video", path: "p" } },
      ]),
    ).toBe("user: [video]");
  });
  it("defaults role to 'unknown' and content to empty string", () => {
    expect(serializeMessages([{}])).toBe("unknown: ");
  });
});

describe("extractPayloadInputValues", () => {
  it("extracts stt transcripts", () => {
    expect(
      extractPayloadInputValues(
        { reference_transcript: "ref", predicted_transcript: "pred" },
        "stt",
      ),
    ).toEqual(["ref", "pred"]);
  });
  it("defaults missing stt fields to empty strings", () => {
    expect(extractPayloadInputValues({}, "stt")).toEqual(["", ""]);
  });
  it("extracts tts text + audio path", () => {
    expect(
      extractPayloadInputValues(
        { text: "say hi", audio_path: "https://x/a.wav" },
        "tts",
      ),
    ).toEqual(["say hi", "https://x/a.wav"]);
  });
  it("defaults missing tts fields to empty strings", () => {
    expect(extractPayloadInputValues({}, "tts")).toEqual(["", ""]);
  });
  it("extracts llm history + response", () => {
    const out = extractPayloadInputValues(
      {
        chat_history: [{ role: "user", content: "hi" }],
        agent_response: "hello",
      },
      "llm",
    );
    expect(out).toEqual(["user: hi", "hello", "", ""]);
  });
  it("exports the default text of a reply stored with versions", () => {
    expect(
      extractPayloadInputValues(
        {
          chat_history: [],
          agent_response: {
            content: "hello",
            label: "English",
            versions: { Hindi: "namaste" },
          },
        },
        "llm",
      ),
    ).toEqual(["", "hello", "", ""]);
  });
  it("exports an llm tool-call row's calls and the expected calls", () => {
    const calls = [{ tool: "book_flight", arguments: { to: "Delhi" } }];
    const expected = [{ tool: "book_flight", arguments: { to: "Goa" } }];
    expect(
      extractPayloadInputValues(
        {
          chat_history: [],
          agent_response: "",
          actual_tool_calls: calls,
          expected_tool_calls: expected,
        },
        "llm",
      ),
    ).toEqual(["", "", JSON.stringify(calls), JSON.stringify(expected)]);
  });
  it("reads tool_calls only when actual_tool_calls is not a list", () => {
    const calls = [{ tool: "book_flight", arguments: {} }];
    expect(
      extractPayloadInputValues({ tool_calls: calls }, "llm")[2],
    ).toBe(JSON.stringify(calls));
    expect(
      extractPayloadInputValues(
        { actual_tool_calls: [], tool_calls: calls },
        "llm",
      )[2],
    ).toBe("[]");
  });
  it("exports the reply and the calls in separate columns", () => {
    const calls = [{ tool: "book_flight", arguments: {} }];
    expect(
      extractPayloadInputValues(
        { agent_response: "One moment", actual_tool_calls: calls },
        "llm",
      ),
    ).toEqual(["", "One moment", JSON.stringify(calls), ""]);
  });
  it("keeps an empty list of calls as [] so the row stays a tool-call row", () => {
    expect(
      extractPayloadInputValues(
        { agent_response: "", actual_tool_calls: [], expected_tool_calls: [] },
        "llm",
      ),
    ).toEqual(["", "", "[]", "[]"]);
  });
  it("extracts llm-general input, output and expected calls", () => {
    expect(
      extractPayloadInputValues({ input: "q", output: "a" }, "llm-general"),
    ).toEqual(["q", "a", "", ""]);
    const calls = [{ tool: "lookup", arguments: {} }];
    expect(
      extractPayloadInputValues(
        { input: "q", output: "", tool_calls: calls, expected_tool_calls: calls },
        "llm-general",
      ),
    ).toEqual(["q", "", JSON.stringify(calls), JSON.stringify(calls)]);
  });
  it("defaults llm fields when missing/malformed", () => {
    expect(
      extractPayloadInputValues({ chat_history: "not-array" }, "llm"),
    ).toEqual(["", "", "", ""]);
  });
  it("extracts a serialized transcript for conversation/other types", () => {
    const out = extractPayloadInputValues(
      { transcript: [{ role: "user", content: "hey" }] },
      "conversation",
    );
    expect(out).toEqual(["user: hey"]);
  });
  it("handles a non-object payload gracefully", () => {
    expect(extractPayloadInputValues(null, "stt")).toEqual(["", ""]);
  });
});

describe("annotatorDisplayName", () => {
  it("uses annotator_name when present", () => {
    expect(
      annotatorDisplayName({
        annotator_name: "Jane",
        annotator_id: "abcdefgh12",
      }),
    ).toBe("Jane");
  });
  it("falls back to a truncated id", () => {
    expect(
      annotatorDisplayName({
        annotator_name: null,
        annotator_id: "abcdefgh12",
      }),
    ).toBe("abcdefgh");
  });
  it("falls back to id when name is blank", () => {
    expect(
      annotatorDisplayName({
        annotator_name: "   ",
        annotator_id: "abcdefgh12",
      }),
    ).toBe("abcdefgh");
  });
});

describe("summariseEvaluatorRuns", () => {
  const row = (overrides: Partial<EvaluatorRunRow> = {}): EvaluatorRunRow => ({
    uuid: "r",
    job_id: "j",
    item_id: "i",
    evaluator_id: "ev-1",
    evaluator_version_id: "ver-1",
    value: { value: true },
    status: "completed",
    created_at: "",
    completed_at: "",
    ...overrides,
  });
  const binaryEv: JobEvaluator = {
    uuid: "ev-1",
    name: "E",
    output_type: "binary",
  };
  const ratingEv: JobEvaluator = {
    uuid: "ev-1",
    name: "E",
    output_type: "rating",
    scale_min: 1,
    scale_max: 5,
  };
  const key = { evaluator_id: "ev-1", evaluator_version_id: "ver-1" };

  it("returns the share of true values for a binary evaluator", () => {
    const out = summariseEvaluatorRuns(
      [
        row({ uuid: "a", value: { value: true } }),
        row({ uuid: "b", value: { value: false } }),
        row({ uuid: "c", value: { value: true } }),
        row({ uuid: "d", value: { value: true } }),
      ],
      key,
      binaryEv,
    );
    expect(out).toEqual({
      label: "Score",
      value: "75%",
      title: "Correct on 3 of 4 items",
      passLabel: "Correct",
      ratio: 0.75,
    });
  });

  it("names the evaluator's custom true label in the hover text", () => {
    const out = summariseEvaluatorRuns([row()], key, {
      ...binaryEv,
      output_config: {
        scale: [
          { value: true, name: "Passed" },
          { value: false, name: "Failed" },
        ],
      },
    });
    expect(out?.label).toBe("Score");
    expect(out?.title).toBe("Passed on 1 of 1 item");
  });

  it("averages the scores for a rating evaluator and shows the scale max", () => {
    const out = summariseEvaluatorRuns(
      [
        row({ uuid: "a", value: { value: 4 } }),
        row({ uuid: "b", value: { value: 3 } }),
      ],
      key,
      ratingEv,
    );
    expect(out).toEqual({
      label: "Score",
      value: "3.5 / 5",
      title: "Average across 2 items",
      ratio: 0.625,
    });
  });

  it("drops the scale max when the evaluator has none", () => {
    const out = summariseEvaluatorRuns([row({ value: { value: 2 } })], key, {
      ...ratingEv,
      scale_max: null,
    });
    expect(out?.value).toBe("2");
    expect(out?.title).toBe("Average across 1 item");
    // No scale max, so there is no position to colour the number by.
    expect(out?.ratio).toBeNull();
  });

  it("ignores runs from other evaluators and other versions", () => {
    const out = summariseEvaluatorRuns(
      [
        row({ uuid: "a", value: { value: true } }),
        row({ uuid: "b", evaluator_id: "other", value: { value: false } }),
        row({
          uuid: "c",
          evaluator_version_id: "ver-2",
          value: { value: false },
        }),
      ],
      key,
      binaryEv,
    );
    expect(out?.value).toBe("100%");
    expect(out?.title).toBe("Correct on 1 of 1 item");
  });

  it("returns null when the evaluator produced no usable values", () => {
    expect(
      summariseEvaluatorRuns([row({ value: null })], key, binaryEv),
    ).toBeNull();
    expect(
      summariseEvaluatorRuns([row({ value: { value: true } })], key, ratingEv),
    ).toBeNull();
    expect(summariseEvaluatorRuns([], key, binaryEv)).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// Fixtures for component tests
// ---------------------------------------------------------------------------

const evaluatorBinary: JobEvaluator = {
  uuid: "ev-bin",
  name: "Binary Evaluator",
  description: "Checks correctness",
  evaluator_type: "llm",
  output_type: "binary",
  evaluator_version_id: "v-bin-1",
  version_number: 1,
  scale_min: null,
  scale_max: null,
  output_config: null,
  variables: null,
};

const evaluatorRating: JobEvaluator = {
  uuid: "ev-rate",
  name: "Rating Evaluator",
  description: "Rates quality",
  evaluator_type: "llm",
  output_type: "rating",
  evaluator_version_id: "v-rate-1",
  version_number: 1,
  scale_min: 1,
  scale_max: 5,
  output_config: null,
  variables: null,
};

function makeJob(overrides: Partial<EvaluatorRunJob> = {}): EvaluatorRunJob {
  return {
    uuid: "job-1",
    task_id: "task-1",
    status: "completed",
    details: null,
    error: null,
    created_at: "2024-01-01",
    updated_at: "2024-01-01",
    completed_at: "2024-01-01",
    evaluators: [evaluatorBinary],
    runs: [],
    items: [
      { uuid: "item-1", payload: { name: "Item One" } },
      { uuid: "item-2", payload: { name: "Item Two" } },
    ],
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<LabellingTaskFull> = {},
): LabellingTaskFull {
  return {
    uuid: "task-1",
    name: "Task",
    type: "llm",
    description: null,
    evaluators: [{ uuid: "ev-bin", name: "Binary Evaluator" }],
    items: [],
    ...overrides,
  };
}

function makeRun(overrides: Partial<EvaluatorRunRow> = {}): EvaluatorRunRow {
  return {
    uuid: "run-1",
    job_id: "job-1",
    item_id: "item-1",
    evaluator_id: "ev-bin",
    evaluator_version_id: "v-bin-1",
    value: { value: true, reasoning: "Looked correct" },
    status: "completed",
    created_at: "",
    completed_at: "",
    ...overrides,
  };
}

// A finished run opens on its Summary tab. Most tests here look at the item
// review, so they switch to the Items tab when there is one.
function renderOnItems(ui: React.ReactElement) {
  const result = render(ui);
  const items = screen.queryByRole("button", { name: /^Items \(\d+\)$/ });
  if (items) fireEvent.click(items);
  return result;
}

// ---------------------------------------------------------------------------
// EvaluatorRunDetailView
// ---------------------------------------------------------------------------

describe("EvaluatorRunDetailView", () => {
  it("returns null for an unsupported task type", () => {
    const { container } = renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob()}
        task={makeTask({ type: "mystery" as never })}
        versionLabels={{}}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders the status pill and item counter, no items case", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ items: [], runs: [] })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.getByText("Completed")).toBeInTheDocument();
    expect(screen.getByText("No items in this run.")).toBeInTheDocument();
  });

  it("hides the status pill when hideStatusPill is set and no slots given", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ items: [], runs: [] })}
        task={makeTask()}
        versionLabels={{}}
        hideStatusPill
      />,
    );
    expect(screen.queryByText("Completed")).not.toBeInTheDocument();
  });

  it("still renders the header row when hideStatusPill is set but a slot is given", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ items: [], runs: [] })}
        task={makeTask()}
        versionLabels={{}}
        hideStatusPill
        shareSlot={<span>Share!</span>}
      />,
    );
    expect(screen.getByText("Share!")).toBeInTheDocument();
    expect(screen.queryByText("Completed")).not.toBeInTheDocument();
  });

  it("counts the items already scored while the run is still going", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({
          status: "in_progress",
          completed_at: null,
          runs: [makeRun({ item_id: "item-1" })],
        })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByText("1/2")).toBeInTheDocument();
    // The finished item is marked done in the item strip; the other is not.
    expect(
      screen.getAllByLabelText("Item 1 (completed)").length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByLabelText("Item 2").length).toBeGreaterThan(0);
  });

  it("hides the scored count once the run is completed", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ runs: [makeRun({ item_id: "item-1" })] })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.queryByText("1/2")).not.toBeInTheDocument();
  });

  it("renders topError banner", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ items: [], runs: [] })}
        task={makeTask()}
        versionLabels={{}}
        topError="Export failed"
      />,
    );
    expect(screen.getByText("Export failed")).toBeInTheDocument();
  });

  it("renders actionsSlot on the header row", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ items: [], runs: [] })}
        task={makeTask()}
        versionLabels={{}}
        actionsSlot={<button>Export</button>}
      />,
    );
    expect(screen.getByRole("button", { name: "Export" })).toBeInTheDocument();
  });

  it("renders the failed banner with the job error when status is failed", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ status: "failed", error: "boom", items: [], runs: [] })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.getByText("Run failed")).toBeInTheDocument();
    expect(screen.getByText("boom")).toBeInTheDocument();
  });

  it("navigates between items with Previous/Next and shows item name", () => {
    const job = makeJob({
      runs: [
        makeRun({ item_id: "item-1" }),
        makeRun({ uuid: "run-2", item_id: "item-2" }),
      ],
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(screen.getByText("Item One")).toBeInTheDocument();
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    const prev = screen.getByRole("button", { name: "Previous" });
    const next = screen.getByRole("button", { name: "Next" });
    expect(prev).toBeDisabled();
    expect(next).not.toBeDisabled();
  });

  it("Next/Previous buttons move currentIndex and disable at bounds", async () => {
    const user = setupUser();
    const job = makeJob({
      runs: [
        makeRun({ item_id: "item-1" }),
        makeRun({ uuid: "run-2", item_id: "item-2" }),
      ],
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    await user.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByText("Item Two")).toBeInTheDocument();
    expect(screen.getByText("Item 2 of 2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Previous" }));
    expect(screen.getByText("Item One")).toBeInTheDocument();
  });

  it("selecting an item from the desktop sidebar grid updates the current item", async () => {
    const user = setupUser();
    const job = makeJob();
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    // Two "Item 2" buttons exist (mobile grid + desktop grid); click the last.
    const buttons = screen.getAllByRole("button", { name: "Item 2" });
    await user.click(buttons[buttons.length - 1]);
    expect(screen.getByText("Item Two")).toBeInTheDocument();
  });

  it("says on hover which item a number in the strip stands for", async () => {
    const user = setupUser();
    const job = makeJob({
      evaluators: [evaluatorBinary],
      runs: [makeRun({ item_id: "item-1", status: "completed" })],
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );

    const buttons = screen.getAllByLabelText("Item 1 (completed)");
    expect(buttons[0]).not.toHaveAttribute("title");
    await user.hover(buttons[0]);
    expect(
      await screen.findByText("Item 1 (completed)", { selector: "div" }),
    ).toBeInTheDocument();
  });

  it("marks an item as done (blue) only when every evaluator run for it is completed and job is completed", () => {
    const job = makeJob({
      evaluators: [evaluatorBinary],
      runs: [makeRun({ item_id: "item-1", status: "completed" })],
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    const doneButtons = screen.getAllByLabelText("Item 1 (completed)");
    expect(doneButtons.length).toBeGreaterThan(0);
    expect(
      screen.queryByLabelText("Item 2 (completed)"),
    ).not.toBeInTheDocument();
  });

  it("shows the disagreement filter toggle only when disagreements exist, and filters items", async () => {
    const user = setupUser();
    const job = makeJob({
      runs: [
        makeRun({ item_id: "item-1" }),
        makeRun({ uuid: "run-2", item_id: "item-2" }),
      ],
      human_agreement: {
        evaluators: [
          {
            evaluator_id: "ev-bin",
            evaluator_version_id: "v-bin-1",
            agreement: 0.5,
            pair_count: 1,
            item_count: 1,
          },
        ],
        items: [
          {
            item_id: "item-1",
            annotator_count: 1,
            evaluators: [
              {
                evaluator_id: "ev-bin",
                agreement: 0,
                pair_count: 1,
                human_annotations: [
                  {
                    annotation_id: "a1",
                    annotator_id: "ann1",
                    annotator_name: "Annotator One",
                    job_id: "job-1",
                    value: { value: false },
                    updated_at: "",
                  },
                ],
              },
            ],
          },
          { item_id: "item-2", annotator_count: 0, evaluators: [] },
        ],
      },
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    const toggle = screen.getByRole("button", {
      name: "Show disagreements only",
    });
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    await user.click(toggle);
    expect(screen.getByText("Showing disagreements only")).toBeInTheDocument();
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Item One")).toBeInTheDocument();
  });

  it("does not show the disagreement toggle when there are no disagreements", () => {
    const job = makeJob({
      runs: [makeRun({ item_id: "item-1" })],
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(
      screen.queryByRole("button", { name: "Show disagreements only" }),
    ).not.toBeInTheDocument();
  });

  // -------------------------------------------------------------------------
  // Value filter ("Show items scored ...")
  // -------------------------------------------------------------------------

  // Value rows share their text with the item-strip buttons ("2"), so pick
  // the one that carries a pressed state.
  const valueOption = (label: string) => {
    const matches = screen
      .getAllByRole("button")
      .filter(
        (b) =>
          b.hasAttribute("aria-pressed") && b.textContent?.trim() === label,
      );
    expect(matches).toHaveLength(1);
    return matches[0];
  };

  // The evaluator rows in the picker read "<name>›".
  const evaluatorRow = (name: string) => {
    const matches = screen
      .getAllByRole("button")
      .filter((b) => b.textContent === `${name}›`);
    expect(matches).toHaveLength(1);
    return matches[0];
  };

  const addFilter = async (
    user: ReturnType<typeof setupUser>,
    evaluatorName: string,
    valueLabel: string,
  ) => {
    await user.click(screen.getByRole("button", { name: "+ Add filter" }));
    await user.click(evaluatorRow(evaluatorName));
    await user.click(valueOption(valueLabel));
  };

  // item-1 scores 5 (rating) / true (binary); item-2 scores 2 / false.
  function makeValueFilterJob(overrides: Partial<EvaluatorRunJob> = {}) {
    return makeJob({
      evaluators: [evaluatorBinary, evaluatorRating],
      runs: [
        makeRun({ uuid: "r1", item_id: "item-1", value: { value: true } }),
        makeRun({ uuid: "r2", item_id: "item-2", value: { value: false } }),
        makeRun({
          uuid: "r3",
          item_id: "item-1",
          evaluator_id: "ev-rate",
          evaluator_version_id: "v-rate-1",
          value: { value: 5 },
        }),
        makeRun({
          uuid: "r4",
          item_id: "item-2",
          evaluator_id: "ev-rate",
          evaluator_version_id: "v-rate-1",
          value: { value: 2 },
        }),
      ],
      ...overrides,
    });
  }

  it("stops applying a filter when the bar goes away", async () => {
    // The page keeps this component when you move between runs, so a
    // filter picked on a finished run can arrive at one still running.
    // With no bar to clear it, it must not keep hiding items.
    const user = setupUser();
    const { rerender } = renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Rating Evaluator", "2");
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();

    rerender(
      <EvaluatorRunDetailView
        job={makeValueFilterJob({ status: "in_progress" })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.queryByRole("button", { name: "+ Add filter" })).toBeNull();
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
  });

  it("ignores a filter for an evaluator the run does not have", async () => {
    // Same carry-over, but between two finished runs with different
    // evaluators. An unusable filter draws no tag, so it must not filter.
    const user = setupUser();
    const { rerender } = renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Rating Evaluator", "2");
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();

    rerender(
      <EvaluatorRunDetailView
        job={makeValueFilterJob({ evaluators: [evaluatorBinary] })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    expect(screen.queryByText(/Rating Evaluator is/)).toBeNull();
  });

  it("does not offer the filter while the run is still going", () => {
    // Scores arrive as the run works through the items, so there is
    // nothing to filter by yet.
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob({ status: "in_progress" })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.queryByRole("button", { name: "+ Add filter" })).toBeNull();
  });

  it("narrows the items to those a rating evaluator scored at the picked level", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    await addFilter(user, "Rating Evaluator", "2");
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Item Two")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Rating Evaluator is 2" }),
    ).toBeInTheDocument();
  });

  it("keeps each item's original number when the value filter hides earlier items", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Binary Evaluator", "Wrong");
    // Only item-2 is left, and it keeps its original number 2.
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    expect(screen.getAllByLabelText(/^Item 2/).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText(/^Item 1/)).not.toBeInTheDocument();
  });

  it("shows a plain message when no item matches the value filter", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Rating Evaluator", "3");
    expect(screen.getByText("No items match this filter.")).toBeInTheDocument();
  });

  it("keeps only the items that satisfy both of two active filters", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    // item-2 is the only one scored Wrong and 2.
    await addFilter(user, "Binary Evaluator", "Wrong");
    await addFilter(user, "Rating Evaluator", "2");
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Item Two")).toBeInTheDocument();
  });

  it("drops every item when the two active filters point at different items", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    // item-1 is Correct and scored 5; item-2 is Wrong and scored 2. Asking
    // for Correct and 2 together leaves nothing.
    await addFilter(user, "Binary Evaluator", "Correct");
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    await addFilter(user, "Rating Evaluator", "2");
    expect(screen.getByText("No items match this filter.")).toBeInTheDocument();
  });

  it("widens the list again when one of two tags is removed", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Binary Evaluator", "Correct");
    await addFilter(user, "Rating Evaluator", "2");
    expect(screen.getByText("No items match this filter.")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", { name: "Remove Rating Evaluator is 2" }),
    );
    // Only the Correct filter is left, so item-1 comes back.
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Item One")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Rating Evaluator is 2" }),
    ).not.toBeInTheDocument();
  });

  it("offers Clear all only once two tags are active, and it removes both", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Binary Evaluator", "Wrong");
    expect(
      screen.queryByRole("button", { name: "Clear all" }),
    ).not.toBeInTheDocument();
    await addFilter(user, "Rating Evaluator", "2");
    await user.click(screen.getByRole("button", { name: "Clear all" }));
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Clear all" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Binary Evaluator is Wrong" }),
    ).not.toBeInTheDocument();
  });

  it("reads 'or' on a tag with two values and a count past that", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Binary Evaluator", "Correct");
    await user.click(valueOption("Wrong"));
    expect(
      screen.getByRole("button", {
        name: "Binary Evaluator is Correct or Wrong",
      }),
    ).toBeInTheDocument();
    // Both items are back, since each scored one of the two.
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();

    await addFilter(user, "Rating Evaluator", "2");
    await user.click(valueOption("3"));
    await user.click(valueOption("5"));
    expect(
      screen.getByRole("button", { name: "Rating Evaluator is 3 of 5 scores" }),
    ).toBeInTheDocument();
  });

  it("combines the value filter with 'Show disagreements only'", async () => {
    const user = setupUser();
    // item-1 disagrees, item-2 does not.
    const job = makeValueFilterJob({
      human_agreement: {
        evaluators: [
          {
            evaluator_id: "ev-bin",
            evaluator_version_id: "v-bin-1",
            agreement: 0.5,
            pair_count: 1,
            item_count: 1,
          },
        ],
        items: [
          {
            item_id: "item-1",
            annotator_count: 1,
            evaluators: [
              {
                evaluator_id: "ev-bin",
                agreement: 0,
                pair_count: 1,
                human_annotations: [
                  {
                    annotation_id: "a1",
                    annotator_id: "ann1",
                    annotator_name: "Annotator One",
                    job_id: "job-1",
                    value: { value: false },
                    updated_at: "",
                  },
                ],
              },
            ],
          },
          { item_id: "item-2", annotator_count: 0, evaluators: [] },
        ],
      },
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    await user.click(
      screen.getByRole("button", { name: "Show disagreements only" }),
    );
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    // item-1 is the only disagreement, and it scored Correct, so asking for
    // Wrong leaves nothing.
    await addFilter(user, "Binary Evaluator", "Wrong");
    expect(screen.getByText("No items match this filter.")).toBeInTheDocument();
    // Correct keeps it.
    await user.click(valueOption("Correct"));
    await user.click(valueOption("Wrong"));
    expect(screen.getByText("Item One")).toBeInTheDocument();
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
  });

  it("puts both filters in the address bar and reopens with them on", async () => {
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    await addFilter(user, "Binary Evaluator", "Correct");
    expect(window.location.search).toBe(
      `?${encodeURIComponent("scores")}=${encodeURIComponent("ev-bin:true")}`,
    );

    // Same address, opened fresh: the filter is still on.
    cleanup();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Item One")).toBeInTheDocument();
  });

  it("keeps the disagreements toggle in the address bar", async () => {
    const user = setupUser();
    const job = makeValueFilterJob({
      human_agreement: {
        evaluators: [],
        items: [
          {
            item_id: "item-1",
            annotator_count: 1,
            evaluators: [
              {
                evaluator_id: "ev-bin",
                agreement: 0,
                pair_count: 1,
                human_annotations: [
                  {
                    annotation_id: "a1",
                    annotator_id: "ann1",
                    annotator_name: "Annotator One",
                    job_id: "job-1",
                    value: { value: false },
                    updated_at: "",
                  },
                ],
              },
            ],
          },
        ],
      },
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    await user.click(
      screen.getByRole("button", { name: "Show disagreements only" }),
    );
    expect(window.location.search).toBe("?disagreements=1");

    cleanup();
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(
      await screen.findByRole("button", { name: "Showing disagreements only" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: "Showing disagreements only" }),
    );
    expect(window.location.search).toBe("");
  });

  it("ignores a disagreements link on a run that has none", () => {
    // No button to turn it off here, so it must not hide the items or the
    // evaluator cards inside them.
    window.history.replaceState(null, "", "/run?disagreements=1");
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeValueFilterJob()}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Showing disagreements only/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
    expect(
      screen.queryByText(
        "All evaluators agree with human annotations on this item.",
      ),
    ).not.toBeInTheDocument();
  });

  it("does not render the filter toolbar when no evaluator can be filtered on", () => {
    const job = makeJob({
      // A rating evaluator with no bounds offers no values to pick.
      evaluators: [{ ...evaluatorRating, scale_min: null, scale_max: null }],
      runs: [],
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(
      screen.queryByRole("button", { name: "+ Add filter" }),
    ).not.toBeInTheDocument();
  });

  it("renders the top-level evaluator pill row as a button (linked) when no agreement cards will render", () => {
    const job = makeJob({ status: "in_progress", runs: [], items: [] });
    renderOnItems(
      <EvaluatorRunDetailView
        job={job}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
        linkEvaluators
      />,
    );
    expect(
      screen.getByRole("button", { name: /Binary Evaluator/i }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /Binary Evaluator/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("v1")).toBeInTheDocument();
  });

  it("shows no hover text on the linked pill, which already names the evaluator", async () => {
    const user = setupUser();
    const job = makeJob({ status: "in_progress", runs: [], items: [] });
    renderOnItems(
      <EvaluatorRunDetailView
        job={job}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
        linkEvaluators
      />,
    );

    const pill = screen.getByRole("button", { name: /Binary Evaluator/i });
    expect(pill).not.toHaveAttribute("title");
    await user.hover(pill);
    await waitOutTooltipDelay();
    expect(screen.queryByText("Open Binary Evaluator")).toBeNull();
  });

  it("opens the evaluator preview modal when the linked pill is clicked", async () => {
    const mockFetch = fetchEvaluatorDetail as jest.Mock;
    mockFetch.mockResolvedValue({
      uuid: "ev-bin",
      name: "Binary Evaluator",
      description: null,
      output_type: "binary" as const,
      evaluator_type: "llm",
      live_version_index: 0,
      versions: [
        {
          uuid: "v-bin-1",
          version_number: 1,
          judge_model: "google/gemini-2.5-flash",
          system_prompt: "Judge whether the reply is correct.",
          output_config: null,
          variables: null,
        },
      ],
    });
    const user = setupUser();
    const job = makeJob({ status: "in_progress", runs: [], items: [] });
    renderOnItems(
      <EvaluatorRunDetailView
        job={job}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
        linkEvaluators
      />,
    );

    await user.click(screen.getByRole("button", { name: /Binary Evaluator/i }));

    expect(
      screen.getByRole("heading", { name: "Binary Evaluator" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText("Judge whether the reply is correct."),
    ).toBeInTheDocument();
  });

  it("renders the top-level evaluator pill row as plain text (no button, no modal) when linkEvaluators=false", () => {
    const job = makeJob({ status: "in_progress", runs: [], items: [] });
    renderOnItems(
      <EvaluatorRunDetailView
        job={job}
        task={makeTask()}
        versionLabels={{}}
        linkEvaluators={false}
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Binary Evaluator/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
  });

  it("opens the evaluator's judging details from the pill above a run that is still going", async () => {
    const mockFetch = fetchEvaluatorDetail as jest.Mock;
    mockFetch.mockResolvedValue({
      uuid: "ev-bin",
      name: "Binary Evaluator",
      description: null,
      output_type: "binary" as const,
      evaluator_type: "llm",
      live_version_index: 0,
      versions: [
        {
          uuid: "v-bin-1",
          version_number: 1,
          judge_model: "google/gemini-2.5-flash",
          system_prompt: "Judge whether the reply is correct.",
          output_config: null,
          variables: null,
        },
      ],
    });
    const user = setupUser();
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ status: "in_progress", runs: [], items: [] })}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
        linkEvaluators
      />,
    );

    const pill = screen.getByRole("button", { name: /Binary Evaluator/i });
    expect(pill).not.toHaveAttribute("title");

    await user.click(pill);
    expect(
      await screen.findByText("Judge whether the reply is correct."),
    ).toBeInTheDocument();
  });

  it("names the evaluator as plain text above a run that is still going when the pill does not link", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({ status: "in_progress", runs: [], items: [] })}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
        linkEvaluators={false}
      />,
    );
    expect(
      screen.queryByRole("button", { name: /Binary Evaluator/i }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.getByText("v1")).toBeInTheDocument();
  });

  it("shows no version label above a run that is still going when the evaluator is not pinned to a version", () => {
    renderOnItems(
      <EvaluatorRunDetailView
        job={makeJob({
          status: "in_progress",
          evaluators: [{ ...evaluatorBinary, evaluator_version_id: undefined }],
          runs: [],
          items: [],
        })}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
        linkEvaluators={false}
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.queryByText("v1")).not.toBeInTheDocument();
  });

  it("shows an em dash placeholder when there are no evaluators at all", () => {
    const job = makeJob({ evaluators: [], runs: [] });
    renderOnItems(
      <EvaluatorRunDetailView
        job={job}
        task={makeTask({ evaluators: [] })}
        versionLabels={{}}
      />,
    );
    expect(screen.getByText("—")).toBeInTheDocument();
  });






  it("shows no mark once every evaluator has human labels", () => {
    const job = makeJob({
      runs: [makeRun()],
      human_agreement: {
        evaluators: [
          {
            evaluator_id: "ev-bin",
            evaluator_version_id: "v-bin-1",
            agreement: 1,
            pair_count: 2,
            item_count: 1,
          },
        ],
        items: [],
      },
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(
      screen.queryByLabelText(/No human labels for this evaluator yet/),
    ).not.toBeInTheDocument();
  });

  it("does not render the human agreement summary while the job is still in progress", () => {
    const job = makeJob({
      status: "in_progress",
      human_agreement: {
        evaluators: [
          {
            evaluator_id: "ev-bin",
            evaluator_version_id: "v-bin-1",
            agreement: 0.8,
            pair_count: 2,
            item_count: 1,
          },
        ],
        items: [],
      },
    });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(screen.queryByText("Human agreement")).not.toBeInTheDocument();
  });

  it("shows a spinner for evaluators that haven't produced a run yet while job is running", () => {
    const job = makeJob({ status: "in_progress", runs: [] });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(screen.getByText("Running evaluator")).toBeInTheDocument();
  });

  it("shows a 'no result recorded' error when the job is completed but an evaluator has no run for the item", () => {
    const job = makeJob({ status: "completed", runs: [] });
    renderOnItems(
      <EvaluatorRunDetailView job={job} task={makeTask()} versionLabels={{}} />,
    );
    expect(
      screen.getByText("No result recorded for this item."),
    ).toBeInTheDocument();
  });

  describe("evaluators that fit each item", () => {
    const toolCallEvaluator: JobEvaluator = {
      ...evaluatorBinary,
      uuid: "ev-tc",
      name: "Tool Judge",
      evaluator_type: "tool-call",
      evaluator_version_id: "v-tc-1",
    };
    const mixedJob = (runs: EvaluatorRunRow[] = []) =>
      makeJob({
        evaluators: [
          { ...evaluatorBinary, evaluator_type: "llm" },
          toolCallEvaluator,
        ],
        items: [
          { uuid: "item-1", payload: { name: "Text row" } },
          { uuid: "item-2", payload: { name: "Call row" }, is_tool_call: true },
        ],
        details: { item_ids: ["item-1", "item-2"] },
        runs,
      });

    it("shows a text row only the evaluators that fit it", () => {
      renderOnItems(
        <EvaluatorRunDetailView
          job={mixedJob([makeRun({ item_id: "item-1" })])}
          task={makeTask()}
          versionLabels={{}}
        />,
      );
      expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
      expect(screen.queryByText("Tool Judge")).not.toBeInTheDocument();
      expect(
        screen.queryByText("No result recorded for this item."),
      ).not.toBeInTheDocument();
    });

    it("shows a tool-call row only the tool-call evaluator", () => {
      renderOnItems(
        <EvaluatorRunDetailView
          job={mixedJob()}
          task={makeTask()}
          versionLabels={{}}
        />,
      );
      fireEvent.click(screen.getAllByLabelText("Item 2")[0]);
      expect(screen.getByText("Tool Judge")).toBeInTheDocument();
      expect(screen.queryByText("Binary Evaluator")).not.toBeInTheDocument();
    });

    it("counts an item done once the evaluators that fit it have scored it", () => {
      renderOnItems(
        <EvaluatorRunDetailView
          job={mixedJob([
            makeRun({ item_id: "item-1" }),
            makeRun({
              uuid: "run-2",
              item_id: "item-2",
              evaluator_id: "ev-tc",
              evaluator_version_id: "v-tc-1",
            }),
          ])}
          task={makeTask()}
          versionLabels={{}}
        />,
      );
      expect(
        screen.getAllByLabelText("Item 1 (completed)").length,
      ).toBeGreaterThan(0);
      expect(
        screen.getAllByLabelText("Item 2 (completed)").length,
      ).toBeGreaterThan(0);
    });

    it("shows a deleted evaluator only on items it has a result for", () => {
      renderOnItems(
        <EvaluatorRunDetailView
          job={makeJob({
            evaluators: [
              { ...evaluatorBinary, evaluator_type: "llm" },
              { ...toolCallEvaluator, evaluator_type: null as unknown as undefined },
            ],
            items: [
              { uuid: "item-1", payload: { name: "Text row" } },
              { uuid: "item-2", payload: { name: "Other row" } },
            ],
            details: { item_ids: ["item-1", "item-2"] },
            runs: [
              makeRun({ item_id: "item-1" }),
              makeRun({
                uuid: "run-2",
                item_id: "item-2",
                evaluator_id: "ev-tc",
                evaluator_version_id: "v-tc-1",
              }),
            ],
          })}
          task={makeTask()}
          versionLabels={{}}
        />,
      );
      expect(screen.queryByText("Tool Judge")).not.toBeInTheDocument();
      expect(
        screen.queryByText("No result recorded for this item."),
      ).not.toBeInTheDocument();
      fireEvent.click(screen.getAllByLabelText(/^Item 2/)[0]);
      expect(screen.getByText("Tool Judge")).toBeInTheDocument();
    });

    it("keeps an older run's skipped result on a row it does not fit", () => {
      renderOnItems(
        <EvaluatorRunDetailView
          job={mixedJob([
            makeRun({ item_id: "item-2", value: { skipped: true } }),
          ])}
          task={makeTask()}
          versionLabels={{}}
        />,
      );
      fireEvent.click(screen.getAllByLabelText("Item 2")[0]);
      expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
      expect(screen.getByText("This item was not judged.")).toBeInTheDocument();
    });
  });

  it("falls back to task.items via job.details.item_ids when job.items is absent", () => {
    const job = makeJob({
      items: undefined,
      details: { item_ids: ["t-2"] },
      runs: [],
    });
    const task = makeTask({
      items: [
        {
          id: 1,
          uuid: "t-1",
          task_id: "task-1",
          payload: { name: "Task Item 1" },
          created_at: "",
          deleted_at: null,
        },
        {
          id: 2,
          uuid: "t-2",
          task_id: "task-1",
          payload: { name: "Task Item 2" },
          created_at: "",
          deleted_at: null,
        },
      ],
    });
    renderOnItems(<EvaluatorRunDetailView job={job} task={task} versionLabels={{}} />);
    expect(screen.getByText("Task Item 2")).toBeInTheDocument();
  });

  it("falls back to task.items filtered by run item_ids when no details.item_ids", () => {
    const job = makeJob({
      items: undefined,
      details: null,
      runs: [makeRun({ item_id: "t-1" })],
    });
    const task = makeTask({
      items: [
        {
          id: 1,
          uuid: "t-1",
          task_id: "task-1",
          payload: { name: "Task Item 1" },
          created_at: "",
          deleted_at: null,
        },
        {
          id: 2,
          uuid: "t-2",
          task_id: "task-1",
          payload: { name: "Task Item 2" },
          created_at: "",
          deleted_at: null,
        },
      ],
    });
    renderOnItems(<EvaluatorRunDetailView job={job} task={task} versionLabels={{}} />);
    expect(screen.getByText("Task Item 1")).toBeInTheDocument();
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
  });

  it("falls back to all of task.items capped by item_count when nothing else narrows it", () => {
    const job = makeJob({
      items: undefined,
      details: { item_count: 1 },
      runs: [],
    });
    const task = makeTask({
      items: [
        {
          id: 1,
          uuid: "t-1",
          task_id: "task-1",
          payload: { name: "Only Item" },
          created_at: "",
          deleted_at: null,
        },
        {
          id: 2,
          uuid: "t-2",
          task_id: "task-1",
          payload: { name: "Second Item" },
          created_at: "",
          deleted_at: null,
        },
      ],
    });
    renderOnItems(<EvaluatorRunDetailView job={job} task={task} versionLabels={{}} />);
    expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
    expect(screen.getByText("Only Item")).toBeInTheDocument();
  });


  describe("reporting the items on screen", () => {
    // The disagreement toggle and the filter share one strip. Its own class
    // list is what tells it apart from the rows around it.
    const filterStrips = () =>
      document.querySelectorAll("div.py-2\\.5.flex-wrap");

    // No disagreements, and a rating evaluator with no bounds offers no
    // values to filter on, so nothing draws the strip.
    const jobWithNoFilters = () =>
      makeJob({
        evaluators: [{ ...evaluatorRating, scale_min: null, scale_max: null }],
        runs: [],
      });

    const uuidsFromLastCall = (fn: jest.Mock) =>
      fn.mock.calls.at(-1)![0].map((it: { uuid: string }) => it.uuid);

    it("reports every item when nothing is filtered out", () => {
      const onVisibleItemsChange = jest.fn();
      renderOnItems(
        <EvaluatorRunDetailView
          job={jobWithNoFilters()}
          task={makeTask()}
          versionLabels={{}}
          onVisibleItemsChange={onVisibleItemsChange}
        />,
      );
      expect(uuidsFromLastCall(onVisibleItemsChange)).toEqual([
        "item-1",
        "item-2",
      ]);
    });

    it("reports the narrowed list when a value filter is applied", async () => {
      const user = setupUser();
      const onVisibleItemsChange = jest.fn();
      renderOnItems(
        <EvaluatorRunDetailView
          job={makeValueFilterJob()}
          task={makeTask()}
          versionLabels={{}}
          onVisibleItemsChange={onVisibleItemsChange}
        />,
      );
      expect(uuidsFromLastCall(onVisibleItemsChange)).toEqual([
        "item-1",
        "item-2",
      ]);

      await addFilter(user, "Binary Evaluator", "Correct");

      expect(screen.getByText("Item 1 of 1")).toBeInTheDocument();
      expect(uuidsFromLastCall(onVisibleItemsChange)).toEqual(["item-1"]);
    });

    it("draws no filter strip when there is nothing to filter on", () => {
      renderOnItems(
        <EvaluatorRunDetailView
          job={jobWithNoFilters()}
          task={makeTask()}
          versionLabels={{}}
          onVisibleItemsChange={jest.fn()}
        />,
      );
      expect(screen.getByText("Item 1 of 2")).toBeInTheDocument();
      expect(filterStrips()).toHaveLength(0);
    });
  });
});

// ---------------------------------------------------------------------------
// EvaluatorResultsPane (direct)
// ---------------------------------------------------------------------------

describe("EvaluatorResultsPane", () => {
  const baseProps = {
    evaluatorNamesById: { "ev-bin": "Binary Evaluator" },
    getJobEvaluator: () => evaluatorBinary,
    versionLabels: {},
    jobStatus: "completed" as const,
    humanAgreementForItem: null,
    evaluatorVariablesByEvaluatorId: {},
    filterDisagreements: false,
    linkEvaluators: true,
  };

  it("shows an empty state when there are no evaluators", () => {
    render(<EvaluatorResultsPane {...baseProps} evaluators={[]} runs={[]} />);
    expect(screen.getByText("No evaluators in this run.")).toBeInTheDocument();
  });

  it("renders a comments block with pills that switch the active comment", async () => {
    const user = setupUser();
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[]}
        runs={[]}
        itemComments={[
          { annotator_id: "a1", annotator_name: "Alice", comment: "Great job" },
          { annotator_id: "a2", annotator_name: "Bob", comment: "Needs work" },
        ]}
      />,
    );
    expect(screen.getByText("Comments")).toBeInTheDocument();
    expect(screen.getByText("Great job")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Bob" }));
    expect(screen.getByText("Needs work")).toBeInTheDocument();
  });

  it("hides comment pills when singleAnnotatorFiltered is true", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[]}
        runs={[]}
        singleAnnotatorFiltered
        itemComments={[
          { annotator_id: "a1", annotator_name: "Alice", comment: "Great job" },
        ]}
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Alice" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Great job")).toBeInTheDocument();
  });

  it("renders a rating evaluator's score/max pill in read mode", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-rate", evaluator_version_id: "v-rate-1" },
        ]}
        evaluatorNamesById={{ "ev-rate": "Rating Evaluator" }}
        getJobEvaluator={() => evaluatorRating}
        runs={[
          makeRun({
            evaluator_id: "ev-rate",
            evaluator_version_id: "v-rate-1",
            value: { value: 4 },
          }),
        ]}
      />,
    );
    expect(screen.getByText("Rating Evaluator")).toBeInTheDocument();
    expect(screen.getByText("4 / 5")).toBeInTheDocument();
  });

  it("renders a card in read mode for a completed run", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });

  it("says the judge did not run when the result is a skip", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun({ value: { skipped: true } })]}
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.getByText("This item was not judged.")).toBeInTheDocument();
    expect(
      screen.queryByText("No result recorded for this item."),
    ).not.toBeInTheDocument();
  });

  it("says why the evaluator could not run", () => {
    const reasoning =
      "The evaluator cannot run on this item because it has one or more images";
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun({ value: { skipped: true, reasoning } })]}
      />,
    );
    expect(screen.getByText(reasoning)).toHaveClass("text-orange-700");
    expect(
      screen.queryByText("This item was not judged."),
    ).not.toBeInTheDocument();
  });

  const optionalWithRequired = (requiredValue: number | null) => (
    <EvaluatorResultsPane
      {...baseProps}
      groupVersionsByEvaluator
      evaluators={[
        { evaluator_id: "ev-rate", evaluator_version_id: "v-rate-1" },
        {
          evaluator_id: "ev-bin",
          evaluator_version_id: "v-bin-1",
          is_optional: true,
        },
      ]}
      runs={[
        makeRun({
          uuid: "run-rate",
          evaluator_id: "ev-rate",
          evaluator_version_id: "v-rate-1",
          value: { value: requiredValue },
        }),
        makeRun({ value: { value: null } }),
      ]}
    />
  );

  it("says Not answered on an empty optional evaluator once the required ones are answered", () => {
    render(optionalWithRequired(3));
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.getByText("Optional")).toBeInTheDocument();
    expect(screen.getByText("Not answered")).toBeInTheDocument();
  });

  it("shows an empty optional evaluator without Not answered while a required one is empty", () => {
    render(optionalWithRequired(null));
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.getByText("Optional")).toBeInTheDocument();
    expect(screen.queryByText("Not answered")).not.toBeInTheDocument();
  });

  it("shows an optional evaluator that a run scored but nobody labelled", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          {
            evaluator_id: "ev-bin",
            evaluator_version_id: "v-bin-1",
            is_optional: true,
          },
        ]}
        runs={[makeRun()]}
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.getByText("Correct")).toBeInTheDocument();
    expect(screen.queryByText("Not answered")).not.toBeInTheDocument();
  });

  it("shows an optional evaluator that a person labelled but no run scored", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          {
            evaluator_id: "ev-bin",
            evaluator_version_id: "v-bin-1",
            is_optional: true,
          },
        ]}
        runs={[makeRun({ value: { value: null } })]}
        humanAgreementForItem={{
          item_id: "item-1",
          annotator_count: 1,
          evaluators: [
            {
              evaluator_id: "ev-bin",
              agreement: 1,
              pair_count: 1,
              human_annotations: [
                {
                  annotation_id: "ann-a1",
                  annotator_id: "a1",
                  annotator_name: "Alice",
                  job_id: "job-1",
                  value: { value: true },
                  updated_at: "",
                },
              ],
            },
          ],
        }}
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
  });

  it("keeps an optional evaluator whose only run score is a No", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          {
            evaluator_id: "ev-bin",
            evaluator_version_id: "v-bin-1",
            is_optional: true,
          },
        ]}
        runs={[makeRun({ value: { value: false } })]}
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.getByText("Wrong")).toBeInTheDocument();
  });

  it("keeps a required evaluator with nothing on it", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[]}
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(
      screen.getByText("No result recorded for this item."),
    ).toBeInTheDocument();
  });

  it("shows disagreements-only empty state", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        filterDisagreements
        humanAgreementForItem={null}
      />,
    );
    expect(
      screen.getByText(
        "All evaluators agree with human annotations on this item.",
      ),
    ).toBeInTheDocument();
  });

  it("renders source pills for evaluator vs annotator and switches selection + shows agreement glyph", async () => {
    const user = setupUser();
    const humanAgreementForItem = {
      item_id: "item-1",
      annotator_count: 1,
      evaluators: [
        {
          evaluator_id: "ev-bin",
          agreement: 0,
          pair_count: 1,
          human_annotations: [
            {
              annotation_id: "ann-a1",
              annotator_id: "a1",
              annotator_name: "Alice",
              job_id: "job-1",
              value: { value: false },
              reasoning: "Alice's reasoning",
              updated_at: "",
            },
          ],
        },
      ],
    };
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        humanAgreementForItem={humanAgreementForItem}
      />,
    );
    // Evaluator pill selected by default -> shows "Correct".
    expect(screen.getByText("Correct")).toBeInTheDocument();
    const alicePill = screen.getByRole("button", { name: "Alice" });
    await user.click(alicePill);
    expect(screen.getByText("Wrong")).toBeInTheDocument();
  });

  it("hides the agreement glyph when hideAgreementGlyph is set", () => {
    const humanAgreementForItem = {
      item_id: "item-1",
      annotator_count: 1,
      evaluators: [
        {
          evaluator_id: "ev-bin",
          agreement: 1,
          pair_count: 1,
          human_annotations: [
            {
              annotation_id: "ann-a1",
              annotator_id: "a1",
              annotator_name: "Alice",
              job_id: "job-1",
              value: { value: true },
              updated_at: "",
            },
          ],
        },
      ],
    };
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        humanAgreementForItem={humanAgreementForItem}
        hideAgreementGlyph
      />,
    );
    expect(
      screen.queryByLabelText("Annotators agree with evaluator"),
    ).not.toBeInTheDocument();
  });

  it("defaults selection to the first annotator when the evaluator produced no value", () => {
    const humanAgreementForItem = {
      item_id: "item-1",
      annotator_count: 1,
      evaluators: [
        {
          evaluator_id: "ev-bin",
          agreement: null,
          pair_count: 0,
          human_annotations: [
            {
              annotation_id: "ann-a1",
              annotator_id: "a1",
              annotator_name: "Alice",
              job_id: "job-1",
              value: { value: true },
              updated_at: "",
            },
          ],
        },
      ],
    };
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun({ value: { value: null } })]}
        humanAgreementForItem={humanAgreementForItem}
        alwaysShowSourcePills
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Evaluator" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });

  it("always shows source pills when alwaysShowSourcePills is set, even with no humans", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        alwaysShowSourcePills
      />,
    );
    expect(
      screen.getByRole("button", { name: "Evaluator" }),
    ).toBeInTheDocument();
  });

  it("shows version label in the source pill when showVersionInSourcePill is set", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        alwaysShowSourcePills
        showVersionInSourcePill
        versionLabels={{ "v-bin-1": "v9" }}
      />,
    );
    expect(screen.getByText("v9")).toBeInTheDocument();
  });

  it("renders grouped evaluator cards with version pills when groupVersionsByEvaluator is set", async () => {
    const user = setupUser();
    const getJobEvaluator = (key: {
      evaluator_id: string;
      evaluator_version_id?: string;
    }) =>
      key.evaluator_version_id === "v-bin-2"
        ? { ...evaluatorBinary, evaluator_version_id: "v-bin-2" }
        : evaluatorBinary;
    render(
      <EvaluatorResultsPane
        {...baseProps}
        getJobEvaluator={getJobEvaluator}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-2" },
        ]}
        runs={[
          makeRun({ value: { value: true } }),
          makeRun({
            uuid: "run-2",
            evaluator_version_id: "v-bin-2",
            value: { value: false },
          }),
        ]}
        versionLabels={{ "v-bin-1": "v1", "v-bin-2": "v2" }}
        groupVersionsByEvaluator
      />,
    );
    expect(screen.getByText("Correct")).toBeInTheDocument();
    const v2Pill = screen.getByText("v2").closest("button")!;
    await user.click(v2Pill);
    expect(screen.getByText("Wrong")).toBeInTheDocument();
  });

  it("says why a grouped evaluator could not run, and keeps the human label one click away", async () => {
    const user = setupUser();
    const reason = "The evaluator cannot run on this item";
    render(
      <EvaluatorResultsPane
        {...baseProps}
        groupVersionsByEvaluator
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun({ value: { skipped: true, reasoning: reason } })]}
        humanAgreementForItem={{
          item_id: "item-1",
          annotator_count: 1,
          evaluators: [
            {
              evaluator_id: "ev-bin",
              agreement: null,
              pair_count: 1,
              human_annotations: [
                {
                  annotation_id: "ann-a1",
                  annotator_id: "a1",
                  annotator_name: "Alice",
                  job_id: "job-1",
                  value: { value: true },
                  updated_at: "",
                },
              ],
            },
          ],
        }}
      />,
    );
    expect(screen.getByText(reason)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Alice" }));
    expect(screen.queryByText(reason)).not.toBeInTheDocument();
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });

  it("shows the perfect agreement glyph when the evaluator matches all human annotators", () => {
    const humanAgreementForItem = {
      item_id: "item-1",
      annotator_count: 1,
      evaluators: [
        {
          evaluator_id: "ev-bin",
          agreement: 1,
          pair_count: 1,
          human_annotations: [
            {
              annotation_id: "ann-a1",
              annotator_id: "a1",
              annotator_name: "Alice",
              job_id: "job-1",
              value: { value: true },
              updated_at: "",
            },
          ],
        },
      ],
    };
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        humanAgreementForItem={humanAgreementForItem}
      />,
    );
    const mark = screen.getByLabelText("Annotators agree with evaluator");
    expect(mark).toBeInTheDocument();
    expect(mark).not.toHaveAttribute("title");
  });

  it("says on hover how much the annotators and the evaluator agreed", async () => {
    const user = setupUser();
    const getJobEvaluator = () => evaluatorBinary;
    const humanAgreementForItem = {
      item_id: "item-1",
      annotator_count: 1,
      evaluators: [
        {
          evaluator_id: "ev-bin",
          agreement: 1,
          pair_count: 1,
          human_annotations: [
            {
              annotation_id: "ann-a1",
              annotator_id: "a1",
              annotator_name: "Alice",
              job_id: "job-1",
              value: { value: true },
              updated_at: "",
            },
          ],
        },
      ],
    };
    render(
      <EvaluatorResultsPane
        {...baseProps}
        getJobEvaluator={getJobEvaluator}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        humanAgreementForItem={humanAgreementForItem}
      />,
    );

    await user.hover(screen.getByLabelText("Annotators agree with evaluator"));
    expect(
      await screen.findByText("Agreement 100.0% · 1 comparison"),
    ).toBeInTheDocument();
  });

  it("grouped cards hide the solitary annotator pill when the parent filter has narrowed to one annotator", () => {
    const getJobEvaluator = () => evaluatorBinary;
    const humanAgreementForItem = {
      item_id: "item-1",
      annotator_count: 1,
      evaluators: [
        {
          evaluator_id: "ev-bin",
          agreement: 1,
          pair_count: 1,
          human_annotations: [
            {
              annotation_id: "ann-a1",
              annotator_id: "a1",
              annotator_name: "Alice",
              job_id: "job-1",
              value: { value: true },
              updated_at: "",
            },
          ],
        },
      ],
    };
    render(
      <EvaluatorResultsPane
        {...baseProps}
        getJobEvaluator={getJobEvaluator}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun()]}
        humanAgreementForItem={humanAgreementForItem}
        groupVersionsByEvaluator
        annotatorFilterActive
      />,
    );
    expect(
      screen.queryByRole("button", { name: "Alice" }),
    ).not.toBeInTheDocument();
    // The evaluator version pill still shows since it has a value.
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });

  it("shows no version label on a card whose evaluator is not pinned to a version", () => {
    render(
      <EvaluatorResultsPane
        {...baseProps}
        evaluators={[{ evaluator_id: "ev-bin" }]}
        runs={[makeRun({ evaluator_version_id: undefined })]}
        versionLabels={{ "v-bin-1": "v1" }}
      />,
    );
    expect(screen.getByText("Correct")).toBeInTheDocument();
    expect(screen.queryByText("v1")).not.toBeInTheDocument();
  });

  it("keeps a grouped card readable after the version it was showing goes away", async () => {
    const user = setupUser();
    const getJobEvaluator = () => evaluatorBinary;
    const bothVersions = [
      { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
      { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-2" },
    ];
    const { rerender } = render(
      <EvaluatorResultsPane
        {...baseProps}
        getJobEvaluator={getJobEvaluator}
        evaluators={bothVersions}
        runs={[
          makeRun({ value: { value: true } }),
          makeRun({
            uuid: "run-2",
            evaluator_version_id: "v-bin-2",
            value: { value: false },
          }),
        ]}
        versionLabels={{ "v-bin-1": "v1", "v-bin-2": "v2" }}
        groupVersionsByEvaluator
      />,
    );
    await user.click(screen.getByText("v2").closest("button")!);
    expect(screen.getByText("Wrong")).toBeInTheDocument();

    // The reader narrows to the first version, which scored nothing on this
    // item. The card that was showing the second version's result falls back
    // instead of going blank.
    rerender(
      <EvaluatorResultsPane
        {...baseProps}
        getJobEvaluator={getJobEvaluator}
        evaluators={[bothVersions[0]]}
        runs={[]}
        versionLabels={{ "v-bin-1": "v1", "v-bin-2": "v2" }}
        groupVersionsByEvaluator
      />,
    );
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
    expect(screen.queryByText("Wrong")).not.toBeInTheDocument();
  });

  it("grouped cards fall back to an annotator when no version has a value", () => {
    const getJobEvaluator = () => evaluatorBinary;
    const humanAgreementForItem = {
      item_id: "item-1",
      annotator_count: 1,
      evaluators: [
        {
          evaluator_id: "ev-bin",
          agreement: null,
          pair_count: 0,
          human_annotations: [
            {
              annotation_id: "ann-a1",
              annotator_id: "a1",
              annotator_name: "Alice",
              job_id: "job-1",
              value: { value: true },
              updated_at: "",
            },
          ],
        },
      ],
    };
    render(
      <EvaluatorResultsPane
        {...baseProps}
        getJobEvaluator={getJobEvaluator}
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        runs={[makeRun({ value: { value: null } })]}
        humanAgreementForItem={humanAgreementForItem}
        groupVersionsByEvaluator
      />,
    );
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });
});

// ---------------------------------------------------------------------------
// ItemDetailPane (direct)
// ---------------------------------------------------------------------------

describe("ItemDetailPane", () => {
  it("shows who could not rate the item above the results, and alone when there are none", () => {
    const pane = (evaluators: { evaluator_id: string }[]) => (
      <ItemDetailPane
        item={{
          id: 0,
          uuid: "item-1",
          task_id: "task-1",
          payload: {},
          created_at: "",
          deleted_at: null,
        }}
        taskType="llm"
        evaluators={evaluators}
        evaluatorNamesById={{ "ev-bin": "Binary Evaluator" }}
        getJobEvaluator={() => evaluatorBinary}
        runs={evaluators.length ? [makeRun()] : []}
        versionLabels={{}}
        jobStatus="completed"
        humanAgreementForItem={null}
        evaluatorVariablesByEvaluatorId={{}}
        cannotRate={[{ name: "Bob", reason: "I do not read Odia" }]}
      />
    );
    const { rerender } = render(pane([{ evaluator_id: "ev-bin" }]));
    expect(
      screen
        .getByText("I do not read Odia")
        .compareDocumentPosition(screen.getByText("Binary Evaluator")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    rerender(pane([]));
    expect(screen.getByText("I do not read Odia")).toBeInTheDocument();
    expect(
      screen.queryByText("No evaluators in this run."),
    ).not.toBeInTheDocument();
  });

  it("renders ItemPane and EvaluatorResultsPane side by side", () => {
    render(
      <ItemDetailPane
        item={{
          id: 0,
          uuid: "item-1",
          task_id: "task-1",
          payload: { description: "Desc here" },
          created_at: "",
          deleted_at: null,
        }}
        taskType="llm"
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        evaluatorNamesById={{ "ev-bin": "Binary Evaluator" }}
        getJobEvaluator={() => evaluatorBinary}
        runs={[makeRun()]}
        versionLabels={{}}
        jobStatus="completed"
        humanAgreementForItem={null}
        evaluatorVariablesByEvaluatorId={{}}
      />,
    );
    expect(screen.getByTestId("item-pane")).toHaveTextContent("item-1");
    expect(screen.getByRole("button", { name: "View more details" })).toBeInTheDocument();
    expect(screen.getByText("Binary Evaluator")).toBeInTheDocument();
  });

  const renderWithType = (taskType: "llm" | "conversation" | "stt") =>
    render(
      <ItemDetailPane
        item={{
          id: 0,
          uuid: "item-1",
          task_id: "task-1",
          payload: {},
          created_at: "",
          deleted_at: null,
        }}
        taskType={taskType}
        evaluators={[]}
        evaluatorNamesById={{}}
        getJobEvaluator={() => null}
        runs={[]}
        versionLabels={{}}
        jobStatus="completed"
        humanAgreementForItem={null}
        evaluatorVariablesByEvaluatorId={{}}
      />,
    );

  it.each(["llm", "conversation"] as const)(
    "drops the left pane's top padding for %s items so the sticky toggle sits flush",
    (taskType) => {
      renderWithType(taskType);
      const pane = screen.getByTestId("item-detail-left-pane");
      expect(pane.className).toContain("pb-4");
      expect(pane.className).not.toContain("py-4");
      expect(pane.className).not.toContain("md:py-6");
    },
  );

  it("keeps top padding for panes that bring no padding of their own", () => {
    renderWithType("stt");
    const pane = screen.getByTestId("item-detail-left-pane");
    expect(pane.className).toContain("py-4");
    expect(pane.className).toContain("md:py-6");
  });

  const versionsNote =
    "The evaluator read the default text of each message. Other versions are shown for comparison and were not sent to it";

  const renderWithPayload = (
    payload: Record<string, unknown>,
    showJudgeNote = true,
    runs: React.ComponentProps<typeof ItemDetailPane>["runs"] = [],
  ) =>
    render(
      <ItemDetailPane
        showJudgeNote={showJudgeNote}
        item={{
          id: 0,
          uuid: "item-1",
          task_id: "task-1",
          payload,
          created_at: "",
          deleted_at: null,
        }}
        taskType="llm"
        evaluators={[]}
        evaluatorNamesById={{}}
        getJobEvaluator={() => null}
        runs={runs}
        versionLabels={{}}
        jobStatus="completed"
        humanAgreementForItem={null}
        evaluatorVariablesByEvaluatorId={{}}
      />,
    );

  it("says the evaluator read a voice note's transcript, once it was judged", () => {
    const note =
      "The evaluator read the transcript of the voice note, not the audio";
    const payload = {
      chat_history: [
        { role: "user", content: "hello", file: { type: "audio", path: "p" } },
      ],
      agent_response: "hi",
    };
    const { unmount } = renderWithPayload(payload, true, [
      makeRun({ value: { skipped: true } }),
    ]);
    expect(screen.queryByText(note)).not.toBeInTheDocument();
    unmount();
    renderWithPayload(payload, true, [makeRun({ value: { value: false } })]);
    expect(screen.getByText(note)).toBeInTheDocument();
  });

  it("says the evaluator read only the default text when a turn carries versions", () => {
    renderWithPayload({
      chat_history: [
        { role: "user", content: "hello", versions: { Hindi: "namaste" } },
      ],
      agent_response: "hi",
    });
    expect(screen.getByText(versionsNote)).toBeInTheDocument();
  });

  it("shows no such note outside an evaluator run, where no judge read the item", () => {
    renderWithPayload(
      {
        chat_history: [
          { role: "user", content: "hello", versions: { Hindi: "namaste" } },
        ],
        agent_response: "hi",
      },
      false,
    );
    expect(screen.queryByText(versionsNote)).not.toBeInTheDocument();
  });

  it("shows no such note when no turn carries versions", () => {
    renderWithPayload({
      chat_history: [{ role: "user", content: "hello" }],
      agent_response: "hi",
    });
    expect(screen.queryByText(versionsNote)).not.toBeInTheDocument();
  });
});

describe("ItemDetailPane about column", () => {
  const renderPane = (
    payload: Record<string, unknown>,
    metadata?: { key: string; value: string }[],
    itemDetailsInOwnColumn = true,
  ) =>
    render(
      <ItemDetailPane
        itemDetailsInOwnColumn={itemDetailsInOwnColumn}
        item={{
          id: 0,
          uuid: "item-1",
          task_id: "task-1",
          payload,
          created_at: "",
          deleted_at: null,
          metadata,
        }}
        taskType="llm"
        evaluators={[
          { evaluator_id: "ev-bin", evaluator_version_id: "v-bin-1" },
        ]}
        evaluatorNamesById={{ "ev-bin": "Binary Evaluator" }}
        getJobEvaluator={() => evaluatorBinary}
        runs={[makeRun()]}
        versionLabels={{}}
        jobStatus="completed"
        humanAgreementForItem={null}
        evaluatorVariablesByEvaluatorId={{}}
      />,
    );

  it("draws the description and the metadata in a column of their own", () => {
    renderPane({ description: "  Desc here  " }, [{ key: "source", value: "crm" }]);
    const pane = screen.getByTestId("item-detail-about-pane");
    expect(within(pane).getByText("Desc here")).toBeInTheDocument();
    expect(within(pane).getByText("source")).toBeInTheDocument();
    expect(within(pane).getByText("crm")).toBeInTheDocument();
  });

  it("keeps the column for a description alone", () => {
    renderPane({ description: "Desc here" });
    const pane = screen.getByTestId("item-detail-about-pane");
    expect(within(pane).getByText("Desc here")).toBeInTheDocument();
    expect(pane.querySelector("dl")).toBeNull();
  });

  it("keeps the column for metadata alone", () => {
    renderPane({}, [{ key: "source", value: "crm" }]);
    const pane = screen.getByTestId("item-detail-about-pane");
    expect(within(pane).getByText("crm")).toBeInTheDocument();
    expect(pane.querySelector("p")).toBeNull();
  });

  it.each([
    ["nothing", {}, undefined],
    ["a blank description and an empty metadata list", { description: "   " }, []],
  ])("draws no column for an item with %s", (_label, payload, metadata) => {
    renderPane(payload, metadata);
    expect(screen.queryByTestId("item-detail-about-pane")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "View more details" }),
    ).not.toBeInTheDocument();
  });

  it("carries a snapshot's metadata onto the item", () => {
    const metadata = [{ key: "source", value: "crm" }];
    expect(
      snapshotToItem({ uuid: "u1", payload: {}, metadata }, "task-1").metadata,
    ).toEqual(metadata);
  });

  it("draws them above the evaluator results when not given a column, as the labelling form does", () => {
    renderPane({ description: "Desc here" }, [{ key: "source", value: "crm" }], false);
    expect(screen.queryByTestId("item-detail-about-pane")).not.toBeInTheDocument();
    const pane = screen.getByTestId("item-detail-left-pane").nextElementSibling as HTMLElement;
    expect(
      within(pane).getByRole("button", { name: "View more details" }),
    ).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Desc here")).not.toBeInTheDocument();
  });

  it("draws them only once when given a column", () => {
    renderPane({ description: "Desc here" }, [{ key: "source", value: "crm" }]);
    expect(screen.getAllByText("Desc here")).toHaveLength(1);
    expect(screen.getAllByText("source")).toHaveLength(1);
  });
});

describe("EvaluatorRunDetailView summary", () => {
  const labelled = {
    evaluators: [
      {
        evaluator_id: "ev-bin",
        evaluator_version_id: "v-bin-1",
        agreement: 0.8,
        pair_count: 2,
        item_count: 1,
        kappa: 0.4,
        kappa_type: "cohen" as const,
        chance_agreement: 0.5,
      },
    ],
    items: [],
  };
  const finished = () =>
    makeJob({
      runs: [
        makeRun({ uuid: "r1", item_id: "item-1", value: { value: true } }),
        makeRun({ uuid: "r2", item_id: "item-2", value: { value: false } }),
      ],
      human_agreement: labelled,
    });
  const tab = (name: RegExp) => screen.queryByRole("button", { name });
  const selected = (el: HTMLElement | null) =>
    el?.className.includes("border-foreground");

  it("shows no tabs before the run has finished, only the item review", () => {
    render(
      <EvaluatorRunDetailView
        job={makeJob({ status: "in_progress" })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(tab(/^Summary$/)).toBeNull();
    expect(tab(/^Items/)).toBeNull();
    expect(screen.getByText("Item One")).toBeInTheDocument();
  });

  it("adds the tabs when the run finishes, but stays on the items", () => {
    const { rerender } = render(
      <EvaluatorRunDetailView
        job={makeJob({ status: "in_progress" })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    rerender(
      <EvaluatorRunDetailView job={finished()} task={makeTask()} versionLabels={{}} />,
    );
    expect(tab(/^Summary$/)).toBeInTheDocument();
    expect(selected(tab(/^Items \(2\)$/))).toBe(true);
    expect(selected(tab(/^Summary$/))).toBe(false);
    expect(screen.getByText("Item One")).toBeInTheDocument();
    expect(screen.queryByText("Agreement with humans")).toBeNull();
  });

  it("opens a finished run on its summary", () => {
    render(
      <EvaluatorRunDetailView
        job={finished()}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
      />,
    );
    expect(screen.getByText("Evaluator results")).toBeInTheDocument();
    expect(selected(tab(/^Summary$/))).toBe(true);
    expect(tab(/^Items \(2\)$/)).toBeInTheDocument();
    expect(screen.queryByText("Item One")).toBeNull();
  });

  it.each(["/run?disagreements=1", "/run?scores=ev-bin:true"])(
    "opens a finished run on its items when the link %s narrows them",
    (url) => {
      window.history.replaceState(null, "", url);
      render(
        <EvaluatorRunDetailView
          job={finished()}
          task={makeTask()}
          versionLabels={{ "v-bin-1": "v1" }}
        />,
      );
      expect(selected(tab(/^Items \(2\)$/))).toBe(true);
      expect(selected(tab(/^Summary$/))).toBe(false);
      window.history.replaceState(null, "", "/");
    },
  );

  it("lists each evaluator with its score and its agreement with humans", () => {
    render(
      <EvaluatorRunDetailView
        job={finished()}
        task={makeTask()}
        versionLabels={{ "v-bin-1": "v1" }}
      />,
    );
    expect(
      screen.getByText("Agreement expected by chance alone"),
    ).toBeInTheDocument();
    const table = screen
      .getAllByText("Agreement with humans")[0]
      .closest(".md\\:block") as HTMLElement;
    const row = within(table)
      .getByRole("button", { name: "Binary Evaluator" })
      .closest(".grid") as HTMLElement;
    const cells = [...row.children] as HTMLElement[];
    expect(cells[0]).toHaveTextContent("Binary Evaluatorv1");
    // A binary score names what it counts with the evaluator's own word.
    expect(cells[1].textContent).toBe("50% Correct");
    expect(within(cells[1]).getByText("50% Correct").className).toContain(
      "text-foreground",
    );
    expect(cells[2]).toHaveTextContent("80%Kappa0.40");
    expect(within(cells[2]).getByText("Chance 50%")).toBeInTheDocument();
    expect(
      within(cells[2]).getByTestId("agreement-fill").style.width,
    ).toBe("80%");
  });

  it("says when an evaluator has no human labels yet", () => {
    render(
      <EvaluatorRunDetailView
        job={makeJob({ runs: [makeRun()], human_agreement: undefined })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    const notes = screen.getAllByText("No human labels yet");
    expect(notes.length).toBeGreaterThan(0);
    // The words alone, with no dash in front of them.
    for (const note of notes) {
      expect(note.parentElement?.textContent).not.toContain("—");
    }
    expect(screen.queryByTestId("agreement-fill")).toBeNull();
    expect(screen.queryByText("Better than chance")).toBeNull();
  });

  it("shows plain names, not buttons, on a shared page", () => {
    render(
      <EvaluatorRunDetailView
        job={finished()}
        task={makeTask()}
        versionLabels={{}}
        linkEvaluators={false}
      />,
    );
    expect(screen.queryByRole("button", { name: "Binary Evaluator" })).toBeNull();
    expect(screen.getAllByText("Binary Evaluator").length).toBeGreaterThan(0);
  });

  it("shows the item review exactly as before on the Items tab", () => {
    render(
      <EvaluatorRunDetailView job={finished()} task={makeTask()} versionLabels={{}} />,
    );
    fireEvent.click(screen.getByRole("button", { name: /^Items \(2\)$/ }));
    expect(screen.getByText("Item One")).toBeInTheDocument();
    expect(screen.queryByText("Agreement expected by chance alone")).toBeNull();
  });

  const scoreCell = (name: string) => {
    const table = screen
      .getAllByText("Agreement with humans")[0]
      .closest(".md\\:block") as HTMLElement;
    const row = within(table)
      .getByRole("button", { name })
      .closest(".grid") as HTMLElement;
    return row.children[1] as HTMLElement;
  };

  it("names a binary score with the evaluator's own passing label", () => {
    const concise = {
      ...evaluatorBinary,
      output_config: {
        scale: [
          { value: true, name: "Concise" },
          { value: false, name: "Wordy" },
        ],
      },
    };
    render(
      <EvaluatorRunDetailView
        job={makeJob({
          evaluators: [concise],
          runs: [
            makeRun({ uuid: "r1", item_id: "item-1", value: { value: true } }),
            makeRun({ uuid: "r2", item_id: "item-2", value: { value: true } }),
            makeRun({ uuid: "r3", item_id: "item-2", value: { value: false } }),
          ],
        })}
        task={makeTask()}
        versionLabels={{}}
      />,
    );
    expect(scoreCell("Binary Evaluator").textContent).toBe("67% Concise");
  });

  it("shows a rating score as the average out of the scale, with no label", () => {
    render(
      <EvaluatorRunDetailView
        job={makeJob({
          evaluators: [evaluatorRating],
          runs: [
            makeRun({
              uuid: "r1",
              evaluator_id: "ev-rate",
              evaluator_version_id: "v-rate-1",
              value: { value: 3 },
            }),
          ],
        })}
        task={makeTask({ evaluators: [{ uuid: "ev-rate", name: "Rating Evaluator" }] })}
        versionLabels={{}}
      />,
    );
    const cell = scoreCell("Rating Evaluator");
    expect(cell.textContent).toBe("3 / 5");
    expect(within(cell).getByText("3 / 5").className).toContain(
      "text-foreground",
    );
  });
});
