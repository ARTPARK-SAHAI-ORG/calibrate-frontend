import { render, screen, setupUser } from "@/test-utils";
import { SimulationRunsFilter } from "../SimulationRunsFilter";

describe("SimulationRunsFilter", () => {
  it("applies the picked status only when Apply is pressed", async () => {
    const user = setupUser();
    const onApply = jest.fn();
    render(<SimulationRunsFilter value="all" onApply={onApply} />);

    await user.click(screen.getByRole("button", { name: "Filter runs" }));
    expect(screen.getByText("Filter runs", { selector: "h3" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Running" }));
    expect(onApply).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Apply (1)" }));
    expect(onApply).toHaveBeenCalledWith("in_progress");
    expect(screen.queryByText("Status")).not.toBeInTheDocument();
  });

  it("shows a count while a filter is on, and clears the choice in the panel", async () => {
    const user = setupUser();
    const onApply = jest.fn();
    render(<SimulationRunsFilter value="failed" onApply={onApply} />);
    expect(screen.getByText("1")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Filter runs" }));
    await user.click(screen.getByRole("button", { name: "Clear all filters" }));
    expect(
      screen.getByRole("button", { name: "Clear all filters" }),
    ).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(onApply).toHaveBeenCalledWith("all");
  });

  it("closes without applying when the button is pressed again", async () => {
    const user = setupUser();
    const onApply = jest.fn();
    render(<SimulationRunsFilter value="all" onApply={onApply} />);
    const button = screen.getByRole("button", { name: "Filter runs" });
    await user.click(button);
    await user.click(screen.getByRole("button", { name: "Done" }));
    await user.click(button);
    expect(screen.queryByText("Status")).not.toBeInTheDocument();
    expect(onApply).not.toHaveBeenCalled();
  });
});
