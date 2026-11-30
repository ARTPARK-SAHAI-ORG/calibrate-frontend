import { render, screen, setupUser, waitFor } from "@/test-utils";
import {
  AddRunToLabellingTaskDialog,
  buildItemsFromSource,
  isLabellableOutput,
  isLabellableTrace,
  isLabellingEligibleRaw,
  isToolCallTest,
  isToolCallTrace,
  itemNounForSource,
  targetTaskTypeForSource,
  traceOutputFacts,
  type AddRunToLabellingTaskSource,
} from "../AddRunToLabellingTaskDialog";
import { isToolCallOutput } from "@/lib/traceScoring";

const apiClientMock = jest.fn();
const unwrapListMock = jest.fn();
jest.mock("../../../lib/api", () => ({
  apiClient: (...args: unknown[]) => apiClientMock(...args),
  unwrapList: (...args: unknown[]) => unwrapListMock(...args),
}));

const reportErrorMock = jest.fn();
jest.mock("../../../lib/reportError", () => ({
  reportError: (...args: unknown[]) => reportErrorMock(...args),
}));

const useAccessTokenMock = jest.fn();
jest.mock("../../../hooks/useAccessToken", () => ({
  useAccessToken: () => useAccessTokenMock(),
}));

describe("buildItemsFromSource / isLabellingEligibleRaw", () => {
  it("treats response and tool-call test cases as eligible", () => {
    expect(
      isLabellingEligibleRaw({
        test_case: { evaluation: { type: "response" } },
      }),
    ).toBe(true);
    expect(
      isLabellingEligibleRaw({
        test_case: { evaluation: { type: "tool_call" } },
      }),
    ).toBe(true);
    expect(isLabellingEligibleRaw({})).toBe(false);
    expect(
      isToolCallTest({ test_case: { evaluation: { type: "tool_call" } } }),
    ).toBe(true);
    expect(
      isToolCallTest({ test_case: { evaluation: { type: "response" } } }),
    ).toBe(false);
  });

  it("treats a basic agent test and its tool-call test as eligible", () => {
    expect(
      isLabellingEligibleRaw({
        test_case: { evaluation: { type: "general" } },
      }),
    ).toBe(true);
    expect(
      isLabellingEligibleRaw({
        test_case: { evaluation: { type: "tool_call" }, input: "hi" },
      }),
    ).toBe(true);
  });

  it("builds a basic agent run as input and output, with its tool-call test as a tool-call item", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-general01",
      results: [
        {
          test_case: {
            name: "Summarise",
            evaluation: { type: "general" },
            input: "Summarise this report",
            evaluators: [
              { evaluator_uuid: "ev-9", variable_values: { tone: "brief" } },
            ],
          },
          output: { response: "Here is the summary." },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
        {
          test_case: {
            name: "Calls the tool",
            evaluation: { type: "tool_call" },
            input: "book it",
          },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };

    expect(targetTaskTypeForSource(source)).toBe("llm-general");
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(2);
    expect(result.skippedCount).toBe(0);
    expect(result.items[0].payload).toEqual({
      name: "Summarise — run-uuid",
      input: "Summarise this report",
      output: "Here is the summary.",
      evaluator_variables: { "ev-9": { tone: "brief" } },
    });
    // The tool-call test belongs to the same basic agent, so
    // it keeps the input it was given instead of being written as a
    // conversation.
    expect(result.items[1].payload).toEqual({
      name: "Calls the tool — run-uuid",
      input: "book it",
      output: "",
      actual_tool_calls: [],
      expected_tool_calls: [],
    });
    expect(result.evaluatorUuids.has("ev-9")).toBe(true);
  });

  it("reads a basic agent test's input from its one-turn history when the run does not echo input", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-general02",
      results: [
        {
          test_case: {
            name: "No echoed input",
            evaluation: { type: "general" },
            history: [{ role: "user", content: "widened input" }],
          },
          output: { response: "reply" },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };

    const result = buildItemsFromSource(source);
    expect(result.items[0].payload.input).toBe("widened input");
    expect(result.items[0].payload.chat_history).toBeUndefined();
  });

  it("targets an Agent Response task for a basic agent benchmark", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "benchmark_run",
      benchmarkUuid: "bench-uuid-general1",
      modelResults: [
        {
          model: "m-1",
          test_results: [
            {
              test_case: {
                name: "Summarise",
                evaluation: { type: "general" },
                input: "in",
              },
              output: { response: "out" },
            },
          ],
        } as unknown as import("@/components/eval-details").BenchmarkModelResult,
      ],
    };

    expect(targetTaskTypeForSource(source)).toBe("llm-general");
    const result = buildItemsFromSource(source);
    expect(result.items[0].payload).toMatchObject({
      name: "Summarise — bench-uu — m-1",
      input: "in",
      output: "out",
    });
  });

  it("builds both response and tool-call items into an llm task", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: {
            name: "Greeting",
            evaluation: { type: "response" },
            history: [{ role: "user", content: "hi" }],
            evaluators: [
              { evaluator_uuid: "ev-1", variable_values: { tone: "polite" } },
            ],
          },
          output: { response: "hello!" },
          judge_results: [
            { evaluator_uuid: "ev-1", variable_values: { tone: "polite2" } },
          ],
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
        {
          test_case: {
            name: "Tool call test",
            evaluation: { type: "tool_call" },
          },
          output: { tool_calls: [{ tool: "book", arguments: { x: 1 } }] },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };

    const result = buildItemsFromSource(source);
    // Both go into the `llm` task: a response item and a tool-call item.
    expect(result.items).toHaveLength(2);
    expect(result.skippedCount).toBe(0);
    expect(result.items[0].payload.name).toBe("Greeting — run-uuid");
    expect(result.items[0].payload.chat_history).toEqual([
      { role: "user", content: "hi" },
    ]);
    expect(result.items[0].payload.agent_response).toBe("hello!");
    // judge_results is preferred over test_case.evaluators for variable values
    expect(result.items[0].payload.evaluator_variables).toEqual({
      "ev-1": { tone: "polite2" },
    });
    // The tool-call item carries the actual calls, and no evaluator variables.
    expect(result.items[1].payload.name).toBe("Tool call test — run-uuid");
    expect(result.items[1].payload.actual_tool_calls).toEqual([
      { tool: "book", arguments: { x: 1 } },
    ]);
    expect(result.items[1].payload.evaluator_variables).toBeUndefined();
    expect(result.evaluatorUuids.has("ev-1")).toBe(true);
  });

  it("appends the agent's output tool call to chat_history as the final turn", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-toolcall1",
      results: [
        {
          test_case: {
            name: "Fills the form",
            evaluation: { type: "response" },
            history: [{ role: "user", content: "sdsd" }],
          },
          output: {
            response: "",
            tool_calls: [
              {
                tool: "process_user_turn",
                arguments: { acknowledgement: "ठीक है" },
                output: { ok: true },
              },
            ],
          },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };
    const result = buildItemsFromSource(source);
    const history = result.items[0].payload.chat_history as Array<
      Record<string, unknown>
    >;
    // prior user turn + assistant tool-call turn + tool result turn
    expect(history).toHaveLength(3);
    expect(history[0]).toEqual({ role: "user", content: "sdsd" });
    expect(history[1]).toMatchObject({
      role: "assistant",
      tool_calls: [
        {
          type: "function",
          function: {
            name: "process_user_turn",
            arguments: JSON.stringify({ acknowledgement: "ठीक है" }),
          },
        },
      ],
    });
    expect(history[2]).toMatchObject({
      role: "tool",
      content: JSON.stringify({ ok: true }),
    });
    // the tool result turn is keyed back to the assistant call's id
    expect((history[1].tool_calls as Array<{ id: string }>)[0].id).toBe(
      history[2].tool_call_id,
    );
  });

  it("falls back to test_case.evaluators variable values when judge_results has none", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-abcdefgh",
      results: [
        {
          test_case: {
            name: "T1",
            evaluation: { type: "response" },
            evaluators: [{ uuid: "ev-2", variable_values: { foo: "bar" } }],
          },
          output: { response: "resp" },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };
    const result = buildItemsFromSource(source);
    expect(result.items[0].payload.evaluator_variables).toEqual({
      "ev-2": { foo: "bar" },
    });
    expect(result.evaluatorUuids.has("ev-2")).toBe(true);
  });

  it("builds items from a benchmark_run source across model results", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "benchmark_run",
      benchmarkUuid: "bench-uuid-1234",
      modelResults: [
        {
          model: "gpt-4",
          test_results: [
            {
              test_case: { name: "A", evaluation: { type: "response" } },
              output: { response: "r1" },
            },
          ],
        },
        {
          model: "claude",
          test_results: [
            {
              test_case: {
                name: "B",
                evaluation: { type: "response" },
                history: [{ role: "user", content: "go" }],
              },
              output: {
                response: "",
                tool_calls: [
                  { tool: "process_user_turn", arguments: { ack: "ok" } },
                ],
              },
            },
          ],
        },
      ] as unknown as import("@/components/eval-details").BenchmarkModelResult[],
    };
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(2);
    expect(result.items[0].payload.name).toBe("A — bench-uu — gpt-4");
    expect(result.items[1].payload.name).toBe("B — bench-uu — claude");
    // The tool-call output on the benchmark path lands in chat_history too.
    const history = result.items[1].payload.chat_history as Array<
      Record<string, unknown>
    >;
    expect(history).toHaveLength(2);
    expect(history[0]).toEqual({ role: "user", content: "go" });
    expect(history[1]).toMatchObject({
      role: "assistant",
      tool_calls: [{ function: { name: "process_user_turn" } }],
    });
  });

  it("carries each evaluator's verdict across with the item, pinned to the version that produced it", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: {
            name: "Greeting",
            evaluation: { type: "response" },
            history: [{ role: "user", content: "hi" }],
          },
          output: { response: "hello!" },
          judge_results: [
            { evaluator_uuid: "ev-1", match: true, reasoning: "polite" },
            { evaluator_uuid: "ev-2", score: 4 },
            // Did not finish: nothing to carry over.
            { evaluator_uuid: "ev-3", match: null, score: null },
          ],
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
      evaluators: [
        {
          uuid: "ev-1",
          name: "Correctness",
          output_type: "binary",
          version_number: 3,
        },
        { uuid: "ev-2", name: "Tone", output_type: "rating" },
      ] as unknown as import("@/components/test-results/shared").TestRunEvaluator[],
    };

    const result = buildItemsFromSource(source);
    expect(result.items[0].evaluator_results).toEqual({
      "ev-1": { value: true, reasoning: "polite", version_number: 3 },
      "ev-2": { value: 4 },
    });
  });

  it("carries verdicts across for a basic agent test", () => {
    const result = buildItemsFromSource({
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: {
            name: "One shot",
            evaluation: { type: "general" },
            input: "summarise this",
          },
          output: { response: "a summary" },
          judge_results: [{ evaluator_uuid: "ev-1", score: 2 }],
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    });
    expect(result.items[0].payload.input).toBe("summarise this");
    expect(result.items[0].evaluator_results).toEqual({ "ev-1": { value: 2 } });
  });

  it("carries verdicts across for every model in a benchmark", () => {
    const result = buildItemsFromSource({
      type: "benchmark_run",
      benchmarkUuid: "bench-uuid-1234",
      modelResults: [
        {
          model: "gpt-4",
          test_results: [
            {
              test_case: { name: "A", evaluation: { type: "response" } },
              output: { response: "r1" },
              judge_results: [{ evaluator_uuid: "ev-1", match: true }],
            },
          ],
        },
        {
          model: "claude",
          test_results: [
            {
              test_case: { name: "A", evaluation: { type: "response" } },
              output: { response: "r2" },
              judge_results: [{ evaluator_uuid: "ev-1", match: false }],
            },
          ],
        },
      ] as unknown as import("@/components/eval-details").BenchmarkModelResult[],
      evaluators: [
        { uuid: "ev-1", name: "Correctness", output_type: "binary" },
      ] as unknown as import("@/components/test-results/shared").TestRunEvaluator[],
    });
    expect(result.items[0].evaluator_results).toEqual({
      "ev-1": { value: true },
    });
    expect(result.items[1].evaluator_results).toEqual({
      "ev-1": { value: false },
    });
  });

  it("carries the tool call evaluator's verdict on a tool-call item", () => {
    const result = buildItemsFromSource({
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: {
            name: "Books an appointment",
            evaluation: { type: "tool_call" },
          },
          output: { tool_calls: [{ tool: "book", arguments: { x: 1 } }] },
          judge_results: [
            {
              evaluator_uuid: "tool-ev",
              match: false,
              reasoning: "expected book(day=Monday), got book(x=1)",
            },
          ],
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
      evaluators: [
        {
          uuid: "tool-ev",
          name: "Tool call correctness",
          output_type: "binary",
          version_number: 1,
        },
      ] as unknown as import("@/components/test-results/shared").TestRunEvaluator[],
    });
    expect(result.items[0].evaluator_results).toEqual({
      "tool-ev": {
        value: false,
        reasoning: "expected book(day=Monday), got book(x=1)",
        version_number: 1,
      },
    });
  });

  it("carries no verdicts for a tool-call test that has none, or a run that has none", () => {
    const result = buildItemsFromSource({
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: {
            name: "Tool call test",
            evaluation: { type: "tool_call" },
          },
          output: { tool_calls: [{ tool: "book", arguments: { x: 1 } }] },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
        {
          test_case: { name: "Unjudged", evaluation: { type: "response" } },
          output: { response: "r" },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    });
    expect(result.items[0].evaluator_results).toBeUndefined();
    expect(result.items[1].evaluator_results).toBeUndefined();
  });

  it("falls back to run-level evaluators when no per-test evaluator uuids are present", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-99999999",
      results: [
        {
          test_case: { name: "T", evaluation: { type: "response" } },
          output: { response: "r" },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
      evaluators: [{ uuid: "run-level-ev", name: "RunLevel" }],
    };
    const result = buildItemsFromSource(source);
    expect(result.evaluatorUuids.has("run-level-ev")).toBe(true);
  });

  it("returns empty for an unknown source kind", () => {
    // Cast past the type system to exercise the default branch.
    const result = buildItemsFromSource({
      type: "bogus",
    } as unknown as AddRunToLabellingTaskSource);
    expect(result).toEqual({
      items: [],
      skippedCount: 0,
      evaluatorUuids: new Set(),
      toolCallEvaluatorUuids: new Set(),
    });
  });

  it("builds stt items from an stt_run source", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "stt_run",
      runUuid: "stt-run-abcdefgh",
      rows: [
        {
          name: "Deepgram #1",
          reference_transcript: "hello world",
          predicted_transcript: "hello word",
        },
      ],
      evaluators: [{ uuid: "stt-ev-1", name: "WER judge" }],
    };
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].payload).toEqual({
      name: "Deepgram #1",
      reference_transcript: "hello world",
      predicted_transcript: "hello word",
    });
    expect(result.evaluatorUuids.has("stt-ev-1")).toBe(true);
  });

  it("builds tts items from a tts_run source", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "tts_run",
      runUuid: "tts-run-abcdefgh",
      rows: [
        {
          name: "ElevenLabs #1",
          text: "hello world",
          audio_path: "https://example.com/a.wav",
        },
      ],
      evaluators: [{ uuid: "tts-ev-1", name: "Naturalness" }],
    };
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].payload).toEqual({
      name: "ElevenLabs #1",
      text: "hello world",
      audio_path: "https://example.com/a.wav",
    });
    expect(result.evaluatorUuids.has("tts-ev-1")).toBe(true);
  });

  it("builds conversation items from a simulation_run source", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "simulation_run",
      runUuid: "sim-run-abcdefgh",
      results: [
        {
          name: "Frustrated caller — sim-run",
          transcript: [
            { role: "assistant", content: "How can I help?" },
            { role: "user", content: "I need a refund." },
          ],
        },
      ],
      evaluators: [{ uuid: "sim-ev-1", name: "Resolved" }],
    };
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].payload.name).toBe("Frustrated caller — sim-run");
    expect(result.items[0].payload.transcript).toEqual([
      { role: "assistant", content: "How can I help?" },
      { role: "user", content: "I need a refund." },
    ]);
    expect(result.evaluatorUuids.has("sim-ev-1")).toBe(true);
  });

  it("builds one llm item per trace and targets an llm task", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      traces: [
        {
          name: "Refund question",
          input: [{ role: "user", content: "where is my refund?" }],
          output: { response: "Let me check that." },
        },
        {
          name: "Greeting",
          input: [{ role: "user", content: "hi" }],
          output: { response: "hello!" },
        },
      ],
      evaluators: [{ uuid: "trace-ev-1", name: "Helpfulness" }],
    };
    const result = buildItemsFromSource(source);
    // Fails if the mapping drops `evaluation: { type: "response" }` — every
    // trace would be counted as skipped instead of built.
    expect(result.items).toHaveLength(2);
    expect(result.skippedCount).toBe(0);
    expect(result.items[0].payload.name).toBe("Refund question");
    expect(result.items[0].payload.chat_history).toEqual([
      { role: "user", content: "where is my refund?" },
    ]);
    expect(result.items[0].payload.agent_response).toBe("Let me check that.");
    expect(result.items[0].payload.evaluator_variables).toEqual({});
    expect(result.items[1].payload.name).toBe("Greeting");
    expect(Array.from(result.evaluatorUuids)).toEqual(["trace-ev-1"]);
    expect(targetTaskTypeForSource(source)).toBe("llm");
    expect(itemNounForSource(source)).toEqual({ one: "trace", many: "traces" });
  });

  it("builds an input and output item per trace for a general agent", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      agentNature: "general",
      traces: [
        {
          name: "Vaccination question",
          input: "When is the next vaccination?",
          output: { response: "At 14 weeks, for OPV and DPT." },
        },
      ],
      evaluators: [{ uuid: "trace-ev-1", name: "Helpfulness" }],
    };
    const result = buildItemsFromSource(source);

    expect(result.items).toHaveLength(1);
    expect(result.items[0].payload).toEqual({
      name: "Vaccination question",
      input: "When is the next vaccination?",
      output: "At 14 weeks, for OPV and DPT.",
      evaluator_variables: {},
    });
    expect(result.items[0].payload.chat_history).toBeUndefined();
    expect(Array.from(result.evaluatorUuids)).toEqual(["trace-ev-1"]);
    expect(targetTaskTypeForSource(source)).toBe("llm-general");
  });

  it("carries each trace's variable values into its item", () => {
    const values = { "ev-vars": { topic: "refunds" } };
    for (const agentNature of ["conversation", "general"] as const) {
      const result = buildItemsFromSource({
        type: "traces",
        agentUuid: "agent-uuid-1",
        agentNature,
        traces: [
          {
            name: "Refund question",
            input:
              agentNature === "general"
                ? "where is my refund?"
                : [{ role: "user", content: "where is my refund?" }],
            output: { response: "Let me check that." },
            evaluatorVariables: values,
          },
        ],
        evaluators: [{ uuid: "ev-vars", name: "Topic" }],
      });
      expect(result.items[0].payload.evaluator_variables).toEqual(values);
    }
  });

  it("skips a general trace with no input or no output", () => {
    const result = buildItemsFromSource({
      type: "traces",
      agentUuid: "agent-uuid-1",
      agentNature: "general",
      traces: [
        { name: "No output", input: "hello", output: { response: "" } },
        { name: "No input", input: "   ", output: { response: "hi" } },
      ],
    });

    expect(result.items).toHaveLength(0);
    expect(result.skippedCount).toBe(2);
  });

  it.each([
    {
      hasResponse: true,
      hasToolCalls: false,
      labellable: true,
      toolCall: false,
    },
    {
      hasResponse: false,
      hasToolCalls: true,
      labellable: true,
      toolCall: true,
    },
    {
      hasResponse: true,
      hasToolCalls: true,
      labellable: true,
      toolCall: false,
    },
    {
      hasResponse: false,
      hasToolCalls: false,
      labellable: false,
      toolCall: false,
    },
  ])(
    "decides reply=$hasResponse call=$hasToolCalls the same for the list and the dialog",
    ({ hasResponse, hasToolCalls, labellable, toolCall }) => {
      const facts = { hasResponse, hasToolCalls };
      expect(isLabellableOutput(facts)).toBe(labellable);
      expect(isToolCallOutput(facts)).toBe(toolCall);
      // The traces list reads these two facts off a row, the dialog reads them
      // off the fetched trace. Same facts in, same answer out, which is what
      // stops the button's count and the dialog disagreeing.
      const t = {
        name: "t",
        input: "hi",
        output: {
          response: hasResponse ? "hello" : "",
          tool_calls: hasToolCalls ? [{ tool: "book" }] : [],
        },
      };
      expect(traceOutputFacts(t)).toEqual(facts);
      expect(isLabellableTrace(t)).toBe(labellable);
      expect(isToolCallTrace(t)).toBe(toolCall);
    },
  );

  it.each(["conversation", "general"] as const)(
    "carries each trace's metadata onto its item for a %s agent",
    (agentNature) => {
      const metadata = [{ key: "conversation_id", value: "conv-1" }];
      const input =
        agentNature === "general"
          ? "book me in"
          : [{ role: "user", content: "book me in" }];
      const result = buildItemsFromSource({
        type: "traces",
        agentUuid: "agent-uuid-1",
        agentNature,
        traces: [
          { name: "Replied", input, output: { response: "Done." }, metadata },
          {
            name: "Called a tool",
            input,
            output: {
              response: "",
              tool_calls: [{ tool: "book_appointment", arguments: {} }],
            },
            metadata,
          },
        ],
      });

      expect(result.items.map((i) => i.metadata)).toEqual([metadata, metadata]);
    },
  );

  it("builds a general trace that only called a tool as a tool-call item", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      agentNature: "general",
      traces: [
        {
          name: "Books an appointment",
          input: "book me in",
          output: {
            response: "",
            tool_calls: [
              { tool: "book_appointment", arguments: { day: "Monday" } },
            ],
          },
        },
      ],
      evaluators: [{ uuid: "trace-ev-1", name: "Helpfulness" }],
    };
    expect(isToolCallTrace(source.traces[0])).toBe(true);
    expect(targetTaskTypeForSource(source)).toBe("llm-general");
    const result = buildItemsFromSource(source);

    expect(result.items).toHaveLength(1);
    expect(result.skippedCount).toBe(0);
    const p = result.items[0].payload as Record<string, unknown>;
    expect(p.name).toBe("Books an appointment");
    // A basic agent has no conversation, so the one input it
    // was given sits beside the call it made.
    expect(p.input).toBe("book me in");
    expect(p.chat_history).toBeUndefined();
    expect(p.actual_tool_calls).toEqual([
      { tool: "book_appointment", arguments: { day: "Monday" } },
    ]);
    // A trace has no expected calls to compare against.
    expect(p.expected_tool_calls).toEqual([]);
  });

  it("builds general reply traces and tool-call traces into the same task", () => {
    const result = buildItemsFromSource({
      type: "traces",
      agentUuid: "agent-uuid-1",
      agentNature: "general",
      traces: [
        {
          name: "Replied",
          input: "when is the next vaccination?",
          output: { response: "At 14 weeks." },
        },
        {
          name: "Only tool call",
          input: "book me in",
          output: {
            response: "",
            tool_calls: [{ tool: "book", arguments: {} }],
          },
        },
      ],
    });

    expect(result.items).toHaveLength(2);
    expect(result.skippedCount).toBe(0);
    expect(result.items[0].payload.output).toBe("At 14 weeks.");
    expect(result.items[0].payload.actual_tool_calls).toBeUndefined();
    expect(result.items[1].payload.actual_tool_calls).toEqual([
      { tool: "book", arguments: {} },
    ]);
  });

  it("appends output tool calls to chat_history for a trace that also replied", () => {
    // A trace WITH a text reply is a response item; the call rides along in
    // the conversation, because the reply is what gets labelled.
    const source: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      traces: [
        {
          name: "Books an appointment",
          input: [{ role: "user", content: "book me in" }],
          output: {
            response: "Booked!",
            tool_calls: [
              {
                tool: "book_appointment",
                arguments: { day: "Monday" },
                output: { ok: true },
              },
            ],
          },
        },
      ],
    };
    const result = buildItemsFromSource(source);
    const history = result.items[0].payload.chat_history as Array<
      Record<string, unknown>
    >;
    expect(history).toHaveLength(3);
    expect(history[0]).toEqual({ role: "user", content: "book me in" });
    expect(history[1]).toMatchObject({
      role: "assistant",
      tool_calls: [
        {
          type: "function",
          function: {
            name: "book_appointment",
            arguments: JSON.stringify({ day: "Monday" }),
          },
        },
      ],
    });
    expect(history[2]).toMatchObject({
      role: "tool",
      content: JSON.stringify({ ok: true }),
    });
    expect(result.items[0].payload.agent_response).toBe("Booked!");
  });

  it("builds a trace that only called a tool as a tool-call item", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      traces: [
        {
          name: "Books an appointment",
          input: [{ role: "user", content: "book me in" }],
          output: {
            response: "",
            tool_calls: [
              { tool: "book_appointment", arguments: { day: "Monday" } },
            ],
          },
        },
      ],
      evaluators: [{ uuid: "trace-ev-1", name: "Helpfulness" }],
    };
    expect(isToolCallTrace(source.traces[0])).toBe(true);
    expect(isLabellableTrace(source.traces[0])).toBe(true);
    expect(targetTaskTypeForSource(source)).toBe("llm");
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(1);
    expect(result.skippedCount).toBe(0);
    const p = result.items[0].payload as Record<string, unknown>;
    expect(p.name).toBe("Books an appointment");
    // The conversation stops before the call; the call itself is the thing
    // being judged, so it sits in actual_tool_calls.
    expect(p.chat_history).toEqual([{ role: "user", content: "book me in" }]);
    expect(p.actual_tool_calls).toEqual([
      { tool: "book_appointment", arguments: { day: "Monday" } },
    ]);
    // A trace has no expected calls to compare against.
    expect(p.expected_tool_calls).toEqual([]);
  });

  it("builds reply traces and tool-call traces into the same llm task", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      traces: [
        {
          name: "Replied",
          input: [{ role: "user", content: "hi" }],
          output: { response: "hello!" },
        },
        {
          name: "Only tool call",
          input: [{ role: "user", content: "book" }],
          output: {
            response: "",
            tool_calls: [{ tool: "book", arguments: {} }],
          },
        },
      ],
    };
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(2);
    expect(result.skippedCount).toBe(0);
    expect(result.items[0].payload.name).toBe("Replied");
    expect(result.items[0].payload.agent_response).toBe("hello!");
    expect(result.items[1].payload.name).toBe("Only tool call");
    expect(result.items[1].payload.actual_tool_calls).toEqual([
      { tool: "book", arguments: {} },
    ]);
  });

  it("skips a trace that neither replied nor called a tool", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      traces: [
        {
          name: "Nothing happened",
          input: [{ role: "user", content: "hi" }],
          output: { response: "   ", tool_calls: [] },
        },
      ],
    };
    expect(isLabellableTrace(source.traces[0])).toBe(false);
    const result = buildItemsFromSource(source);
    expect(result.items).toHaveLength(0);
    expect(result.skippedCount).toBe(1);
  });
});

