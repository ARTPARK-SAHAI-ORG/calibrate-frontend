import React from "react";
import { render, screen, setupUser, waitFor, waitOutTooltipDelay } from "@/test-utils";
import {
  EvaluatorVerdictCard,
  ReasoningToggleButton,
  ReasoningExpandedContent,
  readVerdictTone,
  evaluatorCardSurfaceClass,
} from "../EvaluatorVerdictCard";
import { fetchEvaluatorDetail } from "@/lib/evaluatorApi";

jest.mock("../../hooks", () => ({
  ...jest.requireActual("../../hooks"),
  useAccessToken: () => "tok",
}));

jest.mock("../../lib/evaluatorApi", () => ({
  ...jest.requireActual("../../lib/evaluatorApi"),
  fetchEvaluatorDetail: jest.fn(),
}));

jest.mock("../../lib/reportError", () => ({ reportError: jest.fn() }));

// jsdom has no ResizeObserver; the prompt preview card measures its own
// overflow inside the modal.
class MockResizeObserver {
  observe() {}
  disconnect() {}
}

beforeAll(() => {
  (
    global as unknown as { ResizeObserver: typeof MockResizeObserver }
  ).ResizeObserver = MockResizeObserver;
});

const mockFetchEvaluatorDetail = fetchEvaluatorDetail as jest.Mock;

beforeEach(() => {
  mockFetchEvaluatorDetail.mockReset();
  mockFetchEvaluatorDetail.mockResolvedValue({
    uuid: "abc-123",
    name: "Linked Eval",
    description: null,
    output_type: "binary",
    evaluator_type: "llm",
    live_version_index: 0,
    versions: [
      {
        uuid: "v1",
        version_number: 1,
        judge_model: "google/gemini-2.5-flash",
        system_prompt: "Judge the reply.",
        output_config: null,
        variables: null,
      },
    ],
  });
});

describe("readVerdictTone", () => {
  it("returns green for binary match=true", () => {
    expect(readVerdictTone({ match: true })).toBe("green");
  });
  it("returns red for binary match=false", () => {
    expect(readVerdictTone({ match: false })).toBe("red");
  });
  it("returns green for rating score at scaleMax", () => {
    expect(readVerdictTone({ score: 5, scaleMax: 5, scaleMin: 1 })).toBe(
      "green",
    );
  });
  it("returns red for rating score at scaleMin", () => {
    expect(readVerdictTone({ score: 1, scaleMax: 5, scaleMin: 1 })).toBe("red");
  });
  it("returns amber for rating score between bounds", () => {
    expect(readVerdictTone({ score: 3, scaleMax: 5, scaleMin: 1 })).toBe(
      "amber",
    );
  });
  it("returns neutral when neither match nor score present", () => {
    expect(readVerdictTone({})).toBe("neutral");
  });
});

describe("evaluatorCardSurfaceClass", () => {
  it("returns a class string per tone", () => {
    expect(evaluatorCardSurfaceClass("green")).toContain("green-500");
    expect(evaluatorCardSurfaceClass("red")).toContain("red-500");
    expect(evaluatorCardSurfaceClass("amber")).toContain("amber-500");
    expect(evaluatorCardSurfaceClass("neutral")).toContain("border-border");
  });
});

