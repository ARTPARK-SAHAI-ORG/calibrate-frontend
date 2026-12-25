import { render, screen, setupUser } from "@/test-utils";
import { JobInfoButton, JobInfoSheet } from "../JobInfoButton";

describe("JobInfoButton", () => {
  beforeEach(() => {
    render(
      <JobInfoButton
        labeller="Aman"
        itemCount={9}
        createdAt="2026-11-03 20:00:00"
      />,
    );
  });

  it("keeps the box hidden until hovered, tapped or tabbed to", () => {
    expect(screen.getByTestId("job-info-box").className).toMatch(
      /hidden group-hover:block group-focus-within:block/,
    );
  });

  it("holds the labeller, the item count and the date, reading the backend's time as UTC", () => {
    expect(screen.getByText("Labeller")).toBeInTheDocument();
    expect(screen.getByText("Aman")).toBeInTheDocument();
    expect(screen.getByText("Items to label")).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
    expect(screen.getByText("Date created")).toBeInTheDocument();
    // 8 pm UTC on the 3rd is already the 4th in India, where the tests run.
    expect(screen.getByText("4 Nov 2026")).toBeInTheDocument();
  });
});

describe("JobInfoSheet", () => {
  const sheet = (open: boolean) => {
    const onClose = jest.fn();
    const onHowItWorks = jest.fn();
    render(
      <JobInfoSheet
        open={open}
        onClose={onClose}
        onHowItWorks={onHowItWorks}
        labeller="Asha"
        itemCount={12}
        createdAt="2026-12-04 06:00:00"
      />,
    );
    return { onClose, onHowItWorks };
  };

  it("shows nothing while closed", () => {
    sheet(false);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("holds the same rows as the button on a computer", () => {
    sheet(true);
    const dialog = screen.getByRole("dialog", { name: "About this job" });
    expect(dialog).toHaveTextContent("LabellerAsha");
    expect(dialog).toHaveTextContent("Items to label12");
    expect(dialog).toHaveTextContent("Date created4 Dec 2026");
  });

  it("closes from the cross and from a tap on the page behind it", async () => {
    const user = setupUser();
    const { onClose } = sheet(true);
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByTestId("job-info-scrim"));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it("opens the introduction again from How this works", async () => {
    const user = setupUser();
    const { onHowItWorks } = sheet(true);
    await user.click(screen.getByRole("button", { name: "How this works" }));
    expect(onHowItWorks).toHaveBeenCalledTimes(1);
  });
});
