"use client";

import { useSyncExternalStore } from "react";
import { publicFetch } from "@/lib/publicFetch";
import { reportError } from "@/lib/reportError";

export type Theme = "light" | "dark" | "device";

/** What the signed-in person chose, kept on their account by the backend. */
export interface Preferences {
  theme: Theme | null;
  seen_tours: Record<string, boolean>;
  skip_welcome_defaults_question: Record<string, boolean>;
}

/** Any of the three. The backend merges the two maps key by key. */
export type PreferencesPatch = Partial<Preferences>;

const ENDPOINT = "/users/me/preferences";
const MOVED_KEY = "calibrate:preferences-moved";
const TOUR_PREFIX = "calibrate:onboarding:v1:";
const SKIP_PREFIX = "calibrate:skip-welcome-defaults-question:";

/** The two calls go through `publicFetch` because this runs on every page,
 *  public ones too: a login that has run out must not sign anyone out of a
 *  page that needs none. */
async function send<T>(
  accessToken: string,
  init?: { method: string; body: PreferencesPatch },
): Promise<T> {
  const res = await publicFetch<T>(ENDPOINT, { ...init, accessToken });
  if (!res.ok) throw new Error(`${res.status} ${res.text}`);
  return res.data;
}

let token: string | null = null;
let prefs: Preferences | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function set(next: Preferences | null) {
  prefs = next;
  listeners.forEach((l) => l());
}

function merge(base: Preferences, patch: PreferencesPatch): Preferences {
  return {
    theme: patch.theme !== undefined ? patch.theme : base.theme,
    seen_tours: { ...base.seen_tours, ...patch.seen_tours },
    skip_welcome_defaults_question: {
      ...base.skip_welcome_defaults_question,
      ...patch.skip_welcome_defaults_question,
    },
  };
}

/** Null until the account's preferences have loaded, and after a failed load. */
export function getPreferences(): Preferences | null {
  return prefs;
}

/** What this browser held before preferences moved to the account, for the
 *  values the account does not have yet, plus the keys to remove afterwards. */
function browserCopy(account: Preferences): {
  patch: PreferencesPatch;
  keys: string[];
} {
  const patch: PreferencesPatch = {};
  const keys: string[] = [];
  const theme = localStorage.getItem("theme");
  if (
    account.theme === null &&
    (theme === "light" || theme === "dark" || theme === "device")
  ) {
    patch.theme = theme;
  }
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i)!;
    if (key.startsWith(TOUR_PREFIX)) {
      const id = key.slice(TOUR_PREFIX.length);
      // A labelling job's walkthrough is kept on the job itself.
      if (id.startsWith("labelling-job:")) continue;
      keys.push(key);
      if (!(id in account.seen_tours)) {
        (patch.seen_tours ??= {})[id] = true;
      }
    } else if (key.startsWith(SKIP_PREFIX)) {
      keys.push(key);
      const task = key.slice(SKIP_PREFIX.length);
      if (
        localStorage.getItem(key) === "1" &&
        !(task in account.skip_welcome_defaults_question)
      ) {
        (patch.skip_welcome_defaults_question ??= {})[task] = true;
      }
    }
  }
  return { patch, keys };
}

async function load(accessToken: string) {
  try {
    const account = await send<Preferences>(accessToken);
    if (token !== accessToken) return;
    let copy: ReturnType<typeof browserCopy> | null = null;
    try {
      if (!localStorage.getItem(MOVED_KEY)) copy = browserCopy(account);
    } catch {
      // A browser that blocks site data has nothing to copy.
    }
    set(copy ? merge(account, copy.patch) : account);
    if (!copy) return;
    if (Object.keys(copy.patch).length > 0) {
      await send(accessToken, { method: "PATCH", body: copy.patch });
    }
    try {
      localStorage.setItem(MOVED_KEY, "1");
      copy.keys.forEach((key) => localStorage.removeItem(key));
    } catch {
      // Copied again on the next visit; the account keeps what it has.
    }
  } catch (error) {
    reportError("Failed to load preferences", error);
  }
}

/** Reads the account's preferences once per sign-in. A different token drops
 *  the previous person's preferences first. */
export function loadPreferences(accessToken: string): Promise<void> {
  if (token === accessToken && loading) return loading;
  token = accessToken;
  set(null);
  loading = load(accessToken);
  return loading;
}

/** Changes the preferences on screen at once, then saves them to the account.
 *  Does nothing before they have loaded. */
// ponytail: a change made before the load answers is kept only in the browser;
// queue it and send it after the load if that ever matters.
export function updatePreferences(patch: PreferencesPatch): void {
  if (!prefs || !token) return;
  set(merge(prefs, patch));
  send(token, { method: "PATCH", body: patch }).catch((error) =>
    reportError("Failed to save preferences", error),
  );
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePreferences(): Preferences | null {
  return useSyncExternalStore(subscribe, getPreferences, () => null);
}

/** Forgets the signed-in person's preferences (sign out, tests). */
export function clearPreferences(): void {
  token = null;
  loading = null;
  set(null);
}
