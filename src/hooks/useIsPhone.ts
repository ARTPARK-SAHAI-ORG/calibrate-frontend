"use client";

import { useSyncExternalStore } from "react";

// Below the `md:` breakpoint (768px), the app's phone width.
const PHONE_QUERY = "(max-width: 767px)";

// Null where the window cannot answer, such as in the test runner, which has
// no media queries: there the page is drawn at computer width.
const phoneQuery = () =>
  typeof window.matchMedia === "function"
    ? window.matchMedia(PHONE_QUERY)
    : null;

function subscribe(onChange: () => void) {
  const mq = phoneQuery();
  mq?.addEventListener("change", onChange);
  return () => mq?.removeEventListener("change", onChange);
}

/** True while the window is phone width. False on the server, so the first
 *  render matches it. */
export function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => phoneQuery()?.matches ?? false,
    () => false,
  );
}
