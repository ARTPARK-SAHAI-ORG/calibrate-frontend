import { act, renderHook } from "@testing-library/react";
import { useItemList } from "../useItemList";

const md = (pairs: Record<string, string>) =>
  Object.entries(pairs).map(([key, value]) => ({ key, value }));

const items = [
  {
    uuid: "a",
    payload: { name: "Alpha", input: "My card was declined" },
    metadata: md({ Language: "Hindi", Region: "North", Id: "1" }),
  },
  {
    uuid: "b",
    payload: { name: "Beta", input: "Close my account" },
    metadata: md({ Language: "Tamil", Region: "North", Id: "2" }),
  },
  {
    uuid: "c",
    payload: { name: "Gamma", input: "Interest rate 4 percent" },
    metadata: md({ Language: "Hindi", Region: "South", Id: "3" }),
  },
  {
    uuid: "d",
    payload: { name: "Delta", input: "Open on Saturday?" },
    metadata: md({ Language: "Tamil", Region: "North", Id: "4", Same: "x" }),
  },
];
// "Same" is only on one item, so it has one value: left out.

const finished = new Set(["a", "c"]);
const setup = () =>
  renderHook(() =>
    useItemList(items, "llm-general", (uuid) => finished.has(uuid)),
  );
const uuids = (r: { current: { shown: { uuid: string }[] } }) =>
  r.current.shown.map((i) => i.uuid);

describe("useItemList", () => {
  it("shows every item in job order with numbers and previews", () => {
    const { result } = setup();
    expect(uuids(result)).toEqual(["a", "b", "c", "d"]);
    expect(result.current.numberOf("c")).toBe(3);
    expect(result.current.previewOf(items[1])).toBe("Close my account");
    expect(result.current.counts).toEqual({
      all: 4,
      unfinished: 2,
      finished: 2,
    });
    expect(result.current.narrowed).toBe(false);
  });

  it("searches the text and name, any case, and matches an item number", () => {
    const { result } = setup();
    act(() => result.current.setQuery("  DECLINED "));
    expect(uuids(result)).toEqual(["a"]);
    act(() => result.current.setQuery("delta"));
    expect(uuids(result)).toEqual(["d"]);
    // Item 4, plus the item whose text has a 4 in it.
    act(() => result.current.setQuery("4"));
    expect(uuids(result)).toEqual(["c", "d"]);
    expect(result.current.narrowed).toBe(true);
  });

  it("numbers and searches part of a job by each item's number in the whole job", () => {
    // Items b and d are numbers 5 and 9 in the job they come from.
    const numbering = new Map([
      ["b", 5],
      ["d", 9],
    ]);
    const part = [items[1], items[3]];
    const { result } = renderHook(() =>
      useItemList(part, "llm-general", () => false, numbering),
    );
    expect(result.current.numberOf("d")).toBe(9);
    act(() => result.current.setQuery("9"));
    expect(uuids(result)).toEqual(["d"]);
    act(() => result.current.setQuery("2"));
    expect(uuids(result)).toEqual([]);
  });

  it("keeps a ticked value on offer after the items stop earning it, so it can be unticked", () => {
    const { result, rerender } = renderHook(
      ({ list }: { list: typeof items }) =>
        useItemList(list, "llm-general", () => false),
      { initialProps: { list: items } },
    );
    act(() => result.current.setFilter({ Language: ["Hindi"] }));
    // Narrowed to the Tamil items only: Language no longer earns a place.
    rerender({ list: [items[1], items[3]] });
    expect(uuids(result)).toEqual([]);
    const language = result.current.filterOptions.find(
      (o) => o.key === "Language",
    );
    expect(language?.values).toEqual([{ value: "Hindi", count: 0 }]);
    act(() => result.current.setFilter({}));
    expect(uuids(result)).toEqual(["b", "d"]);
  });

  it("splits by tab after search and filter, counting before the tab", () => {
    const { result } = setup();
    act(() => result.current.setTab("finished"));
    expect(uuids(result)).toEqual(["a", "c"]);
    act(() => result.current.setTab("unfinished"));
    expect(uuids(result)).toEqual(["b", "d"]);
    expect(result.current.counts.all).toBe(4);
    expect(result.current.narrowed).toBe(true);
  });

  it("offers only details that narrow, with sorted values and counts", () => {
    const { result } = setup();
    expect(result.current.filterOptions).toEqual([
      {
        key: "Language",
        values: [
          { value: "Hindi", count: 2 },
          { value: "Tamil", count: 2 },
        ],
      },
      {
        key: "Region",
        values: [
          { value: "North", count: 3 },
          { value: "South", count: 1 },
        ],
      },
    ]);
  });

  it("ORs values within a detail and ANDs across details", () => {
    const { result } = setup();
    act(() => result.current.setFilter({ Language: ["Hindi", "Tamil"] }));
    expect(uuids(result)).toEqual(["a", "b", "c", "d"]);
    act(() =>
      result.current.setFilter({ Language: ["Hindi"], Region: ["North"] }),
    );
    expect(uuids(result)).toEqual(["a"]);
    expect(result.current.narrowed).toBe(true);
    act(() => result.current.setFilter({ Language: [] }));
    expect(result.current.narrowed).toBe(false);
  });

  it("treats items with no details as matching nothing a filter picks", () => {
    const { result } = renderHook(() =>
      useItemList(
        [...items, { uuid: "e", payload: { input: "No details" } }],
        "llm-general",
        () => false,
      ),
    );
    act(() => result.current.setFilter({ Region: ["South"] }));
    expect(uuids(result)).toEqual(["c"]);
  });
});
