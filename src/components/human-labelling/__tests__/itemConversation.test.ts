import type { AvailableTool } from "@/components/ToolPicker";
import {
  actualToolCallsStart,
  clearOldToolCallsField,
  gradedAnswerStart,
  typeArguments,
  historyToPayloadFields,
  keepList,
  restoreToolCalls,
  payloadToHistory,
  textFieldsToPayload,
  turnsToSave,
  type HistoryItem,
} from "../itemConversation";

const toolCall = {
  id: "c1",
  type: "function" as const,
  function: { name: "lookup", arguments: "{}" },
};

describe("payloadToHistory", () => {
  it("appends a string reply as the trailing assistant turn", () => {
    expect(
      payloadToHistory(
        {
          chat_history: [{ role: "user", content: "hi" }],
          agent_response: "hello",
        },
        "llm",
      ),
    ).toEqual([
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
    ]);
  });

  it("carries label and versions off an object reply", () => {
    expect(
      payloadToHistory(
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
    ).toEqual([
      {
        role: "assistant",
        content: "hello",
        label: "English",
        versions: { Hindi: "namaste" },
      },
    ]);
  });

  it("skips an empty or unreadable reply", () => {
    expect(
      payloadToHistory({ chat_history: [], agent_response: "" }, "llm"),
    ).toEqual([]);
    expect(
      payloadToHistory({ chat_history: [], agent_response: 5 }, "llm"),
    ).toEqual([]);
    expect(payloadToHistory({}, "llm")).toEqual([]);
  });

  it("keeps label, versions and created_at on every turn and drops junk", () => {
    expect(
      payloadToHistory(
        {
          chat_history: [
            {
              role: "user",
              content: "hi",
              label: "English",
              versions: { Hindi: "namaste" },
              created_at: "2026-01-01T00:00:00Z",
              extra: "dropped",
            },
            { role: "assistant", content: 3 },
            null,
            { role: "system", content: "x" },
          ],
        },
        "llm",
      ),
    ).toEqual([
      {
        role: "user",
        content: "hi",
        label: "English",
        versions: { Hindi: "namaste" },
        created_at: "2026-01-01T00:00:00Z",
      },
    ]);
  });

  it("keeps tool-call and tool turns", () => {
    expect(
      payloadToHistory(
        {
          chat_history: [
            { role: "assistant", tool_calls: [toolCall] },
            { role: "tool", content: "result", tool_call_id: "c1" },
          ],
          agent_response: "done",
        },
        "llm",
      ),
    ).toEqual([
      { role: "assistant", tool_calls: [toolCall] },
      { role: "tool", content: "result", tool_call_id: "c1" },
      { role: "assistant", content: "done" },
    ]);
  });

  it("keeps a tool-call turn's text and a tool turn without an id", () => {
    expect(
      payloadToHistory(
        {
          chat_history: [
            { role: "assistant", content: "calling", tool_calls: [toolCall] },
            { role: "tool", content: "result" },
          ],
        },
        "llm",
      ),
    ).toEqual([
      { role: "assistant", content: "calling", tool_calls: [toolCall] },
      { role: "tool", content: "result" },
    ]);
  });

  it("reads a conversation item's transcript and ignores agent_response", () => {
    expect(
      payloadToHistory(
        {
          transcript: [
            { role: "user", content: "hi", label: "English" },
            { role: "assistant", content: "hello" },
          ],
          agent_response: "ignored",
        },
        "conversation",
      ),
    ).toEqual([
      { role: "user", content: "hi", label: "English" },
      { role: "assistant", content: "hello" },
    ]);
  });
});

describe("historyToPayloadFields", () => {
  it("round-trips an object reply back to the object form", () => {
    const payload = {
      chat_history: [{ role: "user", content: "hi" }],
      agent_response: {
        content: "hello",
        label: "English",
        versions: { Hindi: "namaste" },
      },
    };
    expect(
      historyToPayloadFields(payloadToHistory(payload, "llm"), "llm"),
    ).toEqual(payload);
  });

  it("writes a plain string when the reply has no label or versions", () => {
    const history: HistoryItem[] = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
    ];
    expect(historyToPayloadFields(history, "llm")).toEqual({
      chat_history: [{ role: "user", content: "hi" }],
      agent_response: "hello",
    });
  });

  it("saves trailing tool-call turns as actual_tool_calls, with the reply just before them as agent_response", () => {
    const history: HistoryItem[] = [
      { role: "user", content: "hi" },
      { role: "assistant", content: "checking" },
      {
        role: "assistant",
        tool_calls: [
          {
            id: "actual-call-0",
            type: "function",
            function: { name: "lookup", arguments: '{"city":"Pune"}' },
          },
        ],
      },
      { role: "tool", content: '{"ok":true}', tool_call_id: "actual-call-0" },
      {
        role: "assistant",
        tool_calls: [
          {
            id: "actual-call-1",
            type: "function",
            function: { name: "notify", arguments: "{}" },
          },
        ],
      },
      { role: "tool", content: "sent", tool_call_id: "actual-call-1" },
      { role: "assistant", tool_calls: [{ ...toolCall, id: "actual-call-2" }] },
    ];
    expect(historyToPayloadFields(history, "llm")).toEqual({
      chat_history: [{ role: "user", content: "hi" }],
      agent_response: "checking",
      actual_tool_calls: [
        { tool: "lookup", arguments: { city: "Pune" }, output: { ok: true } },
        { tool: "notify", arguments: {}, output: "sent" },
        { tool: "lookup", arguments: {} },
      ],
    });
  });

  it("keeps earlier tool calls in chat_history when the agent ends on text", () => {
    const history: HistoryItem[] = [
      { role: "user", content: "hi" },
      { role: "assistant", tool_calls: [toolCall] },
      { role: "tool", content: "result", tool_call_id: "c1" },
      { role: "assistant", content: "done" },
    ];
    const fields = historyToPayloadFields(history, "llm");
    expect(fields).toEqual({
      chat_history: history.slice(0, -1),
      agent_response: "done",
    });
    expect("actual_tool_calls" in fields && fields.actual_tool_calls).toBe(
      undefined,
    );
  });

  it("keeps a history that ends on a user turn as it is", () => {
    const history: HistoryItem[] = [{ role: "user", content: "hi" }];
    expect(historyToPayloadFields(history, "llm")).toEqual({
      chat_history: history,
      agent_response: "",
    });
    expect(historyToPayloadFields([], "llm")).toEqual({
      chat_history: [],
      agent_response: "",
    });
  });

  it("round-trips an item whose answer is a tool call", () => {
    const payload = {
      chat_history: [{ role: "user", content: "book me a flight" }],
      agent_response: "",
      actual_tool_calls: [
        { tool: "book_flight", arguments: { city: "Pune" }, output: { id: 7 } },
        { tool: "notify", arguments: {} },
      ],
    };
    const history = payloadToHistory(payload, "llm");
    expect(history).toEqual([
      { role: "user", content: "book me a flight" },
      {
        role: "assistant",
        tool_calls: [
          {
            id: "actual-call-0",
            type: "function",
            function: { name: "book_flight", arguments: '{"city":"Pune"}' },
          },
        ],
      },
      {
        role: "tool",
        content: '{\n  "id": 7\n}',
        tool_call_id: "actual-call-0",
      },
      {
        role: "assistant",
        tool_calls: [
          {
            id: "actual-call-1",
            type: "function",
            function: { name: "notify", arguments: "{}" },
          },
        ],
      },
    ]);
    expect(historyToPayloadFields(history, "llm")).toEqual(payload);
  });

  it("keeps an earlier call at the end of chat_history out of actual_tool_calls", () => {
    const payload = {
      chat_history: [
        { role: "user", content: "save my city" },
        { role: "assistant", tool_calls: [toolCall] },
        { role: "tool", content: "Pune", tool_call_id: "c1" },
      ],
      agent_response: "",
      actual_tool_calls: [{ tool: "save", arguments: { city: "Pune" } }],
    };
    expect(
      historyToPayloadFields(payloadToHistory(payload, "llm"), "llm", payload),
    ).toEqual(payload);
  });

  it("reads calls stored under tool_calls and saves them unchanged", () => {
    const payload = {
      chat_history: [{ role: "user", content: "hi" }],
      agent_response: "",
      tool_calls: [{ tool: "lookup", arguments: { n: 3 } }],
    };
    const history = throughTheDialog(payloadToHistory(payload, "llm"));
    expect(history[1].tool_calls?.[0].function.name).toBe("lookup");
    expect(
      historyToPayloadFields(history, "llm", payload),
    ).toMatchObject({
      actual_tool_calls: [{ tool: "lookup", arguments: { n: 3 } }],
    });
  });

  it("leaves calls under tool_calls alone on an item with a text reply", () => {
    const payload = {
      chat_history: [{ role: "user", content: "hi" }],
      agent_response: "Hello",
      tool_calls: [{ tool: "lookup", arguments: { n: 3 } }],
    };
    const history = payloadToHistory(payload, "llm");
    expect(history.some((t) => t.tool_calls)).toBe(false);
    const fields = historyToPayloadFields(history, "llm", payload);
    expect(fields).not.toHaveProperty("tool_calls");
    expect(fields).not.toHaveProperty("actual_tool_calls", expect.anything());
  });

  it("reads a string tool output back as the same string", () => {
    const payload = {
      chat_history: [],
      agent_response: "",
      actual_tool_calls: [{ tool: "lookup", arguments: {}, output: "plain" }],
    };
    expect(
      historyToPayloadFields(payloadToHistory(payload, "llm"), "llm"),
    ).toEqual(payload);
  });

  it("passes a transcript through with its label and versions", () => {
    const history: HistoryItem[] = [
      {
        role: "user",
        content: "hi",
        label: "English",
        versions: { Hindi: "namaste" },
      },
      { role: "assistant", content: "hello" },
    ];
    expect(historyToPayloadFields(history, "conversation")).toEqual({
      transcript: history,
    });
  });
});

