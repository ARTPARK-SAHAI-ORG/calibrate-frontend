import { render, screen, setupUser } from "@/test-utils";
import { useRowSelection } from "@/hooks/useRowSelection";
import type { EvaluatorData } from "@/lib/evaluatorApi";
import { EvaluatorsTable } from "../EvaluatorsTable";

const evaluator = (over: Partial<EvaluatorData>): EvaluatorData => ({
  uuid: "ev",
  name: "Evaluator",
  description: "",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  output_type: "binary",
  ...over,
});

function Ticked({
  evaluators,
  verb = "Remove",
  onClick = jest.fn(),
}: {
  evaluators: EvaluatorData[];
  verb?: "Remove" | "Delete";
  onClick?: () => void;
}) {
  const selection = useRowSelection({
    items: evaluators,
    selectLabel: "Select evaluator",
    isEligible: (e) => !e.is_protected,
  });
  return (
    <EvaluatorsTable
      evaluators={evaluators}
      bulk={{ selection, verb, onClick }}
    />
  );
}

it.each([
  ["llm", "Conversation reply"],
  ["llm-general", "Agent Response"],
  ["tool-call", "Tool call"],
] as const)("shows the %s type as %s", (type, label) => {
  render(
    <EvaluatorsTable evaluators={[evaluator({ evaluator_type: type })]} />,
  );
  expect(screen.getByRole("img", { name: label })).toBeInTheDocument();
});

it("counts the evaluators, one or several", () => {
  const { rerender } = render(<EvaluatorsTable evaluators={[evaluator({})]} />);
  expect(screen.getByText("1 evaluator")).toBeInTheDocument();
  rerender(
    <EvaluatorsTable
      evaluators={[evaluator({}), evaluator({ uuid: "ev-2", name: "Two" })]}
    />,
  );
  expect(screen.getByText("2 evaluators")).toBeInTheDocument();
});

it("draws no tick boxes when nothing can be done to the rows", () => {
  render(<EvaluatorsTable evaluators={[evaluator({})]} />);
  expect(
    screen.queryByRole("button", { name: /^Select/ }),
  ).not.toBeInTheDocument();
});

it("shows the button for the ticked rows only once one is ticked", async () => {
  const user = setupUser();
  const onClick = jest.fn();
  render(
    <Ticked
      evaluators={[
        evaluator({ uuid: "a", name: "Tone" }),
        evaluator({ uuid: "b", name: "Language" }),
      ]}
      verb="Delete"
      onClick={onClick}
    />,
  );
  expect(screen.queryByText(/Delete selected/)).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Select Tone" }));
  await user.click(screen.getByRole("button", { name: "Delete selected (1)" }));
  expect(onClick).toHaveBeenCalledTimes(1);
});

it("cannot tick all when no row can be ticked", async () => {
  const user = setupUser();
  render(<Ticked evaluators={[evaluator({ is_protected: true })]} />);
  const all = screen.getByRole("button", { name: "Select all evaluators" });
  expect(all).toHaveAttribute("aria-disabled", "true");
  await user.click(all);
  expect(screen.queryByText(/Remove selected/)).not.toBeInTheDocument();
});