describe("EvaluatorVerdictCard - read mode binary", () => {
  it("renders pass verdict with default label and check icon", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="My Evaluator"
        outputType="binary"
        match={true}
      />,
    );
    expect(screen.getByText("My Evaluator")).toBeInTheDocument();
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });

  it("renders fail verdict with default label", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="My Evaluator"
        outputType="binary"
        match={false}
      />,
    );
    expect(screen.getByText("Wrong")).toBeInTheDocument();
  });

  it("renders custom true/false labels when provided", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="My Evaluator"
        outputType="binary"
        match={true}
        trueLabel="Yes indeed"
        falseLabel="Nope"
      />,
    );
    expect(screen.getByText("Yes indeed")).toBeInTheDocument();
  });

  it("falls back to default label when trueLabel is blank", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="My Evaluator"
        outputType="binary"
        match={true}
        trueLabel="   "
      />,
    );
    expect(screen.getByText("Correct")).toBeInTheDocument();
  });

  it("renders no pill when match is null/undefined", () => {
    const { container } = render(
      <EvaluatorVerdictCard
        mode="read"
        name="My Evaluator"
        outputType="binary"
        match={null}
      />,
    );
    expect(screen.queryByText("Correct")).not.toBeInTheDocument();
    expect(screen.queryByText("Wrong")).not.toBeInTheDocument();
    expect(container).toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - read mode rating", () => {
  it("renders score/max pill with amber tone in the middle of the scale", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={3}
        scaleMin={1}
        scaleMax={5}
      />,
    );
    expect(screen.getByText("3 / 5")).toBeInTheDocument();
  });

  it("renders 'Score: N' when scaleMax is not provided", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={3}
      />,
    );
    expect(screen.getByText("Score: 3")).toBeInTheDocument();
  });

  it("renders no pill when score is null/undefined", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={undefined}
      />,
    );
    expect(screen.queryByText(/\/ 5/)).not.toBeInTheDocument();
  });

  it("prefers ratingLabel prop over ratingScale lookup", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={2}
        scaleMin={1}
        scaleMax={5}
        ratingLabel="Backend Label"
        ratingScale={[{ value: 2, name: "Local Label" }]}
      />,
    );
    expect(screen.getByText("Backend Label")).toBeInTheDocument();
    expect(screen.queryByText("Local Label")).not.toBeInTheDocument();
  });

  it("uses green tone for a score at scaleMax", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={5}
        scaleMin={1}
        scaleMax={5}
      />,
    );
    expect(screen.getByText("5 / 5")).toHaveClass("text-green-600");
  });

  it("uses red tone for a score at scaleMin", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={1}
        scaleMin={1}
        scaleMax={5}
      />,
    );
    expect(screen.getByText("1 / 5")).toHaveClass("text-red-600");
  });

  it("shows only the label when the score has one, not the number too", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={3}
        scaleMin={1}
        scaleMax={5}
        ratingLabel="Acceptable"
      />,
    );
    expect(screen.getByText("Acceptable")).toBeInTheDocument();
    expect(screen.queryByText("3 / 5")).not.toBeInTheDocument();
  });

  it("falls back to ratingScale lookup when ratingLabel is absent", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Rating Eval"
        outputType="rating"
        score={2}
        scaleMin={1}
        scaleMax={5}
        ratingScale={[{ value: 2, name: "Local Label" }]}
      />,
    );
    expect(screen.getByText("Local Label")).toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - header extras", () => {
  it("renders description when provided", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        description="A helpful description"
        outputType="binary"
        match={true}
      />,
    );
    expect(screen.getByText("A helpful description")).toBeInTheDocument();
  });

  it("renders versionLabel pill", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        versionLabel="v3"
        outputType="binary"
        match={true}
      />,
    );
    expect(screen.getByText("v3")).toBeInTheDocument();
  });

  it("renders Optional as a muted pill beside the name", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Script Fidelity"
        outputType="binary"
        isOptional
        value={undefined}
        comment=""
        onValueChange={() => {}}
        onCommentChange={() => {}}
      />,
    );
    const mark = screen.getByText("Optional");
    expect(mark.className).toContain("rounded-md");
    expect(mark.className).toContain("border");
    expect(screen.queryByText("Optional")?.tagName).toBe("SPAN");
  });

  it("shows a Not answered pill in read mode when asked to", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Script Fidelity"
        outputType="rating"
        isOptional
        notAnswered
        score={null}
      />,
    );
    expect(screen.getByText("Not answered")).toBeInTheDocument();
    expect(screen.getByText("Optional")).toBeInTheDocument();
  });

  it("shows no Not answered pill unless asked to", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Script Fidelity"
        outputType="binary"
        isOptional
        match={null}
      />,
    );
    expect(screen.queryByText("Not answered")).not.toBeInTheDocument();
  });

  it("hides the Optional pill when the evaluator is required", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Script Fidelity"
        outputType="binary"
        value={undefined}
        comment=""
        onValueChange={() => {}}
        onCommentChange={() => {}}
      />,
    );
    expect(screen.queryByText("Optional")).toBeNull();
  });

  it("keeps the version pill in the same text flow as the name", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        versionLabel="v3"
        outputType="binary"
        match={true}
        reasoning="Because"
      />,
    );
    // Name and pill share one row. A long name is shortened with an
    // ellipsis; the pill never shrinks, so its text is never half-cut.
    const pill = screen.getByText("v3");
    const nameWrapper = screen.getByText("Eval").parentElement!;
    const row = pill.parentElement!;
    // The name sits inside a hover wrapper, so it is a descendant of the row
    // rather than its direct child.
    expect(row.contains(nameWrapper)).toBe(true);
    expect(row.className).toContain("flex");
    expect(nameWrapper.className).toContain("truncate");
    expect(nameWrapper.className).toContain("min-w-0");
    expect(pill.className).toContain("flex-shrink-0");
  });

  it("renders name as a button that opens the evaluator's prompt in a modal when enableLink and evaluatorUuid are set", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Linked Eval"
        outputType="binary"
        match={true}
        enableLink
        evaluatorUuid="abc-123"
      />,
    );
    expect(
      screen.queryByRole("link", { name: "Linked Eval" }),
    ).not.toBeInTheDocument();
    const nameButton = screen.getByRole("button", { name: "Linked Eval" });
    await user.click(nameButton);
    expect(
      await screen.findByRole("heading", { name: "Linked Eval" }),
    ).toBeInTheDocument();
    expect(mockFetchEvaluatorDetail).toHaveBeenCalledWith("abc-123", "tok");
  });

  it("leaves the evaluator name to the app's own hover text, not the browser's", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Linked Eval"
        outputType="binary"
        match={true}
        enableLink
        evaluatorUuid="abc-123"
      />,
    );
    // The browser's own box is a grey rectangle in its own font that ignores
    // every style in this app, and it never shows on a touch screen.
    expect(
      screen.getByRole("button", { name: "Linked Eval" }),
    ).not.toHaveAttribute("title");
  });

  it("does not underline the evaluator name", () => {
    const { rerender } = render(
      <EvaluatorVerdictCard
        mode="read"
        name="Linked Eval"
        outputType="binary"
        match={true}
        enableLink
        evaluatorUuid="abc-123"
      />,
    );
    expect(
      screen.getByRole("button", { name: "Linked Eval" }).className,
    ).not.toContain("underline");

    rerender(
      <EvaluatorVerdictCard
        mode="read"
        name="Plain Eval"
        outputType="binary"
        match={true}
      />,
    );
    expect(screen.getByText("Plain Eval").className).not.toContain("underline");
    expect(screen.getByText("Plain Eval")).not.toHaveAttribute("title");
  });

  it("renders name as plain text when enableLink is false", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Plain Eval"
        outputType="binary"
        match={true}
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Plain Eval" }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Plain Eval")).toBeInTheDocument();
  });

  it("renders name as plain text when enableLink is set but uuid missing", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Plain Eval 2"
        outputType="binary"
        match={true}
        enableLink
      />,
    );
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Plain Eval 2" }),
    ).not.toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - read mode reasoning/variables toggle", () => {
  it("shows 'See reasoning' toggle when reasoning present, expands on click", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="binary"
        match={true}
        reasoning="Because it matched exactly."
      />,
    );
    const toggle = screen.getByRole("button", { name: /See reasoning/i });
    expect(
      screen.queryByText("Because it matched exactly."),
    ).not.toBeInTheDocument();
    await user.click(toggle);
    expect(screen.getByText("Because it matched exactly.")).toBeInTheDocument();
    expect(screen.getByText("Hide reasoning")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Hide reasoning/i }));
    expect(
      screen.queryByText("Because it matched exactly."),
    ).not.toBeInTheDocument();
  });

  it("shows 'See variables' toggle when reasoning absent but variables present", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="binary"
        match={true}
        variableValues={{ foo: "bar" }}
      />,
    );
    const toggle = screen.getByRole("button", { name: /See variables/i });
    await user.click(toggle);
    expect(screen.getByText("{{foo}}")).toBeInTheDocument();
    expect(screen.getByText("bar")).toBeInTheDocument();
  });

  it("shows both variables and reasoning under the reasoning toggle when both present", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="binary"
        match={true}
        reasoning="Some reasoning"
        variableValues={{ x: "1" }}
      />,
    );
    await user.click(screen.getByRole("button", { name: /See reasoning/i }));
    expect(screen.getByText("Some reasoning")).toBeInTheDocument();
    expect(screen.getByText("{{x}}")).toBeInTheDocument();
  });

  it("renders no toggle when reasoning is blank and no variables", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="binary"
        match={true}
        reasoning="   "
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("treats an empty variableValues object as no variables", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="binary"
        match={true}
        variableValues={{}}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - write mode binary", () => {
  it("calls onValueChange with true/false when buttons clicked", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        onValueChange={onValueChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Correct" }));
    expect(onValueChange).toHaveBeenCalledWith(true);
    await user.click(screen.getByRole("button", { name: "Wrong" }));
    expect(onValueChange).toHaveBeenCalledWith(false);
  });

  it("highlights the selected value and respects custom labels", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={true}
        trueLabel="Yep"
        falseLabel="Nah"
      />,
    );
    expect(screen.getByRole("button", { name: "Yep" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Nah" })).toBeInTheDocument();
  });

  it("disables buttons when disabled prop is set", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        disabled
      />,
    );
    expect(screen.getByRole("button", { name: "Correct" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Wrong" })).toBeDisabled();
  });

  it("highlights the false button when value is false", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={false}
      />,
    );
    expect(screen.getByRole("button", { name: "Wrong" })).toHaveClass(
      "bg-red-600",
    );
  });
});

