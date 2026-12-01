import {
  DEFAULT_BINARY_TRUE_LABEL,
  DEFAULT_BINARY_FALSE_LABEL,
  defaultBinaryLabel,
  coerceBinaryValue,
  binaryScaleFor,
  getBinaryDescription,
  getBinaryLabel,
  toRatingScale,
  ratingShowsNamesOnly,
  showsOptionNumbers,
  optionNumbersSetting,
} from "../binaryLabels";

describe("defaultBinaryLabel", () => {
  it("returns Correct for true", () => {
    expect(defaultBinaryLabel(true)).toBe(DEFAULT_BINARY_TRUE_LABEL);
  });

  it("returns Wrong for false", () => {
    expect(defaultBinaryLabel(false)).toBe(DEFAULT_BINARY_FALSE_LABEL);
  });
});

describe("coerceBinaryValue", () => {
  it("passes booleans through", () => {
    expect(coerceBinaryValue(true)).toBe(true);
    expect(coerceBinaryValue(false)).toBe(false);
  });

  it("coerces numbers", () => {
    expect(coerceBinaryValue(1)).toBe(true);
    expect(coerceBinaryValue(0)).toBe(false);
    expect(coerceBinaryValue(2)).toBeNull();
  });

  it("coerces strings", () => {
    expect(coerceBinaryValue("true")).toBe(true);
    expect(coerceBinaryValue("YES")).toBe(true);
    expect(coerceBinaryValue("1")).toBe(true);
    expect(coerceBinaryValue("false")).toBe(false);
    expect(coerceBinaryValue("no")).toBe(false);
    expect(coerceBinaryValue("0")).toBe(false);
    expect(coerceBinaryValue("  TRUE  ")).toBe(true);
    expect(coerceBinaryValue("maybe")).toBeNull();
  });

  it("returns null for other types", () => {
    expect(coerceBinaryValue(null)).toBeNull();
    expect(coerceBinaryValue(undefined)).toBeNull();
    expect(coerceBinaryValue({})).toBeNull();
  });
});

describe("getBinaryLabel", () => {
  it("returns default when scale is null/undefined", () => {
    expect(getBinaryLabel(null, true)).toBe(DEFAULT_BINARY_TRUE_LABEL);
    expect(getBinaryLabel(undefined, false)).toBe(DEFAULT_BINARY_FALSE_LABEL);
  });

  it("returns default when no matching entry found", () => {
    expect(getBinaryLabel([{ value: 1 }], true)).toBe(DEFAULT_BINARY_TRUE_LABEL);
  });

  it("returns default when matching entry has blank name", () => {
    expect(getBinaryLabel([{ value: true, name: "   " }], true)).toBe(
      DEFAULT_BINARY_TRUE_LABEL,
    );
    expect(getBinaryLabel([{ value: true, name: null }], true)).toBe(
      DEFAULT_BINARY_TRUE_LABEL,
    );
  });

  it("returns custom name when present", () => {
    expect(getBinaryLabel([{ value: true, name: "Yes!" }], true)).toBe("Yes!");
  });

  it("matches coerced values like 1/0", () => {
    expect(getBinaryLabel([{ value: 1, name: "Match" }], true)).toBe("Match");
    expect(getBinaryLabel([{ value: 0, name: "NoMatch" }], false)).toBe("NoMatch");
  });
});

describe("toRatingScale", () => {
  it("returns null when scale is null/undefined", () => {
    expect(toRatingScale(null)).toBeNull();
    expect(toRatingScale(undefined)).toBeNull();
  });

  it("filters to numeric entries and maps names", () => {
    const result = toRatingScale([
      { value: 1, name: "One" },
      { value: true },
      { value: "x" },
      { value: 2, name: null },
    ]);
    expect(result).toEqual([
      { value: 1, name: "One", description: null },
      { value: 2, name: null, description: null },
    ]);
  });

  it("returns empty array when scale has no numeric entries", () => {
    expect(toRatingScale([{ value: true }, { value: "x" }])).toEqual([]);
  });

  it("carries the per-level description through, trimming blanks to null", () => {
    expect(
      toRatingScale([
        { value: 1, name: "One", description: "  Ignores the question.  " },
        { value: 2, name: "Two", description: "   " },
      ]),
    ).toEqual([
      { value: 1, name: "One", description: "Ignores the question." },
      { value: 2, name: "Two", description: null },
    ]);
  });
});

