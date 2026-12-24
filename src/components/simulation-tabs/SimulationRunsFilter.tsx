"use client";

import React, { useRef, useState } from "react";
import { SegmentedFilter } from "@/components/ui";
import { Tooltip } from "@/components/Tooltip";
import { FilterIcon } from "@/components/icons";
import { useDismissOnOutside } from "@/hooks/useDismissOnOutside";

export type RunStatusFilter =
  "all" | "done" | "failed" | "in_progress" | "queued";

const STATUS_OPTIONS: { value: RunStatusFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "done", label: "Done" },
  { value: "failed", label: "Failed" },
  { value: "in_progress", label: "Running" },
  { value: "queued", label: "Queued" },
];

/**
 * The filter button above a simulation's runs, opening a panel built like the
 * Monitoring tab's `TracesFilter`. Nothing changes until Apply.
 */
export function SimulationRunsFilter({
  value,
  onApply,
}: {
  value: RunStatusFilter;
  onApply: (next: RunStatusFilter) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<RunStatusFilter>(value);
  const rootRef = useRef<HTMLDivElement>(null);

  useDismissOnOutside(open, rootRef, () => setOpen(false));

  const active = value !== "all";

  return (
    <div className="relative" ref={rootRef}>
      <Tooltip content="Filter runs" position="top">
        <button
          type="button"
          onClick={() => {
            if (open) return setOpen(false);
            setDraft(value);
            setOpen(true);
          }}
          aria-label="Filter runs"
          aria-expanded={open}
          className={`relative w-10 h-10 rounded-md border bg-background flex items-center justify-center cursor-pointer transition-colors hover:bg-muted/50 ${
            active ? "border-foreground" : "border-border"
          }`}
        >
          <FilterIcon className="w-5 h-5" />
          {active && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[1rem] h-4 px-1 rounded-full bg-foreground text-background text-[11px] leading-4 font-medium">
              1
            </span>
          )}
        </button>
      </Tooltip>

      {open && (
        <div className="absolute right-0 top-full mt-2 z-30 w-max min-w-[min(30rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-background shadow-lg p-5">
          <h3 className="text-base font-semibold text-foreground mb-4">
            Filter runs
          </h3>
          <p className="text-sm font-medium text-foreground mb-2">Status</p>
          <SegmentedFilter
            value={draft}
            onChange={setDraft}
            options={STATUS_OPTIONS}
            className="w-fit"
            ariaLabel="Filter runs by status"
          />
          <div className="flex items-center justify-between border-t border-border mt-5 pt-4">
            <button
              type="button"
              onClick={() => setDraft("all")}
              disabled={draft === "all"}
              className="text-sm font-medium text-foreground hover:opacity-70 transition-opacity cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear all filters
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(draft);
                setOpen(false);
              }}
              className="h-8 px-4 rounded-md text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer"
            >
              {draft !== "all" ? "Apply (1)" : "Apply"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