describe("EvaluatorVerdictCard - write mode removing an answer", () => {
  const CLEAR_HINT = "Click again to unselect";

  it("clears a binary answer when the picked option is clicked again", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={true}
        onValueChange={onValueChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Correct" }));
    expect(onValueChange).toHaveBeenLastCalledWith(null);
    await user.click(screen.getByRole("button", { name: "Wrong" }));
    expect(onValueChange).toHaveBeenLastCalledWith(false);
  });

  it("clears a rating when the picked level is clicked again", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        value={2}
        onValueChange={onValueChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: "2" }));
    expect(onValueChange).toHaveBeenLastCalledWith(null);
    await user.click(screen.getByRole("button", { name: "3" }));
    expect(onValueChange).toHaveBeenLastCalledWith(3);
  });

  it("shows the remove hint on hover over the picked option only", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={false}
      />,
    );
    await user.hover(screen.getByRole("button", { name: "Correct" }));
    await waitOutTooltipDelay();
    expect(screen.queryByText(CLEAR_HINT)).not.toBeInTheDocument();
    await user.unhover(screen.getByRole("button", { name: "Correct" }));
    await user.hover(screen.getByRole("button", { name: "Wrong" }));
    expect(await screen.findByText(CLEAR_HINT)).toBeInTheDocument();
  });

  it("shows the remove hint on a picked rating level", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        value={3}
      />,
    );
    await user.hover(screen.getByRole("button", { name: "1" }));
    await waitOutTooltipDelay();
    expect(screen.queryByText(CLEAR_HINT)).not.toBeInTheDocument();
    await user.hover(screen.getByRole("button", { name: "3" }));
    expect(await screen.findByText(CLEAR_HINT)).toBeInTheDocument();
  });

  it("shows no remove hint while the controls are disabled", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={true}
        disabled
      />,
    );
    await user.hover(screen.getByRole("button", { name: "Correct" }));
    await waitOutTooltipDelay();
    expect(screen.queryByText(CLEAR_HINT)).not.toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - write mode rating", () => {
  it("shows an error when scale bounds are missing", () => {
    render(
      <EvaluatorVerdictCard mode="write" name="Eval" outputType="rating" />,
    );
    expect(
      screen.getByText(/Rating scale is missing for this evaluator/),
    ).toBeInTheDocument();
  });

  it("shows an error when scaleMax < scaleMin", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={5}
        scaleMax={1}
      />,
    );
    expect(
      screen.getByText(/Invalid rating scale \(5\.\.1\)/),
    ).toBeInTheDocument();
  });

  it("renders one button per value in range and calls onValueChange", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        onValueChange={onValueChange}
      />,
    );
    expect(screen.getByRole("button", { name: "1" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "3" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "2" }));
    expect(onValueChange).toHaveBeenCalledWith(2);
  });

  it.each([
    [1, "bg-red-600"],
    [2, "bg-amber-600"],
    [3, "bg-green-600"],
  ])("colours the picked rating %i with %s", (value, colour) => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        value={value}
      />,
    );
    expect(screen.getByRole("button", { name: String(value) })).toHaveClass(
      colour,
    );
    for (const other of [1, 2, 3].filter((n) => n !== value)) {
      expect(screen.getByRole("button", { name: String(other) })).toHaveClass(
        "bg-background",
      );
    }
  });

  it("renders per-level labels beneath the numbers when a level has no name", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        ratingScale={[
          { value: 1, name: "Bad" },
          { value: 2, name: "  " },
          { value: 3, name: "Good" },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "1 Bad" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "2" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "3 Good" })).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("Bad")).toHaveClass("text-[10px]");
    expect(screen.getByText("Good")).toHaveClass("text-[10px]");
  });

  it("shows only the names when the scores are hidden and every level has one", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        ratingScale={[
          { value: 1, name: "Not an emergency" },
          { value: 2, name: "Unclear" },
          { value: 3, name: "Emergency" },
        ]}
        showRatingScores={false}
        onValueChange={onValueChange}
      />,
    );
    for (const name of ["Not an emergency", "Unclear", "Emergency"]) {
      const button = screen.getByRole("button", { name });
      expect(button).toHaveTextContent(name);
      expect(button).toHaveClass("min-h-9", "h-auto", "px-4", "text-sm", "font-medium");
      expect(button.querySelector(".text-\\[10px\\]")).toBeNull();
    }
    for (const button of screen.getAllByRole("button")) {
      expect(button.textContent).not.toMatch(/[123]/);
    }
    await user.click(screen.getByRole("button", { name: "Emergency" }));
    expect(onValueChange).toHaveBeenCalledWith(3);
  });

  it("keeps the numbers beside named levels unless the scores are hidden", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        ratingScale={[
          { value: 1, name: "Not an emergency" },
          { value: 2, name: "Unclear" },
          { value: 3, name: "Emergency" },
        ]}
        onValueChange={jest.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "1 Not an emergency" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "3 Emergency" })).toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - a rating scale that skips numbers", () => {
  const buttons = (props: { okay?: string; showRatingScores?: boolean }) => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={5}
        ratingScale={[
          { value: 5, name: "Good" },
          { value: 1, name: "Bad" },
          { value: 3, name: props.okay ?? "Okay" },
        ]}
        showRatingScores={props.showRatingScores}
      />,
    );
    return screen.getAllByRole("button").map((b) => b.textContent);
  };

  it("draws only the options on the scale, in the order they were listed", () => {
    expect(buttons({})).toEqual(["5Good", "1Bad", "3Okay"]);
  });

  it("shows only their names when the scores are hidden", () => {
    expect(buttons({ showRatingScores: false })).toEqual([
      "Good",
      "Bad",
      "Okay",
    ]);
  });

  it("keeps the scores when an option has no name", () => {
    expect(buttons({ okay: " ", showRatingScores: false })).toEqual([
      "5Good",
      "1Bad",
      "3",
    ]);
  });
});

