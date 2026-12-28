"use client";

import { Tooltip } from "@/components/Tooltip";
import { ExternalLinkIcon } from "@/components/icons";

/**
 * Opens an address in a new tab. Drawn beside `CopyLinkButton`, at the same
 * size, wherever a page shows a link someone may also want to open.
 *
 * Like the copy button, a click never reaches the row underneath.
 */
export function OpenLinkButton({
  href,
  label = "Open in new tab",
}: {
  href: string;
  label?: string;
}) {
  return (
    <span className="shrink-0" onClick={(e) => e.stopPropagation()}>
      <Tooltip content={label} position="top">
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={label}
          onClick={(e) => e.stopPropagation()}
          className="w-7 h-7 flex items-center justify-center rounded-md border border-border bg-background text-muted-foreground hover:bg-muted/50 hover:text-foreground transition-colors cursor-pointer"
        >
          <ExternalLinkIcon className="w-3.5 h-3.5" />
        </a>
      </Tooltip>
    </span>
  );
}
