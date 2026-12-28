// The colours someone can pick for an option of a question. Stored by name on
// each row of `output_config.scale`, so the same option looks the same on every
// page. The class names are written out in full because Tailwind only keeps
// the ones it can find in the source.
export const OPTION_COLORS = {
  red: {
    label: "Red",
    solid: "border-red-600 bg-red-600 text-white",
    surface:
      "border-red-500/40 bg-red-500/[0.12] dark:border-red-500/45 dark:bg-red-500/[0.14] dark:shadow-red-950/30",
    pill: "bg-red-500/15 text-red-600 dark:text-red-400",
    box: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-400",
  },
  amber: {
    label: "Amber",
    solid: "border-amber-600 bg-amber-600 text-white",
    surface:
      "border-amber-500/40 bg-amber-500/[0.12] dark:border-amber-500/45 dark:bg-amber-500/[0.13] dark:shadow-amber-950/30",
    pill: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
    box: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  },
  green: {
    label: "Green",
    solid: "border-green-600 bg-green-600 text-white",
    surface:
      "border-green-500/40 bg-green-500/[0.14] dark:border-green-500/45 dark:bg-green-500/[0.16] dark:shadow-green-950/35",
    pill: "bg-green-500/15 text-green-600 dark:text-green-400",
    box: "border-green-500/40 bg-green-500/10 text-green-700 dark:text-green-400",
  },
  blue: {
    label: "Blue",
    solid: "border-blue-600 bg-blue-600 text-white",
    surface:
      "border-blue-500/40 bg-blue-500/[0.12] dark:border-blue-500/45 dark:bg-blue-500/[0.14] dark:shadow-blue-950/30",
    pill: "bg-blue-500/15 text-blue-600 dark:text-blue-400",
    box: "border-blue-500/40 bg-blue-500/10 text-blue-700 dark:text-blue-400",
  },
  purple: {
    label: "Purple",
    solid: "border-purple-600 bg-purple-600 text-white",
    surface:
      "border-purple-500/40 bg-purple-500/[0.12] dark:border-purple-500/45 dark:bg-purple-500/[0.14] dark:shadow-purple-950/30",
    pill: "bg-purple-500/15 text-purple-600 dark:text-purple-400",
    box: "border-purple-500/40 bg-purple-500/10 text-purple-700 dark:text-purple-400",
  },
  pink: {
    label: "Pink",
    solid: "border-pink-600 bg-pink-600 text-white",
    surface:
      "border-pink-500/40 bg-pink-500/[0.12] dark:border-pink-500/45 dark:bg-pink-500/[0.14] dark:shadow-pink-950/30",
    pill: "bg-pink-500/15 text-pink-600 dark:text-pink-400",
    box: "border-pink-500/40 bg-pink-500/10 text-pink-700 dark:text-pink-400",
  },
  grey: {
    label: "Grey",
    solid: "border-neutral-600 bg-neutral-600 text-white",
    surface:
      "border-neutral-500/40 bg-neutral-500/[0.12] dark:border-neutral-500/45 dark:bg-neutral-500/[0.14] dark:shadow-black/25",
    pill: "bg-neutral-500/15 text-neutral-600 dark:text-neutral-400",
    box: "border-neutral-500/40 bg-neutral-500/10 text-neutral-700 dark:text-neutral-400",
  },
} as const;

export type OptionColor = keyof typeof OPTION_COLORS;

export const OPTION_COLOR_NAMES = Object.keys(OPTION_COLORS) as OptionColor[];

/** The colour picked for an option, or null for the default one. Built-in
 *  evaluators carry hex codes nobody picked, and those read as the default. */
export function pickedColor(
  color: string | null | undefined,
): OptionColor | null {
  return color && Object.hasOwn(OPTION_COLORS, color)
    ? (color as OptionColor)
    : null;
}
