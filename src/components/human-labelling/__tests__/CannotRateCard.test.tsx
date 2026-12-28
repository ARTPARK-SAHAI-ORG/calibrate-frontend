import { render, screen } from "@/test-utils";
import { CannotRateCard } from "../CannotRateCard";

it("shows each reason, with a name only when there is one", () => {
  const { container } = render(
    <CannotRateCard
      entries={[
        { name: "Asha Rao", reason: "Line one\nLine two" },
        { reason: "No name here" },
      ]}
    />,
  );
  expect(screen.getByText("Cannot be rated")).toBeInTheDocument();
  expect(screen.getByText("Asha Rao")).toBeInTheDocument();
  expect(screen.getByText(/Line one/)).toHaveClass("whitespace-pre-wrap");
  expect(screen.getByText("No name here").parentElement?.children).toHaveLength(
    1,
  );
  expect(container.querySelector("svg")).toBeInTheDocument();
});
