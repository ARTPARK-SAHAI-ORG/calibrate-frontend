import { render, screen, setupUser } from "@/test-utils";
import {
  hasItemDetails,
  ItemDetailsBlock,
  itemDescriptionOf,
} from "../ItemDetailsBlock";

const bar = () => screen.getByRole("button", { name: "View more details" });

describe("ItemDetailsBlock", () => {
  it("draws the trimmed description and each metadata field with its value", () => {
    render(
      <ItemDetailsBlock
        payload={{ description: "  Mother asks about a vaccine  " }}
        metadata={[{ key: "district", value: "Pune" }]}
        defaultOpen
      />,
    );
    expect(screen.getByText("Mother asks about a vaccine")).toBeInTheDocument();
    expect(screen.getByText("district")).toBeInTheDocument();
    expect(screen.getByText("Pune")).toBeInTheDocument();
  });

  it("holds the description and the metadata under one purple bar that keeps its tutorial anchor", () => {
    render(
      <ItemDetailsBlock
        payload={{ description: "Mother asks" }}
        metadata={[{ key: "district", value: "Pune" }]}
        defaultOpen
      />,
    );
    const box = bar().closest("section");
    expect(box).toHaveAttribute("data-tutorial", "item-details");
    expect(box).toHaveClass("bg-violet-200");
    expect(box).toContainElement(screen.getByText("Mother asks"));
    expect(box).toContainElement(screen.getByText("district"));
  });

  it("starts closed, and opens and closes from the bar", async () => {
    const user = setupUser();
    render(<ItemDetailsBlock payload={{ description: "Mother asks" }} />);
    expect(bar()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Mother asks")).not.toBeInTheDocument();

    await user.click(bar());
    expect(bar()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Mother asks")).toBeInTheDocument();

    await user.click(bar());
    expect(screen.queryByText("Mother asks")).not.toBeInTheDocument();
  });

  it("puts the metadata in two columns on a wide screen unless told one", () => {
    const grid = (columns?: 1 | 2) => {
      const { unmount } = render(
        <ItemDetailsBlock
          payload={{}}
          metadata={[{ key: "district", value: "Pune" }]}
          defaultOpen
          columns={columns}
        />,
      );
      const classes = screen.getByText("district").closest("dl")!.className;
      unmount();
      return classes;
    };
    expect(grid()).toContain("md:grid-cols-2");
    expect(grid(1)).not.toContain("md:grid-cols-2");
  });

  it("draws nothing for an item with neither", () => {
    const { container } = render(
      <ItemDetailsBlock payload={{ description: "   " }} metadata={[]} />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("reads the description only from an object payload", () => {
    expect(itemDescriptionOf(null)).toBe("");
    expect(itemDescriptionOf({ description: 3 })).toBe("");
    expect(hasItemDetails({}, [{ key: "a", value: "b" }])).toBe(true);
    expect(hasItemDetails({ description: " " }, null)).toBe(false);
  });
});
