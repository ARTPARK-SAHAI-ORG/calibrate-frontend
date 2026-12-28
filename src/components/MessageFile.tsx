"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { LazyAudioPlayer } from "@/components/evaluations/LazyAudioPlayer";
import { CloseIcon, WarningTriangleIcon } from "@/components/icons";
import { ReadByEvaluator } from "@/components/VersionTags";
import { FILE_NOUN, type TurnFile } from "@/lib/messageVersions";

// The same box whether the file loads or not, so a file that arrives late
// does not move the conversation around it.
const SIZE: Record<TurnFile["type"], string> = {
  image: "w-60 max-w-full h-[158px]",
  video: "w-80 max-w-full aspect-[8/5]",
  audio: "w-80 max-w-full py-3",
};

/** The image, video or voice note sent with a chat message. */
export function MessageFile({ file }: { file: TurnFile }) {
  return <FilePlayer key={file.path} file={file} />;
}

function FilePlayer({ file }: { file: TurnFile }) {
  // Every read of an item brings a new address for the same file. Moving to
  // it would restart a voice note that is playing, so the first one is kept.
  const [url, setUrl] = useState(file.url);
  const [failed, setFailed] = useState(!file.url);
  const [open, setOpen] = useState(false);
  const fail = () => setFailed(true);

  if (failed || !url) {
    return (
      <div
        role="alert"
        className={`${SIZE[file.type]} px-3 rounded-md border border-red-500/30 bg-red-500/5 flex flex-col items-center justify-center gap-2 text-red-700 dark:text-red-300`}
      >
        {file.type === "image" ? (
          <BrokenImageIcon />
        ) : (
          <WarningTriangleIcon className="w-6 h-6" />
        )}
        <p className="text-xs text-center">
          This {FILE_NOUN[file.type]} could not be loaded
        </p>
        <button
          type="button"
          onClick={() => {
            setUrl(file.url);
            setFailed(!file.url);
          }}
          className="px-2.5 py-1 rounded-md text-xs font-medium border border-red-500/30 bg-background hover:bg-red-500/10 transition-colors cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }

  if (file.type === "audio") {
    return (
      <LazyAudioPlayer
        src={url}
        onError={fail}
        showDuration
        noun={FILE_NOUN.audio}
        className="w-80 max-w-full border border-border bg-background! h-11! md:h-8! pl-1.5! md:pl-2! [&_button]:w-8 [&_button]:h-8 md:[&_button]:w-5 md:[&_button]:h-5"
      />
    );
  }

  if (file.type === "video") {
    return (
      <video
        src={url}
        controls
        playsInline
        preload="metadata"
        onError={fail}
        aria-label="Video sent in the chat"
        className={`${SIZE.video} block rounded-md bg-black object-contain`}
      />
    );
  }

  return (
    <>
      <button
        type="button"
        aria-label="Open the image"
        onClick={() => setOpen(true)}
        className="block max-w-full cursor-pointer"
      >
        {/* A signed storage address, which next/image cannot serve. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt="Image sent in the chat"
          onError={fail}
          className={`${SIZE.image} block rounded-md object-cover`}
        />
      </button>
      {open && <LargeImage src={url} onClose={() => setOpen(false)} />}
    </>
  );
}

function LargeImage({ src, onClose }: { src: string; onClose: () => void }) {
  // Keys must not reach the page behind, where the arrow keys step to
  // another item and Escape closes the window the image was opened from.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Image sent in the chat"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/90 md:bg-black/70"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Image sent in the chat"
        onClick={(e) => e.stopPropagation()}
        className="block w-full max-h-full object-contain md:w-auto md:max-w-[min(1000px,calc(100vw-8rem))] md:max-h-[85dvh] md:rounded-xl"
      />
      <button
        type="button"
        autoFocus
        aria-label="Close the image"
        onClick={onClose}
        className="absolute top-3 right-3 w-11 h-11 md:top-6 md:right-6 md:w-10 md:h-10 flex items-center justify-center rounded-md border border-border bg-background text-foreground hover:bg-muted transition-colors cursor-pointer"
      >
        <CloseIcon className="w-5 h-5" />
      </button>
    </div>,
    document.body,
  );
}

function BrokenImageIcon() {
  return (
    <svg
      className="w-6 h-6"
      fill="none"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth={1.5}
      aria-hidden
    >
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M2.25 15.75l5.16-5.16a2.25 2.25 0 013.18 0l5.16 5.16m-1.5-1.5l1.41-1.41a2.25 2.25 0 013.18 0l2.91 2.91M3.75 19.5h16.5a1.5 1.5 0 001.5-1.5V6a1.5 1.5 0 00-1.5-1.5H3.75A1.5 1.5 0 002.25 6v12a1.5 1.5 0 001.5 1.5zM3 3l18 18"
      />
    </svg>
  );
}

/** A message as people read it: its file, when it has one, then its text. The
 * text of a voice note is its transcript. */
export function MessageContent({
  file,
  text,
  readByEvaluator = false,
}: {
  file?: TurnFile;
  text?: string;
  /** Say above the text that it is the part the evaluator read. */
  readByEvaluator?: boolean;
}) {
  const body = (
    <div>
      {readByEvaluator && <ReadByEvaluator />}
      <p className="text-sm text-foreground whitespace-pre-wrap break-words">
        {text}
      </p>
    </div>
  );
  if (!file) return body;
  const hasText = !!text?.trim();
  return (
    <div className="space-y-2.5">
      <MessageFile file={file} />
      {file.type === "audio" ? (
        hasText ? (
          <div>
            <p className="text-[11px] font-medium text-muted-foreground">
              Transcript
            </p>
            {body}
          </div>
        ) : (
          <p className="text-xs font-medium text-orange-700 dark:text-orange-300">
            This voice note has no transcript
          </p>
        )
      ) : (
        hasText && body
      )}
    </div>
  );
}
