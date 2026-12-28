"use client";

import React, { useEffect, useRef, useState } from "react";
import { BRAND_FILL } from "@/lib/branding";
import { Tooltip } from "@/components/Tooltip";
import { SearchInput, SegmentedFilter } from "@/components/ui";
import { CheckboxInput } from "@/components/ui/SelectCheckbox";
import { CloseIcon, FilterIcon, SearchIcon } from "@/components/icons";
import { useDismissOnOutside } from "@/hooks/useDismissOnOutside";
import { useKeepInView } from "@/hooks/useKeepInView";
import { FlagIcon } from "./CannotRateCard";
import type {
  ItemList,
  ItemListFilterOption,
  ItemListItem,
  ItemListTab,
} from "./useItemList";

export type ItemStatus = "completed" | "in progress" | "cannot be rated";

// The tile colours of an item by its state, here and in the numbers column
// beside the item.
export const TILE_STATUS_CLASS: Record<ItemStatus, string> = {
  completed:
    "border-blue-200 bg-blue-100 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/20 dark:text-blue-400",
  "in progress":
    "border-amber-200 bg-amber-100 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/20 dark:text-amber-400",
  "cannot be rated":
    "border-red-200 bg-red-100 text-red-700 dark:border-red-500/30 dark:bg-red-500/20 dark:text-red-400",
};
/** The open item, in this list and in the numbers column: the workspace
 *  colour, black when it has none. */
export const TILE_CURRENT_CLASS = `border-transparent ${BRAND_FILL}`;
const TILE_PLAIN_CLASS = "border-border bg-background text-foreground";

/** A panel with an arrow pointing out of its left edge. */
function OpenListIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className}
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16M13.5 9.5 16 12l-2.5 2.5" />
    </svg>
  );
}

export function ItemListButton({
  onClick,
  narrowed,
  className = "w-full",
}: {
  onClick: () => void;
  /** The list is searched, filtered or on a tab other than All. */
  narrowed: boolean;
  className?: string;
}) {
  return (
    <Tooltip content="Show the text of each item" position="right">
      <button
        type="button"
        onClick={onClick}
        aria-label="Open the list of items"
        data-tutorial="job-item-list"
        className={`relative h-9 rounded-md flex items-center justify-center text-foreground hover:bg-muted transition-colors cursor-pointer ${className}`}
      >
        <OpenListIcon className="w-5 h-5" />
        {narrowed && (
          <span
            data-testid="item-list-narrowed"
            className="absolute top-1 right-1 w-2.5 h-2.5 rounded-full bg-foreground border-2 border-background"
          />
        )}
      </button>
    </Tooltip>
  );
}

/** The filter beside the search box, built like the one on the traces list:
 *  ticks change a copy, and nothing applies until Apply. */
