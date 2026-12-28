"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { ErrorNote } from "@/components/ui";
import { BRAND_FILL } from "@/lib/branding";
import { FlagIcon } from "../CannotRateCard";

// The pieces of the labelling page on a phone. They only draw: the page hands
// them their content and decides what every button does.

const ICON_BUTTON =
  "w-11 h-11 shrink-0 flex items-center justify-center text-foreground cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-foreground/30 rounded-md";

const SIDE_BUTTON =
  "w-12 h-12 shrink-0 flex items-center justify-center rounded-xl border border-foreground/20 bg-background text-foreground cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-foreground/30";

/** Classes for the big button the page puts in `PhoneFooter`'s `main`: the
 *  workspace colour, black when it has none. */
export const PHONE_MAIN_BUTTON = `flex-1 min-w-0 h-12 rounded-xl ${BRAND_FILL} text-base font-semibold cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 outline-none focus-visible:ring-2 focus-visible:ring-foreground/30`;

/** The small bar at the top of a panel that slides up from the bottom. */
export function GrabHandle() {
  return (
    <span
      aria-hidden
      className="block w-9 h-[5px] rounded-full bg-foreground/25 mx-auto"
    />
  );
}

function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}

/** The green Completed tag beside a finished job's name. */
export function CompletedPill() {
  return (
    <span className="shrink-0 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium border border-green-200 bg-green-100 text-green-700 dark:border-green-500/30 dark:bg-green-500/20 dark:text-green-400">
      <svg
        className="w-3 h-3"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={3}
        aria-hidden
      >
        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
      </svg>
      Completed
    </span>
  );
}

/** The row across the top: the list button, the job's name with where the
 *  reader is in it, and the "i" that opens what the job is. */
export function PhoneTopBar({
  title,
  positionText,
  completed,
  listButton,
  onInfo,
}: {
  title: string;
  positionText: ReactNode;
  completed?: boolean;
  listButton: ReactNode;
  onInfo: () => void;
}) {
  return (
    <header className="h-[60px] shrink-0 flex items-center px-1.5">
      {listButton}
      <div className="flex-1 min-w-0 text-center">
        <h1 className="text-base leading-[22px] font-semibold truncate">
          {title}
        </h1>
        <div className="flex items-center justify-center gap-1.5 text-[13px] leading-[18px] text-muted-foreground">
          {positionText}
          {completed && <CompletedPill />}
        </div>
      </div>
      <button
        type="button"
        aria-label="About this job"
        onClick={onInfo}
        className={ICON_BUTTON}
      >
        <svg
          className="w-[18px] h-[18px]"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={1.75}
          aria-hidden
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z"
          />
        </svg>
      </button>
    </header>
  );
}

// Movement before a press on the handle counts as a drag, not a tap.
const DRAG_START = 6;
// Let go with less of the questions showing than this and the panel closes.
const CLOSE_BELOW = 72;
// The most of the screen the questions may take when dragged up.
const MAX_SHARE = 0.8;
// A finger moving faster than this when it lets go, in pixels per
// millisecond, flicked the panel: it carries on to full height or closes.
const FLICK = 0.5;

/** Follows the finger so that letting go can tell a flick from a drag. */
function fingerSpeed() {
  let prev = { y: 0, t: 0 };
  let last = { y: 0, t: 0 };
  return {
    start(y: number) {
      prev = last = { y, t: performance.now() };
    },
    at(y: number) {
      prev = last;
      last = { y, t: performance.now() };
    },
    /** Upward positive; nothing once the finger rested before letting go. */
    atRelease() {
      if (performance.now() - last.t > 100 || last.t === prev.t) return 0;
      return (prev.y - last.y) / (last.t - prev.t);
    },
  };
}

/** The white panel at the bottom of the page holding the questions. Closed,
 *  it shows only its handle and `footer`; its handle and heading drag it to
 *  any height. Put it last in a full-height column: it overlaps what is above
 *  it by 16px. */