describe("textFieldsToPayload", () => {
  it("writes a plain string unless a heading or version is set", () => {
    expect(
      textFieldsToPayload({
        input: "Summarise",
        output: "A summary",
        inputExtras: { label: "English", versions: { Hindi: "सार" } },
        outputExtras: {},
      }),
    ).toEqual({
      input: { content: "Summarise", label: "English", versions: { Hindi: "सार" } },
      output: "A summary",
    });
  });
});

// What the item dialog sends back for a history it was given and not edited:
// every argument value becomes the text shown in its box, and a call with no
// response gets the default response box filled in.
function throughTheDialog(history: HistoryItem[]): HistoryItem[] {
  const text = (v: unknown) =>
    v === null
      ? "null"
      : typeof v === "object"
        ? JSON.stringify(v)
        : String(v);
  const out: HistoryItem[] = [];
  history.forEach((turn, i) => {
    if (!turn.tool_calls) {
      out.push(turn);
      return;
    }
    const call = turn.tool_calls[0];
    const args = JSON.parse(call.function.arguments);
    const asText = (obj: Record<string, unknown>): Record<string, unknown> =>
      Object.fromEntries(
        Object.entries(obj)
          .filter(([k]) => k !== "headers")
          .map(([k, v]) =>
            (k === "body" || k === "query") && v && typeof v === "object"
              ? [k, asText(v as Record<string, unknown>)]
              : [k, text(v)],
          ),
      );
    out.push({
      ...turn,
      tool_calls: [
        { ...call, function: { ...call.function, arguments: JSON.stringify(asText(args)) } },
      ],
    });
  });
  return out;
}

