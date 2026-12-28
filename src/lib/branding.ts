import type { CSSProperties } from "react";
import type { WelcomeSettings } from "./orgs";

/** The heading a welcome window shows when nobody has written one. */
export const DEFAULT_WELCOME_HEADING = "Welcome to your labelling task";

/** A pane's main buttons wear the workspace's colour when it has one, and the
 *  app's usual black otherwise. `brandStyle` on an outer element sets it. */
export const BRAND_FILL =
  "bg-[var(--brand,var(--foreground))] text-[var(--brand-fg,var(--background))]";

/** Dark or white text, whichever reads better on this colour. */
export function textOnColour(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // White when it reaches the 4.5 contrast that text needs, dark otherwise.
  return 1.05 / (luminance + 0.05) >= 4.5 ? "#ffffff" : "#1a1a1a";
}

/** What an element needs for every `BRAND_FILL` inside it to wear `colour`. */
export function brandStyle(
  colour: string | null | undefined,
): CSSProperties | undefined {
  if (!colour) return undefined;
  return {
    "--brand": colour,
    "--brand-fg": textOnColour(colour),
  } as CSSProperties;
}

/** The welcome window as the boxes show it: every field filled in. */
export type WelcomeForm = {
  heading: string;
  description: string;
  showExampleImage: boolean;
};

/** The formatted text of a standard one-line description. */
export function lineAsHtml(line: string): string {
  const escaped = line
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<p>${escaped}</p>`;
}

/** Fill every field of `saved` that is empty from `base`. */
export function welcomeForm(
  saved: {
    [K in keyof WelcomeSettings]?: WelcomeSettings[K] | null;
  },
  base: WelcomeForm,
): WelcomeForm {
  return {
    heading: saved.welcome_heading || base.heading,
    description: saved.welcome_description || base.description,
    showExampleImage: saved.show_example_image ?? base.showExampleImage,
  };
}

/** True for formatted text with no words in it, such as an emptied box. */
export const isBlankHtml = (html: string) =>
  html.replace(/<[^>]*>/g, "").trim() === "";

/** What to store for `form` so that a field nobody changed from `base`, or
 *  left empty, stays empty and keeps following `base`. */
export function welcomeToSave(
  form: WelcomeForm,
  base: WelcomeForm,
): {
  welcome_heading: string | null;
  welcome_description: string | null;
  show_example_image: boolean | null;
} {
  const heading = form.heading.trim();
  return {
    welcome_heading: !heading || heading === base.heading ? null : heading,
    welcome_description:
      isBlankHtml(form.description) || form.description === base.description
        ? null
        : form.description,
    show_example_image:
      form.showExampleImage === base.showExampleImage
        ? null
        : form.showExampleImage,
  };
}
