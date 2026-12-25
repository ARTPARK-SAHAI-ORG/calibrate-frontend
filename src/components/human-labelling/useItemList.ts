"use client";

import { useMemo, useState } from "react";
import {
  itemNameOf,
  itemPreviewText,
  type LabellingTaskType,
} from "@/lib/labellingItemPreview";

export type ItemListTab = "all" | "unfinished" | "finished";

export type ItemListItem = {
  uuid: string;
  payload: unknown;
  is_tool_call?: boolean;
  metadata?: { key: string; value: string }[] | null;
};

export type ItemListFilterOption = {
  key: string;
  values: { value: string; count: number }[];
};

export type ItemList<T extends ItemListItem> = ReturnType<typeof useItemList<T>>;

/** Every value one item carries for a detail, once each. */
function valuesOf(item: ItemListItem, key: string): Set<string> {
  return new Set(
    (item.metadata ?? []).filter((m) => m.key === key).map((m) => m.value),
  );
}

/**
 * The search, tab and filter of the list of items on the labelling page, and
 * which items they leave. Nothing is kept in the address: closing the page
 * starts the list afresh.
 */
export function useItemList<T extends ItemListItem>(
  items: T[],
  taskType: LabellingTaskType,
  isFinished: (uuid: string) => boolean,
  /** Each item's number in the whole job, when `items` is only part of it:
   *  search and the rows then use the number the page shows. */
  numbering?: Map<string, number>,
) {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<ItemListTab>("all");
  const [filter, setFilter] = useState<Record<string, string[]>>({});

  const { previews, numbers, filterOptions } = useMemo(() => {
    const previews = new Map(
      items.map((it) => [it.uuid, itemPreviewText(taskType, it)]),
    );
    const numbers =
      numbering ?? new Map(items.map((it, i) => [it.uuid, i + 1]));
    const counts = new Map<string, Map<string, number>>();
    for (const it of items) {
      for (const key of new Set((it.metadata ?? []).map((m) => m.key))) {
        const byValue = counts.get(key) ?? new Map<string, number>();
        for (const v of valuesOf(it, key))
          byValue.set(v, (byValue.get(v) ?? 0) + 1);
        counts.set(key, byValue);
      }
    }
    // A detail that is the same everywhere, or different on every item,
    // narrows nothing useful.
    const filterOptions: ItemListFilterOption[] = [...counts]
      .filter(([, byValue]) => byValue.size >= 2 && byValue.size < items.length)
      .map(([key, byValue]) => ({
        key,
        values: [...byValue.keys()]
          .sort()
          .map((value) => ({ value, count: byValue.get(value)! })),
      }));
    return { previews, numbers, filterOptions };
  }, [items, taskType, numbering]);

  const q = query.trim().toLowerCase();
  const picked = Object.entries(filter).filter(([, v]) => v.length > 0);
  // A ticked value stays on offer even once the items no longer earn it (the
  // admin's score filter can narrow them under it), so it can be unticked.
  const options = picked.reduce((all, [key, values]) => {
    const has = all.find((o) => o.key === key)?.values ?? [];
    const missing = values
      .filter((v) => !has.some((x) => x.value === v))
      .map((value) => ({
        value,
        count: items.filter((it) => valuesOf(it, key).has(value)).length,
      }));
    if (!missing.length) return all;
    const kept = all.filter((o) => o.key !== key);
    return [...kept, { key, values: [...has, ...missing] }];
  }, filterOptions);
  const matched = items.filter((it) => {
    if (
      q &&
      String(numbers.get(it.uuid)) !== q &&
      !previews.get(it.uuid)!.toLowerCase().includes(q) &&
      !itemNameOf(it.payload).toLowerCase().includes(q)
    )
      return false;
    return picked.every(([key, values]) => {
      const has = valuesOf(it, key);
      return values.some((v) => has.has(v));
    });
  });
  const finished = matched.filter((it) => isFinished(it.uuid));

  return {
    query,
    setQuery,
    tab,
    setTab,
    filter,
    setFilter,
    shown:
      tab === "all"
        ? matched
        : tab === "finished"
          ? finished
          : matched.filter((it) => !isFinished(it.uuid)),
    counts: {
      all: matched.length,
      unfinished: matched.length - finished.length,
      finished: finished.length,
    },
    narrowed: q !== "" || picked.length > 0 || tab !== "all",
    filterOptions: options,
    // Only ever asked about the items it was given.
    previewOf: (item: T) => previews.get(item.uuid)!,
    numberOf: (uuid: string) => numbers.get(uuid)!,
  };
}
