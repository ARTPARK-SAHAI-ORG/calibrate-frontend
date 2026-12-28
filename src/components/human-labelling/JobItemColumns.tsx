"use client";

import type { CSSProperties, ReactNode, Ref } from "react";
import { ResizeHandle } from "@/components/test-results/shared";
import { useSavedColumnWidth } from "@/hooks/useSavedColumnWidth";

const WIDTH_KEY = "calibrate:labelling-right-column-width";
const MIN_PERCENT = 20;
const MAX_PERCENT = 70;

/**
 * The item on the left and the evaluators on the right of a labelling job,
 * each scrolling on its own, on a laptop (a phone has its own layout). A labeller can drag the
 * divider between them; someone only reading gets fixed widths and no divider.
 */
export function JobItemColumns({
  taskType,
  canResize,
  leftHasOwnPadding,
  left,
  leftTop,
  right,
  rightRef,
}: {
  taskType: string;
  canResize: boolean;
  leftHasOwnPadding: boolean;
  left: ReactNode;
  /** Drawn across the top of the left column, above its scrolling content. */
  leftTop?: ReactNode;
  right: ReactNode;
  rightRef: Ref<HTMLDivElement>;
}) {
  const isSpeech = taskType === "stt" || taskType === "tts";
  const { percent, startDrag } = useSavedColumnWidth(
    WIDTH_KEY,
    isSpeech ? 50 : 40,
    MIN_PERCENT,
    MAX_PERCENT,
  );

  const leftWidth = canResize
    ? "md:flex-1 md:min-w-0"
    : `${isSpeech ? "md:flex-1" : "md:flex-[6]"} md:border-r border-border`;
  const rightWidth = canResize
    ? "md:w-[var(--right-column-width)] md:shrink-0"
    : isSpeech
      ? "md:flex-1"
      : "md:flex-[4]";

  return (
    <>
      <div className={`${leftWidth} min-h-0 flex flex-col`}>
        {leftTop}
        <div
          className={`flex-1 min-h-0 overflow-y-auto px-6 ${
            leftHasOwnPadding ? "pb-6" : "py-6"
          }`}
        >
          <div data-tutorial="job-item">{left}</div>
        </div>
      </div>
      {canResize && (
        <ResizeHandle onMouseDown={startDrag} label="Resize the columns" />
      )}
      <div
        ref={rightRef}
        style={
          canResize
            ? ({ "--right-column-width": `${percent}%` } as CSSProperties)
            : undefined
        }
        className={`${rightWidth} min-h-0 overflow-y-auto scroll-pt-28 p-6`}
      >
        {right}
      </div>
    </>
  );
}