describe("EvaluatorVerdictCard - picked order and colours", () => {
  const binaryScale = [
    { value: false, name: "No", color: "purple" },
    { value: true, name: "Yes" },
  ];

  it("draws a Yes/No question's options in their saved order", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        trueLabel="Yes"
        falseLabel="No"
        binaryScale={binaryScale}
        value={false}
      />,
    );
    const [no, yes] = screen.getAllByRole("button");
    expect(no).toHaveTextContent("No");
    expect(yes).toHaveTextContent("Yes");
    expect(no).toHaveClass("bg-purple-600");
    expect(yes).not.toHaveClass("bg-green-600");
  });

  it("keeps the usual colour on an option nobody picked one for", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        binaryScale={binaryScale}
        value
      />,
    );
    expect(screen.getByRole("button", { name: "Correct" })).toHaveClass(
      "bg-green-600",
    );
  });

  it("gives a picked rating option its own colour, whatever its score", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={2}
        ratingScale={[
          { value: 2, name: "Good", color: "blue" },
          { value: 1, name: "Bad", color: "#dc2626" },
        ]}
        value={2}
      />,
    );
    expect(screen.getByRole("button", { name: /Good/ })).toHaveClass(
      "bg-blue-600",
    );
  });

  it("shows a finished Yes/No answer in its colour, without a cross", () => {
    const { container } = render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="binary"
        falseLabel="No"
        binaryScale={binaryScale}
        match={false}
      />,
    );
    const pill = screen.getByText("No");
    expect(pill).toHaveClass("text-purple-600");
    expect(pill.querySelector("svg")).toBeNull();
    expect(container.firstChild).toHaveClass("bg-purple-500/[0.12]");
  });

  it("shows a finished rating in its colour, and ignores a stored hex code", () => {
    const scale = [
      { value: 2, name: "Good", color: "pink" },
      { value: 1, name: "Bad", color: "#00ff00" },
    ];
    const card = (score: number) => (
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={2}
        ratingScale={scale}
        score={score}
      />
    );
    const { rerender } = render(card(2));
    expect(screen.getByText("Good")).toHaveClass("text-pink-600");
    rerender(card(1));
    expect(screen.getByText("Bad")).toHaveClass("text-red-600");
  });
});

