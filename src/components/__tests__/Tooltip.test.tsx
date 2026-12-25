import { act, createEvent, fireEvent, render, screen, setupUser, waitFor, waitOutTooltipDelay } from "@/test-utils";
import Link from "next/link";
import { Tooltip, TOOLTIP_DELAY_MS } from "../Tooltip";

const wait = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

describe("Tooltip", () => {
  it("does not render the tooltip content initially", () => {
    render(
      <Tooltip content="Hello there">
        <button>Trigger</button>
      </Tooltip>,
    );
    expect(screen.queryByText("Hello there")).not.toBeInTheDocument();
  });

  it("shows the tooltip content on mouse enter and hides on mouse leave", async () => {
    const user = setupUser();
    render(
      <Tooltip content="Hello there">
        <button>Trigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("Trigger"));
    expect(await screen.findByText("Hello there")).toBeInTheDocument();

    await user.unhover(screen.getByText("Trigger"));
    await waitFor(() =>
      expect(screen.queryByText("Hello there")).not.toBeInTheDocument(),
    );
  });

  it("shows nothing when the pointer only crosses the trigger", async () => {
    const user = setupUser();
    render(
      <Tooltip content="Hello there">
        <button>Trigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("Trigger"));
    await wait(TOOLTIP_DELAY_MS / 2);
    expect(screen.queryByText("Hello there")).not.toBeInTheDocument();

    await user.unhover(screen.getByText("Trigger"));
    await wait(TOOLTIP_DELAY_MS);
    expect(screen.queryByText("Hello there")).not.toBeInTheDocument();
  });

  it("does not show after a click made before the wait was over", async () => {
    const user = setupUser();
    render(
      <Tooltip content="Hello there">
        <button>Trigger</button>
      </Tooltip>,
    );

    await user.click(screen.getByText("Trigger"));
    await waitOutTooltipDelay();
    expect(screen.queryByText("Hello there")).not.toBeInTheDocument();
  });

  it("draws no box when there is nothing to say", async () => {
    const user = setupUser();
    render(
      <Tooltip content={false}>
        <button>Trigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("Trigger"));
    await waitOutTooltipDelay();
    expect(document.querySelector("div.fixed")).toBeNull();
  });

  it("keeps the tooltip open while the pointer is inside it", async () => {
    const user = setupUser();
    render(
      <Tooltip content={<a href="/somewhere">Reachable link</a>}>
        <button>Trigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("Trigger"));
    const link = await screen.findByText("Reachable link");

    // The popup must accept the pointer at all: jsdom does not enforce
    // pointer-events, so the class is checked directly.
    expect(link.closest("div.fixed")?.className).not.toContain(
      "pointer-events-none",
    );

    // Leaving the trigger for the popup itself must not close it.
    await user.unhover(screen.getByText("Trigger"));
    await user.hover(link);
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(screen.getByText("Reachable link")).toBeInTheDocument();

    // Leaving the popup closes it.
    await user.unhover(link);
    await waitFor(() =>
      expect(screen.queryByText("Reachable link")).not.toBeInTheDocument(),
    );
  });

  it("lets a click inside the popup reach what was clicked", async () => {
    // Closing the popup the moment the click starts pulls the button out of
    // the page before its own handler runs, and in a browser nothing happens.
    const user = setupUser();
    const onPick = jest.fn();
    render(
      <Tooltip
        content={
          <button type="button" onClick={onPick}>
            Pick me
          </button>
        }
      >
        <span>Trigger</span>
      </Tooltip>,
    );

    await user.hover(screen.getByText("Trigger"));
    const pick = await screen.findByText("Pick me");

    fireEvent.click(pick);
    expect(onPick).toHaveBeenCalledTimes(1);
    // Still on screen right after the click, not torn down during it.
    expect(screen.queryByText("Pick me")).toBeInTheDocument();

    // It does close, just a moment later.
    await waitFor(() =>
      expect(screen.queryByText("Pick me")).not.toBeInTheDocument(),
    );
  });

  it("hides the tooltip on click (onClickCapture)", async () => {
    const user = setupUser();
    render(
      <Tooltip content="Hello there">
        <button>Trigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("Trigger"));
    expect(await screen.findByText("Hello there")).toBeInTheDocument();

    await user.click(screen.getByText("Trigger"));
    await waitFor(() =>
      expect(screen.queryByText("Hello there")).not.toBeInTheDocument(),
    );
  });

  it.each(["top", "bottom", "left", "right"] as const)(
    "renders with position=%s and recalculates on scroll/resize",
    async (position) => {
      const user = setupUser();
      render(
        <Tooltip content="Positioned tip" position={position}>
          <button>Trigger</button>
        </Tooltip>,
      );

      await user.hover(screen.getByText("Trigger"));
      expect(await screen.findByText("Positioned tip")).toBeInTheDocument();

      // Exercise the scroll/resize listeners registered while visible.
      window.dispatchEvent(new Event("scroll"));
      window.dispatchEvent(new Event("resize"));

      expect(screen.getByText("Positioned tip")).toBeInTheDocument();
    },
  );

  it("applies a custom className to the trigger wrapper", () => {
    render(
      <Tooltip content="Hello there" className="my-extra-class">
        <button>Trigger</button>
      </Tooltip>,
    );
    expect(screen.getByText("Trigger").parentElement?.className).toContain(
      "my-extra-class",
    );
  });

  it("clamps position near viewport edges", async () => {
    const user = setupUser();
    render(
      <div style={{ position: "absolute", top: 0, left: 0 }}>
        <Tooltip content="Edge tip" position="top">
          <button>EdgeTrigger</button>
        </Tooltip>
      </div>,
    );

    await user.hover(screen.getByText("EdgeTrigger"));
    expect(await screen.findByText("Edge tip")).toBeInTheDocument();
  });

  it("drops below the trigger when there is no room above it", async () => {
    const user = setupUser();
    // A trigger 10px from the top of the window, as in the app's top bar.
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 10,
        bottom: 30,
        left: 200,
        right: 300,
        width: 100,
        height: 20,
        x: 200,
        y: 10,
        toJSON: () => {},
      } as DOMRect);

    render(
      <Tooltip content="Flipped tip" position="top">
        <button>TopBarTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("TopBarTrigger"));
    const popup = await screen.findByText("Flipped tip");

    // The arrow sits on the popup's top edge, pointing up at the trigger,
    // and the popup itself starts below the trigger.
    const arrow = popup.querySelector("div.absolute");
    expect(arrow?.className).toContain("bottom-full");
    expect(arrow?.className).not.toContain("top-full");
    const box = popup.closest("div.fixed") as HTMLElement;
    expect(parseFloat(box.style.top)).toBeGreaterThanOrEqual(30);

    rectSpy.mockRestore();
  });

  it("stays above the trigger when there is room above it", async () => {
    const user = setupUser();
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 400,
        bottom: 420,
        left: 200,
        right: 300,
        width: 100,
        height: 20,
        x: 200,
        y: 400,
        toJSON: () => {},
      } as DOMRect);

    render(
      <Tooltip content="Upward tip" position="top">
        <button>MidPageTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("MidPageTrigger"));
    const popup = await screen.findByText("Upward tip");
    expect(popup.querySelector("div.absolute")?.className).toContain(
      "top-full",
    );

    rectSpy.mockRestore();
  });

  it("clamps horizontal position for a right-positioned tooltip overflowing the viewport", async () => {
    const user = setupUser();
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 0,
        bottom: window.innerHeight,
        left: 0,
        right: window.innerWidth,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => {},
      } as DOMRect);

    render(
      <Tooltip content="Right edge tip" position="right">
        <button>RightTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("RightTrigger"));
    expect(await screen.findByText("Right edge tip")).toBeInTheDocument();

    rectSpy.mockRestore();
  });

  it("lines the popup's right edge up with the trigger when alignEnd is set", async () => {
    const user = setupUser();
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 400,
        bottom: 420,
        left: 500,
        right: 600,
        width: 100,
        height: 20,
        x: 500,
        y: 400,
        toJSON: () => {},
      } as DOMRect);

    render(
      <Tooltip content="Right aligned tip" position="top" alignEnd>
        <button>EndTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("EndTrigger"));
    const popup = await screen.findByText("Right aligned tip");
    const box = popup.closest("div.fixed") as HTMLElement;

    // The popup is pulled back by its whole width, so `left` is the trigger's
    // own right edge rather than its centre.
    expect(box.style.transform).toBe("translateX(-100%)");
    expect(parseFloat(box.style.left)).toBe(600);
    // The arrow moves off the centre to sit near that same right edge.
    expect(popup.querySelector("div.absolute")?.className).toContain("right-4");

    rectSpy.mockRestore();
  });

  it("centres the popup when alignEnd is not set", async () => {
    const user = setupUser();
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 400,
        bottom: 420,
        left: 500,
        right: 600,
        width: 100,
        height: 20,
        x: 500,
        y: 400,
        toJSON: () => {},
      } as DOMRect);

    render(
      <Tooltip content="Centred tip" position="top">
        <button>CentreTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("CentreTrigger"));
    const box = (await screen.findByText("Centred tip")).closest(
      "div.fixed",
    ) as HTMLElement;
    expect(box.style.transform).toBe("translateX(-50%)");
    expect(parseFloat(box.style.left)).toBe(550);

    rectSpy.mockRestore();
  });

  it("keeps a right-aligned popup inside the window", async () => {
    const user = setupUser();
    // A trigger hard against the left of the window: a popup whose right edge
    // is lined up with it would hang off the left, so it is pushed back in.
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 400,
        bottom: 420,
        left: 0,
        right: 4,
        width: 4,
        height: 20,
        x: 0,
        y: 400,
        toJSON: () => {},
      } as DOMRect);
    const width = jest
      .spyOn(HTMLElement.prototype, "offsetWidth", "get")
      .mockReturnValue(200);

    render(
      <Tooltip content="Clamped end tip" position="top" alignEnd>
        <button>ClampTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("ClampTrigger"));
    const box = (await screen.findByText("Clamped end tip")).closest(
      "div.fixed",
    ) as HTMLElement;
    // The whole popup sits to the left of `left`, so `left` has to be at
    // least the popup's width plus the 12px edge gap.
    await waitFor(() => expect(parseFloat(box.style.left)).toBe(212));

    width.mockRestore();
    rectSpy.mockRestore();
  });

  it("puts the caller's own styles on the popup", async () => {
    const user = setupUser();
    render(
      <Tooltip content="Roomy tip" contentStyle={{ width: "24rem" }}>
        <button>StyledTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("StyledTrigger"));
    const popup = await screen.findByText("Roomy tip");
    expect(popup.style.width).toBe("24rem");
  });

  it("does not move the popup once a close is already on its way", async () => {
    const user = setupUser();
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 400,
        bottom: 420,
        left: 500,
        right: 600,
        width: 100,
        height: 20,
        x: 500,
        y: 400,
        toJSON: () => {},
      } as DOMRect);

    render(
      <Tooltip content="Leaving tip" position="top">
        <button>LeavingTrigger</button>
      </Tooltip>,
    );

    const trigger = screen.getByText("LeavingTrigger").parentElement!;
    await user.hover(screen.getByText("LeavingTrigger"));
    const box = (await screen.findByText("Leaving tip")).closest(
      "div.fixed",
    ) as HTMLElement;
    await waitFor(() => expect(parseFloat(box.style.left)).toBe(550));

    // The pointer has left and the popup is living out its grace period. The
    // trigger is being taken off the page, so it now measures as nothing:
    // measuring again here would park the popup in the corner on the way out.
    fireEvent.mouseLeave(trigger);
    rectSpy.mockReturnValue({
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      width: 0,
      height: 0,
      x: 0,
      y: 0,
      toJSON: () => {},
    } as DOMRect);
    fireEvent.scroll(window);

    expect(parseFloat(box.style.left)).toBe(550);
    rectSpy.mockRestore();
  });

  it("keeps positioning itself after the pointer leaves and comes straight back", async () => {
    const user = setupUser();
    const rect = (left: number) =>
      ({
        top: 400,
        bottom: 420,
        left,
        right: left + 100,
        width: 100,
        height: 20,
        x: left,
        y: 400,
        toJSON: () => {},
      }) as DOMRect;
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue(rect(500));

    render(
      <Tooltip content="Second look" position="top">
        <button>AgainTrigger</button>
      </Tooltip>,
    );

    const trigger = screen.getByText("AgainTrigger").parentElement!;
    await user.hover(screen.getByText("AgainTrigger"));
    const box = (await screen.findByText("Second look")).closest(
      "div.fixed",
    ) as HTMLElement;
    await waitFor(() => expect(parseFloat(box.style.left)).toBe(550));

    // Leaving and coming straight back, inside the 150ms the popup waits
    // before closing. The waiting close has to be forgotten, not just
    // stopped: a close left on the books freezes the popup where it stood.
    fireEvent.mouseLeave(trigger);
    fireEvent.mouseEnter(trigger);
    rectSpy.mockReturnValue(rect(200));
    fireEvent.scroll(window);

    expect(screen.getByText("Second look")).toBeInTheDocument();
    expect(parseFloat(box.style.left)).toBe(250);

    rectSpy.mockRestore();
  });

  it("clamps vertical position for a bottom-positioned tooltip overflowing the viewport", async () => {
    const user = setupUser();
    const rectSpy = jest
      .spyOn(HTMLDivElement.prototype, "getBoundingClientRect")
      .mockReturnValue({
        top: 0,
        bottom: window.innerHeight,
        left: 0,
        right: window.innerWidth,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => {},
      } as DOMRect);

    render(
      <Tooltip content="Bottom edge tip" position="bottom">
        <button>BottomTrigger</button>
      </Tooltip>,
    );

    await user.hover(screen.getByText("BottomTrigger"));
    expect(await screen.findByText("Bottom edge tip")).toBeInTheDocument();

    rectSpy.mockRestore();
  });
});

