"use client";

import { useEffect, useState } from "react";

export type UseRowSelectionArgs<T extends { uuid: string }> = {
  /** The currently visible (sorted/filtered) items — drives "select all". */
  items: T[];
  /** Accessible label for a row's selection checkbox. */
  selectLabel: string;
  /** Whether an item can be ticked. Defaults to every item eligible. */
  isEligible?: (item: T) => boolean;
  /** Set for a list that loads one page at a time from the backend, so a tick
   *  survives the reader moving to another page. The caller must then clear
   *  the selection itself whenever the list is narrowed (a search, a filter),
   *  since a tick can no longer be seen on screen. Off by default: a list that
   *  holds every row already shows everything a tick can reach. */
  keepSelectionAcrossPages?: boolean;
  /** Tooltip for an ineligible item's disabled checkbox. */
  ineligibleTooltip?: (item: T) => string;
};

/**
 * Tick boxes on a list: which rows are ticked, one row's box, and the box that
 * ticks every row on show. `useBulkDeletion` adds the delete request on top.
 */
export function useRowSelection<T extends { uuid: string }>({
  items,
  selectLabel,
  isEligible = () => true,
  keepSelectionAcrossPages = false,
  ineligibleTooltip,
}: UseRowSelectionArgs<T>) {
  const [selectedUuids, setSelectedUuids] = useState<Set<string>>(new Set());

  const eligibleItems = items.filter(isEligible);
  const hasSelectableItems = eligibleItems.length > 0;

  // Keep the selection scoped to what's currently visible: when a search (or
  // any change to the list) hides a selected item, drop it so it can never be
  // deleted off-screen. `eligibleKey` is a primitive so this only runs when the
  // visible eligible set actually changes, not on every render.
  const eligibleKey = eligibleItems.map((i) => i.uuid).join(",");
  useEffect(() => {
    if (keepSelectionAcrossPages) return;
    const visible = new Set(eligibleItems.map((i) => i.uuid));
    setSelectedUuids((prev) => {
      let changed = false;
      const next = new Set<string>();
      prev.forEach((uuid) => {
        if (visible.has(uuid)) next.add(uuid);
        else changed = true;
      });
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eligibleKey, keepSelectionAcrossPages]);

  const toggleSelection = (uuid: string) => {
    const item = items.find((i) => i.uuid === uuid);
    if (item && !isEligible(item)) return;
    setSelectedUuids((prev) => {
      const next = new Set(prev);
      if (next.has(uuid)) {
        next.delete(uuid);
      } else {
        next.add(uuid);
      }
      return next;
    });
  };

  /** Props for a per-row selection checkbox — folds eligibility/tooltip in so
   *  call sites stay a single `{...spread}`. */
  const checkboxProps = (item: T) => {
    const eligible = isEligible(item);
    return {
      checked: selectedUuids.has(item.uuid),
      onToggle: () => toggleSelection(item.uuid),
      disabled: !eligible,
      label: selectLabel,
      tooltip: eligible ? undefined : ineligibleTooltip?.(item),
    };
  };

  // Everything on show is ticked. Counted item by item rather than by size,
  // because a list that pages can hold ticks from pages that are not on show.
  const allSelected =
    hasSelectableItems &&
    eligibleItems.every((item) => selectedUuids.has(item.uuid));

  const toggleSelectAll = () => {
    setSelectedUuids((prev) => {
      const next = new Set(prev);
      const onShow = eligibleItems.map((i) => i.uuid);
      if (onShow.every((uuid) => next.has(uuid))) {
        onShow.forEach((uuid) => next.delete(uuid));
      } else {
        onShow.forEach((uuid) => next.add(uuid));
      }
      return next;
    });
  };

  /** Clear the selection without deleting — for a non-delete bulk action (e.g.
   *  convert-to-tests) that consumed the selection successfully. */
  const clearSelection = () => setSelectedUuids(new Set());

  return {
    selectedUuids,
    allSelected,
    hasSelectableItems,
    checkboxProps,
    toggleSelectAll,
    clearSelection,
  };
}

export type RowSelection<T extends { uuid: string }> = ReturnType<
  typeof useRowSelection<T>
>;