describe("EvaluatorVerdictCard - per-option descriptions", () => {
  it("shows the rubric under each binary option and keeps it clickable", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        trueLabel="Yes"
        falseLabel="No"
        trueDescription="Answers fully and states the refund window."
        falseDescription="Leaves out the refund window."
        onValueChange={onValueChange}
      />,
    );
    expect(
      screen.getByText("Answers fully and states the refund window."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Leaves out the refund window."),
    ).toBeInTheDocument();
    // Rubrics switch the pair to the wider left-aligned layout so the
    // text has room to wrap.
    expect(screen.getByRole("button", { name: /Answers fully/ })).toHaveClass(
      "text-left",
    );
    // The description sits inside the option button, so the whole card
    // stays a single click target.
    await user.click(
      screen.getByRole("button", { name: /Leaves out the refund window/ }),
    );
    expect(onValueChange).toHaveBeenCalledWith(false);
  });

  it("keeps the compact binary layout when no rubric is authored", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        trueLabel="Yes"
        falseLabel="No"
        trueDescription="   "
      />,
    );
    expect(screen.getByRole("button", { name: "Yes" })).toHaveClass("h-9");
  });

  it("shows the rubric under each rating option alongside the number and label", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={2}
        ratingScale={[
          { value: 1, description: "Ignores the question." },
          { value: 2, name: "Good", description: "Answers it fully." },
        ]}
        onValueChange={onValueChange}
      />,
    );
    // A level with a rubric but no name keeps just the number.
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("2 · Good")).toBeInTheDocument();
    expect(screen.getByText("Ignores the question.")).toBeInTheDocument();
    expect(screen.getByText("Answers it fully.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Answers it fully/ }));
    expect(onValueChange).toHaveBeenCalledWith(2);
  });

  it("titles each described level by its name alone when the scores are hidden", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        ratingScale={[
          { value: 1, name: "Wrong" },
          { value: 2, name: "Partly" },
          { value: 3, name: "Clear", description: "Answers it fully." },
        ]}
        showRatingScores={false}
      />,
    );
    expect(screen.getByText("Clear")).toBeInTheDocument();
    expect(screen.queryByText("3 · Clear")).not.toBeInTheDocument();
    expect(screen.getByText("Answers it fully.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Clear/ })).toHaveClass(
      "text-left",
    );
  });

  it("never shows a level's rubric in read mode", () => {
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="rating"
        score={2}
        scaleMin={1}
        scaleMax={2}
        ratingLabel="Excellent"
        ratingScale={[
          { value: 1, name: "Bad", description: "Ignores the question." },
          { value: 2, name: "Good", description: "Answers it fully." },
        ]}
      />,
    );
    expect(screen.getByText("Excellent")).toBeInTheDocument();
    expect(screen.queryByText("Answers it fully.")).not.toBeInTheDocument();
    expect(screen.queryByText("Ignores the question.")).not.toBeInTheDocument();
  });

  it("marks the picked option as pressed so it is not signalled by colour alone", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        trueLabel="Yes"
        falseLabel="No"
        value={true}
      />,
    );
    expect(screen.getByRole("button", { name: "Yes" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByRole("button", { name: "No" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });
});

describe("EvaluatorVerdictCard - write mode variables + reasoning", () => {
  it("renders variables block inline in write mode", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        variableValues={{ input: "hello" }}
      />,
    );
    expect(screen.getByText("{{input}}")).toBeInTheDocument();
    expect(screen.getByText("hello")).toBeInTheDocument();
  });

  it("calls onCommentChange when the reasoning textarea changes", async () => {
    const user = setupUser();
    const onCommentChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={true}
        comment=""
        onCommentChange={onCommentChange}
      />,
    );
    const textarea = screen.getByPlaceholderText("Why did you pick this answer? This helps reviewers understand your choice and settle disagreements");
    await user.type(textarea, "x");
    expect(onCommentChange).toHaveBeenCalledWith("x");
  });

  it("shows disabled textarea without placeholder and without '(optional)' label", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        disabled
      />,
    );
    const textarea = screen.getByRole("textbox");
    expect(textarea).toBeDisabled();
    expect(textarea).toHaveAttribute("placeholder", "");
    expect(screen.getByText("Reasoning")).toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - reasoningMode", () => {
  it("asks for an optional reason only once an answer is picked", () => {
    const { rerender } = render(
      <EvaluatorVerdictCard mode="write" name="Eval" outputType="binary" />,
    );
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    rerender(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={false}
      />,
    );
    // The same size as a question's help line, so it is easy to read.
    expect(screen.getByText("Reasoning (optional)")).toHaveClass("text-sm");
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("highlights the reason box when it appears after an answer, not when it was already there", () => {
    const card = (value?: boolean) => (
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={value}
      />
    );
    const { rerender, unmount } = render(card());
    rerender(card(true));
    expect(screen.getByRole("textbox")).toHaveClass("reason-box-appear");
    unmount();

    const saved = render(card(true));
    expect(screen.getByRole("textbox")).not.toHaveClass("reason-box-appear");

    // A saved answer unselected and picked again counts as arriving.
    saved.rerender(card());
    saved.rerender(card(true));
    expect(screen.getByRole("textbox")).toHaveClass("reason-box-appear");
  });

  it("shows an optional reason that is already written, even with no answer", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        comment="Written earlier"
      />,
    );
    expect(screen.getByRole("textbox")).toHaveValue("Written earlier");
  });

  it("numbers a question in a circle that fills in once answered, and draws none for a list of one", () => {
    const { rerender } = render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        question={{ number: 3, total: 12, answered: false }}
      />,
    );
    expect(screen.getByLabelText("Question 3 of 12")).not.toHaveClass(
      "bg-foreground",
    );
    rerender(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        value={true}
        question={{ number: 3, total: 12, answered: true }}
      />,
    );
    expect(screen.getByLabelText("Question 3 of 12")).toHaveClass(
      "bg-foreground",
    );
    rerender(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        question={{ number: 1, total: 1, answered: false }}
      />,
    );
    expect(screen.queryByLabelText("Question 1 of 1")).not.toBeInTheDocument();
  });


  it("drops the optional wording when reasoning is required, with no star", () => {
    const { container } = render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        reasoningMode="required"
        value={true}
      />,
    );
    expect(screen.queryByText("Reasoning (optional)")).not.toBeInTheDocument();
    expect(screen.getByText("Reasoning")).toBeInTheDocument();
    expect(container.querySelector(".text-red-500")).toBeNull();
    expect(screen.getByRole("textbox")).toBeInTheDocument();
  });

  it("drops the star while disabled, same as the optional wording", () => {
    const { container } = render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        reasoningMode="required"
        value={true}
        disabled
      />,
    );
    expect(screen.getByText("Reasoning")).toBeInTheDocument();
    expect(container.querySelector(".text-red-500")).toBeNull();
  });

  it("turns the box red and says what to do when reasoning is missing", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        reasoningMode="required"
        value={true}
        reasoningMissing
      />,
    );
    expect(screen.getByRole("textbox").className).toContain("border-red-500");
    expect(
      screen.getByText("Add your reasoning for this score"),
    ).toBeInTheDocument();
  });

  it("leaves the box unmarked until a save is refused", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        reasoningMode="required"
        value={true}
      />,
    );
    expect(screen.getByRole("textbox").className).not.toContain(
      "border-red-500",
    );
    expect(
      screen.queryByText("Add your reasoning for this score"),
    ).not.toBeInTheDocument();
  });

  it("renders no reasoning box when reasoningMode is hidden", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        name="Eval"
        outputType="binary"
        reasoningMode="hidden"
      />,
    );
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByText(/^Reasoning/)).not.toBeInTheDocument();
    // The verdict buttons are untouched.
    expect(screen.getByRole("button", { name: "Correct" })).toBeInTheDocument();
  });

  it("still shows written reasoning in read mode", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Eval"
        outputType="binary"
        match={true}
        reasoning="Because it matched."
      />,
    );
    await user.click(screen.getByRole("button", { name: /See reasoning/i }));
    expect(screen.getByText("Because it matched.")).toBeInTheDocument();
  });
});

