jest.mock("../publicFetch", () => ({ publicFetch: jest.fn() }));
jest.mock("../reportError", () => ({ reportError: jest.fn() }));

import { act, renderHook } from "@testing-library/react";
import { publicFetch } from "../publicFetch";
import { reportError } from "../reportError";
import {
  clearPreferences,
  getPreferences,
  loadPreferences,
  updatePreferences,
  usePreferences,
  type Preferences,
} from "../preferences";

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

const EMPTY: Preferences = {
  theme: null,
  seen_tours: {},
  skip_welcome_defaults_question: {},
};

beforeEach(() => {
  api.mockReset();
  (reportError as jest.Mock).mockReset();
  localStorage.clear();
  clearPreferences();
});

function patches() {
  return api.mock.calls.filter(([, , opts]) => opts?.method === "PATCH");
}

describe("loadPreferences", () => {
  it("reads the account's preferences", async () => {
    localStorage.setItem("calibrate:preferences-moved", "1");
    const account = { ...EMPTY, theme: "dark" as const };
    api.mockResolvedValue(account);
    await loadPreferences("tok");
    expect(api).toHaveBeenCalledWith("/users/me/preferences", "tok");
    expect(getPreferences()).toEqual(account);
    expect(patches()).toHaveLength(0);
  });

  it("stays empty and reports a failed read", async () => {
    api.mockRejectedValue(new Error("boom"));
    await loadPreferences("tok");
    expect(getPreferences()).toBeNull();
    expect(reportError).toHaveBeenCalledWith(
      "Failed to load preferences",
      expect.any(Error),
    );
  });

  it("asks once per login", async () => {
    localStorage.setItem("calibrate:preferences-moved", "1");
    api.mockResolvedValue(EMPTY);
    await Promise.all([loadPreferences("tok"), loadPreferences("tok")]);
    await loadPreferences("tok");
    expect(api).toHaveBeenCalledTimes(1);
  });

  it("drops the previous person's preferences for a new login", async () => {
    localStorage.setItem("calibrate:preferences-moved", "1");
    api.mockResolvedValueOnce({ ...EMPTY, theme: "dark" });
    await loadPreferences("a");
    let resolve!: (p: Preferences) => void;
    api.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const second = loadPreferences("b");
    expect(getPreferences()).toBeNull();
    resolve({ ...EMPTY, theme: "light" });
    await second;
    expect(getPreferences()?.theme).toBe("light");
  });

  it("ignores an answer for a login that is no longer current", async () => {
    let resolve!: (p: Preferences) => void;
    api.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    const first = loadPreferences("a");
    clearPreferences();
    resolve({ ...EMPTY, theme: "dark" });
    await first;
    expect(getPreferences()).toBeNull();
  });
});

