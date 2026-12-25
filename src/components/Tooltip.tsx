"use client";

import React, { useState, useRef, useEffect, useLayoutEffect } from "react";
import { createPortal } from "react-dom";

/** How long the pointer rests on something before its hover text shows, so
 *  moving across it on the way to somewhere else shows nothing. */
export const TOOLTIP_DELAY_MS = 500;

/** What a tap does on its own: these keep doing it on a phone. */
const TAP_TARGETS =
  'a, button, input, select, textarea, label, [role="button"], [role="checkbox"], [role="switch"], [role="tab"], [role="menuitem"]';

/** What a tap on a phone does when it lands on something that is not a
 *  button or a link. A phone has no hovering, so without this the hover text
 *  never shows there.
 *  - "show": shows the hover text, and the row or card it sits in does not open.
 *  - "openRow": the row or card opens as before, and the hover text shows only
 *    when it sits in nothing that opens. For a name cut short in a row.
 *  - "ignore": shows nothing, as before. For something with its own click. */
export type TooltipPhoneTap = "show" | "openRow" | "ignore";

/** Whether a tap on `target`, inside `trigger`, should show the hover text. */
export function tapShowsHoverText(
  target: Element,
  trigger: Element,
  onPhoneTap: TooltipPhoneTap,
): boolean {
  const control = target.closest(TAP_TARGETS);
  // A button or link inside the hover area does its own job, and shows why
  // only when it is greyed out.
  if (control && trigger.contains(control))
    return (
      control.matches(":disabled") ||
      control.getAttribute("aria-disabled") === "true"
    );
  if (onPhoneTap === "ignore") return false;
  if (onPhoneTap === "openRow") return !control;
  return true;
}

type TooltipProps = {
  /** Nothing shows while this is empty, for a note only some states need. */
  content: React.ReactNode;
  children: React.ReactNode;
  position?: "top" | "bottom" | "left" | "right";
  className?: string;
  /** Above or below, line the popup's right edge up with the trigger's own
   *  instead of centring it. For a wide popup near the right of the window. */
  alignEnd?: boolean;
  /** Styles on the popup itself. Use this for width: a utility class would
   *  fight the built-in cap and lose, depending on stylesheet order. */
  contentStyle?: React.CSSProperties;
  /** The pointer moves through the popup to whatever is under it. */
  passThrough?: boolean;
  /** A click leaves it open: for a popup holding buttons that act in place,
   *  such as copy buttons, or a trigger that only explains itself, which a
   *  phone can only tap. */
  keepOpenOnClick?: boolean;
  /** What a tap on a phone does. See `TooltipPhoneTap`. */
  onPhoneTap?: TooltipPhoneTap;
};

