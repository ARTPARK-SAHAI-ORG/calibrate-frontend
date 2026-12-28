import React from "react";
import { act, render, screen, setupUser, fireEvent, waitFor } from "@/test-utils";
import { SettingsTabContent } from "../SettingsTabContent";
import type { TraceScoringControls } from "@/hooks/useAgentTraceScoring";

const eligible = {
  eligible: [
    { evaluator_uuid: "ev-1", evaluator_version_id: "v1", name: "Tone" },
  ],
  ineligible: [],
};

function scoring(
  overrides: Partial<TraceScoringControls> = {},
): TraceScoringControls {
  const controls: TraceScoringControls = {
    enabled: false,
    saving: false,
    setEnabled: jest.fn(),
    eligibility: eligible,
    eligibilityError: null,
    saveError: null,
    enableBlocked: false,
    cannotEnable: false,
    refreshEligibility: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  // The hook works this out from the other two; a test that sets either of
  // them, and not this, still gets the real rule.
  if (overrides.cannotEnable === undefined) {
    controls.cannotEnable =
      !controls.enabled &&
      (controls.eligibility === null || controls.enableBlocked);
  }
  return controls;
}

describe("SettingsTabContent", () => {
  it("toggles agent speaks first", async () => {
    const user = setupUser();
    const setAgentSpeaksFirst = jest.fn();
    const { container } = render(
      <SettingsTabContent
        agentSpeaksFirst={false}
        setAgentSpeaksFirst={setAgentSpeaksFirst}
        maxAssistantTurns={5}
        setMaxAssistantTurns={jest.fn()}
        messagesPerDay={200}
        setMessagesPerDay={jest.fn()}
        messagesPerDayMaximum={300}
        traceScoring={scoring()}
        onGoToEvaluators={jest.fn()}
      />,
    );

    const toggleButton = container.querySelector("button") as HTMLButtonElement;
    await user.click(toggleButton);
    expect(setAgentSpeaksFirst).toHaveBeenCalledWith(true);
  });

  it("toggles agent speaks first off when currently on", async () => {
    const user = setupUser();
    const setAgentSpeaksFirst = jest.fn();
    const { container } = render(
      <SettingsTabContent
        agentSpeaksFirst={true}
        setAgentSpeaksFirst={setAgentSpeaksFirst}
        maxAssistantTurns={5}
        setMaxAssistantTurns={jest.fn()}
        messagesPerDay={200}
        setMessagesPerDay={jest.fn()}
        messagesPerDayMaximum={300}
        traceScoring={scoring()}
        onGoToEvaluators={jest.fn()}
      />,
    );

    const toggleButton = container.querySelector("button") as HTMLButtonElement;
    await user.click(toggleButton);
    expect(setAgentSpeaksFirst).toHaveBeenCalledWith(false);
  });

  it("updates max assistant turns for a valid number", () => {
    const setMaxAssistantTurns = jest.fn();
    render(
      <SettingsTabContent
        agentSpeaksFirst={false}
        setAgentSpeaksFirst={jest.fn()}
        maxAssistantTurns={5}
        setMaxAssistantTurns={setMaxAssistantTurns}
        messagesPerDay={200}
        setMessagesPerDay={jest.fn()}
        messagesPerDayMaximum={300}
        traceScoring={scoring()}
        onGoToEvaluators={jest.fn()}
      />,
    );

    const input = screen.getByDisplayValue("5");
    fireEvent.change(input, { target: { value: "9" } });
    expect(setMaxAssistantTurns).toHaveBeenCalledWith(9);
  });

  it("does not call setMaxAssistantTurns for invalid/empty input", () => {
    const setMaxAssistantTurns = jest.fn();
    render(
      <SettingsTabContent
        agentSpeaksFirst={false}
        setAgentSpeaksFirst={jest.fn()}
        maxAssistantTurns={5}
        setMaxAssistantTurns={setMaxAssistantTurns}
        messagesPerDay={200}
        setMessagesPerDay={jest.fn()}
        messagesPerDayMaximum={300}
        traceScoring={scoring()}
        onGoToEvaluators={jest.fn()}
      />,
    );

    const input = screen.getByDisplayValue("5");
    fireEvent.change(input, { target: { value: "" } });
    // Empty string -> NaN, should not call the setter.
    expect(setMaxAssistantTurns).not.toHaveBeenCalled();
  });

  it("does not call setMaxAssistantTurns for a value below 1", () => {
    const setMaxAssistantTurns = jest.fn();
    render(
      <SettingsTabContent
        agentSpeaksFirst={false}
        setAgentSpeaksFirst={jest.fn()}
        maxAssistantTurns={5}
        setMaxAssistantTurns={setMaxAssistantTurns}
        messagesPerDay={200}
        setMessagesPerDay={jest.fn()}
        messagesPerDayMaximum={300}
        traceScoring={scoring()}
        onGoToEvaluators={jest.fn()}
      />,
    );

    const input = screen.getByDisplayValue("5");
    fireEvent.change(input, { target: { value: "0" } });
    expect(setMaxAssistantTurns).not.toHaveBeenCalled();
  });

  it("renders max assistant turns copy", () => {
    render(
      <SettingsTabContent
        agentSpeaksFirst={false}
        setAgentSpeaksFirst={jest.fn()}
        maxAssistantTurns={5}
        setMaxAssistantTurns={jest.fn()}
        messagesPerDay={200}
        setMessagesPerDay={jest.fn()}
        messagesPerDayMaximum={300}
        traceScoring={scoring()}
        onGoToEvaluators={jest.fn()}
      />,
    );
    expect(screen.getByText("Max assistant turns")).toBeInTheDocument();
    const simulations = screen.getByRole("heading", { name: "Simulations" });
    const section = simulations.parentElement!;
    expect(section).toHaveTextContent("Agent speaks first");
    expect(section).toHaveTextContent("Max assistant turns");
    expect(section).not.toHaveTextContent("Enable continuous monitoring");
  });

  function renderScoring(overrides: Partial<TraceScoringControls> = {}) {
    const controls = scoring(overrides);
    const onGoToEvaluators = jest.fn();
    render(
      <SettingsTabContent
        agentSpeaksFirst={false}
        setAgentSpeaksFirst={jest.fn()}
        maxAssistantTurns={5}
        setMaxAssistantTurns={jest.fn()}
        messagesPerDay={200}
        setMessagesPerDay={jest.fn()}
        messagesPerDayMaximum={300}
        traceScoring={controls}
        onGoToEvaluators={onGoToEvaluators}
      />,
    );
    return {
      controls,
      onGoToEvaluators,
      switchEl: screen.getByRole("switch", {
        name: "Enable continuous monitoring",
      }),
    };
  }

  it("asks before turning continuous monitoring on, then turns it on", async () => {
    const user = setupUser();
    const { controls, switchEl } = renderScoring();
    expect(switchEl).toHaveAttribute("aria-checked", "false");
    expect(switchEl).not.toBeDisabled();
    await user.click(switchEl);

    // Nothing changes until the question is answered.
    expect(controls.setEnabled).not.toHaveBeenCalled();
    expect(
      screen.getByRole("heading", { name: "Turn on continuous monitoring" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "All new traces will be scored using your evaluators. Existing traces won't be scored.",
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Turn on" }));
    expect(controls.setEnabled).toHaveBeenCalledWith(true);
  });

  it("asks before turning continuous monitoring off, with its own words", async () => {
    const user = setupUser();
    const { controls, switchEl } = renderScoring({ enabled: true });
    expect(switchEl).toHaveAttribute("aria-checked", "true");
    await user.click(switchEl);

    expect(
      screen.getByRole("heading", { name: "Turn off continuous monitoring" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "New traces will not be scored. Traces with existing scores won't be affected.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Turn on" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Turn off" }));
    expect(controls.setEnabled).toHaveBeenCalledWith(false);
  });

  it("changes nothing when the question is cancelled", async () => {
    const user = setupUser();
    const { controls, switchEl } = renderScoring();
    await user.click(switchEl);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(controls.setEnabled).not.toHaveBeenCalled();
    expect(
      screen.queryByRole("heading", { name: "Turn on continuous monitoring" }),
    ).not.toBeInTheDocument();
  });

  it("says what is scored and opens the Evaluators tab from the description", async () => {
    const user = setupUser();
    const { onGoToEvaluators } = renderScoring();
    expect(
      screen.getByRole("heading", { name: "Monitoring" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Enable continuous monitoring" }),
    ).toBeInTheDocument();

    expect(
      screen.getByText(/New traces for this agent are scored using the evaluators added in the/),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Evaluators tab" }));
    expect(onGoToEvaluators).toHaveBeenCalledTimes(1);
  });

  it("cannot be turned on before eligibility is known", () => {
    expect(renderScoring({ eligibility: null }).switchEl).toBeDisabled();
  });

  it("can still be turned off while eligibility is unknown", () => {
    expect(
      renderScoring({ enabled: true, eligibility: null }).switchEl,
    ).not.toBeDisabled();
  });

  it("is disabled while saving", () => {
    expect(
      renderScoring({ enabled: true, saving: true }).switchEl,
    ).toBeDisabled();
  });

  it("is disabled and says why on hover when no evaluator can score", async () => {
    const user = setupUser();
    const { switchEl } = renderScoring({
      eligibility: {
        eligible: [],
        ineligible: [
          {
            evaluator_uuid: "ev-2",
            name: "Correctness",
            reason: "declares_variables" as const,
          },
        ],
      },
      enableBlocked: true,
      cannotEnable: true,
    });
    expect(switchEl).toBeDisabled();
    // Not clickable, but still drawn as a switch: dimming it makes it hard to
    // see what it is.
    expect(switchEl.className).not.toContain("opacity-50");
    expect(switchEl.className).not.toContain("disabled:opacity");
    // The reason rides on the control, so the card stays the height of its
    // neighbours instead of carrying an extra line.
    await user.hover(switchEl);
    await waitFor(() =>
      expect(
        screen
          .getAllByRole("button", { name: "Evaluators tab" })
          .find((el) =>
            el.parentElement?.textContent?.includes(
              "None of the evaluators added to this agent have been configured for traces",
            ),
          ),
      ).toBeDefined(),
    );
  });

  it("shows the save error", () => {
    renderScoring({ saveError: "Could not update automatic scoring." });
    expect(screen.getByText("Could not update automatic scoring.")).toHaveClass(
      "text-red-600",
    );
  });

  it("keeps the scoring switch under a Monitoring heading", () => {
    const { switchEl } = renderScoring({});
    const heading = screen.getByRole("heading", { name: "Monitoring" });
    expect(
      heading.compareDocumentPosition(switchEl) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  describe("Talk to agent", () => {
    const renderCard = (messagesPerDay: number, maximum: number | null) => {
      const setMessagesPerDay = jest.fn();
      render(
        <SettingsTabContent
          agentSpeaksFirst={false}
          setAgentSpeaksFirst={jest.fn()}
          maxAssistantTurns={5}
          setMaxAssistantTurns={jest.fn()}
          traceScoring={scoring()}
          messagesPerDay={messagesPerDay}
          setMessagesPerDay={setMessagesPerDay}
          messagesPerDayMaximum={maximum}
          onGoToEvaluators={jest.fn()}
        />,
      );
      return {
        setMessagesPerDay,
        box: screen.getByLabelText("Messages per day"),
      };
    };

    it("shows the number and passes every whole number typed, including 0", () => {
      const { setMessagesPerDay, box } = renderCard(200, 300);
      expect(box).toHaveValue(200);
      expect(screen.getByText("Talk to agent")).toBeInTheDocument();
      fireEvent.change(box, { target: { value: "0" } });
      expect(setMessagesPerDay).toHaveBeenCalledWith(0);
      setMessagesPerDay.mockClear();
      fireEvent.change(box, { target: { value: "" } });
      expect(setMessagesPerDay).not.toHaveBeenCalled();
    });

    it("marks a number above the maximum", () => {
      const { box } = renderCard(301, 300);
      expect(box.className).toContain("border-red-500/60");
      expect(
        screen.getByText(/This is more than your workspace allows/),
      ).toBeInTheDocument();
    });

    it("never marks a number when the workspace has no maximum", () => {
      const { box } = renderCard(5000, null);
      expect(box.className).not.toContain("border-red-500/60");
      expect(screen.queryByText(/This is more than/)).toBeNull();
    });
  });

  it("brings the messages per day box into view and outlines it when sent there", () => {
    const props = {
      agentSpeaksFirst: false,
      setAgentSpeaksFirst: jest.fn(),
      maxAssistantTurns: 5,
      setMaxAssistantTurns: jest.fn(),
      messagesPerDay: 2,
      setMessagesPerDay: jest.fn(),
      messagesPerDayMaximum: 300,
      traceScoring: scoring(),
      onGoToEvaluators: jest.fn(),
    };
    jest.useFakeTimers();
    const { rerender } = render(<SettingsTabContent {...props} />);
    const box = screen.getByTestId("messages-per-day-box");
    expect(box.className).not.toContain("border-amber-500");

    rerender(<SettingsTabContent {...props} highlightMessagesPerDay={1} />);
    expect(box.className).toContain("border-amber-500");
    expect(
      screen.getByRole("spinbutton", { name: "Messages per day" }),
    ).toHaveFocus();

    act(() => {
      jest.advanceTimersByTime(3000);
    });
    expect(box.className).not.toContain("border-amber-500");
    jest.useRealTimers();
  });
});
