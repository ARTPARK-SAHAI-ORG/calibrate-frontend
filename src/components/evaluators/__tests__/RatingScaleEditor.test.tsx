import { render, screen, setupUser, fireEvent } from "@/test-utils";
import { RatingScaleEditor, type RatingScaleRow } from "../RatingScaleEditor";

function baseRows(): RatingScaleRow[] {
  return [
    { value: 1, name: "", description: "" },
    { value: 2, name: "", description: "" },
    { value: 3, name: "", description: "" },
  ];
}

describe("RatingScaleEditor", () => {
  function setup(
    overrides?: Partial<
      React.ComponentProps<typeof RatingScaleEditor<RatingScaleRow>>
    >,
  ) {
    const onChange = jest.fn();
    const props = {
      rows: baseRows(),
      onChange,
      validationAttempted: false,
      description: "Describe the scale",
      descriptionPlaceholder: "Criteria placeholder",
      ...overrides,
    };
    render(<RatingScaleEditor {...props} />);
    return { onChange, props };
  }

  it("renders the description text and required marker", () => {
    setup();
    expect(screen.getByText("Rating scale")).toBeInTheDocument();
    expect(screen.getByText("*")).toBeInTheDocument();
    expect(screen.getByText("Describe the scale")).toBeInTheDocument();
  });

  it("renders a number input, name input, and remove button per row", () => {
    setup();
    const numberInputs = screen.getAllByDisplayValue(/^[123]$/);
    expect(numberInputs).toHaveLength(3);
  });

  it("puts the Bad example on the lowest number and Good on the highest, whatever the row order", () => {
    const rows: RatingScaleRow[] = [
      { value: 4, name: "", description: "" },
      { value: 2, name: "", description: "" },
      { value: 1, name: "", description: "" },
    ];
    setup({ rows });
    const [first, second, third] = screen.getAllByRole("textbox").filter(
      (el) => el.tagName === "INPUT",
    );
    expect(first).toHaveAttribute("placeholder", "Good");
    expect(second).toHaveAttribute("placeholder", "Average");
    expect(third).toHaveAttribute("placeholder", "Bad");
  });

  it("uses Label when every row has the same number", () => {
    setup({
      rows: [
        { value: 1, name: "", description: "" },
        { value: 1, name: "", description: "" },
      ],
    });
    expect(screen.getAllByPlaceholderText("Label")).toHaveLength(2);
  });

  it("updates the row value when the number input changes", () => {
    const { onChange } = setup();
    const numberInputs = screen.getAllByDisplayValue(/^[123]$/);
    fireEvent.change(numberInputs[0], { target: { value: "5" } });
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(lastCall[0].value).toBe(5);
  });

  it("falls back to 0 when value input is cleared (NaN branch)", () => {
    const { onChange } = setup();
    const numberInputs = screen.getAllByDisplayValue(/^[123]$/);
    fireEvent.change(numberInputs[0], { target: { value: "" } });
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(lastCall[0].value).toBe(0);
  });

  it("updates the row name when the text input changes", () => {
    const { onChange } = setup();
    const nameInputs = screen.getAllByPlaceholderText(/Bad|Average|Good/);
    fireEvent.change(nameInputs[0], { target: { value: "Poor" } });
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(lastCall[0].name).toBe("Poor");
  });

  it("updates the row description when textarea changes", () => {
    const { onChange } = setup();
    const textareas = screen.getAllByPlaceholderText("Criteria placeholder");
    fireEvent.change(textareas[0], { target: { value: "Rubric" } });
    const lastCall = onChange.mock.calls[onChange.mock.calls.length - 1][0];
    expect(lastCall[0].description).toBe("Rubric");
  });

  it("shows red border on name input when validationAttempted and name is blank", () => {
    setup({ validationAttempted: true });
    const nameInputs = screen.getAllByPlaceholderText(/Bad|Average|Good/);
    expect(nameInputs[0].className).toContain("border-red-500");
  });

  it("does not show red border when validationAttempted is false", () => {
    setup({ validationAttempted: false });
    const nameInputs = screen.getAllByPlaceholderText(/Bad|Average|Good/);
    expect(nameInputs[0].className).not.toContain("border-red-500");
  });

  it("does not show red border when name has content even if validationAttempted", () => {
    const rows: RatingScaleRow[] = [
      { value: 1, name: "Bad", description: "" },
      { value: 2, name: "", description: "" },
    ];
    setup({ rows, validationAttempted: true });
    const nameInputs = screen.getAllByPlaceholderText(/Bad|Average|Good|Label/);
    expect(nameInputs[0].className).not.toContain("border-red-500");
  });

  it("disables remove button and says why on hover when only two rows remain", async () => {
    const user = setupUser();
    const rows: RatingScaleRow[] = [
      { value: 1, name: "", description: "" },
      { value: 2, name: "", description: "" },
    ];
    setup({ rows });
    const removeButtons = screen.getAllByLabelText("Remove row");
    expect(removeButtons).toHaveLength(2);
    removeButtons.forEach((btn) => {
      expect(btn).toBeDisabled();
      expect(btn).not.toHaveAttribute("title");
    });

    await user.hover(removeButtons[0]);
    expect(
      await screen.findByText("At least two rows are required"),
    ).toBeInTheDocument();
  });

  it("does not remove a row when disabled remove button is clicked (no-op guard)", async () => {
    const user = setupUser();
    const rows: RatingScaleRow[] = [
      { value: 1, name: "", description: "" },
      { value: 2, name: "", description: "" },
    ];
    const { onChange } = setup({ rows });
    const removeButtons = screen.getAllByLabelText("Remove row");
    await user.click(removeButtons[0]);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("enables remove button and offers 'Remove row' on hover when more than two rows", async () => {
    const user = setupUser();
    setup();
    const removeButtons = screen.getAllByLabelText("Remove row");
    expect(removeButtons).toHaveLength(3);
    removeButtons.forEach((btn) => {
      expect(btn).not.toBeDisabled();
      expect(btn).not.toHaveAttribute("title");
    });

    await user.hover(removeButtons[0]);
    const hovered = await screen.findAllByText("Remove row");
    expect(hovered.length).toBeGreaterThan(0);
  });

  it("removes the correct row when remove button is clicked", async () => {
    const user = setupUser();
    const { onChange } = setup();
    const removeButtons = screen.getAllByLabelText("Remove row");
    await user.click(removeButtons[1]);
    expect(onChange).toHaveBeenCalledWith([
      { value: 1, name: "", description: "" },
      { value: 3, name: "", description: "" },
    ]);
  });

  it("adds a new row with value = max + 1 when Add row is clicked", async () => {
    const user = setupUser();
    const { onChange } = setup();
    await user.click(screen.getByText("Add row"));
    expect(onChange).toHaveBeenCalledWith([
      ...baseRows(),
      { value: 4, name: "", description: "" },
    ]);
  });

  it("computes max using Number(value) fallback for string values", async () => {
    const user = setupUser();
    const rows: RatingScaleRow[] = [
      { value: "2", name: "", description: "" },
      { value: "5", name: "", description: "" },
    ];
    const onChange = jest.fn();
    render(
      <RatingScaleEditor
        rows={rows}
        onChange={onChange}
        validationAttempted={false}
        description="d"
        descriptionPlaceholder="p"
      />,
    );
    await user.click(screen.getByText("Add row"));
    expect(onChange).toHaveBeenCalledWith([
      ...rows,
      { value: 6, name: "", description: "" },
    ]);
  });

  it("treats non-numeric string value as 0 when computing max", async () => {
    const user = setupUser();
    const rows: RatingScaleRow[] = [
      { value: "abc", name: "", description: "" },
    ];
    const onChange = jest.fn();
    render(
      <RatingScaleEditor
        rows={rows}
        onChange={onChange}
        validationAttempted={false}
        description="d"
        descriptionPlaceholder="p"
      />,
    );
    await user.click(screen.getByText("Add row"));
    expect(onChange).toHaveBeenCalledWith([
      ...rows,
      { value: 1, name: "", description: "" },
    ]);
  });

  it("renders string-valued row's number input via Number() coercion display", () => {
    const rows: RatingScaleRow[] = [{ value: "7", name: "", description: "" }];
    render(
      <RatingScaleEditor
        rows={rows}
        onChange={jest.fn()}
        validationAttempted={false}
        description="d"
        descriptionPlaceholder="p"
      />,
    );
    expect(screen.getByDisplayValue("7")).toBeInTheDocument();
  });
});

describe("RatingScaleEditor score direction", () => {
  function renderRows(rows: RatingScaleRow[]) {
    render(
      <RatingScaleEditor
        rows={rows}
        onChange={jest.fn()}
        validationAttempted={false}
        description="Describe the scale"
        descriptionPlaceholder="Criteria placeholder"
      />,
    );
  }

  it("says which end of the scale is best and which is worst", () => {
    renderRows(baseRows());
    expect(
      screen.getByText(
        "The highest number is the best and the lowest number is the worst",
      ),
    ).toBeInTheDocument();
  });

  it("marks the highest number Best and the lowest Worst", () => {
    renderRows(baseRows());
    expect(screen.getByText("Best")).toBeInTheDocument();
    expect(screen.getByText("Worst")).toBeInTheDocument();
  });

  it("reads the ends from the number, not the row order", () => {
    renderRows([
      { value: 3, name: "", description: "" },
      { value: 1, name: "", description: "" },
      { value: 2, name: "", description: "" },
    ]);
    expect(screen.getByDisplayValue("3").className).toContain("green");
    expect(screen.getByDisplayValue("1").className).toContain("red");
    expect(screen.getByDisplayValue("2").className).toContain("amber");
  });

  it("colours the ends green and red and everything between amber", () => {
    renderRows(baseRows());
    expect(screen.getByDisplayValue("1").className).toContain("bg-red-500/10");
    expect(screen.getByDisplayValue("2").className).toContain("bg-amber-500/10");
    expect(screen.getByDisplayValue("3").className).toContain("bg-green-500/10");
  });

  it("colours nothing when every row holds the same number", () => {
    renderRows([
      { value: 1, name: "", description: "" },
      { value: 1, name: "", description: "" },
    ]);
    expect(screen.queryByText("Best")).not.toBeInTheDocument();
    expect(screen.queryByText("Worst")).not.toBeInTheDocument();
    expect(screen.getAllByDisplayValue("1")[0].className).toContain(
      "border-border",
    );
  });

  describe("show option numbers", () => {
    const setup = (
      overrides: Partial<
        React.ComponentProps<typeof RatingScaleEditor<RatingScaleRow>>
      > = {},
    ) =>
      render(
        <RatingScaleEditor
          rows={baseRows()}
          onChange={jest.fn()}
          validationAttempted={false}
          description="Describe the scale"
          descriptionPlaceholder="Criteria placeholder"
          {...overrides}
        />,
      );

    it("has no tick box unless the caller handles it", () => {
      setup();
      expect(
        screen.queryByRole("checkbox", { name: /Show numbers next to the options/ }),
      ).not.toBeInTheDocument();
    });

    it("is ticked by default and reports an untick", async () => {
      const user = setupUser();
      const onShowOptionNumbersChange = jest.fn();
      setup({ onShowOptionNumbersChange });
      const box = screen.getByRole("checkbox", {
        name: /Show numbers next to the options/,
      });
      expect(box).toBeChecked();
      expect(
        screen.getByText("When off, annotators see only the option names"),
      ).toBeInTheDocument();
      await user.click(box);
      expect(onShowOptionNumbersChange).toHaveBeenCalledWith(false);
    });

    it("shows unticked when the question hides its numbers", () => {
      setup({ showOptionNumbers: false, onShowOptionNumbersChange: jest.fn() });
      expect(
        screen.getByRole("checkbox", { name: /Show numbers next to the options/ }),
      ).not.toBeChecked();
    });
  });
});