function ItemFilter({
  options,
  value,
  onApply,
  open,
  setOpen,
}: {
  options: ItemListFilterOption[];
  value: Record<string, string[]>;
  onApply: (next: Record<string, string[]>) => void;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  const [draft, setDraft] = useState(value);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const shift = useKeepInView(panelRef, open);
  useDismissOnOutside(open, rootRef, () => setOpen(false));

  const countOf = (f: Record<string, string[]>) =>
    Object.values(f).reduce((n, v) => n + v.length, 0);
  const activeCount = countOf(value);
  const draftCount = countOf(draft);

  const toggle = (key: string, v: string) =>
    setDraft((d) => {
      const now = d[key] ?? [];
      return {
        ...d,
        [key]: now.includes(v) ? now.filter((x) => x !== v) : [...now, v],
      };
    });

  return (
    <div className="relative" ref={rootRef}>
      <Tooltip content="Filter items" position="top">
        <button
          type="button"
          onClick={() => {
            setDraft(value);
            setOpen(!open);
          }}
          aria-label="Filter items"
          aria-expanded={open}
          className={`relative w-10 h-10 rounded-md border bg-background flex items-center justify-center cursor-pointer transition-colors hover:bg-muted/50 ${
            activeCount > 0 ? "border-foreground" : "border-border"
          }`}
        >
          <FilterIcon className="w-5 h-5" />
          {activeCount > 0 && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[1rem] h-4 px-1 rounded-full bg-foreground text-background text-[11px] leading-4 font-medium">
              {activeCount}
            </span>
          )}
        </button>
      </Tooltip>

      {open && (
        <div
          ref={panelRef}
          style={{ transform: `translateX(${shift}px)` }}
          // Never taller than the screen: the details scroll, and Apply and
          // Clear stay in reach however many kinds of detail the job has.
          className="absolute right-0 top-full mt-2 z-30 w-[min(28rem,calc(100vw-2rem))] max-h-[calc(100dvh-8rem)] flex flex-col rounded-lg border border-border bg-background shadow-lg p-5"
        >
          <h3 className="shrink-0 text-base font-semibold text-foreground mb-4">
            Filter items
          </h3>
          <div
            data-testid="item-filter-details"
            className="min-h-0 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-5"
          >
            {options.map(({ key, values }) => (
              <div key={key} className="min-w-0">
                <p className="text-sm font-medium text-foreground mb-2">
                  {key}
                </p>
                <div className="max-h-48 overflow-y-auto">
                  {values.map(({ value: v, count }) => (
                    <label
                      key={v}
                      className="w-full flex items-center gap-2 px-1 py-1.5 rounded text-sm cursor-pointer hover:bg-muted/50 transition-colors"
                    >
                      <CheckboxInput
                        checked={(draft[key] ?? []).includes(v)}
                        onChange={() => toggle(key, v)}
                      />
                      <span className="flex-1 truncate">{v}</span>
                      <span className="text-muted-foreground">{count}</span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <div className="shrink-0 flex items-center justify-between border-t border-border mt-5 pt-4">
            <button
              type="button"
              onClick={() => setDraft({})}
              disabled={draftCount === 0}
              className="text-sm font-medium text-foreground hover:opacity-70 transition-opacity cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
            >
              Clear all filters
            </button>
            <button
              type="button"
              onClick={() => {
                onApply(
                  Object.fromEntries(
                    Object.entries(draft).filter(([, v]) => v.length > 0),
                  ),
                );
                setOpen(false);
              }}
              className="h-8 px-4 rounded-md text-sm font-medium bg-foreground text-background hover:opacity-90 transition-opacity cursor-pointer"
            >
              {draftCount > 0 ? `Apply (${draftCount})` : "Apply"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

type DrawerProps<T extends ItemListItem> = {
  open: boolean;
  onClose: () => void;
  list: ItemList<T>;
  currentUuid: string | null | undefined;
  statusOf: (uuid: string) => ItemStatus | null;
  /** The parent goes to the item and closes the list. */
  onPick: (uuid: string) => void;
};

/** Every item in the job with its text, sliding in from the left over the
 *  labelling page. */
export function ItemListDrawer<T extends ItemListItem>(props: DrawerProps<T>) {
  return props.open ? <DrawerPanel {...props} /> : null;
}

function DrawerPanel<T extends ItemListItem>({
  onClose,
  list,
  currentUuid,
  statusOf,
  onPick,
}: DrawerProps<T>) {
  const [filterOpen, setFilterOpen] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const currentRowRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
    // The open item may be far down a long job.
    currentRowRef.current?.scrollIntoView?.({ block: "nearest" });
  }, []);

  useEffect(() => {
    // The filter panel closes on Escape by itself; the list waits its turn.
    if (filterOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [filterOpen, onClose]);

  const hasSearch = list.query.trim() !== "";
  const hasFilter =
    list.tab !== "all" || Object.values(list.filter).some((v) => v.length > 0);
  const tabs: { value: ItemListTab; label: string }[] = [
    { value: "all", label: `All ${list.counts.all}` },
    { value: "unfinished", label: `Unfinished ${list.counts.unfinished}` },
    { value: "finished", label: `Finished ${list.counts.finished}` },
  ];

  return (
    <div className="fixed inset-0 z-50">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 bg-black/30 cursor-pointer transition-opacity duration-200 starting:opacity-0 motion-reduce:transition-none"
      />
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label="List of items"
        tabIndex={-1}
        className="absolute inset-y-0 left-0 w-full md:w-[360px] bg-background shadow-2xl flex flex-col outline-none transition-transform duration-200 ease-out starting:-translate-x-full motion-reduce:transition-none"
      >
        <div className="p-3 flex flex-col gap-3 border-b border-border flex-none">
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold text-foreground">Items</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close the list of items"
              className="w-10 h-10 rounded-md flex items-center justify-center hover:bg-muted transition-colors cursor-pointer"
            >
              <CloseIcon className="w-5 h-5" />
            </button>
          </div>
          <div className="flex items-center gap-2">
            <SearchInput
              value={list.query}
              onChange={list.setQuery}
              placeholder="Search items"
              className="flex-1 min-w-0"
            />
            {list.filterOptions.length > 0 && (
              <ItemFilter
                options={list.filterOptions}
                value={list.filter}
                onApply={list.setFilter}
                open={filterOpen}
                setOpen={setFilterOpen}
              />
            )}
          </div>
          <SegmentedFilter
            value={list.tab}
            onChange={list.setTab}
            options={tabs}
            className="[&>button]:flex-1"
            ariaLabel="Show items"
          />
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto">
          {list.shown.length === 0 ? (
            <div className="m-3 border border-border rounded-xl px-4 py-8 flex flex-col items-center justify-center bg-muted/20">
              <div className="w-12 h-12 rounded-xl bg-muted flex items-center justify-center mb-3">
                <SearchIcon className="w-6 h-6 text-muted-foreground" />
              </div>
              <h3 className="text-base font-semibold text-foreground mb-1">
                No items found
              </h3>
              <p className="text-sm text-muted-foreground text-center">
                {hasSearch && hasFilter
                  ? "No items match your search and filter"
                  : hasSearch
                    ? "No items match your search"
                    : "No items match your filter"}
              </p>
            </div>
          ) : (
            list.shown.map((item) => {
              const n = list.numberOf(item.uuid);
              const status = statusOf(item.uuid);
              const isCurrent = item.uuid === currentUuid;
              return (
                <button
                  key={item.uuid}
                  ref={isCurrent ? currentRowRef : undefined}
                  type="button"
                  onClick={() => onPick(item.uuid)}
                  aria-label={`Item ${n}${status ? ` (${status})` : ""}`}
                  className={`w-full min-h-[60px] flex items-center gap-3 px-3 py-2.5 text-left border-b border-border cursor-pointer transition-colors ${
                    isCurrent ? "bg-muted" : "hover:bg-muted/50"
                  }`}
                >
                  <span
                    className={`flex-none min-w-9 h-8 px-1 rounded-md border text-[13px] font-medium flex items-center justify-center ${
                      isCurrent
                        ? TILE_CURRENT_CLASS
                        : status
                          ? TILE_STATUS_CLASS[status]
                          : TILE_PLAIN_CLASS
                    }`}
                  >
                    {n}
                  </span>
                  <span className="flex-1 min-w-0 text-sm text-foreground line-clamp-2">
                    {list.previewOf(item)}
                  </span>
                  {status === "cannot be rated" && (
                    <FlagIcon className="w-[18px] h-[18px] flex-none text-red-700 dark:text-red-400" />
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
