"use client";

import React from "react";
import { Tooltip } from "@/components/Tooltip";

export type SelectCheckboxProps = {
  /** Whether the box is currently ticked. */
  checked: boolean;
  /** Invoked when the box is toggled. Click propagation is stopped first,
   *  so this is safe to use inside clickable rows. */
  onToggle: () => void;
  /** Accessible label for screen readers. */
  label: string;
  /** Optional hover tooltip text, rendered via the shared Tooltip component
   *  (not the native `title`). Use it to explain a disabled box. */
  tooltip?: string;
  /** When true, the box can't be toggled (still swallows the row click). */
  disabled?: boolean;
  /** Extra classes appended to the base styling. */
  className?: string;
};

/**
 * The drawn tick box, and the only place its look is written. It does nothing
 * when clicked: use it inside a row or button that is itself clickable.
 * Otherwise use `SelectCheckbox` (a button) or `CheckboxInput` (a real
 * checkbox, for labels and forms), both below.
 */
export function CheckboxMark({
  checked,
  partial = false,
  disabled = false,
  className = "",
}: {
  checked: boolean;
  /** Only some of what the box stands for is ticked: a dash, not a tick. */
  partial?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const filled = checked || partial;
  // At 70% the unticked outline is above 3:1 against the page in both themes.
  const outline = filled
    ? "bg-foreground border-foreground"
    : disabled
      ? "border-border"
      : "border-muted-foreground/70 hover:border-muted-foreground peer-hover:border-muted-foreground";
  return (
    <span
      aria-hidden="true"
      className={`w-5 h-5 rounded border-2 flex-shrink-0 flex items-center justify-center transition-colors ${outline} ${
        disabled ? "opacity-40" : ""
      } ${className}`}
    >
      {filled && (
        <svg
          className="w-3 h-3 text-background"
          fill="none"
          viewBox="0 0 24 24"
          stroke="currentColor"
          strokeWidth={3}
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            d={partial ? "M5 12h14" : "M4.5 12.75l6 6 9-13.5"}
          />
        </svg>
      )}
    </span>
  );
}

/**
 * A real checkbox wearing the shared look, for one that sits in a label or
 * needs the browser's own checkbox behaviour. `className` places the box.
 */
export function CheckboxInput({
  checked,
  partial = false,
  disabled = false,
  className = "",
  ...props
}: Omit<React.ComponentProps<"input">, "type" | "ref" | "checked"> & {
  checked: boolean;
  partial?: boolean;
}) {
  return (
    <span className={`relative flex w-5 h-5 flex-shrink-0 ${className}`}>
      <input
        {...props}
        type="checkbox"
        checked={checked}
        disabled={disabled}
        ref={(el) => {
          if (el) el.indeterminate = partial;
        }}
        className="peer absolute inset-0 m-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
      />
      <CheckboxMark
        checked={checked}
        partial={partial}
        disabled={disabled}
        className="peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-foreground"
      />
    </span>
  );
}

/**
 * The clickable tick box used for row selection (select-all headers and
 * per-row boxes), and beside a line of text that is not itself a label.
 */
export function SelectCheckbox({
  checked,
  onToggle,
  label,
  tooltip,
  disabled = false,
  className = "",
}: SelectCheckboxProps) {
  const button = (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (disabled) return;
        onToggle();
      }}
      aria-label={label}
      aria-pressed={checked}
      aria-disabled={disabled}
      className={`flex flex-shrink-0 rounded ${
        disabled ? "cursor-not-allowed" : "cursor-pointer"
      } ${className}`}
    >
      <CheckboxMark checked={checked && !disabled} disabled={disabled} />
    </button>
  );

  return tooltip ? <Tooltip content={tooltip}>{button}</Tooltip> : button;
}