describe("saving an item opened in the dialog", () => {
  const payload = {
    chat_history: [{ role: "user", content: "book it" }],
    agent_response: "On it",
    actual_tool_calls: [
      {
        tool: "book_flight",
        arguments: { seats: 3, refundable: false, route: { from: "BLR" }, note: null },
      },
      {
        tool: "notify",
        arguments: { body: { id: 7 }, query: { q: "x" }, headers: { k: "v" } },
      },
      { tool: "lookup", arguments: { city: "Pune" }, output: { temp: 30 } },
    ],
  };

  it("saves the stored tool calls exactly when nothing was changed", () => {
    const history = throughTheDialog(payloadToHistory(payload, "llm"));
    expect(historyToPayloadFields(history, "llm", payload)).toEqual(payload);
  });

  it("keeps an edited value as typed and the rest as stored", () => {
    const history = throughTheDialog(payloadToHistory(payload, "llm"));
    const edited = history.map((t) =>
      t.tool_calls?.[0].function.name === "book_flight"
        ? {
            ...t,
            tool_calls: [
              {
                ...t.tool_calls[0],
                function: {
                  name: "book_flight",
                  arguments: JSON.stringify({
                    ...JSON.parse(t.tool_calls[0].function.arguments),
                    seats: "4",
                  }),
                },
              },
            ],
          }
        : t,
    );
    const fields = historyToPayloadFields(edited, "llm", payload) as {
      actual_tool_calls: { arguments: Record<string, unknown> }[];
    };
    expect(fields.actual_tool_calls[0].arguments).toEqual({
      seats: 4,
      refundable: false,
      route: { from: "BLR" },
      note: null,
    });
  });

  it("removes calls stored under tool_calls when every call is removed", () => {
    const stored = {
      chat_history: [{ role: "user", content: "book it" }],
      agent_response: "On it",
      tool_calls: [{ tool: "book_flight", arguments: { seats: 3 } }],
    };
    const withoutCalls = payloadToHistory(stored, "llm").filter(
      (t) => !t.tool_calls && t.role !== "tool",
    );
    const saved = {
      ...stored,
      ...historyToPayloadFields(withoutCalls, "llm", stored),
    };
    expect(
      payloadToHistory(saved, "llm").some((t) => t.tool_calls),
    ).toBe(false);
  });

  it("keeps the text reply of an item that also has tool calls", () => {
    const fields = historyToPayloadFields(
      payloadToHistory(payload, "llm"),
      "llm",
      payload,
    );
    expect(fields).toMatchObject({
      chat_history: payload.chat_history,
      agent_response: "On it",
    });
  });

  it("keeps a stored empty tool-call list and drops one the reader emptied", () => {
    const empty = {
      chat_history: [{ role: "user", content: "hi" }],
      agent_response: "hello",
      actual_tool_calls: [],
    };
    expect(
      historyToPayloadFields(payloadToHistory(empty, "llm"), "llm", empty),
    ).toEqual(empty);
    const cleared = historyToPayloadFields(
      [
        { role: "user", content: "book it" },
        { role: "assistant", content: "Booked" },
      ],
      "llm",
      payload,
    );
    expect(cleared).toEqual({
      chat_history: [{ role: "user", content: "book it" }],
      agent_response: "Booked",
    });
    expect("actual_tool_calls" in cleared && cleared.actual_tool_calls).toBe(
      undefined,
    );
  });
});