describe("binaryScaleFor", () => {
  const ratingScale = [
    { value: 1, name: "Bad", description: "Ignores the question." },
    { value: 2, name: "Good", description: "Answers it fully." },
  ];

  it("drops a rating evaluator's scale so its levels are never read as true/false", () => {
    expect(binaryScaleFor("rating", ratingScale)).toBeNull();
    // Without the guard, level 1 would coerce to `true` and level 0 to `false`.
    expect(getBinaryLabel(binaryScaleFor("rating", ratingScale), true)).toBe(
      DEFAULT_BINARY_TRUE_LABEL,
    );
    expect(
      getBinaryDescription(binaryScaleFor("rating", ratingScale), true),
    ).toBeNull();
  });

  it("passes a binary evaluator's scale through, and normalises missing scales to null", () => {
    const binary = [{ value: true, name: "Yes", description: "Answers fully." }];
    expect(binaryScaleFor("binary", binary)).toBe(binary);
    expect(binaryScaleFor(undefined, binary)).toBe(binary);
    expect(binaryScaleFor("binary", undefined)).toBeNull();
  });
});

describe("getBinaryDescription", () => {
  it("returns null when there is no scale or no matching entry", () => {
    expect(getBinaryDescription(null, true)).toBeNull();
    expect(getBinaryDescription(undefined, false)).toBeNull();
    expect(getBinaryDescription([{ value: false, description: "x" }], true)).toBeNull();
  });

  it("returns null for a blank or missing description", () => {
    expect(getBinaryDescription([{ value: true }], true)).toBeNull();
    expect(getBinaryDescription([{ value: true, description: "  " }], true)).toBeNull();
    expect(getBinaryDescription([{ value: true, description: null }], true)).toBeNull();
  });

  it("returns the trimmed description, matching alternate value encodings", () => {
    expect(
      getBinaryDescription([{ value: true, description: "  Answers fully.  " }], true),
    ).toBe("Answers fully.");
    expect(getBinaryDescription([{ value: 0, description: "Wrong." }], false)).toBe(
      "Wrong.",
    );
    expect(getBinaryDescription([{ value: "yes", description: "Right." }], true)).toBe(
      "Right.",
    );
  });
});

describe("ratingShowsNamesOnly", () => {
  const named = [
    { value: 1, name: "Not an emergency" },
    { value: 2, name: "Unclear" },
    { value: 3, name: "Emergency" },
  ];

  it("is true when the question hides its numbers and every option has a name", () => {
    expect(ratingShowsNamesOnly(false, named, 1, 3)).toBe(true);
  });

  it("is false when any option is missing a name or is blank", () => {
    expect(ratingShowsNamesOnly(false, named.slice(0, 2), 1, 3)).toBe(false);
    expect(
      ratingShowsNamesOnly(false, [...named.slice(0, 2), { value: 3, name: "  " }], 1, 3),
    ).toBe(false);
    expect(
      ratingShowsNamesOnly(false, [...named.slice(0, 2), { value: 3, name: null }], 1, 3),
    ).toBe(false);
  });

  it("is false without a scale or with bounds that make no sense", () => {
    expect(ratingShowsNamesOnly(false, null, 1, 3)).toBe(false);
    expect(ratingShowsNamesOnly(false, undefined, 1, 3)).toBe(false);
    expect(ratingShowsNamesOnly(false, named, undefined, 3)).toBe(false);
    expect(ratingShowsNamesOnly(false, named, 1, undefined)).toBe(false);
    expect(ratingShowsNamesOnly(false, named, 3, 1)).toBe(false);
  });
});

describe("ratingShowsNamesOnly with numbers on", () => {
  it("is false while the question shows its numbers", () => {
    expect(
      ratingShowsNamesOnly(
        true,
        [
          { value: 1, name: "Not an emergency" },
          { value: 2, name: "Emergency" },
        ],
        1,
        2,
      ),
    ).toBe(false);
  });
});

describe("showsOptionNumbers", () => {
  it("shows the numbers unless the question turned them off", () => {
    expect(showsOptionNumbers(undefined)).toBe(true);
    expect(showsOptionNumbers(null)).toBe(true);
    expect(showsOptionNumbers({})).toBe(true);
    expect(showsOptionNumbers({ show_option_numbers: null })).toBe(true);
    expect(showsOptionNumbers({ show_option_numbers: true })).toBe(true);
    expect(showsOptionNumbers({ show_option_numbers: false })).toBe(false);
  });
});

describe("optionNumbersSetting", () => {
  it("writes the setting only when the numbers are off", () => {
    expect(optionNumbersSetting(true)).toEqual({});
    expect(optionNumbersSetting(false)).toEqual({ show_option_numbers: false });
  });
});
