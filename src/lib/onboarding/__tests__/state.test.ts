import type { Preferences } from "@/lib/preferences";

let mockPrefs: Preferences | null = null;
const mockUpdate = jest.fn();
jest.mock("../../preferences", () => ({
  getPreferences: () => mockPrefs,
  updatePreferences: (patch: unknown) => mockUpdate(patch),
}));

import { hasSeenTour, markTourSeen } from "../state";

const prefs = (seen_tours: Record<string, boolean>): Preferences => ({
  theme: null,
  seen_tours,
  skip_welcome_defaults_question: {},
});

describe("onboarding state", () => {
  beforeEach(() => {
    mockPrefs = null;
    mockUpdate.mockClear();
  });

  it("reports unseen while the preferences have not loaded", () => {
    expect(hasSeenTour("first-eval")).toBe(false);
  });

  it("reports seen only for a tour the account marks true", () => {
    mockPrefs = prefs({ "first-eval": true, other: false });
    expect(hasSeenTour("first-eval")).toBe(true);
    expect(hasSeenTour("other")).toBe(false);
    expect(hasSeenTour("missing")).toBe(false);
  });

  it("marks a tour seen on the account", () => {
    markTourSeen("first-eval");
    expect(mockUpdate).toHaveBeenCalledWith({
      seen_tours: { "first-eval": true },
    });
  });
});