describe("ReasoningToggleButton", () => {
  it("renders closed reasoning label by default and calls onToggle", async () => {
    const user = setupUser();
    const onToggle = jest.fn();
    render(<ReasoningToggleButton open={false} onToggle={onToggle} />);
    expect(screen.getByText("See reasoning")).toBeInTheDocument();
    await user.click(screen.getByRole("button"));
    expect(onToggle).toHaveBeenCalled();
  });

  it("renders open reasoning label", () => {
    render(<ReasoningToggleButton open={true} onToggle={jest.fn()} />);
    expect(screen.getByText("Hide reasoning")).toBeInTheDocument();
  });

  it("renders variables kind labels", () => {
    const { rerender } = render(
      <ReasoningToggleButton
        open={false}
        onToggle={jest.fn()}
        kind="variables"
      />,
    );
    expect(screen.getByText("See variables")).toBeInTheDocument();
    rerender(
      <ReasoningToggleButton
        open={true}
        onToggle={jest.fn()}
        kind="variables"
      />,
    );
    expect(screen.getByText("Hide variables")).toBeInTheDocument();
  });

  it("stops propagation on click", async () => {
    const user = setupUser();
    const onToggle = jest.fn();
    const parentClick = jest.fn();
    render(
      <div onClick={parentClick}>
        <ReasoningToggleButton open={false} onToggle={onToggle} />
      </div>,
    );
    await user.click(screen.getByRole("button"));
    expect(onToggle).toHaveBeenCalled();
    expect(parentClick).not.toHaveBeenCalled();
  });
});

