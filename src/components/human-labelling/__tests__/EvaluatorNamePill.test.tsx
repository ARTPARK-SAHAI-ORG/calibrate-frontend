import { render, screen, setupUser } from "@/test-utils";
import { EvaluatorNamePill } from "../EvaluatorNamePill";

// jsdom reports every width as 0, so a cut-off name is described directly by
// standing in for the two widths the name is measured by.
function cutOff() {
  const scroll = jest
    .spyOn(HTMLElement.prototype, "scrollWidth", "get")
    .mockReturnValue(300);
  const client = jest
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(100);
  return () => {
    scroll.mockRestore();
    client.mockRestore();
  };
}

describe("EvaluatorNamePill", () => {
  it("opens the evaluator when a cut-short name is tapped on a phone", async () => {
    const restore = cutOff();
    const user = setupUser();
    const onOpen = jest.fn();
    render(
      <EvaluatorNamePill
        name="Checks the agent books the clinic the caller asked for"
        onOpen={onOpen}
        fitClassName="min-w-0"
      />,
    );

    await user.pointer({
      keys: "[TouchA]",
      target: screen.getByRole("button"),
    });
    expect(onOpen).toHaveBeenCalledTimes(1);
    restore();
  });

  it("shows the whole of a cut-short name that opens nothing when it is tapped", async () => {
    const restore = cutOff();
    const user = setupUser();
    const name = "Checks the agent books the clinic the caller asked for";
    render(<EvaluatorNamePill name={name} fitClassName="min-w-0" />);

    await user.pointer({ keys: "[TouchA]", target: screen.getByText(name) });
    expect(screen.getAllByText(name)).toHaveLength(2);
    restore();
  });
});
