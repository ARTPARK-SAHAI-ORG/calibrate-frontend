/**
 * Auto-driving tour engine.
 *
 * A tour is an ordered list of steps. Each step spotlights an anchor element and
 * shows a popover whose primary button runs an optional `action()` — the action
 * injects sample values into the app's real forms / clicks its real buttons and
 * then the engine advances. Because actions trigger client-side navigation and
 * open dialogs, every step waits (with a timeout) for its anchor to appear, so
 * the same loop naturally spans routes, tabs, and modals. If an anchor never
 * appears the popover is shown centered and the user can act manually — the tour
 * degrades instead of breaking.
 */

import { driver, type Driver } from "driver.js";
import { reportError } from "@/lib/reportError";
import { isVisible, waitForElement } from "./dom";
import { markTourSeen } from "./state";

export type TourStep = {
  /** CSS selector for the element to spotlight (usually a `[data-tour="…"]`). */
  anchor?: string;
  title: string;
  description: string;
  side?: "top" | "right" | "bottom" | "left";
  align?: "start" | "center" | "end";
  /** Label for the advance button (defaults to "Next" / "Finish" on the last). */
  actionLabel?: string;
  /**
   * Runs after the anchor is found but before the popover is shown — use it to
   * put the app into the state this card describes (e.g. fill a sample value)
   * so the card explains something the user can already see.
   */
  prepare?: () => Promise<void> | void;
  /** Runs whenever this step ends, however it ends: undo what `prepare` showed. */
  leave?: () => void;
  /** Runs when the user clicks the advance button, before moving on. */
  action?: () => Promise<void> | void;
  /** How long to wait for this step's anchor before showing it centered. */
  timeout?: number;
  /**
   * Show with no advance button and auto-advance once `action` resolves — for a
   * "waiting on something" card (e.g. a run in progress) that should move on by
   * itself when the wait ends, not on a click.
   */
  autoAdvance?: boolean;
  /** Extra popover class(es) for this step, merged with the base theme class. */
  popoverClass?: string;
  /**
   * Let the user interact with the spotlighted element (scroll a list, tick a
   * box) instead of the default lock. For steps whose card invites reading or
   * scrolling through the highlighted content.
   */
  allowInteraction?: boolean;
};

export type Tour = {
  id: string;
  steps: TourStep[];
  /** Show "2 of 8" on each card. */
  showStepCount?: boolean;
  /** Offer a Back button from the second card on. */
  allowBack?: boolean;
  /** Records the tour as seen in place of the account's seen flag. */
  onSeen?: () => void;
};

type ActiveTour = {
  tour: Tour;
  index: number;
  driverObj: Driver;
  /** Guards user-initiated close vs. our own destroy on finish. */
  ending: boolean;
  /** Interval that recenters the card if its anchored element is removed. */
  anchorWatch?: number;
};

let active: ActiveTour | null = null;

// Whether the popover is currently meant to be hidden (a step is setting up).
// `onPopoverRender` reads this so a re-render during the hidden window (driver
// refreshes on scroll/resize while the app navigates) keeps the stale card
// hidden instead of un-hiding it — otherwise it dangles over the loading page.
let popoverHidden = false;

export function isTourActive(): boolean {
  return active !== null;
}

/**
 * Hide/show every popover instantly (no fade). We hide it while a step sets up
 * (its `prepare` may open a dialog, tick options with animation delays, etc.) so
 * the PREVIOUS card never dangles in place during that work; it is shown again
 * the moment the new card renders. Not used during a step's `action` — a
 * "waiting" card (e.g. a run in progress) must stay visible while it waits.
 */
function setPopoverHidden(hidden: boolean): void {
  popoverHidden = hidden;
  document.querySelectorAll<HTMLElement>(".driver-popover").forEach((el) => {
    el.style.transition = "none";
    el.style.opacity = hidden ? "0" : "1";
    el.style.pointerEvents = hidden ? "none" : "auto";
  });
  // Hide the highlight cutout with the card. Its bright hole sits at the PREVIOUS
  // anchor, so during setup it would dangle over whatever opens (e.g. the new
  // test dialog) until the next step re-cuts it. Toggle visibility, not opacity,
  // so we never overwrite driver's own overlay opacity (the dimming level).
  document.querySelectorAll<HTMLElement>(".driver-overlay").forEach((el) => {
    el.style.visibility = hidden ? "hidden" : "visible";
  });
}

function clearAnchorWatch(): void {
  if (active?.anchorWatch) {
    window.clearInterval(active.anchorWatch);
    active.anchorWatch = undefined;
  }
}

/**
 * Start `tour` from its first step. Only one tour runs at a time; starting a new
 * one tears down any previous run without recording a skip.
 */