describe("ReasoningExpandedContent", () => {
  it("renders text without label by default, muted body", () => {
    render(<ReasoningExpandedContent text="Some text" />);
    expect(screen.getByText("Some text")).toBeInTheDocument();
    expect(screen.queryByText("Reasoning")).not.toBeInTheDocument();
  });

  it("renders the 'Reasoning' label when showReasoningLabel is true", () => {
    render(<ReasoningExpandedContent text="Some text" showReasoningLabel />);
    expect(screen.getByText("Reasoning")).toBeInTheDocument();
  });

  it("applies italic class when italic is true", () => {
    render(<ReasoningExpandedContent text="Italic text" italic />);
    expect(screen.getByText("Italic text")).toHaveClass("italic");
  });

  it("uses foreground text color when mutedBody is false", () => {
    render(<ReasoningExpandedContent text="Body text" mutedBody={false} />);
    expect(screen.getByText("Body text")).toHaveClass("text-foreground");
  });
});

describe("the evaluator name on hover", () => {
  // jsdom has no layout and reports every width as 0, so a cut-off name is
  // described directly by standing in for the two widths being compared.
  const mockWidths = (scroll: number, client: number) => {
    const scrollWidth = jest
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockReturnValue(scroll);
    const clientWidth = jest
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockReturnValue(client);
    return () => {
      scrollWidth.mockRestore();
      clientWidth.mockRestore();
    };
  };

  it("does not repeat a name the card shows in full", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Correctness"
        outputType="binary"
        match={true}
      />,
    );

    await user.hover(screen.getByText("Correctness"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    // Still only the name on the card, no popup saying the same thing again.
    expect(screen.getAllByText("Correctness")).toHaveLength(1);
  });

  it("shows the whole name when the card has cut it off", async () => {
    const user = setupUser();
    const restore = mockWidths(300, 80);
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="a very long evaluator name indeed"
        outputType="binary"
        match={true}
      />,
    );

    await user.hover(screen.getByText("a very long evaluator name indeed"));
    await waitFor(() =>
      expect(
        screen.getAllByText("a very long evaluator name indeed").length,
      ).toBeGreaterThan(1),
    );
    restore();
  });

  it("shows the whole name of a cut-off name that opens the evaluator", async () => {
    const user = setupUser();
    const restore = mockWidths(300, 80);
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="a very long evaluator name indeed"
        outputType="binary"
        match={true}
        enableLink
        evaluatorUuid="abc-123"
      />,
    );

    const nameButton = screen.getByRole("button", {
      name: "a very long evaluator name indeed",
    });
    await user.hover(nameButton);
    await waitFor(() =>
      expect(
        screen.getAllByText("a very long evaluator name indeed").length,
      ).toBeGreaterThan(1),
    );
    restore();
  });

  it("keeps the name clickable, and the version pill whole, with no hover text", async () => {
    const user = setupUser();
    render(
      <EvaluatorVerdictCard
        mode="read"
        name="Linked Eval"
        versionLabel="v3"
        outputType="binary"
        match={true}
        enableLink
        evaluatorUuid="abc-123"
      />,
    );

    const nameWrapper = screen.getByRole("button", {
      name: "Linked Eval",
    }).parentElement!;
    expect(nameWrapper.className).toContain("truncate");
    expect(nameWrapper.className).toContain("min-w-0");
    expect(screen.getByText("v3").className).toContain("flex-shrink-0");

    await user.click(screen.getByRole("button", { name: "Linked Eval" }));
    expect(
      await screen.findByRole("heading", { name: "Linked Eval" }),
    ).toBeInTheDocument();
  });
});

