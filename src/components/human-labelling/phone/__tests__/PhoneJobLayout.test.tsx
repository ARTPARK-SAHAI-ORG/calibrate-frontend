import { act } from "@testing-library/react";
import { fireEvent, render, screen, setupUser } from "@/test-utils";
import {
  PhoneFooter,
  PhoneQuestionsPanel,
  PhoneTopBar,
} from "../PhoneJobLayout";

// jsdom lays nothing out, so the resize callback is captured and the scroll
// sizes are set by hand.
let resizeCallbacks: (() => void)[] = [];
beforeEach(() => {
  resizeCallbacks = [];
  (globalThis as { ResizeObserver?: unknown }).ResizeObserver = class {
    constructor(cb: () => void) {
      resizeCallbacks.push(cb);
    }
    observe() {}
    disconnect() {}
  };
});

function setScroll(
  el: HTMLElement,
  { top, client, total }: { top: number; client: number; total: number },
) {
  Object.defineProperty(el, "scrollTop", { configurable: true, value: top });
  Object.defineProperty(el, "clientHeight", { configurable: true, value: client });
  Object.defineProperty(el, "scrollHeight", { configurable: true, value: total });
}

describe("PhoneTopBar", () => {
  it("shows the job, where the reader is, the list button and the job's details", async () => {
    const user = setupUser();
    const onInfo = jest.fn();
    render(
      <PhoneTopBar
        title="Health helpline calls"
        positionText="Item 4 of 12"
        listButton={<button type="button">Open the list of items</button>}
        onInfo={onInfo}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "Health helpline calls" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Item 4 of 12")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Open the list of items" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Completed")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "About this job" }));
    expect(onInfo).toHaveBeenCalledTimes(1);
  });

  it("says when the job is completed", () => {
    render(
      <PhoneTopBar
        title="Calls"
        positionText="Item 1 of 2"
        completed
        listButton={null}
        onInfo={() => {}}
      />,
    );
    expect(screen.getByText("Completed")).toBeInTheDocument();
  });
});

describe("PhoneQuestionsPanel", () => {
  const panel = (expanded: boolean, extra: {
      error?: string;
      cannotRate?: boolean;
      headingAction?: React.ReactNode;
    } = {}) => {
    const onExpand = jest.fn();
    const onCollapse = jest.fn();
    const view = render(
      <PhoneQuestionsPanel
        expanded={expanded}
        onExpand={onExpand}
        onCollapse={onCollapse}
        answered={1}
        total={3}
        answeredFlags={[true, false, false]}
        footer={<button type="button">Submit &amp; Next</button>}
        {...extra}
      >
        <p>Question one</p>
      </PhoneQuestionsPanel>,
    );
    return { ...view, onExpand, onCollapse };
  };

  it("shows only the handle and the footer while closed, and opens from the handle", async () => {
    const user = setupUser();
    const { onExpand } = panel(false);
    expect(screen.queryByText("Question one")).not.toBeInTheDocument();
    expect(screen.queryByText("Questions")).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Submit & Next" }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Show the questions" }));
    expect(onExpand).toHaveBeenCalledTimes(1);
  });

  it("shows the questions, the count and one bar per question when open", async () => {
    const user = setupUser();
    const { container, onCollapse } = panel(true);
    expect(screen.getByText("Question one")).toBeInTheDocument();
    expect(screen.getByText("1 of 3 answered")).toBeInTheDocument();
    const bars = container.querySelector(
      "[data-tutorial='job-progress'] > div",
    )!.children;
    expect(bars).toHaveLength(3);
    expect(bars[0]).toHaveClass("bg-green-500");
    expect(bars[1]).not.toHaveClass("bg-green-500");
    expect(
      screen.queryByRole("button", { name: "Show the questions" }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Hide the questions" }));
    expect(onCollapse).toHaveBeenCalledTimes(1);
  });

  it("draws the button beside the heading, and no count on an item that cannot be rated", () => {
    const { unmount } = panel(true, {
      headingAction: <button type="button">Cannot rate this item</button>,
    });
    expect(
      screen.getByRole("button", { name: "Cannot rate this item" }),
    ).toBeInTheDocument();
    unmount();
    panel(true, { cannotRate: true });
    expect(
      screen.getByRole("heading", { name: "Cannot be rated" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Questions")).not.toBeInTheDocument();
    expect(screen.queryByText("1 of 3 answered")).not.toBeInTheDocument();
  });

  it("shows a save error above the heading", () => {
    panel(true, { error: "Save failed (500)" });
    const error = screen.getByRole("alert");
    expect(error).toHaveTextContent("Save failed (500)");
    expect(
      error.compareDocumentPosition(screen.getByText("Questions")) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("still draws the questions where the window cannot watch their size", () => {
    delete (globalThis as { ResizeObserver?: unknown }).ResizeObserver;
    panel(true);
    expect(screen.getByText("Questions")).toBeInTheDocument();
  });

  it("lets only the questions give way on a short screen, keeping the arrows in reach", () => {
    panel(true);
    // jsdom lays nothing out, so this checks the rules that do it: the panel
    // may shrink, the questions may shrink, the footer may not.
    expect(screen.getByRole("region", { name: "Questions" })).toHaveClass(
      "min-h-0",
    );
    expect(screen.getByTestId("questions-scroll")).toHaveClass("min-h-0");
    expect(
      screen.getByRole("button", { name: "Submit & Next" }).closest(".border-t"),
    ).toHaveClass("shrink-0");
  });

  // Letting go reads how fast the finger was moving, so the tests keep the
  // clock: each movement below takes `ms`, slow unless a test says otherwise.
  let clock = 0;
  beforeEach(() => {
    clock = 1000;
    jest.spyOn(performance, "now").mockImplementation(() => clock);
  });
  afterEach(() => jest.restoreAllMocks());

  describe("dragging", () => {
    // jsdom has no pointer events of its own; a mouse event carries clientY.
    beforeAll(() => {
      if (!("PointerEvent" in window))
        (window as unknown as { PointerEvent: unknown }).PointerEvent =
          class extends MouseEvent {};
    });
    // jsdom lays nothing out: give the questions a length to grow into.
    const questionsLong = (px: number) =>
      Object.defineProperty(
        screen.getByTestId("questions-scroll").firstElementChild!,
        "scrollHeight",
        { configurable: true, value: px },
      );
    // The press lands on the handle; the finger then moves over the window.
    const dragBy = (el: HTMLElement, from: number, to: number, ms = 200) => {
      fireEvent.pointerDown(el, { clientY: from });
      clock += ms;
      fireEvent.pointerMove(window, { clientY: (from + to) / 2 });
      clock += ms;
      fireEvent.pointerMove(window, { clientY: to });
      fireEvent.pointerUp(window, { clientY: to });
    };

    it("follows the finger and stays at the height it is let go at", () => {
      panel(true);
      questionsLong(1000);
      dragBy(screen.getByTestId("questions-drag"), 600, 400);
      expect(screen.getByTestId("questions-scroll").style.height).toBe(
        "200px",
      );
    });

    it("drags by the heading too", () => {
      panel(true);
      questionsLong(1000);
      dragBy(screen.getByText("Questions"), 600, 450);
      expect(screen.getByTestId("questions-scroll").style.height).toBe(
        "150px",
      );
    });

    it("carries on to full height when the handle is flicked up", () => {
      panel(true);
      questionsLong(1000);
      window.innerHeight = 1000;
      dragBy(screen.getByTestId("questions-drag"), 600, 560, 16);
      expect(screen.getByTestId("questions-scroll").style.height).toBe(
        "800px",
      );
    });

    it("follows the finger exactly while moving, and slides once let go", () => {
      panel(true);
      questionsLong(1000);
      const scroll = screen.getByTestId("questions-scroll");
      fireEvent.pointerDown(screen.getByTestId("questions-drag"), {
        clientY: 600,
      });
      clock += 200;
      fireEvent.pointerMove(window, { clientY: 500 });
      expect(scroll.className).not.toContain("transition-[height]");
      fireEvent.pointerUp(window, { clientY: 500 });
      expect(scroll.className).toContain("transition-[height]");
    });

    it("closes when let go with almost nothing showing", () => {
      const { onCollapse } = panel(true);
      dragBy(screen.getByTestId("questions-drag"), 600, 560);
      expect(onCollapse).toHaveBeenCalledTimes(1);
    });

    it("opens when the closed handle is dragged up, and a drag is not a tap", () => {
      const { onExpand } = panel(false);
      const handle = screen.getByRole("button", { name: "Show the questions" });
      dragBy(handle, 700, 500);
      fireEvent.click(handle);
      expect(onExpand).toHaveBeenCalledTimes(1);
    });

    it("leaves the heading's own buttons to their clicks", () => {
      const { onCollapse } = panel(true);
      const hide = screen.getByRole("button", { name: "Hide the questions" });
      dragBy(hide, 600, 300);
      expect(screen.getByTestId("questions-scroll").style.height).toBe("");
      fireEvent.click(hide);
      expect(onCollapse).toHaveBeenCalledTimes(1);
    });
  });

  it("starts a new item at its first question", () => {
    const draw = (itemKey: string) => (
      <PhoneQuestionsPanel
        expanded
        onExpand={() => {}}
        onCollapse={() => {}}
        answered={0}
        total={1}
        answeredFlags={[false]}
        footer={null}
        itemKey={itemKey}
      >
        <p>Question one</p>
      </PhoneQuestionsPanel>
    );
    const { rerender } = render(draw("item-1"));
    const scroll = screen.getByTestId("questions-scroll");
    scroll.scrollTop = 300;
    rerender(draw("item-1"));
    expect(scroll.scrollTop).toBe(300);
    rerender(draw("item-2"));
    expect(scroll.scrollTop).toBe(0);
  });

  describe("swiping on the questions", () => {
    // jsdom lays nothing out: the questions area is 300 tall, its content
    // 1000, and the window 1000, so the panel may grow to 800.
    const setUp = (scrollTop = 0, tall = 300) => {
      const view = panel(true);
      const scroll = screen.getByTestId("questions-scroll");
      scroll.getBoundingClientRect = () => ({ height: tall }) as DOMRect;
      Object.defineProperty(scroll.firstElementChild!, "scrollHeight", {
        configurable: true,
        value: 1000,
      });
      scroll.scrollTop = scrollTop;
      window.innerHeight = 1000;
      return { ...view, scroll };
    };
    const swipe = (el: HTMLElement, from: number, to: number, ms = 200) => {
      fireEvent.touchStart(el, { touches: [{ clientY: from }] });
      clock += ms;
      fireEvent.touchMove(el, { touches: [{ clientY: (from + to) / 2 }] });
      clock += ms;
      fireEvent.touchMove(el, { touches: [{ clientY: to }] });
      fireEvent.touchEnd(el, { touches: [] });
    };

    it("grows the panel when swiped up on the questions", () => {
      const { scroll } = setUp();
      swipe(scroll, 600, 500);
      expect(scroll.style.height).toBe("400px");
    });

    it("carries on to full height when flicked up", () => {
      const { scroll } = setUp();
      swipe(scroll, 600, 560, 16);
      expect(scroll.style.height).toBe("800px");
    });

    it("closes when flicked down with the questions at the top", () => {
      const { scroll, onCollapse } = setUp(0);
      swipe(scroll, 400, 440, 16);
      expect(onCollapse).toHaveBeenCalledTimes(1);
    });

    it("stays where it is let go when the finger rested before lifting", () => {
      const { scroll, onCollapse } = setUp();
      fireEvent.touchStart(scroll, { touches: [{ clientY: 600 }] });
      clock += 16;
      fireEvent.touchMove(scroll, { touches: [{ clientY: 580 }] });
      clock += 16;
      fireEvent.touchMove(scroll, { touches: [{ clientY: 560 }] });
      clock += 300;
      fireEvent.touchEnd(scroll, { touches: [] });
      expect(scroll.style.height).toBe("340px");
      expect(onCollapse).not.toHaveBeenCalled();
    });

    it("stops growing at the tallest it can be, leaving the questions where they were", () => {
      const { scroll } = setUp();
      swipe(scroll, 900, 300);
      expect(scroll.style.height).toBe("800px");
      expect(scroll.scrollTop).toBe(0);
    });

    it("takes over a swipe that moves the panel, so the page does not scroll with it", () => {
      const { scroll } = setUp();
      fireEvent.touchStart(scroll, { touches: [{ clientY: 600 }] });
      // fireEvent answers false when the movement was taken over.
      expect(
        fireEvent.touchMove(scroll, { touches: [{ clientY: 500 }] }),
      ).toBe(false);
    });

    it("leaves a swipe up to the phone once the panel is as tall as it goes", () => {
      const { scroll } = setUp(0, 800);
      fireEvent.touchStart(scroll, { touches: [{ clientY: 600 }] });
      expect(
        fireEvent.touchMove(scroll, { touches: [{ clientY: 500 }] }),
      ).toBe(true);
      expect(
        fireEvent.touchMove(scroll, { touches: [{ clientY: 400 }] }),
      ).toBe(true);
      fireEvent.touchEnd(scroll, { touches: [] });
      expect(scroll.style.height).toBe("");
    });

    it("keeps the height it was swiped to after the questions are hidden and shown again", () => {
      const { scroll, rerender } = setUp();
      swipe(scroll, 600, 500);
      const draw = (expanded: boolean) => (
        <PhoneQuestionsPanel
          expanded={expanded}
          onExpand={() => {}}
          onCollapse={() => {}}
          answered={1}
          total={3}
          answeredFlags={[true, false, false]}
          footer={null}
        >
          <p>Question one</p>
        </PhoneQuestionsPanel>
      );
      rerender(draw(false));
      rerender(draw(true));
      expect(screen.getByTestId("questions-scroll").style.height).toBe("400px");
    });

    it("shrinks the panel when swiped down with the questions at the top", () => {
      const { scroll } = setUp(0);
      swipe(scroll, 400, 500);
      expect(scroll.style.height).toBe("200px");
    });

    it("leaves a swipe down to the questions while they are not at the top", () => {
      const { scroll } = setUp(150);
      swipe(scroll, 400, 500);
      expect(scroll.style.height).toBe("");
    });

    it("does not start shrinking part way through a swipe that scrolled the questions to the top", () => {
      const { scroll } = setUp(150);
      fireEvent.touchStart(scroll, { touches: [{ clientY: 400 }] });
      fireEvent.touchMove(scroll, { touches: [{ clientY: 450 }] });
      // The phone has scrolled the questions back to the top by now.
      scroll.scrollTop = 0;
      fireEvent.touchMove(scroll, { touches: [{ clientY: 600 }] });
      fireEvent.touchEnd(scroll, { touches: [] });
      expect(scroll.style.height).toBe("");
    });

    it("closes when swiped nearly shut", () => {
      const { scroll, onCollapse } = setUp(0);
      swipe(scroll, 300, 600);
      expect(onCollapse).toHaveBeenCalledTimes(1);
    });

    it("grows no further than the room the item above can give up", () => {
      render(
        <div>
          <main
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => ({ height: 150 }) as DOMRect;
            }}
          />
          <PhoneQuestionsPanel
            expanded
            onExpand={() => {}}
            onCollapse={() => {}}
            answered={0}
            total={1}
            answeredFlags={[false]}
            footer={null}
          >
            <p>Question one</p>
          </PhoneQuestionsPanel>
        </div>,
      );
      const scroll = screen.getByTestId("questions-scroll");
      scroll.getBoundingClientRect = () => ({ height: 300 }) as DOMRect;
      Object.defineProperty(scroll.firstElementChild!, "scrollHeight", {
        configurable: true,
        value: 1000,
      });
      window.innerHeight = 1000;
      swipe(scroll, 900, 500);
      // 300 now, plus the 150 of the item above less the 16 the panel
      // already lies over.
      expect(scroll.style.height).toBe("434px");
    });

    it("leaves a tap alone", () => {
      const { scroll, onCollapse } = setUp(0);
      swipe(scroll, 400, 403);
      expect(scroll.style.height).toBe("");
      expect(onCollapse).not.toHaveBeenCalled();
    });
  });

  it("shows a save error with the questions down too", () => {
    panel(false, { error: "Save failed (500)" });
    expect(screen.getByRole("alert")).toHaveTextContent("Save failed (500)");
  });

  it("fades the bottom of the questions only while there is more below", () => {
    panel(true);
    const scroll = screen.getByTestId("questions-scroll");
    expect(screen.queryByTestId("questions-fade")).not.toBeInTheDocument();

    setScroll(scroll, { top: 0, client: 300, total: 800 });
    act(() => resizeCallbacks.forEach((cb) => cb()));
    expect(screen.getByTestId("questions-fade")).toBeInTheDocument();

    setScroll(scroll, { top: 500, client: 300, total: 800 });
    act(() => {
      scroll.dispatchEvent(new Event("scroll"));
    });
    expect(screen.queryByTestId("questions-fade")).not.toBeInTheDocument();
  });
});

describe("PhoneFooter", () => {
  it("steps between items around the page's main button", async () => {
    const user = setupUser();
    const onPrev = jest.fn();
    const onNext = jest.fn();
    render(
      <PhoneFooter
        onPrev={onPrev}
        onNext={onNext}
        main={<button type="button">Label this item</button>}
      />,
    );
    const [prev, main, next] = screen.getAllByRole("button");
    expect(prev).toHaveAccessibleName("Previous item");
    expect(main).toHaveTextContent("Label this item");
    expect(next).toHaveAccessibleName("Next item");
    await user.click(prev);
    await user.click(next);
    expect(onPrev).toHaveBeenCalledTimes(1);
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("greys out the arrows at either end of the list", () => {
    render(
      <PhoneFooter
        onPrev={() => {}}
        onNext={() => {}}
        prevDisabled
        nextDisabled
        main={null}
      />,
    );
    expect(screen.getByRole("button", { name: "Previous item" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Next item" })).toBeDisabled();
  });
});