export async function runTour(tour: Tour): Promise<void> {
  // Tear down any previous run without recording a skip.
  if (active) {
    active.ending = true;
    active.driverObj.destroy();
    active = null;
  }

  const driverObj = driver({
    allowClose: true,
    // Lock the flow to the tour card: the user must not be able to click the
    // spotlighted element itself (e.g. close the evaluator picker's X), which
    // would desync the app from the step the card describes. This blocks USER
    // pointer clicks on the highlighted element (via a pointer-events:none
    // class); the tour's own programmatic .click() calls still drive it.
    disableActiveInteraction: true,
    // No cross-fade between steps: since we drive via highlight(), the fade can
    // briefly show the old and new popover at once (looks like two popovers).
    animate: false,
    // Darker overlay so the spotlighted element clearly stands out from the rest.
    overlayColor: "rgba(6, 6, 8, 0.86)",
    stagePadding: 8,
    stageRadius: 10,
    popoverClass: "calibrate-tour",
    // No "X of N" counter — it reads as a long checklist and intimidates.
    showProgress: false,
    onPopoverRender: (popover) => {
      if (!active) return;
      // Guarantee a single popover on screen. Because the tour drives across the
      // app's route changes (which remount the layer that hosts it), driver can
      // leave the previous popover/overlay orphaned in the DOM — remove any that
      // aren't the one currently rendering.
      const wrapper = popover.wrapper;
      if (wrapper) {
        document.querySelectorAll(".driver-popover").forEach((el) => {
          if (el !== wrapper) el.remove();
        });
        const overlays = document.querySelectorAll(".driver-overlay");
        overlays.forEach((el, i) => {
          if (i < overlays.length - 1) el.remove();
        });
        // Reveal the card only when we are not mid-setup. During a step's
        // prepare/anchor wait we keep it hidden; driver re-renders on scroll/
        // resize while the app navigates, and un-hiding here would make the
        // stale card dangle over the loading page.
        const el = wrapper as HTMLElement;
        const show = !popoverHidden;
        el.style.opacity = show ? "1" : "0";
        el.style.pointerEvents = show ? "auto" : "none";
      }
      // Keep the highlight cutout in sync with the card on every re-render, so a
      // refresh during setup (driver refreshes on scroll/resize while a dialog
      // opens) cannot bring the stale cutout back over the new surface.
      document
        .querySelectorAll<HTMLElement>(".driver-overlay")
        .forEach((el) => {
          el.style.visibility = popoverHidden ? "hidden" : "visible";
        });
      // A visible "Skip tour" affordance so the guide can be ended any time,
      // placed just left of the advance button. Ensure the footer + nav group
      // exist even on auto-advance cards (which render no next/prev buttons), so
      // Skip still shows there too.
      const footer = popover.footer as HTMLElement | undefined;
      if (active.tour.showStepCount && popover.progress) {
        popover.progress.textContent = `${active.index + 1} of ${active.tour.steps.length}`;
        popover.progress.style.display = "block";
      }
      if (footer) {
        footer.style.display = "flex";
        let nav = footer.querySelector<HTMLElement>(
          ".driver-popover-navigation-btns",
        );
        if (!nav) {
          nav = document.createElement("div");
          nav.className = "driver-popover-navigation-btns";
          footer.appendChild(nav);
        }
        // Nothing is left to skip on the last card of a tour with a button to end it.
        const step = active.tour.steps[active.index];
        const lastCard =
          active.index === active.tour.steps.length - 1 && !step.autoAdvance;
        if (lastCard) {
          nav.querySelector(".calibrate-tour-skip")?.remove();
        } else if (!nav.querySelector(".calibrate-tour-skip")) {
          const skip = document.createElement("button");
          skip.type = "button";
          skip.className = "calibrate-tour-skip";
          skip.textContent = "Skip tour";
          skip.addEventListener("click", (e) => {
            e.preventDefault();
            finish();
          });
          nav.insertBefore(skip, nav.firstChild);
        }
      }
    },
    // Fires when driver requests a close from a backdrop click or Esc. The X
    // and "Skip tour" buttons close through their own handlers (which call
    // finish() → destroy() directly), so do nothing here: the tour ends only
    // via those explicit controls, never by clicking away.
    onDestroyStarted: () => {},
  });

  active = { tour, index: 0, driverObj, ending: false };
  await showStep();
}

