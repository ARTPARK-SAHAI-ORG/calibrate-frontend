"use client";

import { useEffect } from "react";

/**
 * Escape-to-close plus arrow-key previous/next for a full-screen detail
 * dialog (the trace dialog, the labelling item dialog). Skips the arrow keys
 * while focus is in a text field or a video, so arrow-navigating text or
 * seeking in the video doesn't also step the dialog.
 *
 * `onClose` is optional: leave it out for a dialog that holds unsaved work or
 * opens windows of its own, where Escape closing the whole thing would throw
 * away what the reader was doing. The arrow keys work either way.
 */
export function useDialogNavKeys({
  isOpen,
  onClose,
  hasPrev,
  onPrev,
  hasNext,
  onNext,
  vertical = false,
}: {
  isOpen: boolean;
  onClose?: () => void;
  hasPrev?: boolean;
  onPrev?: () => void;
  hasNext?: boolean;
  onNext?: () => void;
  /** Steps with the up and down arrows, for a list that runs down the page. */
  vertical?: boolean;
}) {
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (onClose) onClose();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target) {
        const tag = target.tagName;
        if (
          tag === "INPUT" ||
          tag === "TEXTAREA" ||
          tag === "SELECT" ||
          tag === "VIDEO" ||
          target.isContentEditable
        ) {
          return;
        }
      }
      const prevKey = vertical ? "ArrowUp" : "ArrowLeft";
      const nextKey = vertical ? "ArrowDown" : "ArrowRight";
      if (e.key === prevKey && hasPrev && onPrev) {
        e.preventDefault();
        onPrev();
      } else if (e.key === nextKey && hasNext && onNext) {
        e.preventDefault();
        onNext();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [isOpen, onClose, hasPrev, hasNext, onPrev, onNext, vertical]);
}
