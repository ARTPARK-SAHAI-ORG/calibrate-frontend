import { fireEvent, render, screen } from "@/test-utils";
import { OpenLinkButton } from "../OpenLinkButton";

describe("OpenLinkButton", () => {
  it("links to the address in a new tab", () => {
    render(<OpenLinkButton href="https://calibrate.test/annotate-job/abc" />);

    const link = screen.getByRole("link", { name: "Open in new tab" });
    expect(link).toHaveAttribute(
      "href",
      "https://calibrate.test/annotate-job/abc",
    );
    expect(link).toHaveAttribute("target", "_blank");
  });

  it("does not pass the click to the row underneath", () => {
    const onRowClick = jest.fn();
    render(
      <div onClick={onRowClick}>
        <OpenLinkButton href="/x" />
      </div>,
    );

    fireEvent.click(screen.getByRole("link", { name: "Open in new tab" }));

    expect(onRowClick).not.toHaveBeenCalled();
  });
});