async function showStep(): Promise<void> {
  if (!active) return;
  clearAnchorWatch();
  const { tour, index, driverObj } = active;
  const step = tour.steps[index];
  if (!step) {
    finish();
    return;
  }

  // Hide the current card while this step sets up, so the previous card does not
  // dangle in place during prepare / the anchor wait.
  setPopoverHidden(true);

  // Put the app into the state this card describes BEFORE waiting for the
  // anchor: a prepare that navigates (closes a dialog, switches tab) creates the
  // very element we then anchor to, so waiting first would just time out on an
  // element that does not exist yet. Prepares that fill values use waiting
  // helpers (or act on already-present elements), so running them first is safe.
  if (step.prepare) {
    try {
      await step.prepare();
    } catch (err) {
      reportError("Onboarding tour step prepare failed", err);
    }
    if (!active) return;
  }

  const element = step.anchor
    ? await waitForElement(step.anchor, { timeout: step.timeout })
    : null;
  if (!active) return; // torn down while waiting

  const isLast = index === tour.steps.length - 1;
  const showButtons: ("next" | "previous" | "close")[] = step.autoAdvance
    ? ["close"]
    : tour.allowBack && index > 0
      ? ["previous", "next", "close"]
      : ["next", "close"];
  const popover = {
    // Set per-step too: the global popoverClass isn't reliably applied on the
    // highlight() path, so the theme class must ride on each step's popover.
    popoverClass: ["calibrate-tour", step.popoverClass]
      .filter(Boolean)
      .join(" "),
    title: step.title,
    description: step.description,
    side: step.side ?? "bottom",
    align: step.align ?? "start",
    showButtons,
    nextBtnText: step.actionLabel ?? (isLast ? "Finish" : "Next"),
    onNextClick: () => {
      void advance();
    },
    prevBtnText: "Back",
    onPrevClick: () => {
      void goBack();
    },
    onCloseClick: () => {
      finish();
    },
  };

  // The new card is set up and about to render — allow onPopoverRender to
  // reveal it (and keep it revealed across any later re-render this step).
  popoverHidden = false;
  driverObj.highlight({
    element: element ?? undefined,
    popover,
    // Per-step unlock: scrollable/tickable content stays usable on steps that
    // ask the reader to look through it.
    disableActiveInteraction: !step.allowInteraction,
  });

  // If the anchored element later disappears (e.g. the user closes the dialog it
  // was pointing at), recenter the card so it does not dangle over empty space.
  if (element && step.anchor) {
    const sel = step.anchor;
    active.anchorWatch = window.setInterval(() => {
      if (!active) return;
      // `isVisible` (layout boxes) rather than `offsetParent`, which is null for
      // anything inside a fixed-position dialog and would fire this watchdog on
      // an element that is plainly on screen.
      const el = document.querySelector<HTMLElement>(sel);
      if (!el || !isVisible(el)) {
        clearAnchorWatch();
        // Keep this step's interaction unlock: re-highlighting without it lets
        // driver fall back to the global lock, killing scrolling and ticking
        // mid-step on a card that invites both.
        driverObj.highlight({
          popover,
          disableActiveInteraction: !step.allowInteraction,
        });
      }
    }, 400);
  }

  // Auto-advance card: run its action (the wait) and move on when it settles,
  // with no click. Guarded by the step index so a late resolve can't skip past
  // a step the user already advanced.
  if (step.autoAdvance) {
    const at = active.index;
    void (async () => {
      try {
        await step.action?.();
      } catch (err) {
        reportError("Onboarding tour auto-advance action failed", err);
      }
      if (active && active.index === at && !active.ending) {
        active.index += 1;
        await showStep();
      }
    })();
  }
}

function leaveStep(): void {
  if (active) active.tour.steps[active.index]?.leave?.();
}

async function goBack(): Promise<void> {
  if (!active || active.index === 0) return;
  clearAnchorWatch();
  leaveStep();
  setPopoverHidden(true);
  active.index -= 1;
  await showStep();
}

async function advance(): Promise<void> {
  if (!active) return;
  clearAnchorWatch();
  leaveStep();
  const step = active.tour.steps[active.index];

  // Hide the card and highlight the moment the user acts, before running the
  // action. A slow action (one that opens a dialog or navigates, then keeps
  // clicking, waiting, or fetching) changes the screen well before the next
  // step's showStep runs, so hiding only there would leave the old highlight
  // lingering over the changed content. Hiding now closes that gap.
  setPopoverHidden(true);

  if (step.action) {
    try {
      await step.action();
    } catch (err) {
      reportError("Onboarding tour step action failed", err);
    }
  }
  if (!active) return; // action may have ended the tour

  const isLast = active.index === active.tour.steps.length - 1;
  if (isLast) {
    finish();
    return;
  }

  active.index += 1;
  await showStep();
}

function finish(): void {
  if (!active) return;
  clearAnchorWatch();
  leaveStep();
  const { tour, driverObj } = active;
  active.ending = true;
  active = null;
  if (tour.onSeen) tour.onSeen();
  else markTourSeen(tour.id);
  driverObj.destroy();
}

/** Programmatically end the active tour (e.g. on sign-out). */
export function stopTour(): void {
  if (active) finish();
}