describe("keepList", () => {
  it("keeps entries, keeps a stored empty list, and leaves out the rest", () => {
    expect(keepList(undefined, [1])).toEqual([1]);
    expect(keepList([], [])).toEqual([]);
    expect(keepList([1], [])).toBeUndefined();
    expect(keepList(undefined, [])).toBeUndefined();
  });
});

describe("actualToolCallsStart", () => {
  const turns = (...ids: (string | null)[]) => ids;
  const callId = (t: string | null) => (t === null ? undefined : t);
  const isResponse = (t: string | null) => t === "response";
  it("starts at the agent's own calls and leaves an earlier call and its response before them", () => {
    expect(
      actualToolCallsStart(
        turns(null, "c1", "response", "actual-call-0", "response"),
        (t) => (t === "response" ? undefined : callId(t)),
        isResponse,
      ),
    ).toBe(3);
  });
  it("is -1 when the conversation ends on an earlier call or a response alone", () => {
    expect(actualToolCallsStart(turns(null, "c1"), callId, isResponse)).toBe(-1);
    expect(
      actualToolCallsStart(
        turns(null, "response"),
        (t) => (t === "response" ? undefined : callId(t)),
        isResponse,
      ),
    ).toBe(-1);
  });
});

describe("restoreToolCalls", () => {
  it("puts back stored values, also on a renamed call, and keeps an added call's values as given", () => {
    const stored = [
      { tool: "a", arguments: { n: 3, ok: true } },
      { tool: "b", arguments: { n: 3, s: "7" } },
    ];
    expect(
      restoreToolCalls(
        [
          { tool: "a", arguments: { n: "3", ok: true } },
          { tool: "c", arguments: { n: "3", s: "7" } },
          { tool: "d", arguments: { n: "7" } },
        ],
        stored,
        [0, 1, undefined],
      ),
    ).toEqual([
      { tool: "a", arguments: { n: 3, ok: true } },
      { tool: "c", arguments: { n: 3, s: "7" } },
      { tool: "d", arguments: { n: "7" } },
    ]);
  });

  it("keeps an added argument left empty as empty text", () => {
    expect(
      restoreToolCalls(
        [{ tool: "a", arguments: { n: "3", reason: "" } }],
        [{ tool: "a", arguments: { n: 3 } }],
        [0],
      ),
    ).toEqual([{ tool: "a", arguments: { n: 3, reason: "" } }]);
  });

  it("drops an argument the reader removed", () => {
    expect(
      restoreToolCalls(
        [{ tool: "a", arguments: { n: 3 } }],
        [{ tool: "a", arguments: { n: 3, extra: 1 } }],
        [0],
      ),
    ).toEqual([{ tool: "a", arguments: { n: 3 } }]);
  });
});

