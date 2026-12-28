/**
 * Whether each onboarding tour has been seen, kept on the account (see
 * `@/lib/preferences`). In-flight progress is intentionally NOT kept: a reload
 * ends the tour, and the user restarts it from the "Product tour" button.
 */

import { getPreferences, updatePreferences } from "@/lib/preferences";

/** True once the user has completed or skipped this tour. */
export function hasSeenTour(tourId: string): boolean {
  return getPreferences()?.seen_tours[tourId] === true;
}

export function markTourSeen(tourId: string): void {
  updatePreferences({ seen_tours: { [tourId]: true } });
}