describe("EvaluatorVerdictCard - phone layout", () => {
  // The row holding the options: the parent of each option's hover wrapper.
  const optionRow = (name: string | RegExp) =>
    screen.getByRole("button", { name }).parentElement!.parentElement!;

  it("puts a stacked rating's score before its name, or alone when it has none", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={2}
        ratingScale={[
          { value: 1, name: "Hard", description: "Hard to follow" },
          { value: 2, description: "Easy to follow" },
        ]}
      />,
    );
    expect(screen.getByText("1 · Hard")).toBeInTheDocument();
    expect(screen.getByText("2")).toBeInTheDocument();
    // A picked option's description turns light, to read on its colour.
    expect(screen.getByText("Hard to follow")).toHaveClass(
      "text-muted-foreground",
    );
  });

  it("lightens the description of the picked option", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={2}
        value={1}
        ratingScale={[
          { value: 1, name: "Hard", description: "Hard to follow" },
          { value: 2, description: "Easy to follow" },
        ]}
      />,
    );
    expect(screen.getByText("Hard to follow")).toHaveClass("text-white/85");
  });

  it("draws the question as a plain block, not a card", () => {
    const { container } = render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
      />,
    );
    const block = container.firstElementChild!;
    expect(block.className).not.toMatch(/\bborder\b|\bp-3\b|bg-muted/);
  });

  it("numbers even a single question, and fills the circle once answered", () => {
    const { rerender } = render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
        question={{ number: 1, total: 1, answered: false }}
      />,
    );
    expect(screen.getByLabelText("Question 1 of 1")).not.toHaveClass(
      "bg-foreground",
    );
    rerender(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
        value={true}
        question={{ number: 1, total: 1, answered: true }}
      />,
    );
    expect(screen.getByLabelText("Question 1 of 1")).toHaveClass(
      "bg-foreground",
    );
  });

  it("lines the description and options up with the name", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        description="Is the advice right?"
        outputType="binary"
        question={{ number: 2, total: 3, answered: false }}
      />,
    );
    expect(screen.getByText("Is the advice right?")).toHaveClass("ml-[34px]");
    expect(
      optionRow("Correct").closest(".ml-\\[34px\\]"),
    ).not.toBeNull();
  });

  it("keeps short options side by side", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
      />,
    );
    expect(optionRow("Correct")).not.toHaveClass("flex-col");
    expect(screen.getByRole("button", { name: "Correct" })).toHaveClass(
      "min-h-[46px]",
      "rounded-xl",
    );
    // A name too long for a narrow phone wraps inside its button.
    expect(screen.getByRole("button", { name: "Correct" })).toHaveClass(
      "whitespace-normal",
    );
  });

  it("puts each option on its own line when a label is longer than 14 characters", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
        trueLabel="Correct and complete"
        falseLabel="Wrong"
      />,
    );
    expect(optionRow("Correct and complete")).toHaveClass("flex-col");
  });

  it("puts each option on its own line when an option has a description", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        showRatingScores={false}
        ratingScale={[
          { value: 1, name: "Hard", description: "Would be misled" },
          { value: 2, name: "Mostly clear" },
          { value: 3, name: "Clear" },
        ]}
      />,
    );
    expect(optionRow(/^Hard/)).toHaveClass("flex-col");
    expect(screen.getByText("Would be misled")).toBeInTheDocument();
  });

  it("wraps a long rating of numbers five to a row, and keeps five or fewer on one row", () => {
    const { unmount } = render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={10}
      />,
    );
    const row = optionRow("7");
    expect(row).toHaveClass("flex-wrap");
    expect(row.firstElementChild).toHaveClass("basis-[calc(20%-6.4px)]");
    unmount();

    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={5}
      />,
    );
    expect(optionRow("3")).not.toHaveClass("flex-wrap");
    expect(optionRow("3").firstElementChild).toHaveClass("flex-1");
  });

  it("stacks more than three options shown by name alone, and keeps three in a row", () => {
    const names = ["Very poor", "Poor", "Okay", "Good", "Great"];
    const drawRating = (count: number) =>
      render(
        <EvaluatorVerdictCard
          mode="write"
          layout="phone"
          name="Eval"
          outputType="rating"
          scaleMin={1}
          scaleMax={count}
          showRatingScores={false}
          ratingScale={names
            .slice(0, count)
            .map((name, i) => ({ value: i + 1, name }))}
        />,
      );
    const { unmount } = drawRating(5);
    expect(optionRow("Very poor")).toHaveClass("flex-col");
    unmount();
    drawRating(3);
    expect(optionRow("Very poor")).not.toHaveClass("flex-col");
  });

  it("wraps a long rating with names under its scores five to a row", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={7}
        ratingScale={Array.from({ length: 7 }, (_, i) => ({
          value: i + 1,
          name: `Level ${i + 1}`,
        }))}
      />,
    );
    expect(optionRow("1 Level 1")).toHaveClass("flex-wrap");
  });

  it("shows a rating's score above its name and colours the picked one as on a computer", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="rating"
        scaleMin={1}
        scaleMax={3}
        value={3}
        ratingScale={[
          { value: 1, name: "Hard" },
          { value: 2, name: "Okay" },
          { value: 3, name: "Clear" },
        ]}
      />,
    );
    const picked = screen.getByRole("button", { name: "3 Clear" });
    expect(picked.firstElementChild).toHaveTextContent("3");
    expect(picked).toHaveClass("bg-green-600");
    expect(optionRow("3 Clear")).not.toHaveClass("flex-col");
  });

  it("picks and unpicks an answer", async () => {
    const user = setupUser();
    const onValueChange = jest.fn();
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
        value={true}
        onValueChange={onValueChange}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Wrong" }));
    expect(onValueChange).toHaveBeenLastCalledWith(false);
    await user.click(screen.getByRole("button", { name: "Correct" }));
    expect(onValueChange).toHaveBeenLastCalledWith(null);
  });

  it("outlines a missing answer in red, number included, and never outlines the next question", () => {
    const { container, rerender } = render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
        question={{ number: 2, total: 2, answered: false }}
        answerMissing
      />,
    );
    expect(container.firstElementChild).toHaveClass(
      "ring-2",
      "ring-red-500",
      "rounded-xl",
      "p-3",
    );
    expect(screen.getByLabelText("Question 2 of 2")).toHaveClass(
      "border-red-500",
      "text-red-600",
    );
    expect(screen.getByText("This question needs an answer")).toHaveClass(
      "ml-[34px]",
    );
    rerender(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
        question={{ number: 2, total: 2, answered: false }}
        isNextQuestion
      />,
    );
    expect(container.firstElementChild!.className).not.toMatch(/ring/);
  });

  it("keeps the reason box, its label and its tutorial mark, lined up with the options", () => {
    render(
      <EvaluatorVerdictCard
        mode="write"
        layout="phone"
        name="Eval"
        outputType="binary"
        value={true}
        question={{ number: 1, total: 2, answered: true }}
        variableValues={{ week: "32 weeks" }}
      />,
    );
    const box = screen.getByRole("textbox");
    expect(screen.getByText("Reasoning (optional)")).toBeInTheDocument();
    expect(box.closest("[data-tutorial='reason-box']")).not.toBeNull();
    expect(box.closest(".ml-\\[34px\\]")).not.toBeNull();
    expect(screen.getByText("32 weeks").closest(".ml-\\[34px\\]")).not.toBeNull();
  });
});
