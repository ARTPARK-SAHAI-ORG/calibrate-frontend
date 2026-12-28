import {
  changeVersion,
  exportTextOf,
  hasTextOrFile,
  payloadHasVoiceNote,
  readTextField,
  readTurnExtras,
  textOf,
  versionNameTaken,
  versionTags,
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

describe("versionTags", () => {
  it("names each version once, in the order it first appears, each in its own colour", () => {
    const tags = versionTags([
      { versions: { English: "a" } },
      null,
      { versions: { Nurse: "b", English: "c", Doctor: "d" } },
      { versions: { Tamil: "e", Hindi: "f" } },
    ]);
    expect([...tags.keys()]).toEqual([
      "English",
      "Nurse",
      "Doctor",
      "Tamil",
      "Hindi",
    ]);
    const colors = [...tags.values()];
    ["teal", "purple", "pink", "orange", "teal"].forEach((color, i) =>
      expect(colors[i]).toContain(`bg-${color}-500/15`),
    );
  });
});

describe("versionNameTaken", () => {
  const turns = [
    { label: "Nurse", versions: { English: "a", Hindi: "b" } },
    { label: "Caller", versions: { Tamil: "c" } },
  ];

  it("refuses a name that a message with this version already uses", () => {
    expect(versionNameTaken(turns, "English", "Hindi")).toBe(true);
    expect(versionNameTaken(turns, "English", "Nurse")).toBe(true);
  });

  it("allows its own name, a blank, and a name only other messages use", () => {
    expect(versionNameTaken(turns, "English", "English")).toBe(false);
    expect(versionNameTaken(turns, "English", "")).toBe(false);
    expect(versionNameTaken(turns, "English", "Tamil")).toBe(false);
    expect(versionNameTaken(turns, "English", "Caller")).toBe(false);
    expect(versionNameTaken(turns, "English", "toString")).toBe(false);
  });
});

describe("changeVersion", () => {
  const turn = { label: "Nurse", versions: { English: "a", Hindi: "b" } };

  it("renames a version in its place", () => {
    const next = changeVersion(turn, "English", "Translation");
    expect(Object.entries(next.versions ?? {})).toEqual([
      ["Translation", "a"],
      ["Hindi", "b"],
    ]);
    expect(next.label).toBe("Nurse");
  });

  it("removes a version, and the whole list with its last one", () => {
    const one = changeVersion(turn, "English", null);
    expect(one.versions).toEqual({ Hindi: "b" });
    expect(changeVersion(one, "Hindi", null).versions).toBeUndefined();
  });

  it("leaves a turn without that version alone", () => {
    expect(changeVersion(turn, "Tamil", "X")).toBe(turn);
    const plain = {};
    expect(changeVersion(plain, "Tamil", "X")).toBe(plain);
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
