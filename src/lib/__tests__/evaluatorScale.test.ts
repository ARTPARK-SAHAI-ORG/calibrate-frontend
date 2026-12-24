import {
  binaryRows,
  binaryScaleWasEdited,
  ratingRows,
  scaleChange,
  scaleToSave,
} from "../evaluatorScale";

describe("reading a saved scale into rows", () => {
  it("keeps the order and the picked colours, and drops hex codes", () => {
    expect(
      ratingRows([
        { value: 2, name: "Good", description: "d", color: "blue" },
        { value: "1", name: null, color: "#dc2626" },
      ]),
    ).toEqual([
      { value: 2, name: "Good", description: "d", color: "blue" },
      { value: 1, name: "", description: "", color: null },
    ]);
    expect(ratingRows(null)).toEqual([]);
  });

  it("always gives a Yes/No question both rows, in their saved order", () => {
    expect(
      binaryRows([
        { value: 0, name: "No", color: "grey" },
        { value: 1, name: "Yes" },
      ]).map((r) => [r.value, r.name, r.color]),
    ).toEqual([
      [false, "No", "grey"],
      [true, "Yes", null],
    ]);
    expect(binaryRows(null).map((r) => r.value)).toEqual([true, false]);
  });
});

describe("scaleToSave", () => {
  it("trims, fills in a missing Yes/No name, and leaves out what is empty", () => {
    expect(
      scaleToSave([
        { value: false, name: " ", description: " x ", color: "pink" },
        { value: true, name: " Yes ", description: "", color: null },
      ]),
    ).toEqual([
      { value: false, name: "Wrong", description: "x", color: "pink" },
      { value: true, name: "Yes" },
    ]);
  });
});

describe("binaryScaleWasEdited", () => {
  const yes = { value: true, name: "", description: "" };
  const no = { value: false, name: "", description: "" };
  it("is false only when nothing was touched", () => {
    expect(binaryScaleWasEdited([yes, no])).toBe(false);
    expect(binaryScaleWasEdited([no, yes])).toBe(true);
    expect(binaryScaleWasEdited([{ ...yes, color: "blue" }, no])).toBe(true);
    expect(binaryScaleWasEdited([{ ...yes, name: "Y" }, no])).toBe(true);
    expect(binaryScaleWasEdited([yes, { ...no, description: "d" }])).toBe(true);
  });
});

describe("scaleChange", () => {
  const a = { value: 1, name: "Bad", description: "" };
  const b = { value: 2, name: "Good", description: "" };
  it("tells the order and colours apart from the meaning", () => {
    expect(scaleChange([a, b], [{ ...a, name: "Bad " }, b])).toBe("none");
    expect(scaleChange([a, b], [b, a])).toBe("display");
    expect(scaleChange([a, b], [{ ...a, color: "red" }, b])).toBe("display");
    expect(scaleChange([a, b], [b, { ...a, name: "Poor" }])).toBe("meaning");
    expect(scaleChange([a, b], [a, { ...b, value: 3 }])).toBe("meaning");
    expect(scaleChange([a, b], [a])).toBe("meaning");
  });
});
