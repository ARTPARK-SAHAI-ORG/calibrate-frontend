"use client";

import { useEffect, type ReactNode } from "react";
import {
  EditorContent,
  generateHTML,
  generateJSON,
  useEditor,
  type Editor,
} from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";

/** Bold, italic, underline, strikethrough, bullet and numbered points, undo
 *  and redo: nothing else can be written, and nothing else is ever shown. */
const EXTENSIONS = [
  StarterKit.configure({
    heading: false,
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: false,
  }),
];

/** How formatted text reads wherever it is shown. */
export const RICH_TEXT_CLASS =
  "[&_p+p]:mt-2 [&_strong]:font-semibold [&_ul]:list-disc [&_ol]:list-decimal [&_ul]:pl-5 [&_ol]:pl-5 [&_ul]:mt-3 [&_ol]:mt-3 [&_ul]:space-y-1.5 [&_ol]:space-y-1.5 [&_li_p]:m-0";

/** Formatted text as it is shown, keeping only what the editor can write:
 *  anything else in it, such as a script or a link, is dropped. */
export function RichTextView({
  html,
  className = "",
}: {
  html: string;
  className?: string;
}) {
  const safe = generateHTML(generateJSON(html, EXTENSIONS), EXTENSIONS);
  return (
    <div
      className={`${RICH_TEXT_CLASS} ${className}`}
      dangerouslySetInnerHTML={{ __html: safe }}
    />
  );
}

const ICON: Record<string, ReactNode> = {
  Bold: <path d="M7 5h6a3.5 3.5 0 010 7H7zM7 12h7a3.5 3.5 0 010 7H7z" />,
  Italic: (
    <path d="M5.248 20.246H9.05m0 0h3.696m-3.696 0l5.893-16.502m0 0h-3.697m3.697 0h3.803" />
  ),
  Underline: <path d="M17.995 3.744v7.5a6 6 0 11-12 0v-7.5m-2.25 16.502h16.5" />,
  Strikethrough: (
    <path d="M12 12a8.912 8.912 0 01-.318-.079c-1.585-.424-2.904-1.247-3.76-2.236-.873-1.009-1.265-2.19-.968-3.301.59-2.2 3.663-3.29 6.863-2.432A8.186 8.186 0 0116.5 5.21M6.42 17.81c.857.99 2.176 1.812 3.761 2.237 3.2.858 6.274-.23 6.863-2.431.233-.868.044-1.779-.465-2.617M3.75 12h16.5" />
  ),
  "Bullet points": (
    <path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01" />
  ),
  "Numbered points": (
    <path d="M10 6h10M10 12h10M10 18h10M4 5l1.5-1v5M4 15.5c0-2 3-2 3 0 0 1-3 3-3 3h3" />
  ),
  Undo: <path d="M9 15L3 9m0 0l6-6M3 9h12a6 6 0 010 12h-3" />,
  Redo: <path d="M15 15l6-6m0 0l-6-6m6 6H9a6 6 0 000 12h3" />,
};

type Tool = {
  label: string;
  run: (e: Editor) => void;
  active?: (e: Editor) => boolean;
  can?: (e: Editor) => boolean;
};

const GROUPS: Tool[][] = [
  [
    { label: "Bold", run: (e) => e.chain().focus().toggleBold().run(), active: (e) => e.isActive("bold") },
    { label: "Italic", run: (e) => e.chain().focus().toggleItalic().run(), active: (e) => e.isActive("italic") },
    { label: "Underline", run: (e) => e.chain().focus().toggleUnderline().run(), active: (e) => e.isActive("underline") },
    { label: "Strikethrough", run: (e) => e.chain().focus().toggleStrike().run(), active: (e) => e.isActive("strike") },
  ],
  [
    { label: "Bullet points", run: (e) => e.chain().focus().toggleBulletList().run(), active: (e) => e.isActive("bulletList") },
    { label: "Numbered points", run: (e) => e.chain().focus().toggleOrderedList().run(), active: (e) => e.isActive("orderedList") },
  ],
  [
    { label: "Undo", run: (e) => e.chain().focus().undo().run(), can: (e) => e.can().undo() },
    { label: "Redo", run: (e) => e.chain().focus().redo().run(), can: (e) => e.can().redo() },
  ],
];

/** A box for formatted text, with its row of formatting buttons. It grows
 *  with the text, and its corner can be dragged to make it taller. */
export function RichTextEditor({
  value,
  onChange,
  labelledBy,
}: {
  value: string;
  onChange: (html: string) => void;
  labelledBy?: string;
}) {
  const editor = useEditor({
    extensions: EXTENSIONS,
    content: value,
    immediatelyRender: false,
    shouldRerenderOnTransaction: true,
    editorProps: {
      attributes: {
        ...(labelledBy ? { "aria-labelledby": labelledBy } : {}),
        class: `${RICH_TEXT_CLASS} outline-none min-h-full`,
      },
    },
    onUpdate: ({ editor }) => onChange(editor.getHTML()),
  });

  // A value set from outside, such as the saved one arriving, replaces the
  // text without adding a step to undo.
  useEffect(() => {
    if (editor && value !== editor.getHTML()) {
      editor.commands.setContent(value, { emitUpdate: false });
    }
  }, [editor, value]);

  return (
    <div className="border border-border rounded-md bg-background focus-within:ring-2 focus-within:ring-foreground/10">
      <div
        role="toolbar"
        aria-label="Text formatting"
        className="flex flex-wrap items-center gap-1 p-1 border-b border-border"
      >
        {GROUPS.map((group, g) => (
          <div key={g} className="flex items-center gap-1">
            {g > 0 && <span aria-hidden className="w-px h-5 bg-border mx-1" />}
            {group.map((tool) => {
              const active = !!editor && !!tool.active?.(editor);
              const enabled = !!editor && (tool.can ? tool.can(editor) : true);
              return (
                <button
                  key={tool.label}
                  type="button"
                  aria-label={tool.label}
                  aria-pressed={tool.active ? active : undefined}
                  disabled={!enabled}
                  // Keeps the cursor and the selected text in the box.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => editor && tool.run(editor)}
                  className={`w-9 h-9 flex items-center justify-center rounded-md transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                    active
                      ? "bg-muted text-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  <svg
                    aria-hidden
                    className="w-[18px] h-[18px]"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    {ICON[tool.label]}
                  </svg>
                </button>
              );
            })}
          </div>
        ))}
      </div>
      <EditorContent
        editor={editor}
        className="min-h-[170px] resize-y overflow-auto px-3 pt-3 pb-5 text-sm leading-[22px] text-foreground [&>div]:min-h-[138px]"
      />
    </div>
  );
}