export function Tooltip({
  content,
  children,
  position = "top",
  className = "",
  alignEnd = false,
  contentStyle,
  passThrough = false,
  keepOpenOnClick = false,
  onPhoneTap = "show",
}: TooltipProps) {
  const [isVisible, setIsVisible] = useState(false);
  // `side` is the side the popup ended up on, which is not always the one
  // asked for: near the top or bottom of the window it flips to the other
  // side rather than sliding over the thing it describes.
  const [tooltipPosition, setTooltipPosition] = useState({
    top: 0,
    left: 0,
    side: position,
  });
  const triggerRef = useRef<HTMLDivElement>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  // Closing is delayed so the pointer can cross the 8px gap between the
  // trigger and the popup without the popup vanishing on the way. Hovering
  // the popup itself cancels the pending close, so a popup holding pills or
  // links can be read and reached.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Set by a tap on a phone that opened the hover text, until it closes. The
  // click that follows the tap must neither close it nor open the row behind.
  const [openedByTap, setOpenedByTap] = useState(false);

  const openTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelOpen = () => {
    if (openTimer.current) clearTimeout(openTimer.current);
  };

  // Cleared and forgotten together, so "is a close pending" stays truthful.
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = null;
  };
  // An open popup stays open at once; a closed one waits.
  const show = () => {
    cancelClose();
    cancelOpen();
    openTimer.current = setTimeout(() => setIsVisible(true), TOOLTIP_DELAY_MS);
  };
  const hide = () => {
    cancelOpen();
    cancelClose();
    closeTimer.current = setTimeout(() => {
      closeTimer.current = null;
      setIsVisible(false);
      setOpenedByTap(false);
    }, 150);
  };
  const hideNow = () => {
    cancelOpen();
    cancelClose();
    setIsVisible(false);
    setOpenedByTap(false);
  };

  // A pointer down on a touch screen, then lifted without scrolling: a tap.
  // Lifting is also where a greyed-out button can be read, since it gets no
  // click.
  const onPointerUp = (e: React.PointerEvent) => {
    if (e.pointerType !== "touch" || !content || !triggerRef.current) return;
    if (!tapShowsHoverText(e.target as Element, triggerRef.current, onPhoneTap))
      return;
    cancelOpen();
    cancelClose();
    setOpenedByTap(true);
    setIsVisible(true);
  };

  // Tapping anywhere else closes hover text a tap opened.
  useEffect(() => {
    if (!openedByTap) return;
    const close = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        tooltipRef.current?.contains(target)
      )
        return;
      // Written out rather than calling hideNow, which is a new function on
      // every render.
      if (openTimer.current) clearTimeout(openTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      closeTimer.current = null;
      setIsVisible(false);
      setOpenedByTap(false);
    };
    document.addEventListener("pointerdown", close, true);
    return () => document.removeEventListener("pointerdown", close, true);
  }, [openedByTap]);

  useEffect(
    () => () => {
      if (openTimer.current) clearTimeout(openTimer.current);
      if (closeTimer.current) clearTimeout(closeTimer.current);
      closeTimer.current = null;
    },
    [],
  );

  const updateTooltipPosition = () => {
    if (!triggerRef.current) return;
    // A click has already asked this to close and the popup is living out its
    // grace period. Re-measuring now can catch the trigger mid-teardown, e.g.
    // its tab being hidden, and park the popup in the corner on the way out.
    if (closeTimer.current) return;

    const rect = triggerRef.current.getBoundingClientRect();
    const tooltipHeight = tooltipRef.current?.offsetHeight || 0;
    const tooltipWidth = tooltipRef.current?.offsetWidth || 0;
    const padding = 12; // Minimum distance from viewport edge
    let top = 0;
    let left = 0;

    // Flip to the opposite side when the popup would not fit, and only when
    // it does fit there. Sliding it back into view instead would park it on
    // top of the thing it describes, hiding it and leaving the arrow
    // pointing at nothing.
    const fitsAbove = rect.top - tooltipHeight - 8 >= padding;
    const fitsBelow =
      rect.bottom + 8 + tooltipHeight <= window.innerHeight - padding;
    const fitsLeft = rect.left - tooltipWidth - 8 >= padding;
    const fitsRight =
      rect.right + 8 + tooltipWidth <= window.innerWidth - padding;

    let side = position;
    if (position === "top" && !fitsAbove && fitsBelow) side = "bottom";
    else if (position === "bottom" && !fitsBelow && fitsAbove) side = "top";
    else if (position === "left" && !fitsLeft && fitsRight) side = "right";
    else if (position === "right" && !fitsRight && fitsLeft) side = "left";

    switch (side) {
      case "top":
        top = rect.top - tooltipHeight - 8;
        left = alignEnd ? rect.right : rect.left + rect.width / 2;
        break;
      case "bottom":
        top = rect.bottom + 8;
        left = alignEnd ? rect.right : rect.left + rect.width / 2;
        break;
      case "left":
        top = rect.top + rect.height / 2;
        left = rect.left - tooltipWidth - 8;
        break;
      case "right":
        top = rect.top + rect.height / 2;
        left = rect.right + 8;
        break;
    }

    // Clamp horizontal position to keep tooltip within viewport. What `left`
    // means depends on the alignment: the popup's centre, or its right edge.
    if (side === "top" || side === "bottom") {
      const before = alignEnd ? tooltipWidth : tooltipWidth / 2;
      const after = alignEnd ? 0 : tooltipWidth / 2;
      const minLeft = before + padding;
      const maxLeft = window.innerWidth - after - padding;
      left = Math.max(minLeft, Math.min(maxLeft, left));
    } else {
      // For left/right positions, ensure tooltip doesn't go off horizontally
      if (left < padding) {
        left = padding;
      } else if (left + tooltipWidth > window.innerWidth - padding) {
        left = window.innerWidth - tooltipWidth - padding;
      }
    }

    // Clamp vertical position to keep tooltip within viewport
    if (top < padding) {
      top = padding;
    } else if (top + tooltipHeight > window.innerHeight - padding) {
      top = window.innerHeight - tooltipHeight - padding;
    }

    setTooltipPosition({ top, left, side });
  };

  // Placed before it is painted, or it flashes in the corner first.
  useLayoutEffect(() => {
    if (isVisible) {
      // Initial position calculation
      updateTooltipPosition();

      // Update position after tooltip renders to get accurate dimensions
      const timeoutId = setTimeout(() => {
        updateTooltipPosition();
      }, 0);

      window.addEventListener("scroll", updateTooltipPosition, true);
      window.addEventListener("resize", updateTooltipPosition);

      return () => {
        clearTimeout(timeoutId);
        window.removeEventListener("scroll", updateTooltipPosition, true);
        window.removeEventListener("resize", updateTooltipPosition);
      };
    }
  }, [isVisible, position, content]);

  const arrowClasses = {
    top: "top-full left-1/2 -translate-x-1/2 -mt-1 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-t-[6px] border-t-white",
    bottom:
      "bottom-full left-1/2 -translate-x-1/2 -mb-1 w-0 h-0 border-l-[6px] border-l-transparent border-r-[6px] border-r-transparent border-b-[6px] border-b-white",
    left: "left-full top-1/2 -translate-y-1/2 -ml-1 w-0 h-0 border-t-[6px] border-t-transparent border-b-[6px] border-b-transparent border-l-[6px] border-l-white",
    right:
      "right-full top-1/2 -translate-y-1/2 -mr-1 w-0 h-0 border-t-[6px] border-t-transparent border-b-[6px] border-b-transparent border-r-[6px] border-r-white",
  };

  const tooltipContent = isVisible && content && (
    <div
      ref={tooltipRef}
      className={`fixed z-[9999] ${passThrough ? "pointer-events-none" : ""}`}
      onMouseEnter={show}
      onMouseLeave={hide}
      // Clicking something inside the popup usually opens a dialog over it,
      // and the pointer never leaves, so close the popup on the way. Closing
      // is left to `hide`'s timer on purpose: closing here and now tears the
      // popup down mid-click, and whatever was clicked never gets to run.
      onClickCapture={keepOpenOnClick ? undefined : hide}
      style={{
        top: `${tooltipPosition.top}px`,
        left: `${tooltipPosition.left}px`,
        transform:
          tooltipPosition.side === "top" || tooltipPosition.side === "bottom"
            ? alignEnd
              ? "translateX(-100%)"
              : "translateX(-50%)"
            : "translateY(-50%)",
      }}
    >
      <div
        className={`px-3 py-2 text-xs text-gray-900 bg-white rounded-lg shadow-lg whitespace-normal break-words max-w-64 w-max`}
        style={contentStyle}
      >
        {content}
        {/* Arrow */}
        <div
          className={`absolute ${arrowClasses[tooltipPosition.side]} ${
            alignEnd &&
            (tooltipPosition.side === "top" ||
              tooltipPosition.side === "bottom")
              ? "left-auto right-4 translate-x-0"
              : ""
          }`}
        ></div>
      </div>
    </div>
  );

  return (
    <>
      <div
        ref={triggerRef}
        className={`relative ${className}`}
        onMouseEnter={show}
        onMouseLeave={hide}
        onPointerUp={onPointerUp}
        // The click after a tap that opened the hover text stops here, so
        // the row or card around it does not open, unless it should.
        onClick={(e) => {
          if (!openedByTap || onPhoneTap === "openRow") return;
          e.preventDefault();
          e.stopPropagation();
        }}
        // Hide on click too: clicking the trigger often opens a dialog/overlay
        // on top of it, so the pointer never physically leaves and no
        // mouseleave fires — leaving the tooltip stuck on screen. Use the
        // capture phase so it still fires when the child button calls
        // stopPropagation() in its own (bubble-phase) onClick.
        // A click inside the popup also reaches here, because the popup is
        // drawn as part of this component; the popup decides that one itself.
        onClickCapture={(e) => {
          if (openedByTap) return;
          if (
            !keepOpenOnClick &&
            !tooltipRef.current?.contains(e.target as Node)
          )
            hideNow();
        }}
      >
        {children}
      </div>
      {typeof window !== "undefined" &&
        createPortal(tooltipContent, document.body)}
    </>
  );
}