export function PhoneQuestionsPanel({
  expanded,
  onExpand,
  onCollapse,
  answered,
  total,
  answeredFlags,
  error,
  footer,
  itemKey,
  cannotRate = false,
  headingAction,
  children,
}: {
  expanded: boolean;
  onExpand: () => void;
  onCollapse: () => void;
  answered: number;
  total: number;
  /** One per question, true once it has an answer. */
  answeredFlags: boolean[];
  error?: ReactNode;
  footer: ReactNode;
  /** Changes with the item on screen: a new item starts at its first question. */
  itemKey?: string;
  /** The item is marked as one that cannot be rated: there are no questions. */
  cannotRate?: boolean;
  /** The button beside the heading. */
  headingAction?: ReactNode;
  children: ReactNode;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  // The tallest the questions may be: never past most of the screen, never
  // past their own length, and never past the room the item above can give up,
  // less the 16px the panel already lies over it, so the panel never covers
  // what sits above the item.
  const tallestNow = () => {
    const now = scrollRef.current?.getBoundingClientRect().height ?? 0;
    const above = sectionRef.current?.previousElementSibling;
    return Math.min(
      window.innerHeight * MAX_SHARE,
      contentRef.current?.scrollHeight ?? Infinity,
      above ? now + above.getBoundingClientRect().height - 16 : Infinity,
    );
  };
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [itemKey]);
  const contentRef = useRef<HTMLDivElement>(null);
  // Fades the bottom of the questions only while there is more below.
  const [moreBelow, setMoreBelow] = useState(false);
  const measure = useCallback(() => {
    const el = scrollRef.current;
    if (el) setMoreBelow(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  }, []);
  useEffect(() => {
    if (!expanded) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    if (scrollRef.current) observer.observe(scrollRef.current);
    if (contentRef.current) observer.observe(contentRef.current);
    return () => observer.disconnect();
  }, [expanded, measure]);

  // The handle and the heading drag the panel up and down. Let go and it stays
  // at that height; let go with almost nothing showing and it closes. Null is
  // the height it opens at, before anyone drags it.
  const [height, setHeight] = useState<number | null>(null);
  // While a finger moves the panel it follows exactly; once let go, it slides.
  const [moving, setMoving] = useState(false);
  // Letting go: a flick up carries on to full height, a flick down or almost
  // nothing showing closes, and anything else stays where it was let go.
  const letGo = (speed: number, last: number) => {
    setMoving(false);
    if (speed > FLICK) setHeight(tallestNow());
    else if (speed < -FLICK || last < CLOSE_BELOW) {
      setHeight(null);
      onCollapse();
    }
  };
  // A drag ends in a click on the handle, which must not toggle the panel.
  const dragged = useRef(false);
  // Opening swaps the closed handle for the open one, so the drag follows the
  // finger on the whole window rather than on the element it started on.
  const startDrag = (e: ReactPointerEvent<HTMLElement>) => {
    // The heading's own buttons keep their clicks.
    const button = (e.target as Element).closest("button");
    if (button && button !== e.currentTarget) return;
    const fromY = e.clientY;
    const start = expanded
      ? (scrollRef.current?.getBoundingClientRect().height ?? 0)
      : 0;
    let moved = false;
    let opened = expanded;
    let last = start;
    const max = tallestNow();
    const speed = fingerSpeed();
    speed.start(fromY);
    dragged.current = false;
    const move = (ev: PointerEvent) => {
      const up = fromY - ev.clientY;
      speed.at(ev.clientY);
      if (!moved && Math.abs(up) < DRAG_START) return;
      if (!moved) setMoving(true);
      moved = true;
      dragged.current = true;
      if (!opened) {
        opened = true;
        onExpand();
      }
      last = Math.min(Math.max(0, start + up), max);
      setHeight(last);
    };
    const end = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      if (moved) letGo(speed.atRelease(), last);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  };
  const dragProps = { onPointerDown: startDrag };

  // A swipe on the questions themselves moves the panel first, the way panels
  // in phone apps work: up grows it until it is as tall as it can go, down
  // shrinks it while the questions are scrolled to the top. Any other swipe is
  // left to the phone, which scrolls the questions itself. A short tap is left
  // alone too, so it still picks an answer.
  const letGoRef = useRef(letGo);
  useEffect(() => {
    letGoRef.current = letGo;
  });
  useEffect(() => {
    const el = scrollRef.current;
    if (!expanded || !el) return;
    let max = 0;
    let fromY = 0;
    let start = 0;
    let last = 0;
    let mode: "resize" | "scroll" | null = null;
    const speed = fingerSpeed();
    const onStart = (e: TouchEvent) => {
      fromY = e.touches[0].clientY;
      speed.start(fromY);
      start = last = el.getBoundingClientRect().height;
      max = tallestNow();
      mode = null;
    };
    const onMove = (e: TouchEvent) => {
      if (mode === "scroll") return;
      const y = e.touches[0].clientY;
      const up = fromY - y;
      speed.at(y);
      if (mode === null) {
        if (Math.abs(up) < DRAG_START) return;
        mode =
          (up > 0 && start < max - 1) || (up < 0 && el.scrollTop <= 0)
            ? "resize"
            : "scroll";
        if (mode === "scroll") return;
        setMoving(true);
      }
      if (e.cancelable) e.preventDefault();
      last = Math.min(Math.max(0, start + up), max);
      setHeight(last);
    };
    const onEnd = () => {
      if (mode === "resize") letGoRef.current(speed.atRelease(), last);
      mode = null;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, [expanded]);


  return (
    <section
      ref={sectionRef}
      aria-label="Questions"
      className="relative z-[2] min-h-0 flex flex-col -mt-4 bg-background rounded-t-[20px] shadow-[0_-6px_24px_rgba(20,30,60,0.16)] px-4 pt-2 pb-[max(1rem,env(safe-area-inset-bottom))]"
    >
      {/* On a short screen only the questions give way: the heading and the
          arrows below them always stay on screen. */}
      {!expanded && (
        <button
          type="button"
          aria-label="Show the questions"
          onClick={() => {
            if (dragged.current) dragged.current = false;
            else onExpand();
          }}
          {...dragProps}
          className="block w-full -mt-2 pt-3 pb-2 shrink-0 cursor-grab touch-none select-none"
        >
          <GrabHandle />
        </button>
      )}
      {/* Shown with the questions down too: a save can fail on the way to
          another item, and the reader is kept on this one. */}
      {error && !expanded && (
        <ErrorNote className="mt-1.5 mb-1 shrink-0">{error}</ErrorNote>
      )}
      {expanded && (
        <>
          <div
            data-testid="questions-drag"
            {...dragProps}
            className="shrink-0 -mt-2 pt-3 cursor-grab touch-none select-none"
          >
            <GrabHandle />
          </div>
          {error && (
            <ErrorNote className="mt-1.5 mb-1 shrink-0">{error}</ErrorNote>
          )}
          <div
            {...dragProps}
            className="shrink-0 flex items-center justify-between -mr-3 mt-2 mb-2 touch-none select-none"
          >
            {cannotRate ? (
              <h2 className="flex items-center gap-2 text-lg leading-6 font-semibold text-red-700 dark:text-red-400">
                <FlagIcon className="w-[18px] h-[18px] shrink-0" />
                Cannot be rated
              </h2>
            ) : (
              <h2 className="text-lg leading-6 font-semibold">Questions</h2>
            )}
            <div className="flex items-center">
              {headingAction}
              <button
                type="button"
                aria-label="Hide the questions"
                onClick={onCollapse}
                className={ICON_BUTTON}
              >
                <Icon d="m6 9 6 6 6-6" size={18} />
              </button>
            </div>
          </div>
          {!cannotRate && (
            <div data-tutorial="job-progress" className="shrink-0 mb-2.5">
              <div className="flex gap-1">
                {answeredFlags.map((done, i) => (
                  <span
                    key={i}
                    className={`flex-1 h-1 rounded-sm ${
                      done ? "bg-green-500" : "bg-foreground/10"
                    }`}
                  />
                ))}
              </div>
              <p className="mt-2 text-[13px] font-medium text-muted-foreground">
                {answered} of {total} answered
              </p>
            </div>
          )}
          <div
            ref={scrollRef}
            onScroll={measure}
            data-testid="questions-scroll"
            className={`min-h-0 max-h-[55dvh] overflow-y-auto overscroll-contain -mx-4 px-4 ${
              moving ? "" : "transition-[height] duration-300 ease-out"
            }`}
            style={height !== null ? { height, maxHeight: "none" } : undefined}
          >
            <div ref={contentRef}>{children}</div>
          </div>
          {/* Laid over the bottom of the questions, not cut out of them,
              which the phone would have to redraw on every scroll. */}
          {moreBelow && (
            <div
              aria-hidden
              data-testid="questions-fade"
              className="relative shrink-0 -mx-4 -mt-10 h-10 pointer-events-none bg-gradient-to-t from-background to-transparent"
            />
          )}
        </>
      )}
      <div className="shrink-0 mt-3 pt-3 border-t border-border">{footer}</div>
    </section>
  );
}

/** The row at the very bottom: previous item, the page's main button, next item. */
export function PhoneFooter({
  onPrev,
  onNext,
  prevDisabled,
  nextDisabled,
  main,
}: {
  onPrev: () => void;
  onNext: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  main: ReactNode;
}) {
  return (
    <div className="flex gap-2">
      <button
        type="button"
        aria-label="Previous item"
        onClick={onPrev}
        disabled={prevDisabled}
        className={SIDE_BUTTON}
      >
        <Icon d="m15 6-6 6 6 6" />
      </button>
      {main}
      <button
        type="button"
        aria-label="Next item"
        onClick={onNext}
        disabled={nextDisabled}
        className={SIDE_BUTTON}
      >
        <Icon d="m9 6 6 6-6 6" />
      </button>
    </div>
  );
}
