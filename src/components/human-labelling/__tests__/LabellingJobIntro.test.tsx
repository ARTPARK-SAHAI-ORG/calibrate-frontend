import { render, screen, setupUser } from "@/test-utils";
import { LabellingJobIntro, standardWelcomeLine } from "../LabellingJobIntro";

describe("LabellingJobIntro", () => {
  it.each([
    ["llm", "Read each conversation and answer the questions about it", "Is the reply correct?"],
    ["conversation", "Read each conversation and answer the questions about it", "Was the agent polite?"],
    ["llm-general", "Read each input and output and answer the questions about them", "Is the output correct?"],
    ["stt", "Compare each pair of transcripts and answer the questions about them", "Do they match?"],
    ["tts", "Listen to each audio clip and answer the questions about it", "Does the audio match?"],
    ["tool-call", "Compare the agent's answer with the expected one, then answer the questions about it", "Is the answer right?"],
  ] as const)("welcomes a %s labeller with its own line and example", (kind, line, question) => {
    render(<LabellingJobIntro kind={kind} onSkip={jest.fn()} onStart={jest.fn()} />);
    expect(screen.getByRole("dialog", { name: "Welcome to your labelling task" })).toBeInTheDocument();
    expect(screen.getByText(line)).toBeInTheDocument();
    expect(screen.getByText(question)).toBeInTheDocument();
  });

  it("picks the right answer in the example, red where the right answer is no", () => {
    const { unmount } = render(<LabellingJobIntro kind="stt" onSkip={jest.fn()} onStart={jest.fn()} />);
    expect(screen.getByText("No")).toHaveClass("bg-red-600");
    unmount();
    render(<LabellingJobIntro kind="llm" onSkip={jest.fn()} onStart={jest.fn()} />);
    expect(screen.getByText("Correct")).toHaveClass("bg-green-600");
  });

  it("reports Skip, Escape and Begin", async () => {
    const user = setupUser();
    const onSkip = jest.fn();
    const onStart = jest.fn();
    render(<LabellingJobIntro kind="llm" onSkip={onSkip} onStart={onStart} />);
    await user.click(screen.getByRole("button", { name: "Skip" }));
    expect(onSkip).toHaveBeenCalledTimes(1);
    await user.keyboard("{Escape}");
    expect(onSkip).toHaveBeenCalledTimes(2);
    await user.click(screen.getByRole("button", { name: "Begin" }));
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it("shows the workspace's logo, heading, description and colour", () => {
    const { container } = render(
      <LabellingJobIntro
        kind="llm"
        heading="Welcome to the review"
        description="<p>Thank you</p><ul><li><strong>Read</strong> it all</li></ul>"
        logoUrl="/logo.png"
        colour="#000000"
        onSkip={jest.fn()}
        onStart={jest.fn()}
      />,
    );
    expect(screen.getByRole("dialog", { name: "Welcome to the review" })).toBeInTheDocument();
    expect(screen.getByText("Read").tagName).toBe("STRONG");
    expect(screen.queryByText("Read each conversation and answer the questions about it")).not.toBeInTheDocument();
    expect(container.querySelector("img")).toHaveAttribute("src", "/logo.png");
    expect((container.firstChild as HTMLElement).style.getPropertyValue("--brand")).toBe("#000000");
  });

  it("hides the example image, and draws itself for a phone", () => {
    const { container } = render(
      <LabellingJobIntro kind="llm" phone showExampleImage={false} onSkip={jest.fn()} onStart={jest.fn()} />,
    );
    expect(screen.queryByText("Is the reply correct?")).not.toBeInTheDocument();
    expect(container.firstChild).toHaveClass("items-end");
    expect(screen.getByRole("heading")).toHaveClass("text-[22px]");
  });

  it("inside the settings preview, Escape does nothing and Begin takes no focus", async () => {
    const user = setupUser();
    const onSkip = jest.fn();
    render(<LabellingJobIntro kind="stt" contained phone onSkip={onSkip} onStart={jest.fn()} />);
    expect(screen.getByRole("group", { name: "Preview of the welcome window" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Begin" })).not.toHaveFocus();
    await user.keyboard("{Escape}");
    expect(onSkip).not.toHaveBeenCalled();
  });

  it("gives the standard line for each kind of job", () => {
    expect(standardWelcomeLine("tts")).toBe("Listen to each audio clip and answer the questions about it");
  });

  it("shows the standard line when the description was emptied", () => {
    render(<LabellingJobIntro kind="llm" description="<p></p>" onSkip={jest.fn()} onStart={jest.fn()} />);
    expect(screen.getByText("Read each conversation and answer the questions about it")).toBeInTheDocument();
  });
});