describe("restoreToolCalls with webhook arguments", () => {
  it("keeps hidden keys when nothing changed and drops a removed body value", () => {
    const stored = [
      { tool: "w", arguments: { body: { id: 7, x: 1 }, headers: { k: "v" } } },
    ];
    expect(
      restoreToolCalls([{ tool: "w", arguments: { body: { id: 7, x: 1 } } }], stored, [0]),
    ).toEqual(stored);
    expect(
      restoreToolCalls([{ tool: "w", arguments: { body: { id: 7 } } }], stored, [0]),
    ).toEqual([{ tool: "w", arguments: { body: { id: 7 }, headers: { k: "v" } } }]);
  });

  it("drops a body the reader emptied", () => {
    const stored = [
      { tool: "w", arguments: { body: { id: 7 }, headers: { k: "v" } } },
    ];
    expect(restoreToolCalls([{ tool: "w", arguments: {} }], stored, [0])).toEqual([
      { tool: "w", arguments: { headers: { k: "v" } } },
    ]);
  });

  it("treats a call with no body or query object as plain arguments", () => {
    expect(
      restoreToolCalls(
        [{ tool: "w", arguments: { city: "Pune" } }],
        [{ tool: "w", arguments: { city: "Pune", body: "raw" } }],
        [0],
      ),
    ).toEqual([{ tool: "w", arguments: { city: "Pune" } }]);
  });

  it("keeps the headers when the query is edited", () => {
    const stored = [
      { tool: "w", arguments: { query: { q: "x" }, headers: { k: "v" } } },
    ];
    expect(
      restoreToolCalls([{ tool: "w", arguments: { query: { q: "y" } } }], stored, [0]),
    ).toEqual([{ tool: "w", arguments: { query: { q: "y" }, headers: { k: "v" } } }]);
  });
});

describe("historyToPayloadFields matching stored calls", () => {
  it("matches each call to the stored call it was read from, not its place", () => {
    const previous = {
      chat_history: [],
      agent_response: "",
      actual_tool_calls: [
        { tool: "save", arguments: { n: "7" } },
        { tool: "save", arguments: { n: 7 } },
      ],
    };
    const call = (id: string) => ({
      role: "assistant" as const,
      tool_calls: [
        {
          id,
          type: "function" as const,
          function: { name: "save", arguments: '{"n":"7"}' },
        },
      ],
    });
    const fields = historyToPayloadFields(
      [call("actual-call-1"), call("actual-call-new-1")],
      "llm",
      previous,
    );
    expect("actual_tool_calls" in fields && fields.actual_tool_calls).toEqual([
      { tool: "save", arguments: { n: 7 } },
      { tool: "save", arguments: { n: "7" } },
    ]);
  });

  it("keeps values as given for an added call or key, and keeps an edited stored text value as text", () => {
    const previous = {
      chat_history: [],
      agent_response: "",
      actual_tool_calls: [{ tool: "save", arguments: { note: "a" } }],
    };
    const call = (id: string, args: Record<string, unknown>) => ({
      role: "assistant" as const,
      tool_calls: [
        {
          id,
          type: "function" as const,
          function: { name: "save", arguments: JSON.stringify(args) },
        },
      ],
    });
    const fields = historyToPayloadFields(
      [
        call("actual-call-0", { note: 7, n: "7" }),
        call("actual-call-new-1", { n: 7, body: { ok: "true", city: "Pune" } }),
      ],
      "llm",
      previous,
    );
    expect("actual_tool_calls" in fields && fields.actual_tool_calls).toEqual([
      { tool: "save", arguments: { note: "7", n: "7" } },
      { tool: "save", arguments: { n: 7, body: { ok: "true", city: "Pune" } } },
    ]);
  });
});

