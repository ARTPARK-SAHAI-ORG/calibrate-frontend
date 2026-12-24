import { defaultBinaryLabel } from "@/lib/binaryLabels";
import { OPTION_COLORS, pickedColor } from "@/lib/optionColors";
import type { ScaleRow } from "@/lib/evaluatorScale";
import {
  DragHandle,
  OptionColorPicker,
  ReverseOrderButton,
  useRowOrder,
} from "./OptionRowControls";

export type BinaryScaleRow = ScaleRow<boolean>;

export function defaultBinaryScale(): BinaryScaleRow[] {
  return [
    { value: true, name: "", description: "" },
    { value: false, name: "", description: "" },
  ];
}

type Props = {
  rows: BinaryScaleRow[];
  onChange: (rows: BinaryScaleRow[]) => void;
};

export function BinaryScaleEditor({ rows, onChange }: Props) {
  const update = (idx: number, patch: Partial<BinaryScaleRow>) => {
    const next = [...rows];
    next[idx] = { ...next[idx], ...patch };
    onChange(next);
  };

  const order = useRowOrder(rows, onChange);

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-1">
        <label className="block text-xs md:text-sm font-medium">Labels</label>
        <ReverseOrderButton onClick={() => onChange([...rows].reverse())} />
      </div>
      <p className="text-xs md:text-sm text-muted-foreground mb-2">
        Set the labels shown for Yes/No across the task. Drag a row to change
        the order annotators see.
      </p>
      <div className="space-y-4">
        {rows.map((row, idx) => {
          const defaultColor = row.value ? "green" : "red";
          return (
            <div key={idx} {...order.rowProps(idx)}>
              <div className="flex items-center gap-2">
                <DragHandle {...order.handleProps(idx)} />
                <span
                  className={`w-20 h-9 md:h-10 inline-flex items-center justify-center rounded-md text-sm md:text-base font-medium border ${
                    OPTION_COLORS[pickedColor(row.color) ?? defaultColor].box
                  }`}
                >
                  {row.value ? "True" : "False"}
                </span>
                <input
                  type="text"
                  value={row.name}
                  onChange={(e) => update(idx, { name: e.target.value })}
                  placeholder={defaultBinaryLabel(row.value)}
                  className="flex-1 min-w-0 h-9 md:h-10 px-3 rounded-md text-sm md:text-base border border-border bg-background dark:bg-accent text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent"
                />
                <OptionColorPicker
                  color={row.color}
                  defaultColor={defaultColor}
                  onChange={(color) => update(idx, { color })}
                />
              </div>
              <textarea
                value={row.description}
                onChange={(e) => update(idx, { description: e.target.value })}
                placeholder="(optional) Criteria for the response to receive this rating. A detailed rubric helps the LLM judge evaluate more reliably."
                rows={3}
                className="mt-2 w-full px-3 py-2 rounded-md text-sm border border-border bg-background dark:bg-accent text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-accent focus:border-transparent resize-y min-h-[5rem]"
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
