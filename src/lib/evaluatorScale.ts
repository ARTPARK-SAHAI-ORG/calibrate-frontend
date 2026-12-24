import {
  binaryValues,
  coerceBinaryValue,
  defaultBinaryLabel,
  type BinaryScaleEntryLike,
} from "@/lib/binaryLabels";
import { pickedColor } from "@/lib/optionColors";

/** One option of a question while it is being edited. */
export type ScaleRow<V = boolean | number | string> = {
  value: V;
  name: string;
  description: string;
  color?: string | null;
};

type SavedScale = readonly BinaryScaleEntryLike[] | null | undefined;

const toRow = <V>(
  value: V,
  entry: BinaryScaleEntryLike | undefined,
): ScaleRow<V> => ({
  value,
  name: entry?.name ?? "",
  description: entry?.description ?? "",
  color: pickedColor(entry?.color),
});

/** The rows of a rating scale, in the order they were saved. */
export function ratingRows(scale: SavedScale): ScaleRow<number>[] {
  return (scale ?? []).map((entry) => toRow(Number(entry.value) || 0, entry));
}

/** Always one row for true and one for false, in the order they were saved. */
export function binaryRows(scale: SavedScale): ScaleRow<boolean>[] {
  return binaryValues(scale).map((value) =>
    toRow(
      value,
      scale?.find((e) => coerceBinaryValue(e.value) === value),
    ),
  );
}

/** The rows as the backend stores them. */
export function scaleToSave(rows: readonly ScaleRow[]) {
  return rows.map((row) => ({
    value: row.value,
    name:
      row.name.trim() ||
      (typeof row.value === "boolean" ? defaultBinaryLabel(row.value) : ""),
    ...(row.description.trim() ? { description: row.description.trim() } : {}),
    ...(row.color ? { color: row.color } : {}),
  }));
}

/** False for a Yes/No question nobody has changed, which the backend then
 *  fills in with its own labels. */
export function binaryScaleWasEdited(rows: readonly ScaleRow<boolean>[]) {
  return (
    rows[0]?.value === false ||
    rows.some((r) => r.name.trim() || r.description.trim() || r.color)
  );
}

export type ScaleChange = "none" | "display" | "meaning";

/** What an edit did to a scale: nothing, only the order or colours people see,
 *  or something that changes what the options mean. */
export function scaleChange(
  before: readonly ScaleRow[],
  after: readonly ScaleRow[],
): ScaleChange {
  const meaning = (rows: readonly ScaleRow[]) =>
    JSON.stringify(
      scaleToSave(rows)
        .map(({ value, name, description }) =>
          JSON.stringify([value, name, description]),
        )
        .sort(),
    );
  if (meaning(before) !== meaning(after)) return "meaning";
  const same =
    JSON.stringify(scaleToSave(before)) === JSON.stringify(scaleToSave(after));
  return same ? "none" : "display";
}
