import React from "react";
import {
  render,
  screen,
  setupUser,
  fireEvent,
  waitFor,
  within,
} from "../../../test-utils";
import {
  BenchmarkOutputsPanel,
  benchmarkLabellingKey,
  type BenchmarkModelResult,
} from "../BenchmarkOutputsPanel";

jest.mock("../../ui/SelectCheckbox", () => ({
  CheckboxMark: ({
    checked,
    disabled,
  }: {
    checked: boolean;
    disabled?: boolean;
  }) => (
    <span
      data-testid="labelling-checkbox"
      data-checked={checked}
      data-disabled={!!disabled}
    >
      checkbox
    </span>
  ),
}));

jest.mock("../../test-results/shared", () => ({
  // The real notice, so the copy a user reads is what this test asserts.
  TestCouldNotRunNotice: jest.requireActual("../../test-results/shared")
    .TestCouldNotRunNotice,
  StatusIcon: ({ status }: { status: string }) => (
    <span data-testid="status-icon">{status}</span>
  ),
  TestDetailView: (props: any) => (
    <div data-testid="test-detail-view">
      {JSON.stringify({ passed: props.passed, reasoning: props.reasoning })}
    </div>
  ),
  EmptyStateView: ({ message }: { message: string }) => <div>{message}</div>,
  EvaluationCriteriaPanel: (props: any) => (
    <div data-testid="eval-criteria-panel" data-passed={String(props.passed)}>
      {props.testName}
    </div>
  ),
  ResizeHandle: ({ label }: { label: string }) => (
    <div data-testid="resize-handle" aria-label={label} />
  ),
  isTypingTarget: jest.fn(() => false),
  scrollRowByPage: jest.fn(),
}));

jest.mock("../../human-labelling/AddRunToLabellingTaskDialog", () => ({
  isLabellingEligibleRaw: jest.fn(() => true),
}));

import { isLabellingEligibleRaw } from "../../human-labelling/AddRunToLabellingTaskDialog";

const mockIsLabellingEligibleRaw = isLabellingEligibleRaw as jest.Mock;

beforeEach(() => {
  mockIsLabellingEligibleRaw.mockReset();
  mockIsLabellingEligibleRaw.mockReturnValue(true);
});

function makeModel(overrides: Partial<BenchmarkModelResult>): BenchmarkModelResult {
  return {
    model: "model-a",
    success: true,
    message: "",
    total_tests: null,
    passed: null,
    failed: null,
    test_results: null,
    ...overrides,
  };
}

// Model A: 1 passed, 1 failed, 1 errored
const modelA = makeModel({
  model: "model-a",
  success: true,
  total_tests: 3,
  passed: 1,
  failed: 2, // includes the one that produced no answer, per API convention
  test_results: [
    { name: "Alpha Passed", passed: true, reasoning: "good" },
    { name: "Alpha Failed", passed: false, reasoning: "bad" },
    { name: "Alpha Errored", passed: false, unanswered: true, reasoning: "boom" },
  ],
});

// Model B: 1 running (passed === null), 1 passed
const modelB = makeModel({
  model: "model-b",
  success: null,
  total_tests: 2,
  passed: 1,
  failed: 0,
  test_results: [
    { name: "Beta Passed", passed: true, reasoning: "great" },
    { name: "Beta Running", passed: null },
  ],
});

const twoModels: BenchmarkModelResult[] = [modelA, modelB];

const expandedAll = new Set(["model-a", "model-b"]);

describe("benchmarkLabellingKey", () => {
  it("builds a model:index key", () => {
    expect(benchmarkLabellingKey("gpt-4", 2)).toBe("gpt-4:2");
    expect(benchmarkLabellingKey("", 0)).toBe(":0");
  });
});