describe("historyToPayloadFields with a renamed call", () => {
  const previous = {
    chat_history: [],
    agent_response: "",
    actual_tool_calls: [{ tool: "save", arguments: { n: 7, ok: true }, output: "" }],
  };
  const renamed = (content: string) =>
    payloadToHistory(previous, "llm").map((t) =>
      t.role === "tool"
        ? { ...t, content }
        : {
            ...t,
            tool_calls: t.tool_calls?.map((c) => ({
              ...c,
              function: { name: "store", arguments: '{"n":"7","ok":"true"}' },
            })),
          },
    );

  it("puts back its stored values and adds no reply that was never stored", () => {
    expect(
      historyToPayloadFields(
        renamed("").filter((t) => t.role !== "tool"),
        "llm",
        previous,
      ),
    ).toEqual({
      ...previous,
      actual_tool_calls: [{ tool: "store", arguments: { n: 7, ok: true }, output: "" }],
    });
  });
});

describe("typeArguments", () => {
  const tool = (config: Record<string, unknown>) =>
    ({ uuid: "t", name: "save", config }) as AvailableTool;
  const declared = tool({
    parameters: {
      properties: {
        phone: { type: "string" },
        pin: { type: "integer" },
        ok: { type: "boolean" },
        tags: { type: "array" },
        account: { type: "number" },
      },
    },
  });

  it("turns a value into a number or true/false only when the tool declares that type", () => {
    expect(
      typeArguments(
        {
          phone: "9876543210",
          pin: "560001",
          ok: "true",
          tags: '["a"]',
          account: "12345678901234567890",
          note: "7",
        },
        declared,
      ),
    ).toEqual({
      phone: "9876543210",
      pin: 560001,
      ok: true,
      tags: ["a"],
      account: "12345678901234567890",
      note: "7",
    });
  });

  it("reads a decimal written with extra zeros as a number", () => {
    expect(typeArguments({ account: "7.50" }, declared)).toEqual({ account: 7.5 });
  });

  it("keeps text a declared number cannot be read as", () => {
    expect(typeArguments({ pin: "abc" }, declared)).toEqual({ pin: "abc" });
  });

  it("keeps every value as text for a tool not in the list", () => {
    expect(typeArguments({ n: "7", ok: "true" }, undefined)).toEqual({
      n: "7",
      ok: "true",
    });
  });

  it("reads a webhook's query and body inputs by their group", () => {
    const webhook = tool({
      type: "webhook",
      webhook: {
        queryParameters: [{ id: "page", type: "integer" }],
        body: { parameters: [{ id: "phone", type: "string" }] },
      },
    });
    expect(
      typeArguments(
        { query: { page: "2" }, body: { phone: "9876543210" } },
        webhook,
      ),
    ).toEqual({ query: { page: 2 }, body: { phone: "9876543210" } });
  });

  it("saves a phone number typed into a new call's text input as text", () => {
    expect(
      restoreToolCalls(
        [
          {
            tool: "save",
            arguments: typeArguments({ phone: "9876543210" }, declared),
          },
        ],
        [],
        [undefined],
      ),
    ).toEqual([{ tool: "save", arguments: { phone: "9876543210" } }]);
  });

  it("keeps a stored text value the dialog read back as a number unchanged", () => {
    const stored = [{ tool: "save", arguments: { pin: "560001" } }];
    expect(
      restoreToolCalls(
        [{ tool: "save", arguments: typeArguments({ pin: "560001" }, declared) }],
        stored,
        [0],
      ),
    ).toEqual(stored);
  });
});

