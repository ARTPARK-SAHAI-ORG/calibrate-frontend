"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import { type Theme, updatePreferences, usePreferences } from "@/lib/preferences";

/** This browser's copy of the theme. `src/app/layout.tsx` reads the same key
 *  before the page is drawn, so it opens in the right colours. */
const THEME_KEY = "theme";
const DARK_QUERY = "(prefers-color-scheme: dark)";

// Held here as well, for a browser that blocks site data.
let unsaved: Theme = "device";
const listeners = new Set<() => void>();

function savedTheme(): Theme {
  try {
    const value = localStorage.getItem(THEME_KEY);
    if (value === "light" || value === "dark" || value === "device") return value;
    return "device";
  } catch {
    return unsaved;
  }
}

function saveTheme(theme: Theme) {
  unsaved = theme;
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Kept for this visit only.
  }
  listeners.forEach((l) => l());
}

function subscribeToSaved(onChange: () => void) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function subscribeToDevice(onChange: () => void) {
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

/** Whether the device is set to dark mode, following it as it changes. */
export function useDeviceIsDark(): boolean {
  return useSyncExternalStore(
    subscribeToDevice,
    () => window.matchMedia(DARK_QUERY).matches,
    () => false,
  );
}

export function isDarkTheme(theme: Theme, deviceIsDark: boolean): boolean {
  return theme === "dark" || (theme === "device" && deviceIsDark);
}

/** The public pages' one button flips light and dark. A flip that lands on
 *  what the device already shows saves "device", so the choice to follow the
 *  device is not lost by toggling. */
export function toggledTheme(isDark: boolean, deviceIsDark: boolean): Theme {
  const next = isDark ? "light" : "dark";
  return (next === "dark") === deviceIsDark ? "device" : next;
}

/** The theme on screen and a way to change it. The account's choice wins once
 *  it has loaded; the browser keeps a copy for the next page load. */
export function useTheme(): [Theme, (theme: Theme) => void] {
  // Null while the page is drawn on the server, so the colours the page
  // opened in (set before it was drawn) are not swapped on the way.
  const theme = useSyncExternalStore(subscribeToSaved, savedTheme, () => null);
  const accountTheme = usePreferences()?.theme ?? null;
  const deviceIsDark = useDeviceIsDark();

  useEffect(() => {
    if (accountTheme) saveTheme(accountTheme);
  }, [accountTheme]);

  useEffect(() => {
    if (!theme) return;
    const root = document.documentElement;
    root.classList.remove("light", "dark");
    root.classList.add(isDarkTheme(theme, deviceIsDark) ? "dark" : "light");
  }, [theme, deviceIsDark]);

  const setTheme = useCallback((next: Theme) => {
    saveTheme(next);
    updatePreferences({ theme: next });
  }, []);

  return [theme ?? "device", setTheme];
}