describe("BenchmarkOutputsPanel", () => {
  it("renders 'Waiting for results...' when modelResults is empty", () => {
    render(
      <BenchmarkOutputsPanel
        modelResults={[]}
        expandedModels={new Set()}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.getByText("Waiting for results...")).toBeInTheDocument();
    expect(screen.getByText("Select a test to view details")).toBeInTheDocument();
  });

  describe("a run someone stopped", () => {
    it("names the tests it never got to instead of leaving them spinning", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runStopped
        />,
      );
      const icons = screen.getAllByTestId("status-icon").map((n) => n.textContent);
      // "Beta Running" has no verdict, so on a stopped run it never ran.
      expect(icons).toContain("queued");
      expect(icons).not.toContain("running");
    });

    it("says how far a model got instead of counting it as still working", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runStopped
        />,
      );
      expect(screen.getByText("Stopped after 1 of 2")).toBeInTheDocument();
      expect(screen.queryByText(/of 2 done/)).not.toBeInTheDocument();
    });

    it("names the tests of a model the run never reached", () => {
      const untried = makeModel({
        model: "model-c",
        success: null,
        total_tests: 2,
        test_results: null,
      });
      render(
        <BenchmarkOutputsPanel
          modelResults={[untried]}
          expandedModels={new Set(["model-c"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          testNames={["First test", "Second test"]}
          runStopped
        />,
      );
      expect(screen.getByText("First test")).toBeInTheDocument();
      expect(screen.getByText("Second test")).toBeInTheDocument();
      expect(
        screen.getAllByTestId("status-icon").every((n) => n.textContent === "queued"),
      ).toBe(true);
    });

    it("says a model was never tried when it has no results at all", () => {
      const untried = makeModel({
        model: "model-c",
        success: null,
        total_tests: null,
        test_results: null,
      });
      render(
        <BenchmarkOutputsPanel
          modelResults={[untried]}
          expandedModels={new Set(["model-c"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runStopped
        />,
      );
      expect(
        screen.getByText("The run was stopped before this model was tried."),
      ).toBeInTheDocument();
    });

    it("says a test was not run when it is opened", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          selectedTest={{ model: "model-b", testIndex: 1 }}
          onToggleModel={jest.fn()}
          onSelectTest={jest.fn()}
          runStopped
        />,
      );
      expect(
        screen.getByText(
          "This test was not run. The run was stopped before it got here.",
        ),
      ).toBeInTheDocument();
    });
  });

  describe("a run that failed part way", () => {
    it("names the tests it never reached instead of leaving them spinning", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runFailed
        />,
      );
      const icons = screen.getAllByTestId("status-icon").map((n) => n.textContent);
      expect(icons).toContain("queued");
      expect(icons).not.toContain("running");
    });

    it("says how far a model got before the run failed", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runFailed
        />,
      );
      expect(screen.getByText("Failed after 1 of 2")).toBeInTheDocument();
      expect(screen.queryByText(/Stopped after/)).not.toBeInTheDocument();
    });

    it("says the evaluation failed before it reached an opened test", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          selectedTest={{ model: "model-b", testIndex: 1 }}
          onToggleModel={jest.fn()}
          onSelectTest={jest.fn()}
          runFailed
        />,
      );
      expect(
        screen.getByText(
          "This test was not run. The evaluation failed before it got here.",
        ),
      ).toBeInTheDocument();
      expect(
        screen.queryByText(/The run was stopped before it got here/),
      ).not.toBeInTheDocument();
    });
  });

  describe("a comparison that has ended", () => {
    it("reads a test with no verdict as never run instead of leaving it spinning", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runOver
        />,
      );
      const icons = screen.getAllByTestId("status-icon").map((n) => n.textContent);
      expect(icons).toEqual(["passed", "queued"]);
    });

    it("says the run ended with no result for the test that is open", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          selectedTest={{ model: "model-b", testIndex: 1 }}
          onToggleModel={jest.fn()}
          onSelectTest={jest.fn()}
          runOver
          showRunningSpinner
        />,
      );
      expect(
        screen.getByText(
          "This test was not run. The run ended without a result for it.",
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText("Running test...")).not.toBeInTheDocument();
    });

    it("keeps the spinner while the run is still going", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          selectedTest={{ model: "model-b", testIndex: 1 }}
          onToggleModel={jest.fn()}
          onSelectTest={jest.fn()}
          showRunningSpinner
        />,
      );
      expect(screen.getByText("Running test...")).toBeInTheDocument();
    });

    it("does not call a model still working when the run is over", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[modelB]}
          expandedModels={new Set(["model-b"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runOver
        />,
      );
      expect(screen.getByText("1 of 2 ran")).toBeInTheDocument();
      expect(screen.queryByText(/of 2 done/)).not.toBeInTheDocument();
    });
  });

  describe("a model that could not be run", () => {
    const brokenModel = makeModel({
      model: "model-e",
      success: false,
      message: "openrouter: model not available",
      total_tests: 2,
      passed: 0,
      failed: 0,
      test_results: null,
    });

    it("says so instead of showing it as finished with nothing", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[brokenModel]}
          expandedModels={new Set(["model-e"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runOver
        />,
      );
      expect(screen.getByText("Could not be run")).toBeInTheDocument();
      expect(screen.queryByText("0 passed")).not.toBeInTheDocument();
      expect(screen.queryByText("0 failed")).not.toBeInTheDocument();
    });

    it("shows the reason it carries", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[brokenModel]}
          expandedModels={new Set(["model-e"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runOver
        />,
      );
      expect(
        screen.getByText("This model could not be run."),
      ).toBeInTheDocument();
      expect(
        screen.getByText("openrouter: model not available"),
      ).toBeInTheDocument();
      expect(screen.queryByText("No test results")).not.toBeInTheDocument();
    });

    // A model can be marked as failed and still have produced rows. Those rows
    // are real results, so the header reads like any other model's.
    describe("but which did produce results", () => {
      const partlyRan = makeModel({
        model: "model-g",
        success: false,
        message: "openrouter: rate limited",
        total_tests: 2,
        passed: 1,
        failed: 1,
        test_results: [
          { name: "Gamma Passed", passed: true, reasoning: "good" },
          { name: "Gamma Failed", passed: false, reasoning: "bad" },
        ],
      });

      it("keeps its counts instead of saying it could not be run", () => {
        render(
          <BenchmarkOutputsPanel
            modelResults={[partlyRan]}
            expandedModels={new Set(["model-g"])}
            onToggleModel={jest.fn()}
            selectedTest={null}
            onSelectTest={jest.fn()}
            runOver
          />,
        );
        expect(screen.queryByText("Could not be run")).not.toBeInTheDocument();
        expect(screen.getByText("1 passed")).toBeInTheDocument();
        expect(screen.getByText("1 failed")).toBeInTheDocument();
        expect(screen.getByText("Gamma Passed")).toBeInTheDocument();
        expect(
          screen.queryByText("This model could not be run."),
        ).not.toBeInTheDocument();
      });
    });

    it("says it could not be run even with no reason recorded", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[
            makeModel({ model: "model-f", success: false, message: "" }),
          ]}
          expandedModels={new Set(["model-f"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          runOver
        />,
      );
      expect(
        screen.getByText("This model could not be run."),
      ).toBeInTheDocument();
    });
  });

  it("reads the backend's own not-run flag even when the run says nothing about stopping", () => {
    const flagged = makeModel({
      model: "model-d",
      success: true,
      total_tests: 2,
      passed: 1,
      failed: 0,
      test_results: [
        { name: "Delta Passed", passed: true, reasoning: "great" },
        { name: "Delta Skipped", passed: null, not_run: true },
      ],
    });
    render(
      <BenchmarkOutputsPanel
        modelResults={[flagged]}
        expandedModels={new Set(["model-d"])}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    const icons = screen.getAllByTestId("status-icon").map((n) => n.textContent);
    expect(icons).toEqual(["passed", "queued"]);
  });

  // While a test's answer is still being read there is nothing to say about
  // its evaluators yet, so the evaluators column stays away and the one
  // spinner in the middle covers the whole area.
  it("hides the evaluators panel while the test is being read", () => {
    const loadingModel = makeModel({
      model: "model-a",
      success: true,
      total_tests: 1,
      passed: 1,
      failed: 0,
      test_results: [
        { name: "Alpha Passed", passed: true, reasoning: "good", loading: true },
      ],
    });
    const { rerender } = render(
      <BenchmarkOutputsPanel
        modelResults={[loadingModel]}
        expandedModels={new Set(["model-a"])}
        selectedTest={{ model: "model-a", testIndex: 0 }}
        onToggleModel={jest.fn()}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.queryByTestId("eval-criteria-panel")).not.toBeInTheDocument();

    rerender(
      <BenchmarkOutputsPanel
        modelResults={[
          makeModel({
            model: "model-a",
            success: true,
            total_tests: 1,
            passed: 1,
            failed: 0,
            test_results: [
              { name: "Alpha Passed", passed: true, reasoning: "good" },
            ],
          }),
        ]}
        expandedModels={new Set(["model-a"])}
        selectedTest={{ model: "model-a", testIndex: 0 }}
        onToggleModel={jest.fn()}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.getByTestId("eval-criteria-panel")).toBeInTheDocument();
  });

  it("renders model sections collapsed by default (no rows) and expands on toggle", async () => {
    const user = setupUser();
    const onToggleModel = jest.fn();
    render(
      <BenchmarkOutputsPanel
        modelResults={twoModels}
        expandedModels={new Set()}
        onToggleModel={onToggleModel}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.queryByText("Alpha Passed")).not.toBeInTheDocument();
    await user.click(screen.getByText("model-a"));
    expect(onToggleModel).toHaveBeenCalledWith("model-a");
  });

  it("shows rows when a model is expanded, with per-model status counts", () => {
    render(
      <BenchmarkOutputsPanel
        modelResults={twoModels}
        expandedModels={expandedAll}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.getByText("Alpha Passed")).toBeInTheDocument();
    expect(screen.getByText("Alpha Failed")).toBeInTheDocument();
    expect(screen.getByText("Alpha Errored")).toBeInTheDocument();
    // header counts: passedCount=1, erroredCount=1, failedCount = max(2-1,0)=1
    // Model A has finished; model B is still going and shows its live count too.
    expect(screen.getAllByText("1 passed")).toHaveLength(2);
    // there may be multiple "1 failed" (model-a) - assert at least one exists
    expect(screen.getAllByText("1 failed").length).toBeGreaterThan(0);
    expect(screen.getByText("1 not run")).toBeInTheDocument();
  });

  it("model B is processing (success===null): shows spinner, no pass/fail counts in header, and running placeholder icon for the running row when showRunningSpinner", () => {
    render(
      <BenchmarkOutputsPanel
        modelResults={twoModels}
        expandedModels={expandedAll}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
        showRunningSpinner
      />,
    );
    expect(screen.getByText("Beta Passed")).toBeInTheDocument();
    expect(screen.getByText("Beta Running")).toBeInTheDocument();
    const statusIcons = screen.getAllByTestId("status-icon");
    const statuses = statusIcons.map((el) => el.textContent);
    expect(statuses).toContain("running");
    expect(statuses).toContain("passed");
    expect(statuses).toContain("failed");
    expect(statuses).toContain("error");
  });

  it("counts finished tests per running model in the header and drops the count once the model is done", () => {
    const { rerender } = render(
      <BenchmarkOutputsPanel
        modelResults={twoModels}
        expandedModels={new Set()}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    // model-b: 1 of its 2 rows has a verdict, the other is still running.
    expect(screen.getByText("1 of 2 done")).toBeInTheDocument();

    // A model that has not returned any row yet still shows its total.
    rerender(
      <BenchmarkOutputsPanel
        modelResults={[
          makeModel({ model: "model-c", success: null, total_tests: 4, test_results: null }),
        ]}
        expandedModels={new Set()}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.getByText("0 of 4 done")).toBeInTheDocument();

    // Finished model: counts replace the progress line.
    rerender(
      <BenchmarkOutputsPanel
        modelResults={[modelA]}
        expandedModels={new Set()}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.queryByText(/of 3 done/)).not.toBeInTheDocument();
    expect(screen.getByText("1 passed")).toBeInTheDocument();
  });

  it("falls back to the placeholder test names for the total while a model is running", () => {
    render(
      <BenchmarkOutputsPanel
        modelResults={[
          makeModel({ model: "model-d", success: null, total_tests: null, test_results: null }),
        ]}
        expandedModels={new Set()}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
        testNames={["One", "Two", "Three"]}
      />,
    );
    expect(screen.getByText("0 of 3 done")).toBeInTheDocument();
  });

  it("counts against the number of rows shown when more results arrive than the reported total", () => {
    render(
      <BenchmarkOutputsPanel
        modelResults={[
          makeModel({
            model: "model-e",
            success: null,
            total_tests: 2,
            test_results: [
              { name: "One", passed: true },
              { name: "Two", passed: false },
              { name: "Three", passed: null },
            ],
          }),
        ]}
        expandedModels={new Set()}
        onToggleModel={jest.fn()}
        selectedTest={null}
        onSelectTest={jest.fn()}
      />,
    );
    expect(screen.getByText("2 of 3 done")).toBeInTheDocument();
  });

  describe("benchmarkTestStatus / StatusIcon mapping via rendering", () => {
    it("maps error > running(passed null) > passed/failed correctly", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      // Alpha Errored is passed:false AND unanswered -> "error", not "failed"
      const erroredRowButton = screen.getByText("Alpha Errored").closest("button")!;
      const icon = within(erroredRowButton).getByTestId("status-icon");
      expect(icon).toHaveTextContent("error");
    });
  });

  describe("benchmarkTestName fallbacks", () => {
    it("prefers tr.name, then test_case.name, then testNames[index], then 'Test N'", () => {
      const models: BenchmarkModelResult[] = [
        makeModel({
          model: "m1",
          test_results: [
            { name: "Named Test", passed: true },
            { passed: true, test_case: { name: "Case Name" } as any },
            { passed: true },
            { passed: true },
          ],
          total_tests: 4,
        }),
      ];
      render(
        <BenchmarkOutputsPanel
          modelResults={models}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          testNames={["ignored", "ignored2", "Placeholder Name"]}
        />,
      );
      expect(screen.getByText("Named Test")).toBeInTheDocument();
      expect(screen.getByText("Case Name")).toBeInTheDocument();
      expect(screen.getByText("Placeholder Name")).toBeInTheDocument();
      expect(screen.getByText("Test 4")).toBeInTheDocument();
    });
  });

  describe("status filter pills", () => {
    it("does not show pills when fewer than two distinct statuses are present", () => {
      const onlyPassed: BenchmarkModelResult[] = [
        makeModel({
          model: "m1",
          test_results: [{ name: "P1", passed: true }, { name: "P2", passed: true }],
          total_tests: 2,
          passed: 2,
          failed: 0,
        }),
      ];
      render(
        <BenchmarkOutputsPanel
          modelResults={onlyPassed}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.queryByText("Passed")).not.toBeInTheDocument();
      expect(screen.queryByText("Failed")).not.toBeInTheDocument();
      expect(screen.queryByText("Not run")).not.toBeInTheDocument();
    });

    it("shows pills when >=2 distinct statuses present, and clicking filters rows + toggles off on second click", async () => {
      const user = setupUser();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      const passedPill = screen.getByText("Passed");
      const failedPill = screen.getByText("Failed");
      const erroredPill = screen.getByText("Not run");
      expect(passedPill).toBeInTheDocument();
      expect(failedPill).toBeInTheDocument();
      expect(erroredPill).toBeInTheDocument();

      await user.click(failedPill);
      expect(screen.getByText("Alpha Failed")).toBeInTheDocument();
      expect(screen.queryByText("Alpha Passed")).not.toBeInTheDocument();
      expect(screen.queryByText("Alpha Errored")).not.toBeInTheDocument();
      expect(screen.queryByText("Beta Passed")).not.toBeInTheDocument();

      // click again resets to all
      await user.click(failedPill);
      expect(screen.getByText("Alpha Passed")).toBeInTheDocument();
      expect(screen.getByText("Alpha Errored")).toBeInTheDocument();
    });

    it("filters to errored only, and header only shows the active-filter count", async () => {
      const user = setupUser();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      await user.click(screen.getByText("Not run"));
      expect(screen.getByText("Alpha Errored")).toBeInTheDocument();
      expect(screen.queryByText("Alpha Passed")).not.toBeInTheDocument();
      expect(screen.queryByText("Alpha Failed")).not.toBeInTheDocument();
      // header: only errored count should show for model-a (passed/failed hidden)
      expect(screen.queryByText("1 passed")).not.toBeInTheDocument();
      expect(screen.getByText("1 not run")).toBeInTheDocument();
    });
  
    it("leaves out a model with no tests in the filtered status", async () => {
      const user = setupUser();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.getByText("model-b")).toBeInTheDocument();

      // model-b has nothing failed, so the whole model goes rather than
      // showing a header that reads "0 failed" over an empty list.
      await user.click(screen.getByText("Failed"));
      expect(screen.getByText("model-a")).toBeInTheDocument();
      expect(screen.queryByText("model-b")).not.toBeInTheDocument();
      expect(screen.queryByText("0 failed")).not.toBeInTheDocument();
    });
  });

  describe("search filter", () => {
    it("filters flattened rows by test name (case-insensitive)", async () => {
      const user = setupUser();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      const search = screen.getByPlaceholderText("Search tests");
      await user.type(search, "beta passed");
      expect(screen.getByText("Beta Passed")).toBeInTheDocument();
      expect(screen.queryByText("Alpha Passed")).not.toBeInTheDocument();
      expect(screen.queryByText("Beta Running")).not.toBeInTheDocument();
    });

    it("says nothing matched, and lists no models, when the search finds nothing", async () => {
      const user = setupUser();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      await user.type(screen.getByPlaceholderText("Search tests"), "nothing here");
      expect(
        screen.getByText((content) => content.includes("No tests match")),
      ).toBeInTheDocument();
      expect(screen.queryByText("model-a")).not.toBeInTheDocument();
      expect(screen.queryByText("model-b")).not.toBeInTheDocument();
      expect(screen.queryByText("Waiting for results...")).not.toBeInTheDocument();
    });
  });

  describe("auto-reset of statusFilter effect", () => {
    it("resets to 'all' when the active filter's status count drops to zero after a rerender", async () => {
      const user = setupUser();
      const { rerender } = render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      await user.click(screen.getByText("Not run"));
      expect(screen.queryByText("Alpha Passed")).not.toBeInTheDocument();

      // Rerender with modelResults that has no errored tests anymore, but still >=2 statuses (passed/failed)
      const noErrors: BenchmarkModelResult[] = [
        makeModel({
          model: "model-a",
          test_results: [
            { name: "Alpha Passed", passed: true },
            { name: "Alpha Failed", passed: false },
          ],
          total_tests: 2,
          passed: 1,
          failed: 1,
        }),
        modelB,
      ];
      rerender(
        <BenchmarkOutputsPanel
          modelResults={noErrors}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      // filter should have reset to "all" -> both passed and failed rows visible again
      expect(screen.getByText("Alpha Passed")).toBeInTheDocument();
      expect(screen.getByText("Alpha Failed")).toBeInTheDocument();
    });
  });

  describe("bulk expand/collapse", () => {
    it("shows 'Expand all' when not all expanded and 'Collapse all' when all expanded; uses onSetExpandedModels when provided", async () => {
      const user = setupUser();
      const onSetExpandedModels = jest.fn();
      const { rerender } = render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={new Set()}
          onToggleModel={jest.fn()}
          onSetExpandedModels={onSetExpandedModels}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      const expandAllBtn = screen.getByText("Expand all");
      await user.click(expandAllBtn);
      expect(onSetExpandedModels).toHaveBeenCalledWith(new Set(["model-a", "model-b"]));

      rerender(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          onSetExpandedModels={onSetExpandedModels}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      const collapseAllBtn = screen.getByText("Collapse all");
      await user.click(collapseAllBtn);
      expect(onSetExpandedModels).toHaveBeenCalledWith(new Set());
    });

    it("expands only the models the filter leaves on screen", async () => {
      const user = setupUser();
      const onSetExpandedModels = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={new Set()}
          onToggleModel={jest.fn()}
          onSetExpandedModels={onSetExpandedModels}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      await user.click(screen.getByText("Failed"));
      // model-b has nothing failed and is off the list, so expanding every
      // model on screen must not quietly expand it too.
      await user.click(screen.getByText("Expand all"));
      expect(onSetExpandedModels).toHaveBeenCalledWith(new Set(["model-a"]));
    });

    it("falls back to onToggleModel per model needing a flip when onSetExpandedModels is not provided", async () => {
      const user = setupUser();
      const onToggleModel = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={new Set(["model-a"])}
          onToggleModel={onToggleModel}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      // Not all expanded -> "Expand all"; only model-b needs toggling.
      const expandAllBtn = screen.getByText("Expand all");
      await user.click(expandAllBtn);
      expect(onToggleModel).toHaveBeenCalledWith("model-b");
      expect(onToggleModel).not.toHaveBeenCalledWith("model-a");
    });

    it("collapse-all fallback toggles every model when onSetExpandedModels is absent", async () => {
      const user = setupUser();
      const onToggleModel = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={onToggleModel}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      const collapseAllBtn = screen.getByText("Collapse all");
      await user.click(collapseAllBtn);
      expect(onToggleModel).toHaveBeenCalledWith("model-a");
      expect(onToggleModel).toHaveBeenCalledWith("model-b");
    });

    it("keeps the expand and filter controls while the comparison is still going", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={new Set()}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          showRunningSpinner
        />,
      );
      expect(screen.getByText("Expand all")).toBeInTheDocument();
      expect(screen.getByText("Passed")).toBeInTheDocument();
      expect(screen.getByText("Failed")).toBeInTheDocument();
    });
  });

  describe("bulk select-all for labelling", () => {
    it("global select-all calls onLabellingBulkToggle with all visible labelling keys and label switches to Deselect all", async () => {
      const user = setupUser();
      const onLabellingBulkToggle = jest.fn();
      const { rerender } = render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
          onLabellingBulkToggle={onLabellingBulkToggle}
        />,
      );
      const selectAllButtons = screen.getAllByText("Select all");
      await user.click(selectAllButtons[0]);
      expect(onLabellingBulkToggle).toHaveBeenCalledWith([
        "model-a:0",
        "model-a:1",
        "model-a:2",
        "model-b:0",
        "model-b:1",
      ]);

      rerender(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
          onLabellingBulkToggle={onLabellingBulkToggle}
          labellingSelection={
            new Set([
              "model-a:0",
              "model-a:1",
              "model-a:2",
              "model-b:0",
              "model-b:1",
            ])
          }
        />,
      );
      expect(screen.getAllByText("Deselect all").length).toBeGreaterThan(0);
    });

    it("does not show bulk select-all when onLabellingBulkToggle is not provided", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
        />,
      );
      expect(screen.queryByText("Select all")).not.toBeInTheDocument();
    });
  });

  describe("per-model select-all in ModelSection header", () => {
    it("clicking the model header checkbox button calls onLabellingBulkToggle scoped to that model's keys", async () => {
      const user = setupUser();
      const onLabellingBulkToggle = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
          onLabellingBulkToggle={onLabellingBulkToggle}
        />,
      );
      const modelATitleBtn = screen.getByRole("button", {
        name: "Select all model-a tests",
      });
      await user.click(modelATitleBtn);
      expect(onLabellingBulkToggle).toHaveBeenCalledWith([
        "model-a:0",
        "model-a:1",
        "model-a:2",
      ]);
    });

    it("shows the model's select-all words on hover, not in the browser's own hover text", async () => {
      const user = setupUser();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
          onLabellingBulkToggle={jest.fn()}
        />,
      );
      const button = screen.getByRole("button", {
        name: "Select all model-a tests",
      });
      expect(button).not.toHaveAttribute("title");
      await user.hover(button);
      await waitFor(() =>
        expect(
          screen.getAllByText("Select all model-a tests").length,
        ).toBeGreaterThan(0),
      );
    });

    it("the hover switches to 'Deselect all <model> tests' once all of that model's keys are selected", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
          onLabellingBulkToggle={jest.fn()}
          labellingSelection={new Set(["model-a:0", "model-a:1", "model-a:2"])}
        />,
      );
      expect(
        screen.getByRole("button", { name: "Deselect all model-a tests" }),
      ).toBeInTheDocument();
    });

    // Select all reads each row's status the same way the rows on screen do,
    // so a run that has ended never ticks a different set from the one shown.
    it("reads the rows of a finished run the same way the rows on screen do", async () => {
      const user = setupUser();
      const onLabellingBulkToggle = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={[
            makeModel({
              model: "model-h",
              success: true,
              total_tests: 2,
              passed: 1,
              failed: 0,
              test_results: [
                { name: "Delta Passed", passed: true },
                { name: "Delta No Verdict", passed: null },
              ],
            }),
          ]}
          expandedModels={new Set(["model-h"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
          onLabellingBulkToggle={onLabellingBulkToggle}
          runOver
        />,
      );
      await user.click(
        screen.getByRole("button", { name: "Select all model-h tests" }),
      );
      expect(onLabellingBulkToggle).toHaveBeenCalledWith([
        "model-h:0",
        "model-h:1",
      ]);
    });
  });

  describe("per-row labelling checkbox", () => {
    it("calls onToggleLabellingSelection with the row's labelling key on click", async () => {
      const user = setupUser();
      const onToggleLabellingSelection = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={onToggleLabellingSelection}
        />,
      );
      const row = screen.getByText("Alpha Passed").closest("div")!.parentElement!;
      const checkboxButton = within(row).getAllByRole("button")[0];
      await user.click(checkboxButton);
      expect(onToggleLabellingSelection).toHaveBeenCalledWith("model-a:0");
    });

    it("gives a tool-call row no checkbox at all, since it could never be submitted", () => {
      mockIsLabellingEligibleRaw.mockReturnValue(false);
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
        />,
      );
      expect(screen.queryAllByTestId("labelling-checkbox")).toHaveLength(0);
    });

    it("names the row's checkbox 'Select for labelling' when eligible", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          onToggleLabellingSelection={jest.fn()}
        />,
      );
      const row = screen.getByText("Alpha Passed").closest("div")!.parentElement!;
      const checkboxButton = within(row).getAllByRole("button")[0];
      expect(checkboxButton).toHaveAttribute(
        "aria-label",
        "Select for labelling",
      );
      expect(checkboxButton).not.toHaveAttribute("title");
    });

    it("does not render labelling checkboxes when onToggleLabellingSelection is absent", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.queryAllByTestId("labelling-checkbox")).toHaveLength(0);
    });
  });

  describe("row selection", () => {
    it("calls onSelectTest with the model and test index when a row is clicked", async () => {
      const user = setupUser();
      const onSelectTest = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={onSelectTest}
        />,
      );
      await user.click(screen.getByText("Alpha Failed"));
      expect(onSelectTest).toHaveBeenCalledWith("model-a", 1);
    });
  });

  describe("pager: orderedTests / onNavChange / goPrev / goNext / selectAndReveal", () => {
    it("reports currentIndex/total over the full flattened order and navigates within an expanded model", () => {
      const onSelectTest = jest.fn();
      const onNavChange = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 1 }}
          onSelectTest={onSelectTest}
          onNavChange={onNavChange}
        />,
      );
      expect(onNavChange).toHaveBeenCalled();
      const lastCall = onNavChange.mock.calls[onNavChange.mock.calls.length - 1][0];
      // order: a:0, a:1, a:2, b:0, b:1 -> selected a:1 -> index 1
      expect(lastCall.currentIndex).toBe(1);
      expect(lastCall.total).toBe(5);

      lastCall.goNext();
      expect(onSelectTest).toHaveBeenCalledWith("model-a", 2);

      lastCall.goPrev();
      expect(onSelectTest).toHaveBeenCalledWith("model-a", 0);
    });

    it("selectAndReveal expands the target model via onSetExpandedModels when stepping across model boundaries", () => {
      const onSelectTest = jest.fn();
      const onNavChange = jest.fn();
      const onSetExpandedModels = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={new Set(["model-a"])}
          onToggleModel={jest.fn()}
          onSetExpandedModels={onSetExpandedModels}
          selectedTest={{ model: "model-a", testIndex: 2 }}
          onSelectTest={onSelectTest}
          onNavChange={onNavChange}
        />,
      );
      const lastCall = onNavChange.mock.calls[onNavChange.mock.calls.length - 1][0];
      // a:2 -> next is b:0, model-b not expanded
      lastCall.goNext();
      expect(onSetExpandedModels).toHaveBeenCalledWith(
        new Set(["model-a", "model-b"]),
      );
      expect(onSelectTest).toHaveBeenCalledWith("model-b", 0);
    });

    it("selectAndReveal falls back to onToggleModel when onSetExpandedModels is not provided", () => {
      const onSelectTest = jest.fn();
      const onNavChange = jest.fn();
      const onToggleModel = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={new Set(["model-a"])}
          onToggleModel={onToggleModel}
          selectedTest={{ model: "model-a", testIndex: 2 }}
          onSelectTest={onSelectTest}
          onNavChange={onNavChange}
        />,
      );
      const lastCall = onNavChange.mock.calls[onNavChange.mock.calls.length - 1][0];
      lastCall.goNext();
      expect(onToggleModel).toHaveBeenCalledWith("model-b");
      expect(onSelectTest).toHaveBeenCalledWith("model-b", 0);
    });

    it("goPrev/goNext are no-ops at the boundaries", () => {
      const onSelectTest = jest.fn();
      const onNavChange = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-b", testIndex: 1 }}
          onSelectTest={onSelectTest}
          onNavChange={onNavChange}
        />,
      );
      const lastCall = onNavChange.mock.calls[onNavChange.mock.calls.length - 1][0];
      expect(lastCall.currentIndex).toBe(4);
      lastCall.goNext();
      expect(onSelectTest).not.toHaveBeenCalled();
    });

    it("goPrev/goNext in the reported nav are no-ops when nothing is selected", () => {
      const onSelectTest = jest.fn();
      const onNavChange = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={onSelectTest}
          onNavChange={onNavChange}
        />,
      );
      const lastCall = onNavChange.mock.calls[onNavChange.mock.calls.length - 1][0];
      expect(lastCall.currentIndex).toBe(-1);
      lastCall.goPrev();
      lastCall.goNext();
      expect(onSelectTest).not.toHaveBeenCalled();
    });

    it("does not throw when onNavChange is not provided", () => {
      expect(() =>
        render(
          <BenchmarkOutputsPanel
            modelResults={twoModels}
            expandedModels={expandedAll}
            onToggleModel={jest.fn()}
            selectedTest={{ model: "model-a", testIndex: 0 }}
            onSelectTest={jest.fn()}
          />,
        ),
      ).not.toThrow();
    });

    it("respects filter+search in the ordered pager", async () => {
      const user = setupUser();
      const onSelectTest = jest.fn();
      const onNavChange = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={onSelectTest}
          onNavChange={onNavChange}
        />,
      );
      await user.click(screen.getByText("Passed"));
      const lastCall = onNavChange.mock.calls[onNavChange.mock.calls.length - 1][0];
      // filtered order: a:0 (passed), b:0 (passed) -> total 2, currentIndex 0
      expect(lastCall.total).toBe(2);
      expect(lastCall.currentIndex).toBe(0);
      lastCall.goNext();
      expect(onSelectTest).toHaveBeenCalledWith("model-b", 0);
    });
  });

  describe("keyboard navigation", () => {
    it("ArrowDown/ArrowUp trigger goNextTest/goPrevTest via onSelectTest", () => {
      const onSelectTest = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={onSelectTest}
        />,
      );
      fireEvent.keyDown(window, { key: "ArrowDown" });
      expect(onSelectTest).toHaveBeenCalledWith("model-a", 1);
      expect(onSelectTest).toHaveBeenCalledTimes(1);
    });

    it("ArrowUp is a no-op at the first item", () => {
      const onSelectTest = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={onSelectTest}
        />,
      );
      fireEvent.keyDown(window, { key: "ArrowUp" });
      expect(onSelectTest).not.toHaveBeenCalled();
    });

    it("is ignored when a modifier key is held", () => {
      const onSelectTest = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={onSelectTest}
        />,
      );
      fireEvent.keyDown(window, { key: "ArrowDown", metaKey: true });
      expect(onSelectTest).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: "ArrowDown", ctrlKey: true });
      expect(onSelectTest).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: "ArrowDown", altKey: true });
      expect(onSelectTest).not.toHaveBeenCalled();
    });

    it("does not register a keydown listener / act when nothing is selected", () => {
      const onSelectTest = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={onSelectTest}
        />,
      );
      fireEvent.keyDown(window, { key: "ArrowDown" });
      expect(onSelectTest).not.toHaveBeenCalled();
    });
  });

  describe("a model still running", () => {
    const running = makeModel({
      model: "m1",
      success: null,
      total_tests: 5,
      passed: null,
      failed: null,
      test_results: [
        { name: "One", passed: true },
        { name: "Two", passed: false, reasoning: "bad" },
        { name: "Three", passed: true },
        { name: "Four", passed: false, unanswered: true, reasoning: "boom" },
        { name: "Five", passed: null },
      ],
    });

    it("splits what has finished into passed, failed and not run beside the progress", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[running]}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          showRunningSpinner
        />,
      );
      expect(screen.getByText("2 passed")).toBeInTheDocument();
      expect(screen.getByText("1 failed")).toBeInTheDocument();
      expect(screen.getByText("1 not run")).toBeInTheDocument();
      expect(screen.getByText("4 of 5 done")).toBeInTheDocument();
    });

    it("shows only the progress until the first test has finished", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={[
            makeModel({
              model: "m1",
              success: null,
              total_tests: 3,
              test_results: [{ name: "One", passed: null }],
            }),
          ]}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          showRunningSpinner
        />,
      );
      expect(screen.getByText("0 of 3 done")).toBeInTheDocument();
      expect(screen.queryByText("0 passed")).not.toBeInTheDocument();
      expect(screen.queryByText("0 failed")).not.toBeInTheDocument();
    });

    it("narrows the live counts to the chosen filter", async () => {
      const user = setupUser();
      render(
        <BenchmarkOutputsPanel
          modelResults={[running]}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          showRunningSpinner
        />,
      );
      await user.click(screen.getByText("Failed"));
      expect(screen.getByText("1 failed")).toBeInTheDocument();
      expect(screen.queryByText("2 passed")).not.toBeInTheDocument();
      expect(screen.queryByText("1 not run")).not.toBeInTheDocument();
      expect(screen.getByText("4 of 5 done")).toBeInTheDocument();
    });
  });

  describe("running placeholder rows", () => {
    it("shows placeholder rows for indices without results when showRunningSpinner is true", () => {
      const running: BenchmarkModelResult[] = [
        makeModel({
          model: "m1",
          success: null,
          total_tests: 3,
          test_results: [{ name: "First", passed: true }],
        }),
      ];
      render(
        <BenchmarkOutputsPanel
          modelResults={running}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          showRunningSpinner
          testNames={["First", "Second", "Third"]}
        />,
      );
      expect(screen.getByText("First")).toBeInTheDocument();
      expect(screen.getByText("Second")).toBeInTheDocument();
      expect(screen.getByText("Third")).toBeInTheDocument();
    });

    it("skips placeholder rows for indices without results when showRunningSpinner is false", () => {
      const running: BenchmarkModelResult[] = [
        makeModel({
          model: "m1",
          success: null,
          total_tests: 3,
          test_results: [{ name: "First", passed: true }],
        }),
      ];
      render(
        <BenchmarkOutputsPanel
          modelResults={running}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
          showRunningSpinner={false}
          testNames={["First", "Second", "Third"]}
        />,
      );
      expect(screen.getByText("First")).toBeInTheDocument();
      expect(screen.queryByText("Second")).not.toBeInTheDocument();
      expect(screen.queryByText("Third")).not.toBeInTheDocument();
    });

    it("shows 'Processing...' when expectedCount is 0 and the model is still processing, 'No test results' otherwise", () => {
      const emptyProcessing: BenchmarkModelResult[] = [
        makeModel({ model: "m1", success: null, total_tests: 0, test_results: [] }),
      ];
      const { rerender } = render(
        <BenchmarkOutputsPanel
          modelResults={emptyProcessing}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.getByText("Processing...")).toBeInTheDocument();

      const emptyDone: BenchmarkModelResult[] = [
        makeModel({ model: "m1", success: true, total_tests: 0, test_results: [] }),
      ];
      rerender(
        <BenchmarkOutputsPanel
          modelResults={emptyDone}
          expandedModels={new Set(["m1"])}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.getByText("No test results")).toBeInTheDocument();
    });
  });

  describe("middle pane detail rendering", () => {
    it("says the selected test could not be run and shows the real reason", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 2 }}
          onSelectTest={jest.fn()}
        />,
      );
      expect(
        screen.getByText("This test could not be run"),
      ).toBeInTheDocument();
      expect(screen.getByText("boom")).toBeInTheDocument();
    });

    it("renders 'Running test...' spinner when passed is null and showRunningSpinner is true", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-b", testIndex: 1 }}
          onSelectTest={jest.fn()}
          showRunningSpinner
        />,
      );
      expect(screen.getByText("Running test...")).toBeInTheDocument();
    });

    it("renders TestDetailView (mocked) for non-error, non-null-passed results", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={jest.fn()}
        />,
      );
      const detail = screen.getByTestId("test-detail-view");
      expect(detail).toHaveTextContent(
        JSON.stringify({ passed: true, reasoning: "good" }),
      );
    });

    it("renders EmptyStateView when nothing is selected", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.getByText("Select a test to view details")).toBeInTheDocument();
    });

    it("falls back to TestDetailView with passed=false when selected test result is missing/undefined but selectedTest points elsewhere (no crash)", () => {
      expect(() =>
        render(
          <BenchmarkOutputsPanel
            modelResults={twoModels}
            expandedModels={expandedAll}
            onToggleModel={jest.fn()}
            selectedTest={{ model: "model-a", testIndex: 99 }}
            onSelectTest={jest.fn()}
          />,
        ),
      ).not.toThrow();
      expect(screen.getByText("Select a test to view details")).toBeInTheDocument();
    });
  });

  describe("right pane EvaluationCriteriaPanel", () => {
    it("is shown only when a test is selected, has no error, and passed !== null", () => {
      const { rerender } = render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.getByTestId("eval-criteria-panel")).toBeInTheDocument();

      rerender(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 2 }}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.queryByTestId("eval-criteria-panel")).not.toBeInTheDocument();

      rerender(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-b", testIndex: 1 }}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.queryByTestId("eval-criteria-panel")).not.toBeInTheDocument();

      rerender(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={null}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.queryByTestId("eval-criteria-panel")).not.toBeInTheDocument();
    });
  });

  describe("mobile back button", () => {
    it("renders and calls onClearSelection when both selectedTest and onClearSelection are provided", async () => {
      const user = setupUser();
      const onClearSelection = jest.fn();
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={jest.fn()}
          onClearSelection={onClearSelection}
        />,
      );
      const backButton = screen.getByText("Back to models");
      await user.click(backButton);
      expect(onClearSelection).toHaveBeenCalledTimes(1);
    });

    it("does not render when onClearSelection is absent", () => {
      render(
        <BenchmarkOutputsPanel
          modelResults={twoModels}
          expandedModels={expandedAll}
          onToggleModel={jest.fn()}
          selectedTest={{ model: "model-a", testIndex: 0 }}
          onSelectTest={jest.fn()}
        />,
      );
      expect(screen.queryByText("Back to models")).not.toBeInTheDocument();
    });
  });

  describe("formatModelName", () => {
    it("renders the formatted name and does not crash with long names", () => {
      const longName = "a".repeat(100);
      const models: BenchmarkModelResult[] = [
        makeModel({ model: longName, test_results: [{ name: "T1", passed: true }] }),
      ];
      expect(() =>
        render(
          <BenchmarkOutputsPanel
            modelResults={models}
            expandedModels={new Set([longName])}
            onToggleModel={jest.fn()}
            selectedTest={null}
            onSelectTest={jest.fn()}
            formatModelName={(n) => `Display: ${n.slice(0, 5)}`}
          />,
        ),
      ).not.toThrow();
      expect(screen.getByText("Display: aaaaa")).toBeInTheDocument();
    });
  });
});
