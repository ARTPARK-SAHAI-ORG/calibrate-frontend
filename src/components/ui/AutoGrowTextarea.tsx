"use client";

import { useLayoutEffect, useRef, type TextareaHTMLAttributes } from "react";

/** A text box that grows with its text, then scrolls inside once it reaches
 *  `maxRows` lines. */
export function AutoGrowTextarea({
  maxRows = 6,
  rows = 2,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { maxRows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const s = getComputedStyle(el);
    const px = (v: string) => parseFloat(v) || 0;
    const lineHeight = px(s.lineHeight) || 20;
    const padding = px(s.paddingTop) + px(s.paddingBottom);
    const border = px(s.borderTopWidth) + px(s.borderBottomWidth);
    const max = maxRows * lineHeight + padding;
    el.style.height = "auto";
    const full = el.scrollHeight;
    // A hidden box measures 0: leave it at its rows until it is drawn.
    if (!full) return;
    el.style.height = `${Math.min(full, max) + border}px`;
    el.style.overflowY = full > max ? "auto" : "hidden";
  }, [props.value, maxRows]);

  return <textarea ref={ref} rows={rows} {...props} />;
}
