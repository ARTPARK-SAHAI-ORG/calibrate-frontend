import {
  exportTextOf,
  hasTextOrFile,
  payloadHasVersions,
  payloadHasVoiceNote,
  readTextField,
  readTurnExtras,
  textOf,
  writeTextField,
} from "../messageVersions";

describe("readTurnExtras", () => {
  it("keeps a label and string versions, dropping anything else", () => {
    expect(
      readTurnExtras({
        role: "assistant",
        content: "hi",
        label: "AI draft",
        versions: { Nurse: "hello", bad: 3 },
      }),
    ).toEqual({ label: "AI draft", versions: { Nurse: "hello" } });
  });

  it("drops a version with a blank name", () => {
    expect(readTurnExtras({ versions: { "  ": "x", Hindi: "y" } })).toEqual({
      versions: { Hindi: "y" },
    });
  });

  it("returns nothing for a blank label, non-object versions, or a non-object", () => {
    expect(readTurnExtras({ label: "  ", versions: ["x"] })).toEqual({});
    expect(readTurnExtras({ versions: { a: 1 } })).toEqual({});
    expect(readTurnExtras("text")).toEqual({});
    expect(readTurnExtras(null)).toEqual({});
  });
});

describe("readTextField", () => {
  it("reads a plain string", () => {
    expect(readTextField("hello")).toEqual({ content: "hello" });
  });

  it("reads the object form with its extras", () => {
    expect(
      readTextField({ content: "hello", label: "AI draft", versions: { Nurse: "hi" } }),
    ).toEqual({ content: "hello", label: "AI draft", versions: { Nurse: "hi" } });
  });

  it("returns null when there is no text", () => {
    expect(readTextField({ label: "AI draft" })).toBeNull();
    expect(readTextField(undefined)).toBeNull();
    expect(readTextField(7)).toBeNull();
  });
});

describe("textOf", () => {
  it("returns the default text or an empty string", () => {
    expect(textOf("a")).toBe("a");
    expect(textOf({ content: "b", label: "x" })).toBe("b");
    expect(textOf(null)).toBe("");
  });
});

describe("writeTextField", () => {
  it("writes a plain string when there is no label and no versions", () => {
    expect(writeTextField("hello")).toBe("hello");
    expect(writeTextField("hello", { label: " ", versions: {} })).toBe("hello");
  });

  it("writes the object form when a label or versions are present", () => {
    expect(writeTextField("hello", { label: "AI draft" })).toEqual({
      content: "hello",
      label: "AI draft",
    });
    expect(writeTextField("hello", { versions: { Nurse: "hi" } })).toEqual({
      content: "hello",
      versions: { Nurse: "hi" },
    });
  });
});

describe("payloadHasVersions", () => {
  it("is true when a turn or a reply field carries versions", () => {
    expect(
      payloadHasVersions({ chat_history: [{ role: "user", content: "a", versions: { Hindi: "b" } }] }),
    ).toBe(true);
    expect(payloadHasVersions({ transcript: [{ role: "user", content: "a", versions: { Hindi: "b" } }] })).toBe(true);
    expect(payloadHasVersions({ agent_response: { content: "a", versions: { Nurse: "b" } } })).toBe(true);
    expect(payloadHasVersions({ input: { content: "a", versions: { Hindi: "b" } }, output: "c" })).toBe(true);
  });

  it("is false with only labels, plain strings, or no payload", () => {
    expect(payloadHasVersions({ chat_history: [{ role: "user", content: "a", label: "Caller" }], agent_response: "b" })).toBe(false);
    expect(payloadHasVersions(null)).toBe(false);
  });
});

describe("a file on a message", () => {
  const file = { type: "image", path: "p/1.png", url: "https://x/1" };

  it("is read and written back beside the text", () => {
    expect(readTurnExtras({ file: { ...file, size: 3 } })).toEqual({ file });
    expect(readTurnExtras({ file: { type: "audio", path: "p" } })).toEqual({
      file: { type: "audio", path: "p" },
    });
    expect(readTextField({ file })).toEqual({ content: "", file });
    expect(writeTextField("", readTurnExtras({ file }))).toEqual({
      content: "",
      file,
    });
  });

  it.each([
    "x",
    null,
    { type: "pdf", path: "p" },
    { type: "toString", path: "p" },
    { type: 1, path: "p" },
    { type: "image" },
    { type: "image", path: "" },
  ])("ignores something that is not a file: %j", (bad) => {
    expect(readTurnExtras({ file: bad })).toEqual({});
  });

  it("counts as something to show with no text", () => {
    expect(hasTextOrFile(readTextField({ file }))).toBe(true);
    expect(hasTextOrFile(readTextField("hi"))).toBe(true);
    expect(hasTextOrFile(readTextField(""))).toBe(false);
    expect(hasTextOrFile(null)).toBe(false);
  });

  it("is named in an export", () => {
    expect(exportTextOf({ file })).toBe("[image]");
    expect(exportTextOf({ content: "hello", file: { type: "audio", path: "p" } })).toBe(
      "[voice note] hello",
    );
    expect(exportTextOf("hi")).toBe("hi");
    expect(exportTextOf(undefined)).toBe("");
  });

  it("finds a voice note anywhere in an item", () => {
    const audio = { content: "", file: { type: "audio", path: "p" } };
    expect(payloadHasVoiceNote({ chat_history: [audio] })).toBe(true);
    expect(payloadHasVoiceNote({ output: audio })).toBe(true);
    expect(payloadHasVoiceNote({ output: { content: "", file } })).toBe(false);
    expect(payloadHasVoiceNote(null)).toBe(false);
  });
});
