jest.mock("../publicFetch", () => ({ publicFetch: jest.fn() }));

import { act, renderHook } from "@testing-library/react";
import { publicFetch } from "../publicFetch";
import { clearPreferences, loadPreferences } from "../preferences";
import { isDarkTheme, toggledTheme, useTheme } from "../theme";

// Called the way the store calls the backend: path, login, then method and body.
const api = jest.fn();
beforeEach(() => {
  (publicFetch as jest.Mock).mockImplementation(
    (path: string, { accessToken, ...init }: Record<string, unknown>) =>
      Promise.resolve(
        init.method ? api(path, accessToken, init) : api(path, accessToken),
      ).then((data) => ({ ok: true, data })),
  );
});
let listeners: Array<() => void> = [];
let deviceDark = false;

beforeEach(() => {
  api.mockReset();
  localStorage.clear();
  clearPreferences();
  listeners = [];
  deviceDark = false;
  document.documentElement.classList.remove("light", "dark");
  window.matchMedia = jest.fn(() => ({
    get matches() {
      return deviceDark;
    },
    addEventListener: (_: string, cb: () => void) => listeners.push(cb),
    removeEventListener: jest.fn(),
  })) as unknown as typeof window.matchMedia;
});

const html = () => document.documentElement.classList;

describe("useTheme", () => {
  it("opens on the device's colours with nothing saved", () => {
    const { result } = renderHook(() => useTheme());
    expect(result.current[0]).toBe("device");
    expect(html().contains("light")).toBe(true);
  });

  it("opens on the browser's copy", () => {
    localStorage.setItem("theme", "dark");
    const { result } = renderHook(() => useTheme());
    expect(result.current[0]).toBe("dark");
    expect(html().contains("dark")).toBe(true);
  });

  it("ignores a browser copy it does not recognise", () => {
    localStorage.setItem("theme", "purple");
    const { result } = renderHook(() => useTheme());
    expect(result.current[0]).toBe("device");
  });

  it("follows the device while set to device", () => {
    renderHook(() => useTheme());
    deviceDark = true;
    act(() => listeners.forEach((cb) => cb()));
    expect(html().contains("dark")).toBe(true);
    expect(html().contains("light")).toBe(false);
  });

  it("stays put when the device changes under a chosen theme", () => {
    localStorage.setItem("theme", "light");
    renderHook(() => useTheme());
    deviceDark = true;
    act(() => listeners.forEach((cb) => cb()));
    expect(html().contains("light")).toBe(true);
  });

  it("lets the account's theme win and keeps a copy in the browser", async () => {
    localStorage.setItem("theme", "light");
    localStorage.setItem("calibrate:preferences-moved", "1");
    const { result } = renderHook(() => useTheme());
    api.mockResolvedValueOnce({
      theme: "dark",
      seen_tours: {},
      skip_welcome_defaults_question: {},
    });
    await act(() => loadPreferences("tok"));
    expect(result.current[0]).toBe("dark");
    expect(html().contains("dark")).toBe(true);
    expect(localStorage.getItem("theme")).toBe("dark");
  });

  it("saves a change to the browser and the account", async () => {
    localStorage.setItem("calibrate:preferences-moved", "1");
    api.mockResolvedValue({
      theme: null,
      seen_tours: {},
      skip_welcome_defaults_question: {},
    });
    await loadPreferences("tok");
    const { result } = renderHook(() => useTheme());
    act(() => result.current[1]("dark"));
    expect(result.current[0]).toBe("dark");
    expect(html().contains("dark")).toBe(true);
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(api).toHaveBeenLastCalledWith("/users/me/preferences", "tok", {
      method: "PATCH",
      body: { theme: "dark" },
    });
  });

  it("keeps working when the browser blocks site data", () => {
    const get = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const set = jest.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => useTheme());
    act(() => result.current[1]("dark"));
    get.mockRestore();
    set.mockRestore();
    expect(html().contains("dark")).toBe(true);
  });
});

describe("toggledTheme", () => {
  it("saves device when the flip lands on what the device shows", () => {
    expect(toggledTheme(true, false)).toBe("device");
    expect(toggledTheme(false, true)).toBe("device");
  });

  it("saves the colour when it differs from the device", () => {
    expect(toggledTheme(false, false)).toBe("dark");
    expect(toggledTheme(true, true)).toBe("light");
  });
});

describe("isDarkTheme", () => {
  it("reads device as the device's own setting", () => {
    expect(isDarkTheme("device", true)).toBe(true);
    expect(isDarkTheme("device", false)).toBe(false);
    expect(isDarkTheme("dark", false)).toBe(true);
    expect(isDarkTheme("light", true)).toBe(false);
  });
});
