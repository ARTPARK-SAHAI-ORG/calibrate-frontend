"use client";

import { useCallback, useState } from "react";
import { useMouseDrag } from "./useMouseDrag";

/**
 * A pixel width the user can drag a handle to resize, clamped to
 * [min, max]. `direction: "grow-right"` is for a panel that sits to the
 * LEFT of its handle (dragging right makes it wider); `"grow-left"` is
 * for a panel that sits to the RIGHT of its handle, anchored to the far
 * edge (dragging right makes it narrower). Not persisted — resets to
 * `initial` on remount.
 *
 * `keepNeighbourAtLeast` stops the drag before the column on the other side
 * of the handle gets narrower than that many pixels. That column is measured
 * when the drag starts, so this works whatever the window's width.
 */
export function useResizableWidth(
  initial: number,
  min: number,
  max: number,
  direction: "grow-right" | "grow-left" = "grow-right",
  keepNeighbourAtLeast?: number,
) {
  const [width, setWidth] = useState(initial);
  const beginDrag = useMouseDrag();

  const startDrag = useCallback(
    (e: React.MouseEvent) => {
      const startX = e.clientX;
      const handle = e.currentTarget as HTMLElement | null;
      const [panel, neighbour] =
        direction === "grow-right"
          ? [handle?.previousElementSibling, handle?.nextElementSibling]
          : [handle?.nextElementSibling, handle?.previousElementSibling];
      const guarded = keepNeighbourAtLeast !== undefined && neighbour;
      // The page may already show this column narrower than `width`, when
      // the neighbour's own minimum leaves it less room. Start from what is
      // on screen, so the first part of a drag is never spent catching up.
      const base =
        guarded && panel
          ? Math.min(width, panel.getBoundingClientRect().width)
          : width;
      const room = guarded
        ? neighbour.getBoundingClientRect().width - keepNeighbourAtLeast
        : Infinity;
      // A neighbour already below its minimum stops this column growing,
      // but never pushes it narrower than it is.
      const upper = Math.min(max, base + Math.max(0, room));
      beginDrag(e, (ev) => {
        const delta = ev.clientX - startX;
        const signed = direction === "grow-right" ? delta : -delta;
        setWidth(Math.min(upper, Math.max(min, base + signed)));
      });
    },
    [width, direction, min, max, keepNeighbourAtLeast, beginDrag],
  );

  return { width, startDrag };
}