describe("AddRunToLabellingTaskDialog", () => {
  const source: AddRunToLabellingTaskSource = {
    type: "test_run",
    runUuid: "run-uuid-12345678",
    results: [
      {
        test_case: { name: "Greeting", evaluation: { type: "response" } },
        output: { response: "hi" },
        judge_results: [{ evaluator_uuid: "ev-1" }],
      } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useAccessTokenMock.mockReturnValue("token-123");
  });

  it("renders nothing when closed", () => {
    render(
      <AddRunToLabellingTaskDialog
        isOpen={false}
        onClose={jest.fn()}
        source={source}
      />,
    );
    expect(screen.queryByText(/Submit/)).not.toBeInTheDocument();
  });

  it("shows loading then the new-task form when no supported tasks exist", async () => {
    apiClientMock.mockResolvedValue({ items: [] });
    unwrapListMock.mockReturnValue([]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    expect(screen.getByText("Loading tasks")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText("Loading tasks")).not.toBeInTheDocument(),
    );
    expect(
      screen.getByText(
        /No existing tasks were found that include the evaluator in the selected test results/,
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByPlaceholderText(/e.g. Maternal health helpline/),
    ).toBeInTheDocument();
  });

  it("shows an error when loading tasks fails", async () => {
    apiClientMock.mockRejectedValue(new Error("boom"));
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
    expect(reportErrorMock).toHaveBeenCalled();
  });

  it("auto-selects the sole supported existing task", async () => {
    apiClientMock.mockResolvedValue({
      items: [
        {
          uuid: "task-1",
          name: "My Task",
          type: "llm",
          evaluators: [{ uuid: "ev-1" }],
        },
      ],
    });
    unwrapListMock.mockReturnValue([
      {
        uuid: "task-1",
        name: "My Task",
        type: "llm",
        evaluators: [{ uuid: "ev-1" }],
      },
    ]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveValue("task-1");
    });
  });

  it("filters out tasks missing required evaluators and explains why", async () => {
    apiClientMock.mockResolvedValue({
      items: [
        {
          uuid: "task-1",
          name: "Missing Evaluator Task",
          type: "llm",
          evaluators: [],
        },
      ],
    });
    unwrapListMock.mockReturnValue([
      {
        uuid: "task-1",
        name: "Missing Evaluator Task",
        type: "llm",
        evaluators: [],
      },
    ]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByText(
          /No existing tasks were found that include the evaluator in the selected test results/,
        ),
      ).toBeInTheDocument(),
    );
  });

  it("does not offer a task with no evaluator, which would refuse the items", async () => {
    const tasks = [
      { uuid: "empty", name: "Empty task", type: "llm", evaluators: [] },
      {
        uuid: "judged",
        name: "Judged task",
        type: "llm",
        evaluators: [{ uuid: "ev-1" }],
      },
    ];
    apiClientMock.mockResolvedValue({ items: tasks });
    unwrapListMock.mockReturnValue(tasks);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={{
          type: "traces",
          agentUuid: "agent-uuid-1",
          traces: [
            {
              name: "trace-1",
              input: [{ role: "user", content: "check order 123" }],
              output: {
                response: null,
                tool_calls: [{ tool: "lookup_order", arguments: {} }],
              },
            },
          ],
          evaluators: [],
        }}
      />,
    );
    expect(
      await screen.findByRole("option", { name: /Judged task/ }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("option", { name: /Empty task/ }),
    ).not.toBeInTheDocument();
  });

  it("switches between existing and new task modes", async () => {
    const user = setupUser();
    apiClientMock.mockResolvedValue({
      items: [
        {
          uuid: "task-1",
          name: "Task One",
          type: "llm",
          evaluators: [{ uuid: "ev-1" }],
        },
        {
          uuid: "task-2",
          name: "Task Two",
          type: "llm",
          evaluators: [{ uuid: "ev-1" }],
        },
      ],
    });
    unwrapListMock.mockReturnValue([
      {
        uuid: "task-1",
        name: "Task One",
        type: "llm",
        evaluators: [{ uuid: "ev-1" }],
      },
      {
        uuid: "task-2",
        name: "Task Two",
        type: "llm",
        evaluators: [{ uuid: "ev-1" }],
      },
    ]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText("Use existing task")).toBeInTheDocument(),
    );
    await user.click(screen.getByText("Create new task"));
    expect(
      screen.getByPlaceholderText(/e.g. Maternal health helpline/),
    ).toBeInTheDocument();
    await user.click(screen.getByText("Use existing task"));
    expect(screen.getByRole("combobox")).toBeInTheDocument();
  });

  it("requires a name before creating a new task", async () => {
    const user = setupUser();
    apiClientMock.mockResolvedValue({ items: [] });
    unwrapListMock.mockReturnValue([]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      ).toBeInTheDocument(),
    );
    // canSubmit gates on newName.trim(), so the button is disabled — assert
    // that state directly rather than relying on click-through validation.
    expect(
      screen.getByRole("button", { name: /Create task & add/ }),
    ).toBeDisabled();
  });

  it.each([
    ["with Tool call correctness", true, ["tc-1"]],
    ["with no evaluator when the workspace has none", false, undefined],
  ])(
    "creates a task for tool calls alone %s",
    async (_name, hasToolCallEvaluator, expectedIds) => {
      const user = setupUser();
      apiClientMock.mockImplementation(
        (path: string, _token: string, opts?: { method?: string }) => {
          if (path === "/annotation-tasks" && !opts?.method)
            return Promise.resolve({ items: [] });
          if (path === "/evaluators?include_defaults=true")
            return Promise.resolve([
              {
                uuid: "next-reply",
                source_default_slug: "default-llm-next-reply",
              },
              ...(hasToolCallEvaluator
                ? [
                    {
                      uuid: "tc-1",
                      source_default_slug: "default-tool-call-correctness",
                    },
                  ]
                : []),
            ]);
          if (path === "/annotation-tasks" && opts?.method === "POST")
            return Promise.resolve({ uuid: "new-task-uuid" });
          if (path === "/annotation-tasks/new-task-uuid/items")
            return Promise.resolve({});
          return Promise.reject(new Error(`unexpected call ${path}`));
        },
      );
      unwrapListMock.mockImplementation((d: unknown) =>
        Array.isArray(d) ? d : [],
      );

      render(
        <AddRunToLabellingTaskDialog
          isOpen
          onClose={jest.fn()}
          source={{
            type: "traces",
            agentUuid: "agent-uuid-1",
            traces: [
              {
                name: "trace-1",
                input: [{ role: "user", content: "check order 123" }],
                output: {
                  response: null,
                  tool_calls: [{ tool: "lookup_order", arguments: {} }],
                },
              },
            ],
            evaluators: [],
          }}
        />,
      );
      await user.type(
        await screen.findByPlaceholderText(/e.g. Maternal health helpline/),
        "Tool calls",
      );
      await user.click(
        screen.getByRole("button", { name: /Create task & add/ }),
      );

      await screen.findByRole("link", { name: "View task" });
      const post = apiClientMock.mock.calls.find(
        (c) => c[0] === "/annotation-tasks" && c[2]?.method === "POST",
      );
      expect(post?.[2].body.evaluator_ids).toEqual(expectedIds);
    },
  );

  it("opens View task in a new tab when openTaskInNewTab is set", async () => {
    const user = setupUser();
    apiClientMock.mockImplementation(
      (path: string, _token: string, opts?: { method?: string }) => {
        if (path === "/annotation-tasks" && !opts?.method)
          return Promise.resolve({ items: [] });
        if (path === "/annotation-tasks" && opts?.method === "POST")
          return Promise.resolve({ uuid: "new-task-uuid" });
        if (path === "/annotation-tasks/new-task-uuid/items")
          return Promise.resolve({});
        return Promise.reject(new Error(`unexpected call ${path}`));
      },
    );
    unwrapListMock.mockReturnValue([]);

    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
        openTaskInNewTab
      />,
    );
    const nameBox = await screen.findByPlaceholderText(
      /e.g. Maternal health helpline/,
    );
    await user.type(nameBox, "New Task");
    await user.type(
      screen.getByPlaceholderText("Short description of the labelling task"),
      "Some description",
    );
    await user.click(screen.getByRole("button", { name: /Create task & add/ }));

    const link = await screen.findByRole("link", { name: "View task" });
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("creates a new task, posts items, and reports success", async () => {
    const user = setupUser();
    const onAdded = jest.fn();
    apiClientMock.mockImplementation(
      (
        path: string,
        _token: string,
        opts?: { method?: string; body?: unknown },
      ) => {
        if (path === "/annotation-tasks" && (!opts || !opts.method)) {
          return Promise.resolve({ items: [] });
        }
        if (path === "/annotation-tasks" && opts?.method === "POST") {
          return Promise.resolve({ uuid: "new-task-uuid" });
        }
        if (path === "/annotation-tasks/new-task-uuid/items") {
          return Promise.resolve({});
        }
        return Promise.reject(new Error(`unexpected call ${path}`));
      },
    );
    unwrapListMock.mockReturnValue([]);

    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
        onAdded={onAdded}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      ).toBeInTheDocument(),
    );
    await user.type(
      screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      "New Task",
    );
    await user.type(
      screen.getByPlaceholderText("Short description of the labelling task"),
      "Some description",
    );
    await user.click(screen.getByRole("button", { name: /Create task & add/ }));

    await waitFor(() =>
      expect(screen.getByText(/Added 1 test result/)).toBeInTheDocument(),
    );
    expect(onAdded).toHaveBeenCalledWith("new-task-uuid", 1);
    expect(screen.getByRole("link", { name: "View task" })).toHaveAttribute(
      "href",
      "/human-alignment/tasks/new-task-uuid",
    );
    expect(screen.getByRole("link", { name: "View task" })).not.toHaveAttribute(
      "target",
    );

    const postCall = apiClientMock.mock.calls.find(
      (c) => c[0] === "/annotation-tasks" && c[2]?.method === "POST",
    );
    expect(postCall[2].body).toMatchObject({
      name: "New Task",
      description: "Some description",
      type: "llm",
      evaluator_ids: ["ev-1"],
    });
  });

  it("posts the run's evaluator verdicts with the items and says they came across", async () => {
    const user = setupUser();
    const scoredSource: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: { name: "Greeting", evaluation: { type: "response" } },
          output: { response: "hi" },
          judge_results: [
            { evaluator_uuid: "ev-1", match: true, reasoning: "on point" },
          ],
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
      evaluators: [
        {
          uuid: "ev-1",
          name: "Correctness",
          output_type: "binary",
          version_number: 2,
        },
      ] as unknown as import("@/components/test-results/shared").TestRunEvaluator[],
    };
    let postedItemsBody: unknown = null;
    apiClientMock.mockImplementation(
      (
        path: string,
        _token: string,
        opts?: { method?: string; body?: unknown },
      ) => {
        if (path === "/annotation-tasks" && (!opts || !opts.method)) {
          return Promise.resolve({ items: [] });
        }
        if (path === "/annotation-tasks" && opts?.method === "POST") {
          return Promise.resolve({ uuid: "new-task-uuid" });
        }
        if (path === "/annotation-tasks/new-task-uuid/items") {
          postedItemsBody = opts?.body;
          return Promise.resolve({});
        }
        return Promise.reject(new Error(`unexpected call ${path}`));
      },
    );
    unwrapListMock.mockReturnValue([]);

    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={scoredSource}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      ).toBeInTheDocument(),
    );
    await user.type(
      screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      "Scored Task",
    );
    await user.click(screen.getByRole("button", { name: /Create task & add/ }));

    await waitFor(() =>
      expect(screen.getByText(/Added 1 test result/)).toBeInTheDocument(),
    );
    expect(postedItemsBody).toEqual({
      items: [
        expect.objectContaining({
          evaluator_results: {
            "ev-1": { value: true, reasoning: "on point", version_number: 2 },
          },
        }),
      ],
    });
  });

  it("creates a tts task and posts text/audio_path item payloads", async () => {
    const user = setupUser();
    const ttsSource: AddRunToLabellingTaskSource = {
      type: "tts_run",
      runUuid: "tts-run-abcdefgh",
      runName: "greetings dataset",
      rows: [
        {
          name: "ElevenLabs #1 — tts-run-",
          text: "hello world",
          audio_path: "https://example.com/a.wav",
        },
      ],
      evaluators: [{ uuid: "tts-ev-1", name: "Naturalness" }],
    };
    const postedItemsBodies: unknown[] = [];
    apiClientMock.mockImplementation(
      (
        path: string,
        _token: string,
        opts?: { method?: string; body?: unknown },
      ) => {
        if (path === "/annotation-tasks" && (!opts || !opts.method)) {
          return Promise.resolve({ items: [] });
        }
        if (path === "/annotation-tasks" && opts?.method === "POST") {
          return Promise.resolve({ uuid: "tts-task-uuid" });
        }
        if (path === "/annotation-tasks/tts-task-uuid/items") {
          postedItemsBodies.push(opts?.body);
          return Promise.resolve({});
        }
        return Promise.reject(new Error(`unexpected call ${path}`));
      },
    );
    unwrapListMock.mockReturnValue([]);

    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={ttsSource}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      ).toBeInTheDocument(),
    );
    // Header uses the "result(s)" noun for tts sources.
    expect(
      screen.getByText(/Submit 1 result for labelling/),
    ).toBeInTheDocument();
    await user.type(
      screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      "TTS batch",
    );
    await user.click(screen.getByRole("button", { name: /Create task & add/ }));

    await waitFor(() =>
      expect(screen.getByText(/Added 1 result/)).toBeInTheDocument(),
    );

    const postCall = apiClientMock.mock.calls.find(
      (c) => c[0] === "/annotation-tasks" && c[2]?.method === "POST",
    );
    expect(postCall[2].body).toMatchObject({
      name: "TTS batch",
      type: "tts",
      evaluator_ids: ["tts-ev-1"],
    });
    expect(postedItemsBodies).toEqual([
      {
        items: [
          {
            payload: {
              name: "ElevenLabs #1 — tts-run-",
              text: "hello world",
              audio_path: "https://example.com/a.wav",
            },
          },
        ],
      },
    ]);
  });

  it("creates an llm task from traces using the evaluators the caller passed", async () => {
    const user = setupUser();
    const tracesSource: AddRunToLabellingTaskSource = {
      type: "traces",
      agentUuid: "agent-uuid-1",
      traces: [
        {
          name: "Refund question",
          input: [{ role: "user", content: "where is my refund?" }],
          output: { response: "Let me check that." },
          metadata: [{ key: "conversation_id", value: "conv-1" }],
        },
      ],
      evaluators: [
        { uuid: "trace-ev-1", name: "Helpfulness" },
        { uuid: "trace-ev-2", name: "Tone" },
      ],
    };
    const postedItemsBodies: unknown[] = [];
    apiClientMock.mockImplementation(
      (
        path: string,
        _token: string,
        opts?: { method?: string; body?: unknown },
      ) => {
        if (path === "/annotation-tasks" && (!opts || !opts.method)) {
          return Promise.resolve({ items: [] });
        }
        if (path === "/annotation-tasks" && opts?.method === "POST") {
          return Promise.resolve({ uuid: "traces-task-uuid" });
        }
        if (path === "/annotation-tasks/traces-task-uuid/items") {
          postedItemsBodies.push(opts?.body);
          return Promise.resolve({});
        }
        return Promise.reject(new Error(`unexpected call ${path}`));
      },
    );
    unwrapListMock.mockReturnValue([]);

    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={tracesSource}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      ).toBeInTheDocument(),
    );
    expect(
      screen.getByText(/Submit 1 trace for labelling/),
    ).toBeInTheDocument();
    await user.type(
      screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      "Trace batch",
    );
    await user.click(screen.getByRole("button", { name: /Create task & add/ }));

    await waitFor(() =>
      expect(screen.getByText(/Added 1 trace/)).toBeInTheDocument(),
    );
    // The heading switches to the finished wording, and the body no longer
    // repeats the "View task" button in a sentence.
    expect(screen.getByText("Submitted for labelling")).toBeInTheDocument();
    expect(screen.queryByText(/Submit 1 trace for labelling/)).toBeNull();
    expect(screen.queryByText(/start labelling/)).toBeNull();

    const postCall = apiClientMock.mock.calls.find(
      (c) => c[0] === "/annotation-tasks" && c[2]?.method === "POST",
    );
    expect(postCall[2].body).toMatchObject({
      name: "Trace batch",
      type: "llm",
      evaluator_ids: ["trace-ev-1", "trace-ev-2"],
    });
    expect(postedItemsBodies).toEqual([
      {
        items: [
          {
            payload: {
              name: "Refund question",
              chat_history: [{ role: "user", content: "where is my refund?" }],
              agent_response: "Let me check that.",
              evaluator_variables: {},
            },
            metadata: [{ key: "conversation_id", value: "conv-1" }],
          },
        ],
      },
    ]);
  });

  it("retries after an ITEM_NAME_CONFLICT, skipping conflicting items", async () => {
    const user = setupUser();
    const tasks = [
      {
        uuid: "task-1",
        name: "Task One",
        type: "llm",
        evaluators: [{ uuid: "ev-1" }],
      },
    ];
    let itemsCallCount = 0;
    apiClientMock.mockImplementation(
      (path: string, _token: string, opts?: { method?: string }) => {
        if (path === "/annotation-tasks" && !opts)
          return Promise.resolve({ items: tasks });
        if (path === "/annotation-tasks/task-1/items") {
          itemsCallCount += 1;
          if (itemsCallCount === 1) {
            return Promise.reject(
              new Error(
                'Request failed: 409 - {"detail":{"code":"ITEM_NAME_CONFLICT","conflicting_names":["Greeting — run-uuid"]}}',
              ),
            );
          }
          return Promise.resolve({});
        }
        return Promise.reject(new Error("unexpected"));
      },
    );
    unwrapListMock.mockReturnValue(tasks);

    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox")).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Add to task" }));
    await waitFor(() =>
      expect(
        screen.getByText("This test result is already in the task"),
      ).toBeInTheDocument(),
    );
    expect(itemsCallCount).toBe(1);
    expect(
      apiClientMock.mock.calls.some((c) =>
        String(c[0]).includes("/evaluators"),
      ),
    ).toBe(false);
  });

  it("surfaces a generic failure when adding items fails outright", async () => {
    const user = setupUser();
    const tasks = [
      {
        uuid: "task-1",
        name: "Task One",
        type: "llm",
        evaluators: [{ uuid: "ev-1" }],
      },
    ];
    apiClientMock.mockImplementation(
      (path: string, _token: string, opts?: { method?: string }) => {
        if (path === "/annotation-tasks" && !opts)
          return Promise.resolve({ items: tasks });
        if (path === "/annotation-tasks/task-1/items")
          return Promise.reject(new Error("network down"));
        return Promise.reject(new Error("unexpected"));
      },
    );
    unwrapListMock.mockReturnValue(tasks);

    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    await waitFor(() =>
      expect(screen.getByRole("combobox")).toBeInTheDocument(),
    );
    await user.click(screen.getByRole("button", { name: "Add to task" }));
    await waitFor(() =>
      expect(screen.getByText("network down")).toBeInTheDocument(),
    );
  });

  it("closes via the header close button and Cancel", async () => {
    const user = setupUser();
    apiClientMock.mockResolvedValue({ items: [] });
    unwrapListMock.mockReturnValue([]);
    const onClose = jest.fn();
    render(
      <AddRunToLabellingTaskDialog isOpen onClose={onClose} source={source} />,
    );
    await waitFor(() =>
      expect(
        screen.getByPlaceholderText(/e.g. Maternal health helpline/),
      ).toBeInTheDocument(),
    );
    await user.click(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByText("Cancel"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("shows the skipped-items banner for a genuinely ineligible test", async () => {
    // A test with an unknown evaluation type cannot be labelled, so it is
    // skipped and counted. A tool-call test no longer is.
    const sourceWithSkip: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: { name: "Reply", evaluation: { type: "response" } },
          output: { response: "hi" },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
        {
          test_case: { name: "Odd", evaluation: { type: "mystery" } },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };
    apiClientMock.mockResolvedValue({ items: [] });
    unwrapListMock.mockReturnValue([]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={sourceWithSkip}
      />,
    );
    expect(
      screen.getByText("1 item could not be added for labelling."),
    ).toBeInTheDocument();
  });

  it("does nothing when there is no access token", async () => {
    useAccessTokenMock.mockReturnValue(null);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={source}
      />,
    );
    expect(apiClientMock).not.toHaveBeenCalled();
  });
});

describe("tool-call tests submitted for labelling", () => {
  const toolCallTest = {
    test_case: {
      name: "Book flight",
      evaluation: {
        type: "tool_call",
        tool_calls: [
          {
            tool: "book_flight",
            arguments: {
              city: { match_type: "llm_judge", criteria: "a valid city" },
            },
          },
        ],
      },
      history: [{ role: "user", content: "book it" }],
    },
    output: {
      tool_calls: [{ tool: "book_flight", arguments: { city: "NYC" } }],
    },
  } as unknown as import("@/components/TestRunnerDialog").TestCaseResult;

  it("targets an llm task whether the selection is tool-call, response, or mixed", () => {
    const toolOnly: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [toolCallTest],
    };
    expect(targetTaskTypeForSource(toolOnly)).toBe("llm");

    const mixed: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: { name: "R", evaluation: { type: "response" } },
          output: { response: "hi" },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
        toolCallTest,
      ],
    };
    expect(targetTaskTypeForSource(mixed)).toBe("llm");
  });

  it("builds a tool-call item with the expected and the actual calls, and no evaluators", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [toolCallTest],
    };
    const { items, skippedCount, evaluatorUuids } =
      buildItemsFromSource(source);
    expect(items).toHaveLength(1);
    expect(skippedCount).toBe(0);
    expect(evaluatorUuids.size).toBe(0);
    const p = items[0].payload as Record<string, unknown>;
    expect(p.name).toBe("Book flight — run-uuid");
    expect(p.chat_history).toEqual([{ role: "user", content: "book it" }]);
    expect(p.expected_tool_calls).toEqual([
      {
        tool: "book_flight",
        arguments: {
          city: { match_type: "llm_judge", criteria: "a valid city" },
        },
      },
    ]);
    expect(p.actual_tool_calls).toEqual([
      { tool: "book_flight", arguments: { city: "NYC" } },
    ]);
  });

  it("keeps the agent's text reply when it answered instead of calling a tool", () => {
    // A failed tool-call test: no call was made, so the reply is what the
    // annotator needs to see.
    const source: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [
        {
          test_case: {
            name: "Book flight",
            evaluation: { type: "tool_call", tool_calls: [] },
          },
          output: { response: "I cannot do that." },
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };
    const { items } = buildItemsFromSource(source);
    const p = items[0].payload as Record<string, unknown>;
    expect(p.actual_tool_calls).toEqual([]);
    expect(p.agent_response).toBe("I cannot do that.");
  });

  it("builds tool-call items from a benchmark run too, named per model", () => {
    const source: AddRunToLabellingTaskSource = {
      type: "benchmark_run",
      benchmarkUuid: "bench-uuid-1234",
      modelResults: [
        { model: "gpt-4", test_results: [toolCallTest] },
      ] as unknown as import("@/components/eval-details").BenchmarkModelResult[],
    };
    const { items, skippedCount } = buildItemsFromSource(source);
    expect(items).toHaveLength(1);
    expect(skippedCount).toBe(0);
    expect(items[0].payload.name).toBe("Book flight — bench-uu — gpt-4");
    expect(items[0].payload.actual_tool_calls).toEqual([
      { tool: "book_flight", arguments: { city: "NYC" } },
    ]);
  });

  // A tool-call test written for a basic agent. Its evaluation
  // type is "tool_call" like any other, so the only thing marking it as that
  // agent's is the `input` it carries.
  const generalToolCallTest = {
    test_case: {
      name: "Book flight",
      evaluation: {
        type: "tool_call",
        tool_calls: [{ tool: "book_flight", arguments: { city: "NYC" } }],
      },
      input: "book me a flight to NYC",
    },
    output: {
      tool_calls: [{ tool: "book_flight", arguments: { city: "NYC" } }],
    },
  } as unknown as import("@/components/TestRunnerDialog").TestCaseResult;

  it("targets an Agent Response task for a general agent's tool-call run, as a test run and as a benchmark", () => {
    const run: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-generaltc",
      results: [generalToolCallTest],
    };
    expect(targetTaskTypeForSource(run)).toBe("llm-general");

    const bench: AddRunToLabellingTaskSource = {
      type: "benchmark_run",
      benchmarkUuid: "bench-uuid-gtc1",
      modelResults: [
        { model: "gpt-4", test_results: [generalToolCallTest] },
      ] as unknown as import("@/components/eval-details").BenchmarkModelResult[],
    };
    expect(targetTaskTypeForSource(bench)).toBe("llm-general");
  });

  it("builds a general agent's tool-call item as input and output, keeping the input", () => {
    const { items } = buildItemsFromSource({
      type: "test_run",
      runUuid: "run-uuid-generaltc",
      results: [generalToolCallTest],
    });
    expect(items).toHaveLength(1);
    expect(items[0].payload).toEqual({
      name: "Book flight — run-uuid",
      input: "book me a flight to NYC",
      // The agent called a tool instead of replying with text.
      output: "",
      actual_tool_calls: [{ tool: "book_flight", arguments: { city: "NYC" } }],
      expected_tool_calls: [
        { tool: "book_flight", arguments: { city: "NYC" } },
      ],
    });
    expect(items[0].payload.chat_history).toBeUndefined();
    expect(items[0].payload.agent_response).toBeUndefined();
  });

  it("keeps the general agent's text reply as the output when it answered instead of calling a tool", () => {
    const { items } = buildItemsFromSource({
      type: "benchmark_run",
      benchmarkUuid: "bench-uuid-gtc2",
      modelResults: [
        {
          model: "gpt-4",
          test_results: [
            {
              test_case: {
                name: "Book flight",
                evaluation: { type: "tool_call", tool_calls: [] },
                input: "book me a flight",
              },
              output: { response: "I cannot do that." },
            },
          ],
        },
      ] as unknown as import("@/components/eval-details").BenchmarkModelResult[],
    });
    expect(items[0].payload).toEqual({
      name: "Book flight — bench-uu — gpt-4",
      input: "book me a flight",
      output: "I cannot do that.",
      actual_tool_calls: [],
      expected_tool_calls: [],
    });
  });

  it("still builds a conversation agent's tool-call item as a chat history", () => {
    const { items } = buildItemsFromSource({
      type: "test_run",
      runUuid: "run-uuid-12345678",
      results: [toolCallTest],
    });
    expect(items[0].payload.chat_history).toEqual([
      { role: "user", content: "book it" },
    ]);
    expect(items[0].payload.agent_response).toBe("");
    expect(items[0].payload.input).toBeUndefined();
    expect(items[0].payload.output).toBeUndefined();
  });
});

