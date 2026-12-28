import { useState } from "react";
import { act } from "react";
import { render, screen, setupUser, within } from "@/test-utils";
import { WelcomeSettingsFields } from "../WelcomeSettingsFields";
import type { WelcomeForm } from "@/lib/branding";

function Harness({ initial, colour = null, logoUrl = null }: { initial: WelcomeForm; colour?: string | null; logoUrl?: string | null }) {
  const [value, setValue] = useState(initial);
  return (
    <WelcomeSettingsFields
      value={value}
      onChange={setValue}
      kind="llm"
      logoUrl={logoUrl}
      colour={colour}
      taskName="Clinic replies"
    />
  );
}

const initial = {
  heading: "Welcome to your labelling task",
  description: "<p>Read each conversation and answer the questions about it</p>",
  showExampleImage: true,
};

describe("WelcomeSettingsFields", () => {
  it("shows the fields, and the preview follows each change", async () => {
    const user = setupUser();
    render(<Harness initial={initial} colour="#37b7e6" logoUrl="/logo.png" />);
    const preview = () => screen.getByRole("group", { name: "Preview of the welcome window" });

    const heading = screen.getByLabelText("Welcome heading");
    await user.clear(heading);
    await user.type(heading, "Welcome to the review");
    expect(within(preview()).getByRole("heading", { name: "Welcome to the review" })).toBeInTheDocument();
    expect(within(preview()).getByText("Read each conversation and answer the questions about it")).toBeInTheDocument();

    expect(within(preview()).getByText("Is the reply correct?")).toBeInTheDocument();
    await user.click(screen.getByLabelText("Show the example image"));
    expect(within(preview()).queryByText("Is the reply correct?")).not.toBeInTheDocument();

    expect(screen.getByText("Submit & Next")).toBeInTheDocument();
    expect(screen.getByText("Clinic replies")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Phone" }));
    expect(screen.getByText("Label this item")).toBeInTheDocument();
    expect(screen.queryByText("Submit & Next")).not.toBeInTheDocument();
    expect(within(preview()).getByRole("heading", { name: "Welcome to the review" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Laptop" }));
    expect(screen.getByText("Submit & Next")).toBeInTheDocument();
  });

  it("draws the page in the workspace colour, without a logo when there is none", () => {
    const { container } = render(<Harness initial={initial} colour="#123456" />);
    const page = container.querySelector("[inert]") as HTMLElement;
    expect(page.style.getPropertyValue("--brand")).toBe("#123456");
    expect(container.querySelector("img")).toBeNull();
  });
});

it("scales the laptop picture to the width it is given", () => {
  let report: ResizeObserverCallback = () => {};
  const original = global.ResizeObserver;
  global.ResizeObserver = class {
    constructor(cb: ResizeObserverCallback) {
      report = cb;
    }
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver;
  const { container } = render(<Harness initial={initial} />);
  act(() =>
    report([{ contentRect: { width: 640 } } as ResizeObserverEntry], {} as ResizeObserver),
  );
  expect((container.querySelector("[inert]") as HTMLElement).style.transform).toBe("scale(0.5)");
  global.ResizeObserver = original;
});
