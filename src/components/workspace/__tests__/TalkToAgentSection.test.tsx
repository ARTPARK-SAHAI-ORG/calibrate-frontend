import { render, screen, setupUser } from "@/test-utils";
import { TalkToAgentSection } from "../TalkToAgentSection";

const box = () => screen.getByLabelText("Default messages per day");

it("shows the number it is given and reports what is typed", async () => {
  const onChange = jest.fn();
  const user = setupUser();
  render(<TalkToAgentSection value="50" onChange={onChange} maximum={300} />);
  expect(screen.getByText("Agent conversations")).toBeInTheDocument();
  expect(box()).toHaveValue(50);
  await user.type(box(), "1");
  expect(onChange).toHaveBeenCalledWith("501");
});

it("marks a number above the maximum", () => {
  render(<TalkToAgentSection value="301" onChange={jest.fn()} maximum={300} />);
  expect(box().className).toContain("border-red-500/60");
  expect(
    screen.getByText(/This is more than your workspace allows/),
  ).toBeInTheDocument();
});

it("allows any number when the workspace has no maximum", () => {
  render(
    <TalkToAgentSection value="5000" onChange={jest.fn()} maximum={null} />,
  );
  expect(box().className).not.toContain("border-red-500/60");
  expect(screen.queryByText(/This is more than/)).toBeNull();
});
