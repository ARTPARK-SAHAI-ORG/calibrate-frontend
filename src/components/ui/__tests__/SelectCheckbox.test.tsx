/**
 * Interaction tests for SelectCheckbox — the shared row-selection box used by
 * the bulk-delete lists. Covers toggling, the checked state, the disabled
 * (swallow-the-click) behaviour, and the hover tooltip.
 */
import React from "react";
import { render, screen, setupUser } from "@/test-utils";
import {
  CheckboxInput,
  CheckboxMark,
  SelectCheckbox,
} from "@/components/ui/SelectCheckbox";

describe("SelectCheckbox", () => {
  it("calls onToggle when clicked", async () => {
    const user = setupUser();
    const onToggle = jest.fn();
    render(
      <SelectCheckbox checked={false} onToggle={onToggle} label="Select row" />,
    );

    await user.click(screen.getByRole("button", { name: "Select row" }));
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("reflects the checked state via aria-pressed", () => {
    render(<SelectCheckbox checked onToggle={jest.fn()} label="Select row" />);
    expect(screen.getByRole("button", { name: "Select row" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("does not toggle when disabled", async () => {
    const user = setupUser();
    const onToggle = jest.fn();
    render(
      <SelectCheckbox
        checked={false}
        onToggle={onToggle}
        label="Select row"
        disabled
        tooltip="Cannot select this one"
      />,
    );

    const button = screen.getByRole("button", { name: "Select row" });
    expect(button).toHaveAttribute("aria-disabled", "true");
    await user.click(button);
    expect(onToggle).not.toHaveBeenCalled();
  });

  it("shows the tooltip text on hover", async () => {
    const user = setupUser();
    render(
      <SelectCheckbox
        checked={false}
        onToggle={jest.fn()}
        label="Select row"
        disabled
        tooltip="Cannot select this one"
      />,
    );

    await user.hover(screen.getByRole("button", { name: "Select row" }));
    expect(
      await screen.findByText("Cannot select this one"),
    ).toBeInTheDocument();
  });
});

const TICK = "path[d='M4.5 12.75l6 6 9-13.5']";
const DASH = "path[d='M5 12h14']";

describe("CheckboxMark", () => {
  it("draws the clear outline, never the pale one, when it can be ticked", () => {
    const { container } = render(<CheckboxMark checked={false} />);
    expect(container.firstChild).toHaveClass(
      "border-2",
      "border-muted-foreground/70",
    );
    expect(container.firstChild).not.toHaveClass("border-border");
    expect(container.querySelector("svg")).toBeNull();
  });

  it("stays pale when it cannot be ticked", () => {
    const { container } = render(<CheckboxMark checked={false} disabled />);
    expect(container.firstChild).toHaveClass("border-border", "opacity-40");
  });

  it("draws a tick when ticked and a dash when partly ticked", () => {
    const { container, rerender } = render(<CheckboxMark checked />);
    expect(container.querySelector(TICK)).toBeInTheDocument();
    rerender(<CheckboxMark checked={false} partial />);
    expect(container.querySelector(TICK)).toBeNull();
    expect(container.querySelector(DASH)).toBeInTheDocument();
  });

  it("is only a drawing, so it can sit inside a button", () => {
    const { container } = render(<CheckboxMark checked />);
    expect(container.querySelector("button, input")).toBeNull();
  });
});

describe("CheckboxInput", () => {
  it("is a real checkbox that its label and the space bar both tick", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(
      <label>
        <CheckboxInput checked={false} onChange={onChange} />
        Optional
      </label>,
    );
    await user.click(screen.getByText("Optional"));
    expect(onChange).toHaveBeenCalledTimes(1);
    screen.getByRole("checkbox", { name: "Optional" }).focus();
    await user.keyboard(" ");
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it("tells screen readers when it is partly ticked", () => {
    const { container } = render(
      <CheckboxInput
        checked={false}
        partial
        onChange={jest.fn()}
        aria-label="Select all"
      />,
    );
    expect(screen.getByRole("checkbox")).toBePartiallyChecked();
    expect(container.querySelector(DASH)).toBeInTheDocument();
  });

  it("cannot be ticked while disabled", async () => {
    const user = setupUser();
    const onChange = jest.fn();
    render(
      <CheckboxInput
        checked={false}
        disabled
        onChange={onChange}
        aria-label="Optional"
      />,
    );
    await user.click(screen.getByRole("checkbox"));
    expect(onChange).not.toHaveBeenCalled();
  });
});
