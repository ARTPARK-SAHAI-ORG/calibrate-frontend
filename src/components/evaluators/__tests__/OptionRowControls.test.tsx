import { useState } from "react";
import { fireEvent, render, screen, setupUser } from "@/test-utils";
import { BinaryScaleEditor, type BinaryScaleRow } from "../BinaryScaleEditor";
import { RatingScaleEditor, type RatingScaleRow } from "../RatingScaleEditor";

function Rating() {
  const [rows, setRows] = useState<RatingScaleRow[]>([
    { value: 1, name: "Bad", description: "" },
    { value: 2, name: "Okay", description: "" },
    { value: 3, name: "Good", description: "" },
  ]);
  return (
    <RatingScaleEditor
      rows={rows}
      onChange={setRows}
      validationAttempted={false}
      description="Scale"
      descriptionPlaceholder="Criteria"
    />
  );
}

function YesNo() {
  const [rows, setRows] = useState<BinaryScaleRow[]>([
    { value: true, name: "Yes", description: "" },
    { value: false, name: "No", description: "" },
  ]);
  return <BinaryScaleEditor rows={rows} onChange={setRows} />;
}

const names = () =>
  screen
    .getAllByRole<HTMLInputElement>("textbox")
    .filter((el) => el.tagName === "INPUT")
    .map((el) => el.value);
const handles = () =>
  screen.getAllByRole("button", { name: /Drag to change the order/ });
const rowOf = (el: HTMLElement) => el.closest("[data-option-row]")!;
const dataTransfer = () => ({
  setData: jest.fn(),
  setDragImage: jest.fn(),
  effectAllowed: "",
  dropEffect: "",
});

describe("changing the order of the options", () => {
  it("moves a dragged row to where it is dropped", () => {
    render(<Rating />);
    const carried = dataTransfer();
    fireEvent.dragStart(handles()[2], { dataTransfer: carried });
    // Plain text would be typed into any text box the row is let go over.
    expect(carried.setData).not.toHaveBeenCalledWith(
      expect.stringMatching(/^text/),
      expect.anything(),
    );
    const first = rowOf(handles()[0]);
    fireEvent.dragOver(first, { dataTransfer: dataTransfer() });
    expect(first).toHaveClass("ring-2");
    expect(rowOf(handles()[2])).toHaveClass("opacity-50");
    fireEvent.drop(first, { dataTransfer: dataTransfer() });
    expect(names()).toEqual(["Good", "Bad", "Okay"]);
    expect(first).not.toHaveClass("ring-2");
  });

  it("reverses the whole list in one click, and back again", async () => {
    const user = setupUser();
    const { unmount } = render(<Rating />);
    const reverse = () =>
      user.click(screen.getByRole("button", { name: "Reverse the order" }));
    await reverse();
    expect(names()).toEqual(["Good", "Okay", "Bad"]);
    // Each score moves with its name.
    expect(
      screen.getAllByRole<HTMLInputElement>("spinbutton").map((el) => el.value),
    ).toEqual(["3", "2", "1"]);
    await reverse();
    expect(names()).toEqual(["Bad", "Okay", "Good"]);
    unmount();

    render(<YesNo />);
    await reverse();
    expect(names()).toEqual(["No", "Yes"]);
  });

  it("changes nothing when dropped on itself, let go elsewhere, or not a row", () => {
    render(<Rating />);
    const first = rowOf(handles()[0]);
    fireEvent.dragOver(first, { dataTransfer: dataTransfer() });
    fireEvent.drop(first, { dataTransfer: dataTransfer() });
    fireEvent.dragStart(handles()[0], { dataTransfer: dataTransfer() });
    fireEvent.drop(first, { dataTransfer: dataTransfer() });
    fireEvent.dragStart(handles()[0], { dataTransfer: dataTransfer() });
    fireEvent.dragEnd(handles()[0]);
    expect(first).not.toHaveClass("opacity-50");
    expect(names()).toEqual(["Bad", "Okay", "Good"]);
  });

  it("moves a row with the arrow keys and stops at the ends", async () => {
    const user = setupUser();
    render(<YesNo />);
    handles()[0].focus();
    await user.keyboard("{ArrowUp}");
    expect(names()).toEqual(["Yes", "No"]);
    await user.keyboard("{ArrowDown}");
    expect(names()).toEqual(["No", "Yes"]);
    expect(handles()[1]).toHaveFocus();
    await user.keyboard("a{ArrowDown}");
    expect(names()).toEqual(["No", "Yes"]);
  });
});

describe("choosing a colour", () => {
  const pickers = () =>
    screen.getAllByRole("button", { name: "Choose a colour" });

  it("puts the picked colour on the option's number, and Default takes it off", async () => {
    const user = setupUser();
    render(<Rating />);
    const number = screen.getByDisplayValue("1");
    expect(number).toHaveClass("text-red-700");

    await user.click(pickers()[0]);
    expect(
      screen.getByRole("menuitemradio", { name: "Default" }),
    ).toBeChecked();
    await user.click(screen.getByRole("menuitemradio", { name: "Blue" }));
    expect(number).toHaveClass("text-blue-700");
    expect(screen.queryByRole("menu")).toBeNull();

    await user.click(pickers()[0]);
    expect(screen.getByRole("menuitemradio", { name: "Blue" })).toBeChecked();
    await user.click(screen.getByRole("menuitemradio", { name: "Default" }));
    expect(number).toHaveClass("text-red-700");
  });

  it("works on a Yes/No question, and the colour moves with its row", async () => {
    const user = setupUser();
    render(<YesNo />);
    await user.click(pickers()[1]);
    await user.click(screen.getByRole("menuitemradio", { name: "Grey" }));
    expect(screen.getByText("False")).toHaveClass("text-neutral-700");
    handles()[1].focus();
    await user.keyboard("{ArrowUp}");
    expect(names()).toEqual(["No", "Yes"]);
    expect(screen.getByText("False")).toHaveClass("text-neutral-700");
    expect(screen.getByText("True")).toHaveClass("text-green-700");
  });

  it("closes on Escape without changing anything", async () => {
    const user = setupUser();
    render(<YesNo />);
    await user.click(pickers()[0]);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByText("True")).toHaveClass("text-green-700");
  });
});