// The bug: an existing task that already has the response judges but not
// Tool call correctness was never offered as a place to submit a tool-call
// test result, because the picker demanded every evaluator already be on
// the task. The backend attaches Tool call correctness to a task itself the
// moment the first tool-call item lands there, so its absence must not rule
// a task out.
describe("submitting a tool-call test result finds a task missing only the tool call evaluator", () => {
  const toolCallSource: AddRunToLabellingTaskSource = {
    type: "test_run",
    runUuid: "run-uuid-toolcall01",
    results: [
      {
        test_case: {
          name: "Books the flight",
          evaluation: { type: "tool_call", tool_calls: [] },
          history: [{ role: "user", content: "book it" }],
        },
        output: { tool_calls: [{ tool: "book_flight", arguments: {} }] },
        judge_results: [{ evaluator_uuid: "ev-tool" }],
      } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
    useAccessTokenMock.mockReturnValue("token-123");
  });

  it("names the tool-call evaluator separately from the ones a task must already have", () => {
    const result = buildItemsFromSource(toolCallSource);
    expect(result.evaluatorUuids).toEqual(new Set(["ev-tool"]));
    expect(result.toolCallEvaluatorUuids).toEqual(new Set(["ev-tool"]));
  });

  it("offers an existing agent-reply task that has response judges but not the tool call evaluator", async () => {
    const task = {
      uuid: "task-1",
      name: "new task",
      type: "llm",
      evaluators: [{ uuid: "ev-reply-1" }, { uuid: "ev-reply-2" }],
    };
    apiClientMock.mockResolvedValue({ items: [task] });
    unwrapListMock.mockReturnValue([task]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={toolCallSource}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("combobox")).toHaveValue("task-1");
    });
    expect(
      screen.queryByText(/No existing tasks were found/),
    ).not.toBeInTheDocument();
  });

  it("still rules a task out for a response evaluator it is genuinely missing", async () => {
    const mixedSource: AddRunToLabellingTaskSource = {
      type: "test_run",
      runUuid: "run-uuid-mixed001",
      results: [
        ...toolCallSource.results,
        {
          test_case: { name: "Greeting", evaluation: { type: "response" } },
          output: { response: "hi" },
          judge_results: [{ evaluator_uuid: "ev-reply-needed" }],
        } as unknown as import("@/components/TestRunnerDialog").TestCaseResult,
      ],
    };
    const task = {
      uuid: "task-1",
      name: "new task",
      type: "llm",
      evaluators: [{ uuid: "ev-reply-1" }],
    };
    apiClientMock.mockResolvedValue({ items: [task] });
    unwrapListMock.mockReturnValue([task]);
    render(
      <AddRunToLabellingTaskDialog
        isOpen
        onClose={jest.fn()}
        source={mixedSource}
      />,
    );
    await waitFor(() =>
      expect(
        screen.getByText(/No existing tasks were found/),
      ).toBeInTheDocument(),
    );
  });
});
