import React, { useState } from "react";
import { render, screen, setupUser, within } from "@/test-utils";
import {
  ItemListButton,
  ItemListDrawer,
  type ItemStatus,
} from "../ItemListDrawer";
import { useItemList, type ItemListItem } from "../useItemList";

const md = (pairs: Record<string, string>) =>
  Object.entries(pairs).map(([key, value]) => ({ key, value }));

const ITEMS: ItemListItem[] = [
  {
    uuid: "a",
    payload: { reference_transcript: "My card was declined" },
    metadata: md({ Language: "Hindi" }),
  },
  {
    uuid: "b",
    payload: { reference_transcript: "Close my account" },
    metadata: md({ Language: "Tamil" }),
  },
  {
    uuid: "c",
    payload: { reference_transcript: "Is the bank open on Saturday" },
    metadata: md({ Language: "Hindi" }),
  },
];

const STATUS: Record<string, ItemStatus | null> = {
  a: "completed",
  b: "in progress",
  c: null,
};

function Harness({
  items = ITEMS,
  onPick = jest.fn(),
}: {
  items?: ItemListItem[];
  onPick?: (uuid: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const list = useItemList(items, "stt", (uuid) => STATUS[uuid] === "completed");
  return (
    <>
      <ItemListButton onClick={() => setOpen(true)} narrowed={list.narrowed} />
      <ItemListDrawer
        open={open}
        onClose={() => setOpen(false)}
        list={list}
        currentUuid="b"
        statusOf={(uuid) => STATUS[uuid]}
        onPick={(uuid) => {
          onPick(uuid);
          setOpen(false);
        }}
      />
    </>
  );
}

const openList = async (user: ReturnType<typeof setupUser>) =>
  user.click(screen.getByRole("button", { name: "Open the list of items" }));
const rows = () =>
  screen.queryAllByRole("button", { name: /^Item \d+/ }).map((b) => b.textContent);

describe("ItemListDrawer", () => {
  it("opens on the button and closes on the X, the backdrop and Escape", async () => {
    const user = setupUser();
    render(<Harness />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Open the list of items" }),
    ).toHaveAttribute("data-tutorial", "job-item-list");

    await openList(user);
    expect(screen.getByRole("dialog", { name: "List of items" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Close the list of items" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    await openList(user);
    await user.click(screen.getByRole("dialog").previousElementSibling!);
    expect(screen.queryByRole("dialog")).toBeNull();

    await openList(user);
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists each item with its number, status and text, marking the open one", async () => {
    const user = setupUser();
    render(<Harness />);
    await openList(user);
    expect(screen.getByRole("button", { name: "Item 1 (completed)" })).toHaveTextContent(
      "My card was declined",
    );
    expect(screen.getByRole("button", { name: "Item 2 (in progress)" })).toHaveClass(
      "bg-muted",
    );
    expect(screen.getByRole("button", { name: "Item 3" })).not.toHaveClass("bg-muted");
  });

  it("flags an item that cannot be rated", async () => {
    STATUS.c = "cannot be rated";
    const user = setupUser();
    render(<Harness />);
    await openList(user);
    const flagged = screen.getByRole("button", { name: /cannot be rated/ });
    expect(flagged).toHaveTextContent("Is the bank open on Saturday");
    expect(flagged.querySelector("svg")).toBeInTheDocument();
    STATUS.c = null;
  });

  it("picks an item", async () => {
    const user = setupUser();
    const onPick = jest.fn();
    render(<Harness onPick={onPick} />);
    await openList(user);
    await user.click(screen.getByRole("button", { name: "Item 3" }));
    expect(onPick).toHaveBeenCalledWith("c");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("narrows by search, shows the dot, and says when nothing matches", async () => {
    const user = setupUser();
    render(<Harness />);
    await openList(user);
    expect(screen.queryByTestId("item-list-narrowed")).toBeNull();

    await user.type(screen.getByPlaceholderText("Search items"), "close");
    expect(rows()).toHaveLength(1);
    expect(screen.getByTestId("item-list-narrowed")).toBeInTheDocument();

    await user.type(screen.getByPlaceholderText("Search items"), "zzz");
    expect(screen.getByText("No items found")).toBeInTheDocument();
    expect(screen.getByText("No items match your search")).toBeInTheDocument();
  });

  it("splits by tab with counts, and a tab alone counts as a filter", async () => {
    const user = setupUser();
    render(<Harness />);
    await openList(user);
    await user.click(screen.getByRole("button", { name: "Finished 1" }));
    expect(rows()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Unfinished 2" }));
    expect(rows()).toHaveLength(2);

    await user.type(screen.getByPlaceholderText("Search items"), "declined");
    expect(screen.getByText("No items match your search and filter")).toBeInTheDocument();
    await user.clear(screen.getByPlaceholderText("Search items"));
    await user.click(screen.getByRole("button", { name: "All 3" }));
    expect(rows()).toHaveLength(3);
  });

  it("filters by an item detail on Apply, and clears", async () => {
    const user = setupUser();
    render(<Harness />);
    await openList(user);
    await user.click(screen.getByRole("button", { name: "Filter items" }));
    expect(screen.getByRole("button", { name: "Clear all filters" })).toBeDisabled();

    const panel = screen.getByText("Filter items", { selector: "h3" }).parentElement!;
    await user.click(within(panel).getByText("Tamil"));
    // A second tap unticks it, a third ticks it again.
    await user.click(within(panel).getByText("Tamil"));
    expect(screen.getByRole("button", { name: "Apply" })).toBeInTheDocument();
    await user.click(within(panel).getByText("Tamil"));
    // Nothing changes until Apply.
    expect(rows()).toHaveLength(3);
    await user.click(screen.getByRole("button", { name: "Apply (1)" }));
    expect(rows()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Filter items" })).toHaveTextContent("1");

    // Escape closes the filter panel first, leaving the list open.
    await user.click(screen.getByRole("button", { name: "Filter items" }));
    await user.keyboard("{Escape}");
    expect(screen.queryByText("Filter items", { selector: "h3" })).toBeNull();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Filter items" }));
    await user.click(screen.getByRole("button", { name: "Clear all filters" }));
    await user.click(screen.getByRole("button", { name: "Apply" }));
    expect(rows()).toHaveLength(3);
  });

  it("keeps the filter panel within the screen, scrolling the details and not the buttons", async () => {
    const user = setupUser();
    render(<Harness />);
    await openList(user);
    await user.click(screen.getByRole("button", { name: "Filter items" }));
    const panel = screen.getByText("Filter items", { selector: "h3" })
      .parentElement!;
    // jsdom lays nothing out, so this checks the rules that do it.
    expect(panel).toHaveClass("max-h-[calc(100dvh-8rem)]", "flex-col");
    expect(screen.getByTestId("item-filter-details")).toHaveClass(
      "min-h-0",
      "overflow-y-auto",
    );
    expect(
      screen.getByRole("button", { name: "Clear all filters" }).parentElement,
    ).toHaveClass("shrink-0");
  });

  it("says the filter is why nothing shows", async () => {
    const user = setupUser();
    render(
      <Harness
        items={ITEMS.map((it) => ({ ...it, uuid: it.uuid === "a" ? "a" : `${it.uuid}x` }))}
      />,
    );
    await openList(user);
    // Only item "a" is finished here.
    await user.click(screen.getByRole("button", { name: "Finished 1" }));
    await user.click(screen.getByRole("button", { name: "Filter items" }));
    await user.click(screen.getByText("Tamil"));
    await user.click(screen.getByRole("button", { name: "Apply (1)" }));
    expect(screen.getByText("No items match your filter")).toBeInTheDocument();
  });

  it("leaves the filter out when no detail narrows the list", async () => {
    const user = setupUser();
    render(<Harness items={ITEMS.map((it) => ({ ...it, metadata: null }))} />);
    await openList(user);
    expect(screen.queryByRole("button", { name: "Filter items" })).toBeNull();
  });
});
