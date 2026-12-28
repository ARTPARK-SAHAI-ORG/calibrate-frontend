"use client";

import { useState } from "react";
import type { MetadataEntry } from "@/components/ui";

export function itemDescriptionOf(payload: unknown): string {
  const description =
    payload && typeof payload === "object"
      ? (payload as Record<string, unknown>).description
      : undefined;
  return typeof description === "string" ? description.trim() : "";
}

export function hasItemDetails(
  payload: unknown,
  metadata?: MetadataEntry[] | null,
): boolean {
  return Boolean(itemDescriptionOf(payload)) || Boolean(metadata?.length);
}

/** An item's description and metadata behind a full-width purple "View more
 *  details" bar, the way every view that shows one item draws them. Closed
 *  unless `defaultOpen`; the bar opens and closes it. Renders nothing when the
 *  item has neither. */
export function ItemDetailsBlock({
  payload,
  metadata,
  defaultOpen = false,
  columns = 2,
}: {
  payload: unknown;
  metadata?: MetadataEntry[] | null;
  defaultOpen?: boolean;
  /** How many columns the metadata rows sit in on a wide screen. */
  columns?: 1 | 2;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (!hasItemDetails(payload, metadata)) return null;
  const description = itemDescriptionOf(payload);
  return (
    <section
      data-tutorial="item-details"
      className="shrink-0 bg-violet-200 text-violet-900 border-b border-violet-300 dark:bg-violet-500/20 dark:text-violet-200 dark:border-violet-500/30"
    >
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="w-full h-11 flex items-center justify-between gap-3 px-4 md:px-6 text-sm font-semibold cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-violet-500"
      >
        View more details
        <svg
          className={`w-4 h-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={2}
          aria-hidden
        >
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <div className="px-4 md:px-6 pb-3 space-y-2 max-h-[190px] overflow-y-auto">
          {description && (
            <p className="text-sm whitespace-pre-wrap break-words">
              {description}
            </p>
          )}
          {metadata && metadata.length > 0 && (
            <dl
              className={`grid gap-1.5 ${columns === 2 ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}
            >
              {metadata.map((entry, index) => (
                <div
                  key={`${entry.key}-${index}`}
                  className="flex gap-3 bg-background rounded-md px-3 py-2 text-sm"
                >
                  <dt className="w-[84px] shrink-0 text-muted-foreground wrap-anywhere">
                    {entry.key}
                  </dt>
                  <dd className="min-w-0 font-medium text-foreground wrap-anywhere">
                    {entry.value}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </section>
  );
}
