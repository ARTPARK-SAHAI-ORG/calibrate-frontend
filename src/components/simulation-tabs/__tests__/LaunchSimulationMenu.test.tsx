import { render, screen, setupUser, waitOutTooltipDelay } from "@/test-utils";
import { LaunchSimulationMenu } from "../LaunchSimulationMenu";

const setup = (
  props: Partial<React.ComponentProps<typeof LaunchSimulationMenu>> = {},
) => {
  const onLaunch = jest.fn();
  render(
    <div>
      <LaunchSimulationMenu
        agent={{ type: "agent" }}
        isLaunching={false}
        onLaunch={onLaunch}
        {...props}
      />
      <p>Outside</p>
    </div>,
  );
  return { user: setupUser(), onLaunch };
};
const launchButton = () => screen.getByRole("button", { name: "Launch" });
const choice = (name: string) => screen.queryByRole("button", { name });

describe("LaunchSimulationMenu", () => {
  it.each([
    ["Text Simulation", "text"],
    ["Voice Simulation", "voice"],
  ])("%s starts that kind of run and closes the menu", async (name, type) => {
    const { user, onLaunch } = setup();
    await user.click(launchButton());
    await user.click(choice(name)!);
    expect(onLaunch).toHaveBeenCalledWith(type);
    expect(choice(name)).not.toBeInTheDocument();
  });

  it("closes on a click elsewhere, but not on a press inside", async () => {
    const { user } = setup();
    await user.click(launchButton());
    await user.pointer({
      keys: "[MouseLeft>]",
      target: choice("Text Simulation")!,
    });
    expect(choice("Text Simulation")).toBeInTheDocument();
    await user.pointer({
      keys: "[/MouseLeft]",
      target: screen.getByText("Outside"),
    });
    await user.click(screen.getByText("Outside"));
    expect(choice("Text Simulation")).not.toBeInTheDocument();
  });

  it("cannot launch an agent that is not verified, and says why on hover", async () => {
    const { user } = setup({ agent: { type: "connection", verified: false } });
    expect(launchButton()).toBeDisabled();
    await user.hover(launchButton().parentElement!);
    expect(
      await screen.findByText(
        "Agent must be verified before launching a simulation",
      ),
    ).toBeInTheDocument();
  });

  it("waits for changes to be saved, and says why on hover", async () => {
    const { user } = setup({ hasUnsavedChanges: true });
    expect(launchButton()).toBeDisabled();
    await user.hover(launchButton().parentElement!);
    expect(
      await screen.findByText("Save your changes first"),
    ).toBeInTheDocument();
  });

  it("cannot launch with no evaluators, and says why on hover", async () => {
    const { user } = setup({ hasNoEvaluators: true });
    expect(launchButton()).toBeDisabled();
    await user.hover(launchButton().parentElement!);
    expect(
      await screen.findByText("Add at least one evaluator"),
    ).toBeInTheDocument();
  });

  it("offers a connected agent text only, and says why on hover", async () => {
    const { user } = setup({ agent: { type: "connection", verified: true } });
    await user.click(launchButton());
    expect(choice("Text Simulation")).toBeEnabled();
    expect(choice("Voice Simulation")).toBeDisabled();
    await user.hover(choice("Voice Simulation")!.parentElement!);
    expect(
      await screen.findByText(
        "Agent connections do not support voice simulations yet",
      ),
    ).toBeInTheDocument();
  });

  it("says nothing on hover when the agent can do both", async () => {
    const { user } = setup();
    await user.hover(launchButton());
    await waitOutTooltipDelay();
    expect(screen.queryByText(/must be verified/)).not.toBeInTheDocument();
  });

  it("shows that a run is being launched", () => {
    setup({ agent: null, isLaunching: true });
    expect(screen.getByRole("button", { name: "Launching..." })).toBeDisabled();
  });
});
