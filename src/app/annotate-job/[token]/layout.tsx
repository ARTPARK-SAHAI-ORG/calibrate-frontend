import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Annotate | Calibrate",
};

// When a phone keyboard opens, the page shrinks to the space above it, so the
// questions panel at the bottom stays in view while typing.
export const viewport: Viewport = {
  interactiveWidget: "resizes-content",
};

export default function AnnotateJobLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
