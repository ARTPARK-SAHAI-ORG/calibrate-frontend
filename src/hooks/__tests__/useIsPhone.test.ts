import { act, renderHook } from "@testing-library/react";
import { useIsPhone } from "../useIsPhone";

// One fake media query the test can flip, telling every listener.
function fakeMatchMedia(initial: boolean) {
  let matches = initial;
  const listeners = new Set<() => void>();
  const queries: string[] = [];
  window.matchMedia = jest.fn((query: string) => {
    queries.push(query);
    return {
      get matches() {
        return matches;
      },
      addEventListener: (_: string, fn: () => void) => listeners.add(fn),
      removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
    } as unknown as MediaQueryList;
  });
  return {
    queries,
    listeners,
    set(next: boolean) {
      matches = next;
      listeners.forEach((fn) => fn());
    },
  };
}

const realMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = realMatchMedia;
});

describe("useIsPhone", () => {
  it("draws at computer width where the window has no media queries", () => {
    window.matchMedia = undefined as unknown as typeof window.matchMedia;
    const { result, unmount } = renderHook(() => useIsPhone());
    expect(result.current).toBe(false);
    unmount();
  });

  it("asks for the phone width, below 768px", () => {
    const mq = fakeMatchMedia(false);
    renderHook(() => useIsPhone());
    expect(mq.queries).toContain("(max-width: 767px)");
  });

  it("follows the window as it crosses the phone width", () => {
    const mq = fakeMatchMedia(true);
    const { result } = renderHook(() => useIsPhone());
    expect(result.current).toBe(true);
    act(() => mq.set(false));
    expect(result.current).toBe(false);
    act(() => mq.set(true));
    expect(result.current).toBe(true);
  });

  it("stops listening once the page is gone", () => {
    const mq = fakeMatchMedia(false);
    const { unmount } = renderHook(() => useIsPhone());
    expect(mq.listeners.size).toBe(1);
    unmount();
    expect(mq.listeners.size).toBe(0);
  });
});