describe("gradedAnswerStart", () => {
  const turns = (...roles: string[]) => roles.map((role, i) => ({ role, id: `${role}-${i}` }));
  const start = (list: { role: string; id: string }[]) =>
    gradedAnswerStart(
      list,
      (t) => (t.role === "call" ? "actual-call-0" : undefined),
      (t) => t.role === "tool",
      (t) => t.role === "agent",
    );

  it("takes in the agent's reply just before its own calls, or its last reply", () => {
    expect(start(turns("user", "agent", "call", "tool"))).toBe(1);
    expect(start(turns("user", "call"))).toBe(1);
    expect(start(turns("user", "agent"))).toBe(1);
    expect(start(turns("agent", "user"))).toBe(-1);
  });
});

describe("clearOldToolCallsField", () => {
  it("clears tool_calls only when its calls were the ones shown", () => {
    const calls = [{ tool: "a", arguments: {} }];
    expect(clearOldToolCallsField({ tool_calls: calls }, calls)).toEqual({
      tool_calls: undefined,
    });
    expect(clearOldToolCallsField({ tool_calls: calls }, [])).toEqual({});
    const empty: unknown[] = [];
    expect(clearOldToolCallsField({ tool_calls: empty }, empty)).toEqual({});
  });
});

describe("historyToPayloadFields with a stored tool reply", () => {
  const withOutput = (output: unknown) => ({
    chat_history: [],
    agent_response: "",
    actual_tool_calls: [{ tool: "lookup", arguments: {}, output }],
  });
  const replyAs = (payload: Record<string, unknown>, content: string) =>
    payloadToHistory(payload, "llm").map((t) =>
      t.role === "tool" ? { ...t, content } : t,
    );

  it("keeps an empty reply the dialog sends no box for", () => {
    const payload = withOutput("");
    expect(
      historyToPayloadFields(
        payloadToHistory(payload, "llm").filter((t) => t.role !== "tool"),
        "llm",
        payload,
      ),
    ).toEqual(payload);
  });

  it("keeps a text reply as text when it is edited to look like a number", () => {
    const payload = withOutput("ok");
    expect(
      historyToPayloadFields(replyAs(payload, "43"), "llm", payload),
    ).toEqual(withOutput("43"));
    expect(
      historyToPayloadFields(replyAs(withOutput(1), "43"), "llm", withOutput(1)),
    ).toEqual(withOutput(43));
  });
});

describe("messages with a file", () => {
  const file = { type: "image" as const, path: "p/1.png", url: "https://x/1" };

  it("keeps a file with no text on every turn and on the reply", () => {
    const payload = {
      chat_history: [
        { role: "user", content: "", file },
        { role: "assistant", content: "", file },
      ],
      agent_response: { content: "", file },
    };
    const history = turnsToSave(payloadToHistory(payload, "llm"));
    expect(history).toHaveLength(3);
    expect(historyToPayloadFields(history, "llm")).toEqual(
      expect.objectContaining(payload),
    );
    const transcript = { transcript: payload.chat_history };
    expect(
      historyToPayloadFields(
        payloadToHistory(transcript, "conversation"),
        "conversation",
      ),
    ).toEqual(expect.objectContaining(transcript));
  });

  it("drops only turns with neither text, a file nor a tool call", () => {
    const kept: HistoryItem[] = [
      { role: "user", content: "hi" },
      { role: "user", content: "", file },
      { role: "assistant", tool_calls: [toolCall] },
      { role: "tool", content: "", tool_call_id: "c1" },
    ];
    expect(
      turnsToSave([
        ...kept,
        { role: "user", content: "" },
        { role: "assistant", content: "", tool_calls: [] },
        { role: "tool" },
      ]),
    ).toEqual(kept);
    expect(turnsToSave(undefined)).toEqual([]);
  });
});