describe("the one-time copy from this browser", () => {
  it("copies only what the account lacks, then forgets the copied keys", async () => {
    localStorage.setItem("theme", "dark");
    localStorage.setItem("calibrate:onboarding:v1:first-eval", "done");
    localStorage.setItem("calibrate:onboarding:v1:agents", "skipped");
    localStorage.setItem("calibrate:onboarding:v1:labelling-job:j1", "done");
    localStorage.setItem("calibrate:skip-welcome-defaults-question:t1", "1");
    localStorage.setItem("calibrate:skip-welcome-defaults-question:t2", "1");
    localStorage.setItem("calibrate:skip-welcome-defaults-question:t3", "0");
    api.mockResolvedValueOnce({
      theme: null,
      seen_tours: { agents: false },
      skip_welcome_defaults_question: { t2: false },
    });
    api.mockResolvedValueOnce({});

    await loadPreferences("tok");

    const sent = {
      theme: "dark",
      seen_tours: { "first-eval": true },
      skip_welcome_defaults_question: { t1: true },
    };
    expect(patches()).toEqual([
      ["/users/me/preferences", "tok", { method: "PATCH", body: sent }],
    ]);
    expect(getPreferences()).toEqual({
      theme: "dark",
      seen_tours: { agents: false, "first-eval": true },
      skip_welcome_defaults_question: { t1: true, t2: false },
    });
    expect(localStorage.getItem("calibrate:preferences-moved")).toBe("1");
    expect(localStorage.getItem("theme")).toBe("dark");
    expect(
      localStorage.getItem("calibrate:onboarding:v1:labelling-job:j1"),
    ).toBe("done");
    expect(localStorage.getItem("calibrate:onboarding:v1:first-eval")).toBeNull();
    expect(localStorage.getItem("calibrate:onboarding:v1:agents")).toBeNull();
    expect(
      localStorage.getItem("calibrate:skip-welcome-defaults-question:t1"),
    ).toBeNull();
  });

  it("keeps the account's own theme", async () => {
    localStorage.setItem("theme", "dark");
    api.mockResolvedValueOnce({ ...EMPTY, theme: "light" });
    await loadPreferences("tok");
    expect(patches()).toHaveLength(0);
    expect(getPreferences()?.theme).toBe("light");
    expect(localStorage.getItem("calibrate:preferences-moved")).toBe("1");
  });

  it("sends nothing when the browser holds nothing", async () => {
    api.mockResolvedValueOnce(EMPTY);
    await loadPreferences("tok");
    expect(patches()).toHaveLength(0);
    expect(localStorage.getItem("calibrate:preferences-moved")).toBe("1");
  });

  it("runs only once per browser", async () => {
    localStorage.setItem("calibrate:preferences-moved", "1");
    localStorage.setItem("calibrate:onboarding:v1:first-eval", "done");
    api.mockResolvedValueOnce(EMPTY);
    await loadPreferences("tok");
    expect(patches()).toHaveLength(0);
    expect(localStorage.getItem("calibrate:onboarding:v1:first-eval")).toBe(
      "done",
    );
  });

  it("tries again next time when the copy fails to save", async () => {
    localStorage.setItem("calibrate:onboarding:v1:first-eval", "done");
    api.mockResolvedValueOnce(EMPTY);
    api.mockRejectedValueOnce(new Error("422"));
    await loadPreferences("tok");
    expect(reportError).toHaveBeenCalled();
    expect(getPreferences()?.seen_tours).toEqual({ "first-eval": true });
    expect(localStorage.getItem("calibrate:preferences-moved")).toBeNull();
    expect(localStorage.getItem("calibrate:onboarding:v1:first-eval")).toBe(
      "done",
    );
  });

  it("skips the copy when the browser blocks site data", async () => {
    const spy = jest
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    api.mockResolvedValueOnce(EMPTY);
    await loadPreferences("tok");
    spy.mockRestore();
    expect(getPreferences()).toEqual(EMPTY);
    expect(patches()).toHaveLength(0);
  });

  it("still loads when the copied keys cannot be removed", async () => {
    const spy = jest
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    api.mockResolvedValueOnce(EMPTY);
    await loadPreferences("tok");
    spy.mockRestore();
    expect(getPreferences()).toEqual(EMPTY);
    expect(reportError).not.toHaveBeenCalled();
  });
});

describe("updatePreferences", () => {
  async function loaded(prefs: Preferences) {
    localStorage.setItem("calibrate:preferences-moved", "1");
    api.mockResolvedValueOnce(prefs);
    await loadPreferences("tok");
  }

  it("does nothing before the preferences have loaded", () => {
    updatePreferences({ theme: "dark" });
    expect(api).not.toHaveBeenCalled();
    expect(getPreferences()).toBeNull();
  });

  it("merges the maps on screen at once and saves the change", async () => {
    await loaded({
      theme: "light",
      seen_tours: { a: true },
      skip_welcome_defaults_question: { t1: true },
    });
    api.mockResolvedValueOnce({});
    const { result } = renderHook(() => usePreferences());
    act(() => updatePreferences({ seen_tours: { b: true } }));
    expect(result.current).toEqual({
      theme: "light",
      seen_tours: { a: true, b: true },
      skip_welcome_defaults_question: { t1: true },
    });
    expect(api).toHaveBeenLastCalledWith("/users/me/preferences", "tok", {
      method: "PATCH",
      body: { seen_tours: { b: true } },
    });
  });

  it("reports a save that fails", async () => {
    await loaded(EMPTY);
    api.mockRejectedValueOnce(new Error("boom"));
    updatePreferences({ theme: "dark" });
    await new Promise((r) => setTimeout(r, 0));
    expect(getPreferences()?.theme).toBe("dark");
    expect(reportError).toHaveBeenCalledWith(
      "Failed to save preferences",
      expect.any(Error),
    );
  });

  it("treats a refused login as a failure, never a sign-out", async () => {
    (publicFetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: "expired",
    });
    await loadPreferences("old");
    expect(getPreferences()).toBeNull();
    expect(reportError).toHaveBeenCalledWith(
      "Failed to load preferences",
      expect.objectContaining({ message: "401 expired" }),
    );
  });
});
