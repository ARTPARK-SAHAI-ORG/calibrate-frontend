import { itemNameOf, itemPreviewText } from "@/lib/labellingItemPreview";

const chat = [
  { role: "user", content: "first  question" },
  { role: "assistant", content: "an answer" },
  { role: "user", content: { content: "last\n question" } },
];

describe("itemNameOf", () => {
  it("reads a trimmed name, else blank", () => {
    expect(itemNameOf({ name: "  Row 1 " })).toBe("Row 1");
    expect(itemNameOf({ name: 4 })).toBe("");
    expect(itemNameOf(null)).toBe("");
  });
});

describe("itemPreviewText", () => {
  it("shows the first user message of a conversation", () => {
    expect(
      itemPreviewText("conversation", { payload: { transcript: chat } }),
    ).toBe("first question");
  });

  it("shows the last user message of a reply item, tool calls included", () => {
    expect(itemPreviewText("llm", { payload: { chat_history: chat } })).toBe(
      "last question",
    );
    expect(
      itemPreviewText("llm", {
        payload: { chat_history: chat },
        is_tool_call: true,
      }),
    ).toBe("last question");
  });

  it("reads the field each other kind of item is judged on", () => {
    expect(
      itemPreviewText("llm-general", { payload: { input: { content: "in" } } }),
    ).toBe("in");
    expect(
      itemPreviewText("stt", { payload: { reference_transcript: "said" } }),
    ).toBe("said");
    expect(itemPreviewText("tts", { payload: { text: "spoken" } })).toBe(
      "spoken",
    );
  });

  it("falls back to the item name when there is no text", () => {
    expect(
      itemPreviewText("llm", { payload: { name: "Item 7", chat_history: [] } }),
    ).toBe("Item 7");
    expect(
      itemPreviewText("tts", { payload: { name: "Item 8", text: "   " } }),
    ).toBe("Item 8");
    expect(itemPreviewText("stt", { payload: null })).toBe("");
  });
});
