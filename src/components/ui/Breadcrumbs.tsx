"use client";

import React, { Fragment } from "react";
import { Link } from "@/lib/nav";
import { Tooltip } from "@/components/Tooltip";

export type Crumb = {
  /** Text shown for this step. */
  label: string;
  /** Page this step opens. Leave out for the page you are already on. On an
   * error page the trail can end on a step that still has one, and it stays
   * clickable so there is always a way back. */
  href?: string;
  /** Action on the last step, used where the name is editable in place. */
  onClick?: () => void;
  /** Tooltip, used with `onClick`. */
  title?: string;
};

/** The step's own hover text, when it has one. Never the browser's own box. */
function withTooltip(title: string | undefined, step: React.ReactNode) {
  if (!title) return step;
  return (
    <Tooltip content={title} className="min-w-0 max-w-64">
      {step}
    </Tooltip>
  );
}

/**
 * The trail of pages leading to this one, e.g. Agents / Support bot.
 *
 * Rendered in the top bar through AppLayout's `customHeader`, and again in the
 * page body with `className="md:hidden"` because that bar is hidden on phones.
 */
export function Breadcrumbs({
  items,
  className = "",
}: {
  items: Crumb[];
  className?: string;
}) {
  return (
    <nav
      aria-label="Breadcrumb"
      className={`flex items-center gap-1.5 text-sm min-w-0 ${className}`}
    >
      {items.map((item, index) => {
        const isLast = index === items.length - 1;
        return (
          <Fragment key={`${item.label}-${index}`}>
            {index > 0 && (
              <span aria-hidden="true" className="text-muted-foreground/60">
                /
              </span>
            )}
            {item.href ? (
              <Link
                href={item.href}
                aria-current={isLast ? "page" : undefined}
                className={`truncate cursor-pointer transition-colors hover:text-foreground ${
                  // The first step is a short section name, so it never cuts short.
                  index === 0 && !isLast ? "shrink-0 " : ""
                }${
                  isLast
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground"
                }`}
              >
                {item.label}
              </Link>
            ) : item.onClick ? (
              withTooltip(
                item.title,
                <button
                  type="button"
                  onClick={item.onClick}
                  aria-current={isLast ? "page" : undefined}
                  className="block max-w-full font-semibold text-foreground truncate cursor-pointer hover:opacity-70 transition-opacity"
                >
                  {item.label}
                </button>,
              )
            ) : (
              <span
                aria-current={isLast ? "page" : undefined}
                className={`truncate ${isLast ? "font-semibold text-foreground" : "text-muted-foreground"}`}
              >
                {item.label}
              </span>
            )}
          </Fragment>
        );
      })}
    </nav>
  );
}
