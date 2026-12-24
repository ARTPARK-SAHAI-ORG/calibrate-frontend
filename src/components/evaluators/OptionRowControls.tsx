import { useRef, useState, type DragEvent, type KeyboardEvent } from "react";
import { Tooltip } from "@/components/Tooltip";
import { useDismissOnOutside } from "@/hooks/useDismissOnOutside";
import {
  OPTION_COLORS,
  OPTION_COLOR_NAMES,
  pickedColor,
  type OptionColor,
} from "@/lib/optionColors";

/** Lets the rows of an option list be dragged into another order. Spread
 *  `rowProps(idx)` on the row and `handleProps(idx)` on its `DragHandle`. */
export function useRowOrder<T>(rows: T[], onChange: (rows: T[]) => void) {
  const [from, setFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const move = (source: number, target: number) => {
    const next = [...rows];
    const [moved] = next.splice(source, 1);
    next.splice(target, 0, moved);
    onChange(next);
  };
  const stop = () => {
    setFrom(null);
    setOver(null);
  };

  return {
    rowProps: (idx: number) => ({
      "data-option-row": true,
      onDragOver: (e: DragEvent) => {
        if (from === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(idx);
      },
      onDrop: (e: DragEvent) => {
        if (from === null) return;
        e.preventDefault();
        if (from !== idx) move(from, idx);
        stop();
      },
      className: `rounded-md ${from === idx ? "opacity-50" : ""} ${
        from !== null && over === idx && from !== idx
          ? "ring-2 ring-foreground/20"
          : ""
      }`,
    }),
    handleProps: (idx: number) => ({
      onDragStart: (e: DragEvent) => {
        setFrom(idx);
        e.dataTransfer.effectAllowed = "move";
        // Firefox needs data set or the drag is cancelled. Not plain text, or
        // letting go over a text box would type it there.
        e.dataTransfer.setData("application/x-option-row", String(idx));
        const row = e.currentTarget.closest("[data-option-row]");
        if (row) e.dataTransfer.setDragImage(row, 0, 0);
      },
      onDragEnd: stop,
      onKeyDown: (e: KeyboardEvent) => {
        const step = { ArrowUp: -1, ArrowDown: 1 }[e.key];
        if (!step || !rows[idx + step]) return;
        e.preventDefault();
        move(idx, idx + step);
        e.currentTarget
          .closest("[data-option-row]")
          ?.parentElement?.querySelectorAll<HTMLElement>("[data-drag-handle]")
          [idx + step]?.focus();
      },
    }),
  };
}

export function DragHandle(
  props: ReturnType<ReturnType<typeof useRowOrder>["handleProps"]>,
) {
  return (
    <button
      type="button"
      draggable
      data-drag-handle
      aria-label="Drag to change the order, or press the up and down arrow keys"
      className="w-4 h-9 md:h-10 flex-shrink-0 inline-flex items-center justify-center rounded cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-foreground/30"
      {...props}
    >
      <svg
        className="w-4 h-4 text-muted-foreground flex-shrink-0"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M4 6h16M4 12h16M4 18h16"
        />
      </svg>
    </button>
  );
}

/** Flips the whole list of options in one click. */
export function ReverseOrderButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="h-8 px-3 flex-shrink-0 inline-flex items-center gap-1.5 rounded-md text-xs font-medium border border-border bg-background hover:bg-muted/50 text-foreground transition-colors cursor-pointer"
    >
      <svg
        className="w-3.5 h-3.5"
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2}
        aria-hidden="true"
      >
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M3 7.5L7.5 3m0 0L12 7.5M7.5 3v13.5m13.5 0L16.5 21m0 0L12 16.5m4.5 4.5V7.5"
        />
      </svg>
      Reverse the order
    </button>
  );
}

function ColorDot({ color }: { color: OptionColor }) {
  return (
    <span
      aria-hidden="true"
      className={`w-4 h-4 shrink-0 rounded-full ${OPTION_COLORS[color].solid}`}
    />
  );
}

/** The round button that opens the list of colours for one option. */
export function OptionColorPicker({
  color,
  defaultColor,
  onChange,
}: {
  color: string | null | undefined;
  /** The colour this option has when nobody picks one. */
  defaultColor: OptionColor;
  onChange: (color: OptionColor | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useDismissOnOutside(open, ref, () => setOpen(false));
  const picked = pickedColor(color);

  return (
    <div ref={ref} className="relative flex-shrink-0">
      <Tooltip content="Choose a colour" position="top">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-label="Choose a colour"
          aria-haspopup="menu"
          aria-expanded={open}
          className="w-9 h-9 md:w-10 md:h-10 flex items-center justify-center rounded-md border border-border bg-background hover:bg-muted/50 transition-colors cursor-pointer"
        >
          <ColorDot color={picked ?? defaultColor} />
        </button>
      </Tooltip>
      {open && (
        <div
          role="menu"
          // On the last row the list would sit below the visible part.
          ref={(el) => el?.scrollIntoView?.({ block: "nearest" })}
          className="absolute right-0 top-full z-30 mt-1.5 w-40 rounded-lg border border-border bg-background shadow-lg p-1"
        >
          {[null, ...OPTION_COLOR_NAMES].map((name) => {
            const active = name === picked;
            return (
              <button
                key={name ?? "default"}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onChange(name);
                  setOpen(false);
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-1.5 rounded-md text-sm text-left hover:bg-muted/60 transition-colors cursor-pointer ${
                  active ? "bg-muted/60" : ""
                }`}
              >
                <ColorDot color={name ?? defaultColor} />
                <span className="truncate flex-1">
                  {name ? OPTION_COLORS[name].label : "Default"}
                </span>
                {active && (
                  <svg
                    className="w-3.5 h-3.5 shrink-0"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={3}
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M5 13l4 4L19 7"
                    />
                  </svg>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