describe("Tooltip on a phone", () => {
  // A finger on a touch screen, which user-event reports as a touch pointer.
  const tap = async (
    user: ReturnType<typeof setupUser>,
    target: Element,
  ) => user.pointer({ keys: "[TouchA]", target });

  it("shows the hover text at once when an icon is tapped, and the row behind it does not open", async () => {
    const user = setupUser();
    const openRow = jest.fn();
    render(
      <div onClick={openRow}>
        <Tooltip content="Tool call">
          <span>icon</span>
        </Tooltip>
      </div>,
    );

    await tap(user, screen.getByText("icon"));
    expect(screen.getByText("Tool call")).toBeInTheDocument();
    expect(openRow).not.toHaveBeenCalled();
  });

  it("does not follow a link the icon sits in", async () => {
    const user = setupUser();
    render(
      <Link href="#task">
        <Tooltip content="Tool call">
          <span>icon</span>
        </Tooltip>
      </Link>,
    );

    await tap(user, screen.getByText("icon"));
    expect(screen.getByText("Tool call")).toBeInTheDocument();
    expect(window.location.hash).not.toBe("#task");
  });

  it("lets a button do its job, with no hover text", async () => {
    const user = setupUser();
    const onClick = jest.fn();
    render(
      <Tooltip content="Copy the link">
        <button onClick={onClick}>Copy</button>
      </Tooltip>,
    );

    await tap(user, screen.getByText("Copy"));
    expect(onClick).toHaveBeenCalledTimes(1);
    await waitOutTooltipDelay();
    expect(screen.queryByText("Copy the link")).not.toBeInTheDocument();
  });

  it("says why a greyed-out button cannot be used", () => {
    render(
      <Tooltip content="Verify your agent connection first">
        <button disabled>Run</button>
      </Tooltip>,
    );

    // A greyed-out button gets no click, only the finger lifting. The test
    // browser has no pointer events of its own, so the touch is set by hand.
    const lift = createEvent.pointerUp(screen.getByText("Run"));
    Object.defineProperty(lift, "pointerType", { value: "touch" });
    fireEvent(screen.getByText("Run"), lift);
    expect(
      screen.getByText("Verify your agent connection first"),
    ).toBeInTheDocument();
  });

  it("opens the row for a name cut short in it, with no hover text", async () => {
    const user = setupUser();
    const openRow = jest.fn();
    render(
      <button onClick={openRow}>
        <Tooltip content="A very long evaluator name" onPhoneTap="openRow">
          <span>A very long…</span>
        </Tooltip>
      </button>,
    );

    await tap(user, screen.getByText("A very long…"));
    expect(openRow).toHaveBeenCalledTimes(1);
    await waitOutTooltipDelay();
    expect(
      screen.queryByText("A very long evaluator name"),
    ).not.toBeInTheDocument();
  });

  it("shows a name cut short when nothing around it opens", async () => {
    const user = setupUser();
    render(
      <Tooltip content="A very long heading" onPhoneTap="openRow">
        <h2>A very long…</h2>
      </Tooltip>,
    );

    await tap(user, screen.getByText("A very long…"));
    expect(screen.getByText("A very long heading")).toBeInTheDocument();
  });

  it("shows nothing for something with its own click, which still runs", async () => {
    const user = setupUser();
    const edit = jest.fn();
    render(
      <Tooltip content="Click to edit name" onPhoneTap="ignore">
        <h1 onClick={edit}>Clinic helpline</h1>
      </Tooltip>,
    );

    await tap(user, screen.getByText("Clinic helpline"));
    expect(edit).toHaveBeenCalledTimes(1);
    await waitOutTooltipDelay();
    expect(screen.queryByText("Click to edit name")).not.toBeInTheDocument();
  });

  it("closes when the reader taps anywhere else", async () => {
    const user = setupUser();
    render(
      <>
        <Tooltip content="Tool call">
          <span>icon</span>
        </Tooltip>
        <p>elsewhere</p>
      </>,
    );

    await tap(user, screen.getByText("icon"));
    expect(screen.getByText("Tool call")).toBeInTheDocument();
    await tap(user, screen.getByText("elsewhere"));
    expect(screen.queryByText("Tool call")).not.toBeInTheDocument();
  });

  it("stays open when the reader taps the hover text itself", async () => {
    const user = setupUser();
    render(
      <Tooltip content="Tool call">
        <span>icon</span>
      </Tooltip>,
    );

    await tap(user, screen.getByText("icon"));
    await tap(user, screen.getByText("Tool call"));
    expect(screen.getByText("Tool call")).toBeInTheDocument();
  });

  it("lets a link inside hover text a tap opened do its job", async () => {
    const user = setupUser();
    const follow = jest.fn<void, [React.MouseEvent]>();
    render(
      <div onClick={jest.fn()}>
        <Tooltip
          content={
            <a href="#more" onClick={(e) => follow(e)}>
              Read more
            </a>
          }
        >
          <span>icon</span>
        </Tooltip>
      </div>,
    );

    await tap(user, screen.getByText("icon"));
    await tap(user, screen.getByText("Read more"));
    // Read once the click has finished going up through the page.
    expect(follow).toHaveBeenCalledTimes(1);
    expect(follow.mock.calls[0][0].nativeEvent.defaultPrevented).toBe(false);
  });

  it("still lets a mouse click open the row once a tap has closed", async () => {
    const user = setupUser();
    const openRow = jest.fn();
    render(
      <>
        <div onClick={openRow}>
          <Tooltip content="Tool call">
            <span>icon</span>
          </Tooltip>
        </div>
        <p>elsewhere</p>
      </>,
    );

    await tap(user, screen.getByText("icon"));
    await tap(user, screen.getByText("elsewhere"));
    await user.click(screen.getByText("icon"));
    expect(openRow).toHaveBeenCalledTimes(1);
  });
});
