"use client";

import { useRef, useState } from "react";
import { BORDER, MUTED } from "@/lib/theme-classes";
import { ReelLoop } from "./ReelLoop";
import { chapterAt, type Reel } from "./reels";

/** The loop as a picture with a caption under it. The whole thing plays the film. */
export function ReelPlate({
  reel,
  paused,
  onPlay,
}: {
  reel: Reel;
  paused?: boolean;
  onPlay: (reel: Reel, plate: Element) => void;
}) {
  const plate = useRef<HTMLSpanElement>(null);
  const [showing, setShowing] = useState(0);
  return (
    <button
      type="button"
      onClick={() => plate.current && onPlay(reel, plate.current)}
      aria-label={`Play ${reel.title}, ${reel.length}`}
      className="group block w-full cursor-pointer text-left focus-visible:outline-hidden"
    >
      <span
        ref={plate}
        className="relative block aspect-video w-full overflow-hidden bg-neutral-100 dark:bg-neutral-900"
      >
        <ReelLoop
          reel={reel}
          paused={paused}
          onTime={(t) => setShowing(chapterAt(reel, t))}
        />
        {/* The Versive pages are white, like this one. */}
        <span className={`absolute inset-0 border ${BORDER}`} />
      </span>
      {/* The film's name, what of it is on screen, and how long it runs. */}
      <span className="mt-2.5 flex justify-between gap-6">
        <span className="flex min-w-0 flex-wrap gap-x-3">
          {/* The same fill a focused link gets, on the words that name it. */}
          <span className="group-focus-visible:bg-neutral-950/10 dark:group-focus-visible:bg-white/20">
            {reel.title}
          </span>
          <span className={`max-xs:hidden ${MUTED}`}>
            {reel.chapters[showing]?.name}
          </span>
        </span>
        <PlayTime reel={reel} />
      </span>
    </button>
  );
}

/** A small triangle and how long it runs. */
function PlayTime({ reel }: { reel: Reel }) {
  return (
    <span
      className={`flex items-center gap-1.5 tabular-nums transition-colors group-hover:text-neutral-950 dark:group-hover:text-white ${MUTED}`}
    >
      <svg width="8" height="9" viewBox="0 0 8 9" aria-hidden>
        <path d="M0 0.4 8 4.5 0 8.6Z" fill="currentColor" />
      </svg>
      {reel.length}
    </span>
  );
}
